<script lang="ts">
	import { pantry } from '#lib/pantry.svelte.js';
	import { friendlyError } from '#lib/auth.svelte.js';
	import { CATEGORIES, DIETS, UNITS, type Product } from '#lib/types.js';
	import { fmtQty } from '#lib/format.js';
	import { categoryFromName, guessDiet, organicFromName } from '#lib/categorize.js';
	import { canContribute } from '#lib/off.js';

	type Draft = Partial<Product> & { name: string };
	let { initial, isNew, askStock = true, offUnknown = false, onSaved, onCancel }: { initial: Draft; isNew: boolean; askStock?: boolean; offUnknown?: boolean; onSaved: (p: Product, share?: boolean) => void; onCancel: () => void } = $props();
	// svelte-ignore state_referenced_locally
	let shareOff = $state(offUnknown);

	// svelte-ignore state_referenced_locally
	let f = $state<Draft>({ category: 'overig', unit: 'st', pack: 1, min_qty: 0, diet: 'vegan', store_id: null, shelf_days: null, ...initial });
	let startStock = $state(0); // aantal verpakkingen dat je nu in huis hebt
	let busy = $state(false);
	let error = $state('');
	// svelte-ignore state_referenced_locally
	let more = $state(!isNew);
	// Dieet volgt de soort, totdat iemand het zelf kiest (vlees → vlees, zuivel → vegetarisch).
	// svelte-ignore state_referenced_locally
	let dietTouched = $state(!isNew || !!initial.diet);
	// Bij een nieuw product kiest de app de soort op basis van de naam, totdat iemand hem zelf kiest.
	// svelte-ignore state_referenced_locally
	let catTouched = $state(!isNew || (!!initial.category && initial.category !== 'overig'));
	$effect(() => {
		if (!catTouched) f.category = categoryFromName(f.name ?? '') ?? 'overig';
	});
	// Staat er bio in de naam, dan staat het vinkje alvast aan, totdat iemand het zelf kiest.
	// svelte-ignore state_referenced_locally
	let bioTouched = $state(!isNew || !!initial.organic);
	$effect(() => {
		if (!bioTouched) f.organic = organicFromName(f.name ?? '');
	});
	$effect(() => {
		if (!dietTouched) f.diet = guessDiet([], f.category ?? 'overig', f.name ?? '');
	});

	const autoShelf = $derived(CATEGORIES.find((c) => c.id === f.category)?.shelf ?? null);
	const minPacks = $derived(f.pack ? (f.min_qty ?? 0) / f.pack : 0);

	async function save(e: SubmitEvent) {
		e.preventDefault();
		error = '';
		if (!f.name?.trim()) return (error = 'Geef het product een naam.');
		if (!(Number(f.pack) > 0)) return (error = 'Vul een verpakkingsgrootte in.');
		const pieces = f.unit !== 'st' && f.pieces ? Number(f.pieces) : null;
		if (pieces !== null && (!Number.isInteger(pieces) || pieces < 2 || pieces > 500)) return (error = 'Vul bij aantal stuks een heel getal van 2 tot 500 in, of laat het leeg.');
		busy = true;
		try {
			const p = await pantry.saveProduct({ ...f, pieces, pack: Number(f.pack), min_qty: Number(f.min_qty) || 0, shelf_days: f.shelf_days ? Number(f.shelf_days) : null });
			if (isNew && startStock > 0) await pantry.add(p.id, startStock * p.pack, pantry.defaultExpiry(p));
			onSaved(p, offUnknown && shareOff && canContribute(p));
		} catch (err) {
			const m = friendlyError(err);
			error = /duplicate key.*barcode/.test(m) ? 'Er is al een product met deze barcode.' : m;
		} finally {
			busy = false;
		}
	}
</script>

<form class="stack" onsubmit={save}>
	{#if f.image_url}<img class="img" src={f.image_url} alt="" />{/if}
	<div class="field">
		<label for="pf-name">Naam</label>
		<input id="pf-name" class="input" bind:value={f.name} maxlength="80" placeholder="Bijvoorbeeld: halfvolle melk" />
	</div>

	<div class="two">
		<div class="field">
			<label for="pf-unit">Eenheid</label>
			<select id="pf-unit" class="input" bind:value={f.unit}>
				{#each UNITS as u (u.id)}<option value={u.id}>{u.name}</option>{/each}
			</select>
		</div>
		<div class="field">
			<label for="pf-pack">Verpakking ({f.unit})</label>
			<input id="pf-pack" class="input" type="number" inputmode="decimal" min="0.01" step="any" bind:value={f.pack} />
		</div>
	</div>
	{#if f.unit !== 'st'}
		<div class="field">
			<label for="pf-pieces">Aantal stuks in de verpakking (mag leeg)</label>
			<input id="pf-pieces" class="input" type="number" inputmode="numeric" min="2" max="500" step="1" bind:value={f.pieces} placeholder="Bijv. 8 wraps" />
			<span class="hint">Dan kun je ook in stuks tellen, en een gerecht met "4 wraps" rekent de app zelf om.</span>
		</div>
	{/if}

	<div class="field">
		<label for="pf-cat">Soort</label>
		<select id="pf-cat" class="input" bind:value={f.category} onchange={() => (catTouched = true)}>
			{#each CATEGORIES as c (c.id)}<option value={c.id}>{c.name}</option>{/each}
		</select>
	</div>

	{#if isNew && askStock}
		<div class="field">
			<label for="pf-start">Hoeveel heb je nu in huis?</label>
			<div class="stepper">
				<button type="button" class="btn" onclick={() => (startStock = Math.max(0, startStock - 1))} aria-label="Eén verpakking minder">−</button>
				<output id="pf-start">{startStock} × {fmtQty(f.unit ?? 'st', Number(f.pack) || 1)}</output>
				<button type="button" class="btn" onclick={() => startStock++} aria-label="Eén verpakking meer">+</button>
			</div>
		</div>
	{/if}

	<label class="bio"><input type="checkbox" checked={!!f.organic} onchange={(e) => { bioTouched = true; f.organic = e.currentTarget.checked; }} /> Biologisch</label>

	{#if !more}
		<button type="button" class="btn link" onclick={() => (more = true)}>Meer instellingen</button>
	{:else}
		<div class="field">
			<label for="pf-min">Altijd in huis, minimaal</label>
			<div class="stepper">
				<button type="button" class="btn" onclick={() => (f.min_qty = Math.max(0, (f.min_qty ?? 0) - (Number(f.pack) || 1)))} aria-label="Eén verpakking minder">−</button>
				<output id="pf-min">{minPacks > 0 ? `${minPacks.toLocaleString('nl-NL', { maximumFractionDigits: 1 })} × ${fmtQty(f.unit ?? 'st', Number(f.pack) || 1)}` : 'Geen minimum'}</output>
				<button type="button" class="btn" onclick={() => (f.min_qty = (f.min_qty ?? 0) + (Number(f.pack) || 1))} aria-label="Eén verpakking meer">+</button>
			</div>
			<span class="hint">Komt het eronder, dan zie je "bijna op" en gaat het vanzelf op de lijst.</span>
		</div>
		<div class="two">
			<div class="field">
				<label for="pf-shelf">Houdbaar (dagen)</label>
				<input id="pf-shelf" class="input" type="number" inputmode="numeric" min="1" bind:value={f.shelf_days} placeholder={autoShelf ? `${autoShelf} (standaard)` : 'Lang houdbaar'} />
			</div>
			<div class="field">
				<label for="pf-diet">Dieet</label>
				<select id="pf-diet" class="input" bind:value={f.diet} onchange={() => (dietTouched = true)}>
					{#each DIETS as d (d.id)}<option value={d.id}>{d.name}</option>{/each}
				</select>
			</div>
		</div>
		<div class="field">
			<label for="pf-store">Winkel</label>
			<select id="pf-store" class="input" bind:value={f.store_id}>
				<option value={null}>Geen vaste winkel</option>
				{#each pantry.stores as s (s.id)}<option value={s.id}>{s.name}</option>{/each}
			</select>
			{#if pantry.stores.length === 0}<span class="hint">Winkels voeg je toe onder Meer → Winkels.</span>{/if}
		</div>
		<div class="two">
			<div class="field">
				<label for="pf-brand">Merk</label>
				<input id="pf-brand" class="input" bind:value={f.brand} maxlength="60" />
			</div>
			<div class="field">
				<label for="pf-bar">Barcode</label>
				<input id="pf-bar" class="input" inputmode="numeric" bind:value={f.barcode} maxlength="14" />
			</div>
		</div>
	{/if}

	{#if offUnknown && canContribute(f)}
		<label class="share">
			<input type="checkbox" bind:checked={shareOff} />
			<span><strong>Ook delen met Open Food Facts</strong><br /><span class="hint">Dan herkent iedereen dit product voortaan bij het scannen. Alleen de productgegevens gaan mee, niets over jou.</span></span>
		</label>
	{/if}

	{#if error}<div class="error" role="alert">{error}</div>{/if}
	<div class="two">
		<button type="button" class="btn" onclick={onCancel}>Annuleren</button>
		<button class="btn primary" disabled={busy}>{busy ? 'Opslaan…' : isNew ? 'Toevoegen' : 'Opslaan'}</button>
	</div>
</form>

<style>
	.two { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; }
	select.input { appearance: none; background-image: linear-gradient(45deg, transparent 50%, var(--muted) 50%), linear-gradient(135deg, var(--muted) 50%, transparent 50%); background-position: calc(100% - 20px) 50%, calc(100% - 14px) 50%; background-size: 6px 6px; background-repeat: no-repeat; padding-right: 34px; }
	.stepper { display: grid; grid-template-columns: 52px 1fr 52px; gap: 8px; align-items: center; }
	.stepper .btn { font-size: 22px; padding: 0; }
	.stepper output { text-align: center; font-weight: 600; }
	.hint { font-size: 13px; color: var(--muted); }
	.bio { display: flex; gap: 12px; align-items: center; min-height: 44px; font-weight: 600; }
	.bio input { width: 22px; height: 22px; accent-color: var(--green); }
	.share { display: flex; gap: 12px; align-items: flex-start; background: var(--green-soft); border-radius: 12px; padding: 12px; font-size: 14px; line-height: 1.4; }
	.share input { width: 22px; height: 22px; margin-top: 1px; accent-color: var(--green); flex-shrink: 0; }
	.img { width: 72px; height: 72px; object-fit: contain; border-radius: 12px; background: #fff; align-self: center; }
</style>
