<script lang="ts">
	import { isWeighed } from '#lib/weighed.js';
	import { kitchen } from '#lib/kitchen.svelte.js';
	import { pantry } from '#lib/pantry.svelte.js';
	import { friendlyError } from '#lib/auth.svelte.js';
	import { CATEGORIES, DIETS, isFood, UNITS, type Product } from '#lib/types.js';
	import { fmtQty } from '#lib/format.js';
	import { GRAIN_KINDS, wholeFromName } from '#lib/variety.js';
	import { categoryFromName, guessDiet, organicFromName } from '#lib/categorize.js';
	import { canContribute } from '#lib/off.js';
	import Choice from './Choice.svelte';
	import { ALLERGENS, type Allergen } from '#lib/allergens.js';

	type Draft = Partial<Product> & { name: string };
	let { initial, isNew, askStock = true, offUnknown = false, start = 0, askStore = false, onSaved, onCancel }: { initial: Draft; isNew: boolean; askStock?: boolean; offUnknown?: boolean; /** Verpakkingen die je nu al in huis hebt. */ start?: number; /** Winkel meteen laten kiezen, niet pas bij Meer instellingen. */ askStore?: boolean; onSaved: (p: Product, share?: boolean) => void; onCancel: () => void } = $props();
	// svelte-ignore state_referenced_locally
	let shareOff = $state(offUnknown);

	// svelte-ignore state_referenced_locally
	let f = $state<Draft>({ category: 'overig', unit: 'st', pack: 1, min_qty: 0, diet: 'vegan', store_id: null, shelf_days: null, ...initial });
	// svelte-ignore state_referenced_locally
	let startStock = $state(start); // aantal verpakkingen dat je nu in huis hebt
	// Vezels en zout per 100 g: van Open Food Facts, of zelf van het etiket.
	const nl = (x?: number) => (x === undefined ? '' : String(x).replace('.', ','));
	// svelte-ignore state_referenced_locally
	let fiber = $state(nl(initial.nutrition?.fiber));
	// svelte-ignore state_referenced_locally
	let salt = $state(nl(initial.nutrition?.salt));
	const per100 = (s: string) => { const x = Number(s.replace(',', '.').replace(/g$/, '').trim()); return s.trim() && x >= 0 && x <= 100 ? x : undefined; };
	const nutrition = (): Product['nutrition'] => {
		const a = per100(fiber);
		const b = per100(salt);
		const was = initial.nutrition;
		if (a === was?.fiber && b === was?.salt) return was ?? null;
		return { ...(a !== undefined ? { fiber: a } : {}), ...(b !== undefined ? { salt: b } : {}), by: 'zelf' };
	};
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
	// Volkoren volgt de naam, totdat iemand het zelf kiest.
	const saysWhole = $derived(wholeFromName(f.name ?? '', f.category ?? 'overig'));
	$effect(() => {
		if (!dietTouched) f.diet = guessDiet([], f.category ?? 'overig', f.name ?? '');
	});

	const toggleAllergen = (a: Allergen) => (f.allergens = f.allergens?.includes(a) ? f.allergens.filter((x) => x !== a) : [...(f.allergens ?? []), a]);
	const autoShelf = $derived(CATEGORIES.find((c) => c.id === f.category)?.shelf ?? null);
	const weighed = $derived(isWeighed({ unit: f.unit ?? 'st', barcode: f.barcode }));
	const minPacks = $derived(f.pack ? (f.min_qty ?? 0) / f.pack : 0);

	async function save(e: SubmitEvent) {
		e.preventDefault();
		error = '';
		if (!f.name?.trim()) return (error = 'Geef het product een naam.');
		if (!(Number(f.pack) > 0)) return (error = 'Vul een verpakkingsgrootte in.');
		const pieces = f.unit !== 'st' && f.pieces ? Number(f.pieces) : null;
		if (pieces !== null && (!Number.isInteger(pieces) || pieces < 2 || pieces > 500)) return (error = 'Vul bij aantal stuks een heel getal van 2 tot 500 in, of laat het leeg.');
		const spoon_g = f.unit === 'g' && f.spoon_g ? Number(f.spoon_g) : null;
		if (spoon_g !== null && !(spoon_g > 0 && spoon_g <= 50)) return (error = 'Vul bij gram per eetlepel een getal tot en met 50 in, of laat het leeg.');
		if ([fiber, salt].some((x) => x.trim() && per100(x) === undefined)) return (error = 'Vul bij vezels en zout een getal van 0 tot 100 in, of laat het leeg.');
		busy = true;
		try {
			const p = await pantry.saveProduct({ ...f, nutrition: nutrition(), pieces, spoon_g, pack: Number(f.pack), min_qty: Number(f.min_qty) || 0, shelf_days: f.shelf_days ? Number(f.shelf_days) : null });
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

{#snippet storeField()}
	<div class="field">
		<label for="pf-store">Winkel</label>
		<Choice id="pf-store" label="Winkel" value={f.store_id ?? null} onchange={(v) => (f.store_id = v)} options={[{ id: null, name: 'Geen vaste winkel' }, ...pantry.stores.map((s) => ({ ...s, dot: true }))]} />
		{#if pantry.stores.length === 0}<span class="hint">Winkels voeg je toe onder Meer → Winkels.</span>{/if}
	</div>
{/snippet}

<form class="stack" onsubmit={save}>
	{#if f.image_url}<img class="img" src={f.image_url} alt="" />{/if}
	<div class="field">
		<label for="pf-name">Naam</label>
		<input id="pf-name" class="input" bind:value={f.name} maxlength="80" placeholder="Bijvoorbeeld: halfvolle melk" />
	</div>

	<div class="two">
		<div class="field">
			<label for="pf-unit">Eenheid</label>
			<Choice id="pf-unit" label="Eenheid" value={f.unit ?? 'st'} onchange={(v) => (f.unit = v)} options={UNITS} />
		</div>
		<div class="field">
			<label for="pf-pack">{weighed ? 'Gewoon gewicht (g)' : `Verpakking (${f.unit})`}</label>
			<input id="pf-pack" class="input" type="number" inputmode="decimal" min="0.01" step="any" bind:value={f.pack} />
		</div>
	</div>
	{#if f.unit !== 'st'}
		<div class="field">
			<label for="pf-pieces">Aantal stuks in de verpakking (mag leeg)</label>
			<input id="pf-pieces" class="input" type="number" inputmode="numeric" min="2" max="500" step="1" bind:value={f.pieces} placeholder="Bijv. 8 wraps" />
			<span class="hint">Dan rekent de app "4 wraps" in een gerecht zelf om.</span>
		</div>
	{/if}
	{#if more && f.unit === 'g'}
		<div class="field">
			<label for="pf-spoon">Gram per eetlepel (mag leeg)</label>
			<input id="pf-spoon" class="input" type="number" inputmode="decimal" min="0.1" max="50" step="any" bind:value={f.spoon_g} placeholder="15" />
			<span class="hint">Leeg = 15 g. Bloem en gedroogde kruiden wegen minder.</span>
		</div>
	{/if}

	<div class="field">
		<label for="pf-cat">Soort</label>
		<Choice id="pf-cat" label="Soort" value={f.category ?? 'overig'} onchange={(v) => { catTouched = true; f.category = v; }} options={CATEGORIES} />
	</div>

	{#if isNew && askStock}
		<div class="field">
			<label for="pf-start">Hoeveel heb je nu in huis?</label>
			<div class="stepper">
				<button class="pm" type="button" onclick={() => (startStock = Math.max(0, startStock - 1))} aria-label="Eén verpakking minder">−</button>
				<output id="pf-start">{startStock} × {fmtQty(f.unit ?? 'st', Number(f.pack) || 1)}</output>
				<button class="pm" type="button" onclick={() => startStock++} aria-label="Eén verpakking meer">+</button>
			</div>
		</div>
	{/if}

	{#if askStore}{@render storeField()}{/if}

	<label class="bio"><input type="checkbox" checked={!!f.organic} onchange={(e) => { bioTouched = true; f.organic = e.currentTarget.checked; }} /> Biologisch</label>
	{#if GRAIN_KINDS.includes(f.category ?? '') || f.whole_grain}<label class="bio"><input type="checkbox" checked={f.whole_grain ?? saysWhole} onchange={(e) => (f.whole_grain = e.currentTarget.checked === saysWhole ? null : e.currentTarget.checked)} /> Volkoren</label>{/if}

	{#if !more}
		<button type="button" class="btn link" onclick={() => (more = true)}>Meer instellingen</button>
	{:else}
		{#if kitchen.stockOn}<div class="field">
			<label for="pf-min">Altijd in huis, minimaal</label>
			<div class="stepper">
				<button class="pm" type="button" onclick={() => (f.min_qty = Math.max(0, (f.min_qty ?? 0) - (Number(f.pack) || 1)))} aria-label="Eén verpakking minder">−</button>
				<output id="pf-min">{minPacks > 0 ? `${minPacks.toLocaleString('nl-NL', { maximumFractionDigits: 1 })} × ${fmtQty(f.unit ?? 'st', Number(f.pack) || 1)}` : 'Geen minimum'}</output>
				<button class="pm" type="button" onclick={() => (f.min_qty = (f.min_qty ?? 0) + (Number(f.pack) || 1))} aria-label="Eén verpakking meer">+</button>
			</div>
			<span class="hint">Komt het eronder, dan gaat het vanzelf op de lijst.</span>
		</div>{/if}
		<div class="two">
			<div class="field">
				<label for="pf-shelf">Houdbaar (dagen)</label>
				<input id="pf-shelf" class="input" type="number" inputmode="numeric" min="1" bind:value={f.shelf_days} placeholder={autoShelf ? `${autoShelf} (standaard)` : 'Lang houdbaar'} />
			</div>
			<div class="field">
				<label for="pf-diet">Dieet</label>
				<Choice id="pf-diet" label="Dieet" value={f.diet ?? 'vegan'} onchange={(v) => { dietTouched = true; f.diet = v; }} options={DIETS} />
			</div>
		</div>
		{#if !askStore}{@render storeField()}{/if}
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

	{#if more && isFood(f.category)}
		<fieldset class="field al">
			<legend>Bevat (allergenen)</legend>
			<div class="chips">
				{#each ALLERGENS as a (a.id)}<button type="button" class={{ on: f.allergens?.includes(a.id) }} aria-pressed={!!f.allergens?.includes(a.id)} onclick={() => toggleAllergen(a.id)}>{a.name}</button>{/each}
				<button type="button" class={{ on: !!f.allergens && !f.allergens.length }} aria-pressed={!!f.allergens && !f.allergens.length} onclick={() => (f.allergens = f.allergens && !f.allergens.length ? null : [])}>geen van deze</button>
			</div>
			<span class="hint">{f.allergens ? 'Gerechten waarschuwen hiermee bij jullie allergieën. ' : 'Nog niet ingevuld. '}Kijk bij een allergie altijd zelf op het etiket.</span>
		</fieldset>
	{/if}

	{#if more && isFood(f.category)}
		<fieldset class="field al">
			<legend>Kan sporen bevatten van</legend>
			<div class="chips">
				{#each ALLERGENS as a (a.id)}<button type="button" class={{ on: f.traces?.includes(a.id) }} aria-pressed={!!f.traces?.includes(a.id)} onclick={() => (f.traces = f.traces?.includes(a.id) ? f.traces.filter((x) => x !== a.id) : [...(f.traces ?? []), a.id])}>{a.name}</button>{/each}
			</div>
		</fieldset>
		{#if f.unit !== 'st'}
			<div class="two">
				<div class="field"><label for="pf-fib">Vezels per 100 {f.unit}</label><input id="pf-fib" class="input" inputmode="decimal" bind:value={fiber} placeholder="Mag leeg" /></div>
				<div class="field"><label for="pf-salt">Zout per 100 {f.unit}</label><input id="pf-salt" class="input" inputmode="decimal" bind:value={salt} placeholder="Mag leeg" /></div>
			</div>
		{/if}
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
	.stepper { display: grid; grid-template-columns: 44px 1fr 44px; gap: 8px; align-items: center; }
	.stepper output { text-align: center; font-weight: 600; }
	.al { border: none; margin: 0; padding: 0; }
	.al legend { padding: 0; margin-bottom: 8px; font-size: 14px; font-weight: 600; }
	.chips { display: flex; flex-wrap: wrap; gap: 8px; }
	.chips button { min-height: 40px; padding: 0 13px; border-radius: 999px; border: 1px solid var(--line); background: var(--card); color: var(--ink); font: inherit; font-size: 14px; cursor: pointer; }
	.chips button.on { background: var(--green-soft); border-color: var(--green); color: var(--green-ink); font-weight: 600; }
	.hint { font-size: 13px; color: var(--muted); }
	.bio { display: flex; gap: 12px; align-items: center; min-height: 44px; font-weight: 600; }
	.bio input { width: 22px; height: 22px; accent-color: var(--green); }
	.share { display: flex; gap: 12px; align-items: flex-start; background: var(--green-soft); border-radius: 12px; padding: 12px; font-size: 14px; line-height: 1.4; }
	.share input { width: 22px; height: 22px; margin-top: 1px; accent-color: var(--green); flex-shrink: 0; }
	.img { width: 72px; height: 72px; object-fit: contain; border-radius: 12px; background: #fff; align-self: center; }
</style>
