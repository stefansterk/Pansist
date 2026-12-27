<script lang="ts">
	import { kitchen } from '#lib/kitchen.svelte.js';
	import { pantry } from '#lib/pantry.svelte.js';
	import { friendlyError } from '#lib/auth.svelte.js';
	import { parseIngredient, matchProduct, fmtIngredientQty, ingredientName, splitIngredients } from '#lib/ingredients.js';
	import { DIETS, type Diet, type Recipe, MEAL_TYPES, type MealType } from '#lib/types.js';

	import Choice from './Choice.svelte';
	import { BASES, PROTEINS, baseOf, proteinOf, type Base, type Protein } from '#lib/variety.js';

	type Row = { key: number; text: string; product_id: string | null; touched: boolean; choice: string | null };
	type Init = Partial<Recipe> & { name: string; lines?: string[] };

	let { initial, onSaved, onCancel }: { initial: Init; onSaved: (r: Recipe) => void; onCancel: () => void } = $props();

	let key = 0;
	// svelte-ignore state_referenced_locally
	const start = initial;
	let name = $state(start.name ?? '');
	let servings = $state(start.servings ?? 4);
	let prep = $state<number | null>(start.prep_minutes ?? null);
	let diet = $state<Diet | ''>(start.diet ?? '');
	let steps = $state(start.steps ?? '');
	let source = $state(start.source_url ?? '');
	let mealType = $state<MealType>(start.meal_type ?? 'diner');
	let yields = $state(start.yield_label ?? '');

	let base = $state<Base | ''>(start.base ?? '');
	let protein = $state<Protein | ''>(start.protein ?? '');

	function rowFromText(text: string, product_id: string | null = null): Row {
		const p = parseIngredient(text);
		return { key: key++, text, product_id: product_id ?? matchProduct(p.name, pantry.products)?.id ?? null, touched: product_id !== null, choice: null };
	}
	const productName = (id: string | null) => (id ? pantry.product(id)?.name : null);
	const fmtExisting = (i: { qty: number | null; unit: string | null; name: string; product_id: string | null }) => [fmtIngredientQty(i.qty, i.unit), ingredientName(i.name, productName(i.product_id))].filter(Boolean).join(' ');

	/** Alternatieven van dezelfde keuze direct onder elkaar. */
	function grouped<T extends { choice?: string | null }>(list: T[]): T[] {
		return list.flatMap((i, n) => (!i.choice ? [i] : list.findIndex((x) => x.choice === i.choice) === n ? list.filter((x) => x.choice === i.choice) : []));
	}

	const initialRows: Row[] = start.id
		? grouped(kitchen.ingredientsOf(start.id)).map((i) => ({ key: key++, text: fmtExisting(i), product_id: i.product_id, touched: true, choice: i.choice ?? null }))
		: withLines([], (start.lines ?? []).join('\n'));
	let rows = $state<Row[]>(initialRows);

	/** Zet getypte of geplakte regels achteraan; een regel met "of" hoort bij het ingrediënt ervoor. */
	function withLines(list: Row[], text: string): Row[] {
		const out = [...list];
		for (const { text: t, alt } of splitIngredients(text)) {
			const row = rowFromText(t);
			const prev = out.at(-1);
			if (alt && prev) {
				const choice = prev.choice ?? crypto.randomUUID().slice(0, 8);
				if (!prev.choice) out[out.length - 1] = { ...prev, choice };
				row.choice = choice;
			}
			out.push(row);
		}
		return out;
	}

	// Per rij: is het een alternatief ("of") bij de rij erboven?
	const view = $derived(rows.map((r, i) => ({ r, or: !!r.choice && rows[i - 1]?.choice === r.choice })));
	const hasVariants = $derived(view.some((v) => v.or));

	function addAlternative(r: Row) {
		const i = rows.findIndex((x) => x.key === r.key);
		if (!r.choice) rows[i].choice = crypto.randomUUID().slice(0, 8);
		rows.splice(i + 1, 0, { key: key++, text: '', product_id: null, touched: false, choice: rows[i].choice });
		openKey = rows[i + 1].key;
	}

	const productOptions = $derived([{ id: null, name: 'Niet gekoppeld' }, ...[...pantry.products].sort((a, b) => a.name.localeCompare(b.name, 'nl')).map((p) => ({ id: p.id, name: p.name, hint: [p.brand, pantry.isBio(p) && 'biologisch'].filter(Boolean).join(', ') }))]);
	const names = $derived(rows.map((r) => parseIngredient(r.text).name));
	const autoBase = $derived(BASES.find((b) => b.id === baseOf(name, names))?.name);
	const autoProtein = $derived(PROTEINS.find((b) => b.id === proteinOf(names, name))?.name);

	/** De rij die openstaat om te wijzigen. */
	let openKey = $state<number | null>(null);
	let nameEl: HTMLInputElement | undefined = $state();
	let draft = $state('');
	let added = $state('');
	let detail = $state<'' | 'people' | 'min' | 'type'>('');
	let more = $state(false);
	const flip = (d: typeof detail) => (detail = detail === d ? '' : d);
	const portion = $derived(mealType === 'bakken' ? ['portie', 'porties'] : ['persoon', 'personen']);
	const step = (v: number | null, by: number, min: number, max: number) => Math.min(max, Math.max(min, (Number(v) || 0) + by));
	const optText = $derived(
		[
			diet ? `dieet ${DIETS.find((d) => d.id === diet)?.name.toLowerCase()}` : 'dieet automatisch',
			mealType === 'diner' ? (base || protein ? 'basis of eiwit zelf gekozen' : 'afwisseling automatisch') : '',
			source.trim() ? 'met link' : ''
		].filter(Boolean).join(', ')
	);
	/** Wat er in de regel staat: hoeveelheid, naam en het gekoppelde product als dat anders heet. */
	const shown = (r: Row) => {
		const p = parseIngredient(r.text);
		const name = r.text.trim() || r.product_id ? ingredientName(r.text.trim() ? p.name : '', productName(r.product_id)) : '';
		const prod = productName(r.product_id);
		return { qty: fmtIngredientQty(p.qty, p.unit), name: name || 'Nieuw ingrediënt', prod: prod && prod.toLowerCase() !== name.toLowerCase() ? prod : '' };
	};

	/** Enter of plakken: hele regels worden losse ingrediënten. */
	function onDraft() {
		if (draft) added = '';
		if (draft.includes('\n')) addDraft();
	}
	function addDraft() {
		const before = rows.length;
		rows = withLines(rows, draft);
		draft = '';
		const fresh = rows.slice(before);
		const loose = fresh.filter((r) => !r.product_id).length;
		if (fresh.length > 1) added = `${fresh.length} ingrediënten toegevoegd${loose ? `, ${loose} nog niet gekoppeld` : ''}`;
	}
	const focus = (el: HTMLElement) => el.focus();
	/** Het venster begint bovenaan, ook als de knop Wijzigen onderaan stond. */
	const toTop = (el: HTMLElement) => {
		const box = el.closest('dialog');
		box?.scrollTo(0, 0);
		return () => box?.scrollTo(0, 0);
	};

	let busy = $state(false);
	let error = $state('');

	function onRowInput(r: Row) {
		if (!r.touched) r.product_id = matchProduct(parseIngredient(r.text).name, pantry.products)?.id ?? null;
	}

	async function save(e: SubmitEvent) {
		e.preventDefault();
		error = '';
		if (!name.trim()) {
			nameEl?.focus();
			return (error = 'Geef het gerecht een naam.');
		}
		addDraft();
		busy = true;
		try {
			const filled = rows.filter((r) => r.text.trim() || r.product_id);
			const ings = filled
				.map((r) => {
					const p = parseIngredient(r.text);
					return { product_id: r.product_id, name: ingredientName(p.name, productName(r.product_id)).slice(0, 120), qty: p.qty, unit: p.unit, choice: r.choice && filled.filter((x) => x.choice === r.choice).length > 1 ? r.choice : null };
				});
			const rec = await kitchen.saveRecipe(
				{ id: start.id, name, servings: Number(servings) || 4, prep_minutes: prep ? Number(prep) : null, diet: diet || null, steps: steps.trim() || null, source_url: source.trim() || null, image_url: start.image_url ?? null, favorite: start.favorite ?? false, meal_type: mealType, base: base || null, protein: protein || null, yield_label: mealType === 'bakken' ? yields.trim() || null : null },
				ings
			);
			onSaved(rec);
		} catch (err) {
			error = friendlyError(err);
		} finally {
			busy = false;
		}
	}
</script>

{#snippet counter(label: string, value: number | null, set: (v: number | null) => void, by: number, min: number, max: number)}
	<div class="counter">
		<span id="rf-counter">{label}</span>
		<button type="button" onclick={() => set(step(value, -by, min, max))} aria-label={`${label} minder`}>−</button>
		<input type="number" inputmode="numeric" {min} {max} {value} oninput={(e) => set(e.currentTarget.value === '' ? null : Number(e.currentTarget.value))} onkeydown={(e) => { if (e.key === 'Enter') { e.preventDefault(); detail = ''; } }} aria-labelledby="rf-counter" placeholder="—" />
		<button type="button" onclick={() => set(step(value, by, min, max))} aria-label={`${label} meer`}>+</button>
	</div>
{/snippet}

<form class="stack" onsubmit={save} {@attach toTop}>
	<section class="card">
		<input class="title" bind:this={nameEl} bind:value={name} maxlength="100" placeholder="Naam van het gerecht" aria-label="Naam" />
		<div class="pills">
			<button type="button" class={{ on: detail === 'people' }} aria-expanded={detail === 'people'} onclick={() => flip('people')}>{servings || '?'} {portion[Number(servings) === 1 ? 0 : 1]}</button>
			<button type="button" class={{ on: detail === 'min', none: !prep }} aria-expanded={detail === 'min'} onclick={() => flip('min')}>{prep ? `${prep} min` : 'Minuten'}</button>
			<button type="button" class={{ on: detail === 'type' }} aria-expanded={detail === 'type'} aria-label={`Soort: ${MEAL_TYPES.find((t) => t.id === mealType)?.name}`} onclick={() => flip('type')}>{MEAL_TYPES.find((t) => t.id === mealType)?.name}</button>
		</div>
		{#if detail === 'people'}{@render counter(mealType === 'bakken' ? 'Porties' : 'Personen', servings, (v) => (servings = v as number), 1, 1, 50)}
		{:else if detail === 'min'}{@render counter('Minuten', prep, (v) => (prep = v), 5, 5, 600)}
		{:else if detail === 'type'}
			<div class="kinds">{#each MEAL_TYPES as t (t.id)}<button type="button" class={{ on: mealType === t.id }} aria-pressed={mealType === t.id} onclick={() => { mealType = t.id; detail = ''; }}>{t.name}</button>{/each}</div>
		{/if}
		{#if mealType === 'bakken'}
			<label class="yield"><span>Het recept levert</span><input bind:value={yields} maxlength="40" placeholder="1 taart, 12 koekjes" /></label>
		{/if}
	</section>

	<section class="card" aria-label="Ingrediënten">
		<h3>Ingrediënten</h3>
		{#if !rows.length}<p class="hint">Typ er één, of plak je hele lijst in één keer.</p>{/if}
		{#each view as { r, or }, i (r.key)}
			{const s = $derived(shown(r))}
			<div class={['ing', or && 'alt']}>
				<button type="button" class="line" onclick={() => (openKey = openKey === r.key ? null : r.key)} aria-expanded={openKey === r.key}>
					<span class="q">{or ? `of ${s.qty}` : s.qty}</span>
					<span class="n">{s.name}{#if s.prod}<span class="prod">{' · '}{s.prod}</span>{/if}</span>
					{#if !r.product_id && r.text.trim()}<span class="loose">niet gekoppeld</span>{/if}
				</button>
				{#if openKey === r.key}
					<div class="edit">
						<input class="input" bind:value={r.text} oninput={() => onRowInput(r)} onkeydown={(e) => { if (e.key === 'Enter') { e.preventDefault(); openKey = null; } }} placeholder="Hoeveelheid en ingrediënt" aria-label={`Ingrediënt ${i + 1}`} {@attach focus} />
						<div class="from"><span>Uit voorraad</span><Choice small label={`Product voor ingrediënt ${i + 1}`} bind:value={r.product_id} onchange={() => (r.touched = true)} options={productOptions} /></div>
						<div class="acts">
							<button type="button" onclick={() => addAlternative(r)} disabled={!r.text.trim() && !r.product_id}>+ Of iets anders</button>
							<button type="button" class="del" onclick={() => { rows = rows.filter((x) => x.key !== r.key); openKey = null; }} aria-label={`Ingrediënt ${i + 1} weghalen`}>Weghalen</button>
						</div>
					</div>
				{/if}
			</div>
		{/each}
		<div class="add">
			<textarea rows="1" bind:value={draft} oninput={onDraft} placeholder={rows.length ? 'Voeg toe of plak een lijst' : 'Bijvoorbeeld 2 uien'} aria-label="Ingrediënt toevoegen, of plak een hele lijst" enterkeyhint="enter"></textarea>
			<button type="button" onclick={addDraft} disabled={!draft.trim()} aria-label="Toevoegen"><svg aria-hidden="true" width="22" height="22" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M10 4v12M4 10h12" /></svg></button>
		</div>
		<p class={['hint', 'said', !added && 'sr-only']} role="status">{added}</p>
		{#if hasVariants}<p class="hint said">Bij het plannen kies je welke variant het wordt.</p>{/if}
	</section>

	<section class="card">
		<h3 id="rf-steps">Bereiding</h3>
		<textarea class="area" bind:value={steps} rows={Math.max(4, steps.split('\n').length + 1)} placeholder="Eén stap per regel" aria-labelledby="rf-steps"></textarea>
	</section>

	<section class="card opts">
		<button type="button" class="line" onclick={() => (more = !more)} aria-expanded={more}>
			<span class="n">Meer opties<span class="hint">{optText.charAt(0).toUpperCase() + optText.slice(1)}</span></span>
			<svg class={{ up: more }} aria-hidden="true" width="14" height="14" viewBox="0 0 14 14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 5l4 4 4-4" /></svg>
		</button>
		{#if more}
			<div class="stack in">
				<div class="field"><label for="rf-diet">Dieet</label><Choice id="rf-diet" label="Dieet" bind:value={diet} options={[{ id: '' as const, name: 'Automatisch' }, ...DIETS]} /></div>
				{#if mealType === 'diner'}
					<div class="two">
						<div class="field"><label for="rf-base">Basis</label><Choice id="rf-base" label="Basis" bind:value={base} options={[{ id: '' as const, name: autoBase ? `${autoBase} (auto)` : 'Automatisch' }, ...BASES]} /></div>
						<div class="field"><label for="rf-prot">Eiwit</label><Choice id="rf-prot" label="Eiwit" bind:value={protein} options={[{ id: '' as const, name: autoProtein ? `${autoProtein} (auto)` : 'Automatisch' }, ...PROTEINS]} /></div>
					</div>
					<p class="hint">Voor afwisseling: Pansist stelt liever niet twee dagen achter elkaar dezelfde basis of hetzelfde eiwit voor.</p>
				{/if}
				<div class="field"><label for="rf-src">Link naar het recept</label><input id="rf-src" class="input" type="url" inputmode="url" bind:value={source} placeholder="https://" /></div>
			</div>
		{/if}
	</section>

	<div class="dock">
		{#if error}<div class="error" role="alert">{error}</div>{/if}
		<button type="button" class="btn" onclick={onCancel}>Annuleren</button>
		<button class="btn primary" disabled={busy}>{busy ? 'Opslaan…' : 'Opslaan'}</button>
	</div>
</form>

<style>
	.card { padding: 14px 16px; }
	h3 { margin: 0 0 4px; font-size: 16px; }
	.hint { margin: 0; font-size: 13px; line-height: 1.45; color: var(--muted); }
	.said { padding: 2px 0 6px; }
	.title { width: 100%; height: 48px; margin-top: -8px; padding: 0; border: none; background: none; color: var(--ink); font-size: 20px; font-weight: 700; }
	.title:focus, .add textarea:focus, .area:focus { outline: none; }
	.title:focus { box-shadow: inset 0 -2px 0 var(--green); }
	.pills { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 8px; margin-top: 4px; }
	.pills button, .kinds button { min-height: 44px; padding: 0 6px; border: 1px solid var(--line); border-radius: 12px; background: var(--bg); color: var(--ink); font-size: 14px; font-weight: 600; cursor: pointer; }
	.pills .none { border-style: dashed; border-color: var(--muted); background: none; color: var(--muted); }
	.pills .on, .kinds .on { border: 1px solid var(--green); background: var(--green-soft); color: var(--green-ink); }
	.kinds { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 12px; }
	.kinds button { padding: 0 14px; border-radius: 22px; background: var(--card); }
	.counter { display: flex; align-items: center; gap: 8px; margin-top: 12px; font-size: 15px; }
	.counter span { flex: 1; }
	.counter button { width: 44px; height: 44px; flex-shrink: 0; padding: 0; border: 1px solid var(--line); border-radius: 50%; background: var(--card); color: var(--ink); font-size: 20px; cursor: pointer; }
	.counter input { width: 56px; height: 44px; padding: 0; border: none; background: none; color: var(--ink); font-size: 17px; font-weight: 700; text-align: center; appearance: textfield; }
	.counter input::-webkit-inner-spin-button { display: none; }
	.yield { display: flex; align-items: center; gap: 12px; margin-top: 10px; font-size: 15px; }
	.yield input { flex: 1; min-width: 0; height: 44px; padding: 0 12px; border: 1px solid var(--line); border-radius: 12px; background: var(--card); color: var(--ink); font-size: 16px; }

	.ing + .ing:not(.alt) { border-top: 1px solid var(--line); }
	.line { width: 100%; min-height: 46px; padding: 6px 0; display: flex; align-items: center; gap: 10px; border: none; background: none; color: var(--ink); font-size: 15px; text-align: left; cursor: pointer; }
	.q { width: 72px; flex-shrink: 0; color: var(--muted); }
	.n { flex: 1; min-width: 0; font-weight: 600; overflow-wrap: break-word; }
	.prod { font-weight: 400; color: var(--muted); }
	.loose { flex-shrink: 0; font-size: 13px; color: var(--muted); }
	.edit { display: flex; flex-direction: column; gap: 8px; padding: 2px 0 10px; }
	.from { display: grid; grid-template-columns: auto minmax(0, 1fr); align-items: center; gap: 12px; font-size: 14px; color: var(--muted); }
	.acts { display: flex; justify-content: space-between; }
	.acts button { min-height: 44px; padding: 0; border: none; background: none; color: var(--green); font-size: 14px; font-weight: 600; cursor: pointer; }
	.acts .del { color: var(--danger); }
	.acts button:disabled { opacity: 0.5; }
	.add { display: flex; align-items: center; gap: 8px; }
	.ing + .add { border-top: 1px solid var(--line); }
	.add textarea { flex: 1; min-width: 0; height: 48px; padding: 12px 0; border: none; resize: none; overflow: hidden; background: none; color: var(--ink); font: inherit; font-size: 16px; line-height: 24px; white-space: nowrap; }
	.add:focus-within { box-shadow: inset 0 -2px 0 var(--green); }
	.add button { width: 44px; height: 44px; margin-right: -10px; display: grid; place-items: center; padding: 0; border: none; background: none; color: var(--green); cursor: pointer; }
	.add button:disabled { color: var(--muted); }
	.area { width: 100%; padding: 4px 0; border: none; resize: none; background: none; color: var(--ink); font: inherit; font-size: 16px; line-height: 1.5; field-sizing: content; min-height: 104px; }
	.area:focus { box-shadow: inset 0 -2px 0 var(--green); }

	.opts { padding: 0 16px; }
	.opts .line { min-height: 58px; }
	.opts .hint { display: block; margin-top: 1px; font-weight: 400; }
	.opts svg { flex-shrink: 0; color: var(--muted); }
	.opts .up { transform: rotate(180deg); }
	.in { padding: 4px 0 16px; }
	.two { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); gap: 10px; }
	.dock { position: sticky; bottom: 0; z-index: 2; margin: 0 -16px calc(-20px - env(safe-area-inset-bottom)); padding: 10px 16px calc(env(safe-area-inset-bottom) + 14px); display: grid; grid-template-columns: 1fr 1.6fr; gap: 10px; background: var(--bg); border-top: 1px solid var(--line); }
	.dock .error { grid-column: 1 / -1; }
</style>
