<script lang="ts">
	import { kitchen } from '#lib/kitchen.svelte.js';
	import { pantry } from '#lib/pantry.svelte.js';
	import { friendlyError } from '#lib/auth.svelte.js';
	import { parseIngredient, matchProduct, fmtIngredientQty, ingredientName } from '#lib/ingredients.js';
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
	let favorite = $state(start.favorite ?? false);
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
		: (start.lines ?? []).map((l) => rowFromText(l));
	if (initialRows.length === 0) initialRows.push({ key: key++, text: '', product_id: null, touched: false, choice: null });
	let rows = $state<Row[]>(initialRows);

	// Per rij: is het een alternatief ("of"), en is het de laatste van zijn groep?
	const view = $derived(rows.map((r, i) => ({ r, or: !!r.choice && rows[i - 1]?.choice === r.choice, last: !r.choice || rows[i + 1]?.choice !== r.choice })));
	const hasVariants = $derived(view.some((v) => v.or));

	function addAlternative(r: Row) {
		const i = rows.findIndex((x) => x.key === r.key);
		if (!r.choice) rows[i].choice = crypto.randomUUID().slice(0, 8);
		rows.splice(i + 1, 0, { key: key++, text: '', product_id: null, touched: false, choice: rows[i].choice });
	}

	const productOptions = $derived([{ id: null, name: 'Niet gekoppeld' }, ...[...pantry.products].sort((a, b) => a.name.localeCompare(b.name, 'nl')).map((p) => ({ id: p.id, name: p.name, hint: [p.brand, pantry.isBio(p) && 'biologisch'].filter(Boolean).join(', ') }))]);
	const names = $derived(rows.map((r) => parseIngredient(r.text).name));
	const autoBase = $derived(BASES.find((b) => b.id === baseOf(name, names))?.name);
	const autoProtein = $derived(PROTEINS.find((b) => b.id === proteinOf(names, name))?.name);

	let busy = $state(false);
	let error = $state('');

	function onRowInput(r: Row) {
		if (!r.touched) r.product_id = matchProduct(parseIngredient(r.text).name, pantry.products)?.id ?? null;
	}

	async function save(e: SubmitEvent) {
		e.preventDefault();
		error = '';
		if (!name.trim()) return (error = 'Geef het gerecht een naam.');
		busy = true;
		try {
			const filled = rows.filter((r) => r.text.trim() || r.product_id);
			const ings = filled
				.map((r) => {
					const p = parseIngredient(r.text);
					return { product_id: r.product_id, name: ingredientName(p.name, productName(r.product_id)).slice(0, 120), qty: p.qty, unit: p.unit, choice: r.choice && filled.filter((x) => x.choice === r.choice).length > 1 ? r.choice : null };
				});
			const rec = await kitchen.saveRecipe(
				{ id: start.id, name, servings: Number(servings) || 4, prep_minutes: prep ? Number(prep) : null, diet: diet || null, steps: steps.trim() || null, source_url: source.trim() || null, image_url: start.image_url ?? null, favorite, meal_type: mealType, base: base || null, protein: protein || null, yield_label: mealType === 'bakken' ? yields.trim() || null : null },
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

<form class="stack" onsubmit={save}>
	<div class="field">
		<label for="rf-name">Naam</label>
		<input id="rf-name" class="input" bind:value={name} maxlength="100" placeholder="Bijvoorbeeld: spaghetti bolognese" />
	</div>
	<div class="three">
		<div class="field">
			<label for="rf-serv">{mealType === 'bakken' ? 'Porties' : 'Personen'}</label>
			<input id="rf-serv" class="input" type="number" inputmode="numeric" min="1" max="50" bind:value={servings} />
		</div>
		<div class="field">
			<label for="rf-prep">Minuten</label>
			<input id="rf-prep" class="input" type="number" inputmode="numeric" min="1" bind:value={prep} placeholder="—" />
		</div>
		<div class="field">
			<label for="rf-type">Soort</label>
			<Choice id="rf-type" label="Soort" bind:value={mealType} options={MEAL_TYPES} />
		</div>
		<div class="field">
			<label for="rf-diet">Dieet</label>
			<Choice id="rf-diet" label="Dieet" bind:value={diet} options={[{ id: '' as const, name: 'Automatisch' }, ...DIETS]} />
		</div>
	</div>

	{#if mealType === 'bakken'}
		<div class="field">
			<label for="rf-yield">Het recept levert</label>
			<input id="rf-yield" class="input" bind:value={yields} maxlength="40" placeholder="Bijvoorbeeld: 1 taart, 12 koekjes" />
		</div>
	{/if}

	<fieldset class="ings">
		<legend>Ingrediënten</legend>
		<p class="hint">Typ zoals in een recept, bijvoorbeeld "500 g rundergehakt" of "2 uien". Koppel aan een product uit je voorraad, dan rekent Pansist uit wat je nog moet kopen.</p>
		{#each view as { r, or, last }, i (r.key)}
			<div class={['ing', or && 'alt', !last && 'open']}>
				{#if or}<span class="or">of</span>{/if}
				<input class="input" bind:value={r.text} oninput={() => onRowInput(r)} placeholder="Hoeveelheid en ingrediënt" aria-label={`Ingrediënt ${i + 1}`} />
				<div class="prod"><Choice small label={`Product voor ingrediënt ${i + 1}`} bind:value={r.product_id} onchange={() => (r.touched = true)} options={productOptions} /></div>
				<button type="button" class="del" onclick={() => (rows = rows.filter((x) => x.key !== r.key))} aria-label={`Ingrediënt ${i + 1} weghalen`}>×</button>
				{#if last && r.text.trim()}<button type="button" class="more" onclick={() => addAlternative(r)}>+ of iets anders</button>{/if}
			</div>
		{/each}
		<button type="button" class="btn" onclick={() => rows.push({ key: key++, text: '', product_id: null, touched: false, choice: null })}>+ Ingrediënt</button>
		{#if hasVariants}<p class="hint">Bij het plannen kies je welke variant het wordt. Of een gerecht vlees, vis of vegetarisch is, volgt dan uit die keuze.</p>{/if}
	</fieldset>

	{#if mealType === 'diner'}
	<div class="three">
		<div class="field">
			<label for="rf-base">Basis</label>
			<Choice id="rf-base" label="Basis" bind:value={base} options={[{ id: '' as const, name: autoBase ? `${autoBase} (auto)` : 'Automatisch' }, ...BASES]} />
		</div>
		<div class="field">
			<label for="rf-prot">Eiwit</label>
			<Choice id="rf-prot" label="Eiwit" bind:value={protein} options={[{ id: '' as const, name: autoProtein ? `${autoProtein} (auto)` : 'Automatisch' }, ...PROTEINS]} />
		</div>
	</div>
	<p class="hint">Voor afwisseling: Pansist stelt liever niet twee dagen achter elkaar dezelfde basis of hetzelfde eiwit voor.</p>
	{/if}

	<div class="field">
		<label for="rf-steps">Bereiding</label>
		<textarea id="rf-steps" class="input area" bind:value={steps} rows="6" placeholder="Eén stap per regel"></textarea>
	</div>
	<div class="field">
		<label for="rf-src">Link naar het recept</label>
		<input id="rf-src" class="input" type="url" inputmode="url" bind:value={source} placeholder="https://" />
	</div>
	<label class="check"><input type="checkbox" bind:checked={favorite} /> Favoriet</label>

	{#if error}<div class="error" role="alert">{error}</div>{/if}
	<div class="two">
		<button type="button" class="btn" onclick={onCancel}>Annuleren</button>
		<button class="btn primary" disabled={busy}>{busy ? 'Opslaan…' : 'Opslaan'}</button>
	</div>
</form>

<style>
	.two { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; }
	.three { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); gap: 10px; }
	.ings { border: none; padding: 0; margin: 0; display: flex; flex-direction: column; gap: 8px; }
	legend { font-size: 14px; font-weight: 600; padding: 0; margin-bottom: 4px; }
	.hint { font-size: 13px; color: var(--muted); margin: 0; }
	.ing { display: grid; grid-template-columns: 1fr 34px; grid-template-areas: 'or or' 'txt del' 'prod prod' 'more more'; gap: 6px; padding-bottom: 8px; border-bottom: 1px solid var(--line); }
	.ing.open { border-bottom: none; padding-bottom: 0; }
	.ing.alt { margin-left: 18px; }
	.or { grid-area: or; font-size: 13px; font-weight: 700; color: var(--green-ink); }
	.more { grid-area: more; justify-self: start; border: none; background: none; color: var(--green-ink); font-size: 14px; font-weight: 600; min-height: 36px; padding: 0 2px; cursor: pointer; }
	.ing input { grid-area: txt; }
	.ing .prod { grid-area: prod; min-width: 0; }
	.del { grid-area: del; border: none; background: none; color: var(--muted); font-size: 22px; cursor: pointer; }
	.area { min-height: 120px; padding: 12px 14px; resize: vertical; line-height: 1.5; }
	.check { display: flex; align-items: center; gap: 10px; font-weight: 600; min-height: 44px; }
	.check input { width: 22px; height: 22px; accent-color: var(--green); }
</style>
