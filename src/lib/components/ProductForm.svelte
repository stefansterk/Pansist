<script lang="ts">
	import { pantry } from '#lib/pantry.svelte.js';
	import { friendlyError } from '#lib/auth.svelte.js';
	import { CATEGORIES, DIETS, UNITS, type Product } from '#lib/types.js';
	import { fmtQty } from '#lib/format.js';
	import { canContribute, contributeToOff } from '#lib/off.js';
	import { supabase } from '#lib/supabase.js';
	import { toast } from '#lib/toast.svelte.js';

	type Draft = Partial<Product> & { name: string };
	let { initial, isNew, offUnknown = false, onSaved, onCancel }: { initial: Draft; isNew: boolean; offUnknown?: boolean; onSaved: (p: Product) => void; onCancel: () => void } = $props();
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
	const dietFor = (c: string) => (c === 'vlees' ? 'vlees' : c === 'zuivel' ? 'vega' : 'vegan');
	$effect(() => {
		if (!dietTouched) f.diet = dietFor(f.category ?? 'overig');
	});

	const autoShelf = $derived(CATEGORIES.find((c) => c.id === f.category)?.shelf ?? null);
	const minPacks = $derived(f.pack ? (f.min_qty ?? 0) / f.pack : 0);

	async function save(e: SubmitEvent) {
		e.preventDefault();
		error = '';
		if (!f.name?.trim()) return (error = 'Geef het product een naam.');
		if (!(Number(f.pack) > 0)) return (error = 'Vul een verpakkingsgrootte in.');
		busy = true;
		try {
			const p = await pantry.saveProduct({ ...f, pack: Number(f.pack), min_qty: Number(f.min_qty) || 0, shelf_days: f.shelf_days ? Number(f.shelf_days) : null });
			if (isNew && startStock > 0) await pantry.add(p.id, startStock * p.pack, pantry.defaultExpiry(p));
			if (offUnknown && shareOff && canContribute(p) && supabase) {
				// Op de achtergrond, zodat je niet hoeft te wachten.
				contributeToOff(supabase, { barcode: p.barcode!, name: p.name, brand: p.brand, unit: p.unit, pack: p.pack, category: p.category, store: pantry.store(p.store_id)?.name ?? null }).then((r) => {
					if (r === 'added') {
						toast.show(`Bedankt! ${p.name} staat nu ook in Open Food Facts.`);
						pantry.patchProduct(p.id, { off_code: p.barcode }).catch(() => {});
					} else if (r === 'exists') toast.show(`${p.name} stond intussen al in Open Food Facts.`);
					else if (r === 'not_configured') toast.show('Delen met Open Food Facts is nog niet ingesteld.', 'warn');
					else toast.show('Delen met Open Food Facts lukte niet. Je product is wel opgeslagen.', 'warn');
				});
			}
			onSaved(p);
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

	<div class="field">
		<label for="pf-cat">Soort</label>
		<select id="pf-cat" class="input" bind:value={f.category}>
			{#each CATEGORIES as c (c.id)}<option value={c.id}>{c.name}</option>{/each}
		</select>
	</div>

	{#if isNew}
		<div class="field">
			<label for="pf-start">Hoeveel heb je nu in huis?</label>
			<div class="stepper">
				<button type="button" class="btn" onclick={() => (startStock = Math.max(0, startStock - 1))} aria-label="Eén verpakking minder">−</button>
				<output id="pf-start">{startStock} × {fmtQty(f.unit ?? 'st', Number(f.pack) || 1)}</output>
				<button type="button" class="btn" onclick={() => startStock++} aria-label="Eén verpakking meer">+</button>
			</div>
		</div>
	{/if}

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
			<span class="hint">Komt het eronder, dan zie je "bijna op" en gaat het straks vanzelf op de lijst.</span>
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
	.share { display: flex; gap: 12px; align-items: flex-start; background: var(--green-soft); border-radius: 12px; padding: 12px; font-size: 14px; line-height: 1.4; }
	.share input { width: 22px; height: 22px; margin-top: 1px; accent-color: var(--green); flex-shrink: 0; }
	.img { width: 72px; height: 72px; object-fit: contain; border-radius: 12px; background: #fff; align-self: center; }
</style>
