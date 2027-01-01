<script lang="ts">
	import { bareName } from '#lib/variants.js';
	import ProductMarks from './ProductMarks.svelte';
	import { kitchen } from '#lib/kitchen.svelte.js';
	import { pantry } from '#lib/pantry.svelte.js';
	import { friendlyError } from '#lib/auth.svelte.js';
	import { flushSync } from 'svelte';
	import { parseIngredient, matchProduct, fmtIngredientQty, ingredientName, inProductUnit, isSpoon, shortUnit, splitIngredients } from '#lib/ingredients.js';
	import { UNITS, findProducts, readQty, showQty, stepQty, usualAmount } from '#lib/amounts.js';
	import { fmtQty, fmtStock } from '#lib/format.js';
	import { toTop } from '#lib/stick.js';
	import { DISH_GROUPS, groupName, groupsFromName, groupsOf, type DishGroup } from '#lib/dishGroups.js';
	import { DIETS, type Diet, type Product, type Recipe, MEAL_TYPES, type MealType } from '#lib/types.js';

	import StepOrder from './StepOrder.svelte';
	import { StepEdit, keepCaret } from '#lib/stepEdit.js';
	import Choice from './Choice.svelte';
	import Sheet from './Sheet.svelte';
	import AddProduct from './AddProduct.svelte';
	import { BASES, PROTEINS, baseOf, proteinOf, type Base, type Protein } from '#lib/variety.js';

	type Row = { key: number; qty: number | null; unit: string | null; name: string; product_id: string | null; choice: string | null };
	type Init = Partial<Recipe> & { name: string; lines?: string[] };

	let { initial, onSaved, onCancel }: { initial: Init; onSaved: (r: Recipe) => void; onCancel: () => void } = $props();

	let key = 0;
	// svelte-ignore state_referenced_locally
	const start = initial;
	/** Blijft hetzelfde zolang dit scherm open is: nog eens bewaren na een fout geeft dan geen tweede gerecht. */
	const newId = crypto.randomUUID();
	let name = $state(start.name ?? '');
	let servings = $state(start.servings ?? 4);
	let prep = $state<number | null>(start.prep_minutes ?? null);
	let diet = $state<Diet | ''>(start.diet ?? '');
	let steps = $state(start.steps ?? '');
	// Verschuift er een stap, dan schuiven de nummers in "↳ na 4" mee.
	const stepEdit = new StepEdit(start.steps ?? '');
	function typeSteps(el: HTMLTextAreaElement) {
		const typed = el.value;
		const at = el.selectionStart;
		steps = stepEdit.type(typed);
		if (steps === typed) return;
		el.value = steps;
		const to = keepCaret(typed, steps, at);
		el.setSelectionRange(to, to);
	}
	let source = $state(start.source_url ?? '');
	let mealType = $state<MealType>(start.meal_type ?? 'diner');
	let yields = $state(start.yield_label ?? '');
	/** Groepen: zelf gekozen, en anders wat de naam zegt. */
	let ownGroups = $state<DishGroup[] | null>(start.groups ?? null);
	const groups = $derived(groupsOf({ name, groups: ownGroups }));
	const grouping = $derived(mealType !== 'bakken' && mealType !== 'ontbijt' && mealType !== 'toetje');
	const flipGroup = (g: DishGroup) => {
		const next = DISH_GROUPS.map((x) => x.id).filter((x) => groups.includes(x) !== (x === g));
		ownGroups = next.join() === groupsFromName(name).join() ? null : next;
	};

	let base = $state<Base | ''>(start.base ?? '');
	let protein = $state<Protein | ''>(start.protein ?? '');

	function rowFromText(text: string): Row {
		const p = parseIngredient(text);
		return { key: key++, ...p, product_id: matchProduct(p.name, pantry.products)?.id ?? null, choice: null };
	}
	const productName = (id: string | null) => { const p = id ? pantry.product(id) : undefined; return p ? pantry.nameOf(p) : null; };

	/** Alternatieven van dezelfde keuze direct onder elkaar. */
	function grouped<T extends { choice?: string | null }>(list: T[]): T[] {
		return list.flatMap((i, n) => (!i.choice ? [i] : list.findIndex((x) => x.choice === i.choice) === n ? list.filter((x) => x.choice === i.choice) : []));
	}

	const initialRows: Row[] = start.id
		? grouped(kitchen.ingredientsOf(start.id)).map((i) => ({ key: key++, qty: i.qty, unit: i.unit, name: ingredientName(i.name, productName(i.product_id)), product_id: i.product_id, choice: i.choice ?? null }))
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

	const productOptions = $derived([{ id: null, name: 'Niet gekoppeld' }, ...[...pantry.products].sort((a, b) => a.name.localeCompare(b.name, 'nl')).map((p) => ({ id: p.id, name: p.name, hint: [p.brand, pantry.isBio(p) && 'biologisch'].filter(Boolean).join(', ') }))]);
	const names = $derived(rows.map((r) => r.name));
	const autoBase = $derived(BASES.find((b) => b.id === baseOf(name, names))?.name);
	const autoProtein = $derived(PROTEINS.find((b) => b.id === proteinOf(names, name))?.name);

	let nameEl: HTMLInputElement | undefined = $state();
	let added = $state('');
	let detail = $state<'' | 'people' | 'min' | 'type' | 'group'>('');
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
		// Bij alternatieven de naam van het product zelf, met wat ze uit elkaar houdt; gekoppelde producten delen hun groepsnaam.
		const set = r.choice ? rows.filter((x) => x.choice === r.choice) : [];
		const look = set.length > 1 && r.product_id ? kitchen.looksOf(set)[set.indexOf(r)] : null;
		const own = look && pantry.product(r.product_id!)?.name;
		const prod = look && own ? bareName(own, look.bio) : productName(r.product_id);
		return { look, qty: fmtIngredientQty(r.qty, r.unit), prod: prod && prod.toLowerCase() !== r.name.toLowerCase() ? prod : '' };
	};

	// ---------- ingrediënten toevoegen en wijzigen ----------

	/** Het zoekveld. Een hoeveelheid ervoor mag ook: "200 g tomaten". */
	let q = $state('');
	let searchEl = $state<HTMLInputElement>();
	const typed = $derived(parseIngredient(q));
	const looking = $derived(typed.qty !== null && typed.name === q.trim() ? '' : typed.name);
	/** Van een groep producten staat er één in de lijst: de app neemt straks vanzelf wat in huis is. */
	const found = $derived(
		findProducts(looking, pantry.products, (p) => pantry.stockOf(p.id) > 0, 20)
			.map((p) => ({ ...p, set: pantry.setOf(p) }))
			.filter((p, i, all) => all.findIndex((x) => x.set.some((s) => s.id === p.id)) === i)
			.slice(0, 5)
			.map((p) => ({ ...p, name: pantry.nameOf(p) }))
	);
	/** Het volgende ingrediënt wordt een keuze naast deze rij. */
	let altFor = $state<number | null>(null);
	const altRow = $derived(rows.find((x) => x.key === altFor));

	/** Hoeveelheid instellen: van een nieuw ingrediënt (key null) of van een rij in de lijst. */
	type Panel = { key: number | null; name: string; product_id: string | null; qty: string; unit: string; known: boolean };
	let panel = $state<Panel | null>(null);
	let allUnits = $state(false);
	const units = $derived(UNITS.filter((u, i) => i < 5 || allUnits || u.id === panel?.unit));
	const badQty = $derived(!!panel?.qty.trim() && readQty(panel.qty) === null);

	/** Eetlepels en theelepels: wat dat is in de eenheid van het gekoppelde product, zoals 60 ml. */
	function inSpoons(p: Panel): string {
		const prod = isSpoon(p.unit) ? pantry.product(p.product_id ?? '') : undefined;
		const n = prod ? inProductUnit(readQty(p.qty), p.unit, prod) : null;
		return prod && n ? fmtQty(prod.unit, n) : '';
	}

	/** Lijst plakken: null = dicht. */
	let paste = $state<string | null>(null);

	function insert(row: Row) {
		const i = rows.findIndex((x) => x.key === altFor);
		altFor = null;
		if (i < 0) return void rows.push(row);
		const choice = rows[i].choice ?? crypto.randomUUID().slice(0, 8);
		rows[i].choice = choice;
		// Achter de andere keuzes van hetzelfde ingrediënt.
		const last = rows.findLastIndex((x) => x.choice === choice);
		rows.splice(last + 1, 0, { ...row, choice });
	}
	/** Uit de lijst gekozen, of als los ingrediënt toegevoegd. Staat de hoeveelheid er al bij, dan is het meteen klaar. */
	function pick(name: string, product_id: string | null) {
		const { qty, unit } = typed;
		added = '';
		if (qty !== null) {
			insert({ key: key++, qty, unit, name, product_id, choice: null });
			return again();
		}
		const p = product_id ? pantry.product(product_id) : undefined;
		const earlier = product_id ? kitchen.ingredients.filter((i) => i.product_id === product_id && i.recipe_id !== start.id).map((i) => ({ qty: i.qty, unit: shortUnit(i.unit), servings: kitchen.recipe(i.recipe_id)?.servings ?? 0 })) : [];
		const a = usualAmount(earlier, Number(servings) || 4, p ?? null);
		allUnits = false;
		panel = { key: null, name, product_id, qty: showQty(a.qty), unit: a.unit, known: a.known };
		q = '';
	}
	const loose = () => pick(looking.charAt(0).toUpperCase() + looking.slice(1), null);
	/** Nog niet bij jullie producten: opzoeken in Open Food Facts. Het gekozen product komt meteen bij Voorraad te staan. */
	let shopOpen = $state(false);
	let shopFor = $state('');
	function lookUp(text: string) {
		shopFor = text.trim();
		shopOpen = true;
	}
	function chosen(p: Product) {
		shopOpen = false;
		// Vanuit een open ingrediënt: alleen koppelen. Anders gaat het verder zoals bij een product uit de lijst.
		if (panel) {
			panel.product_id = p.id;
			if (!panel.qty.trim()) panel.unit = p.unit;
		} else pick(p.name, p.id);
	}
	/** Klaar voor het volgende: het veld leeg en het toetsenbord blijft open. */
	function again() {
		q = '';
		flushSync();
		searchEl?.focus();
	}
	function onEnter(e: KeyboardEvent) {
		if (e.key !== 'Enter') return;
		e.preventDefault();
		if (!looking) return;
		const exact = found.find((p) => p.name.toLowerCase() === looking.toLowerCase());
		const hit = exact ?? matchProduct(looking, found) ?? found[0];
		if (hit) pick(hit.name, hit.id);
		else loose();
	}
	function openRow(r: Row) {
		commit();
		altFor = null;
		q = '';
		allUnits = false;
		panel = { key: r.key, name: r.name, product_id: r.product_id, qty: showQty(r.qty), unit: shortUnit(r.unit) ?? pantry.product(r.product_id ?? '')?.unit ?? 'st', known: false };
	}
	/** Neemt over wat er in het venstertje staat. */
	function commit() {
		if (!panel) return;
		const p = panel;
		const qty = readQty(p.qty);
		const name = p.name.trim() || productName(p.product_id) || '';
		panel = null;
		if (!name) return;
		const val = { qty, unit: qty === null ? null : p.unit, name, product_id: p.product_id };
		if (p.key === null) insert({ key: key++, ...val, choice: null });
		else rows = rows.map((r) => (r.key === p.key ? { ...r, ...val } : r));
	}
	function finish() {
		const fresh = panel?.key === null;
		commit();
		if (fresh) again();
	}
	function drop() {
		if (panel?.key != null) rows = rows.filter((r) => r.key !== panel!.key);
		const fresh = panel?.key === null;
		panel = null;
		if (fresh) altFor = null;
	}
	function alternative() {
		const k = panel?.key ?? null;
		commit();
		altFor = k;
		again();
	}

	/** Hele regels worden losse ingrediënten. */
	function addLines(text: string) {
		const before = rows.length;
		rows = withLines(rows, text);
		const fresh = rows.slice(before);
		const none = fresh.filter((r) => !r.product_id).length;
		added = fresh.length ? `${fresh.length === 1 ? '1 ingrediënt' : `${fresh.length} ingrediënten`} toegevoegd${none && kitchen.stockOn ? `, ${none} nog niet gekoppeld` : ''}` : '';
	}
	/** Een geplakte lijst werkt ook gewoon in het zoekveld. */
	function onPaste(e: ClipboardEvent) {
		const text = e.clipboardData?.getData('text') ?? '';
		if (!text.trim().includes('\n')) return;
		e.preventDefault();
		q = '';
		addLines(text);
	}
	/** Tijdens het zoeken staat het veld bovenin, zodat de suggesties boven het toetsenbord passen. */
	const searching = $derived(!!looking);
	const upTop = () => searchEl?.closest('.search')?.scrollIntoView({ block: 'start' });
	$effect(() => {
		if (searching) upTop();
	});
	// Even wachten tot het toetsenbord er is.
	const onFocus = () => setTimeout(() => document.activeElement === searchEl && upTop(), 250);
	$effect(() => {
		const v = window.visualViewport;
		const again = () => requestAnimationFrame(() => requestAnimationFrame(() => document.activeElement === searchEl && upTop()));
		v?.addEventListener('resize', again);
		return () => v?.removeEventListener('resize', again);
	});
	const focus = (el: HTMLElement) => el.focus();

	let busy = $state(false);
	let error = $state('');

	async function save(e: SubmitEvent) {
		e.preventDefault();
		error = '';
		if (!name.trim()) {
			nameEl?.focus();
			return (error = 'Geef het gerecht een naam.');
		}
		if (badQty) return (error = `De hoeveelheid van ${panel!.name} klopt nog niet.`);
		// Wat nog openstaat, hoort er ook bij.
		commit();
		if (paste?.trim()) addLines(paste);
		paste = null;
		if (looking) insert(rowFromText(q));
		q = '';
		busy = true;
		try {
			const ings = rows.map((r) => ({ product_id: r.product_id, name: ingredientName(r.name, productName(r.product_id)).slice(0, 120), qty: r.qty, unit: r.qty === null ? null : r.unit, choice: r.choice && rows.filter((x) => x.choice === r.choice).length > 1 ? r.choice : null }));
			const rec = await kitchen.saveRecipe(
				{ id: start.id, name, servings: Number(servings) || 4, prep_minutes: prep ? Number(prep) : null, diet: diet || null, steps: stepEdit.type(steps).trim() || null, source_url: source.trim() || null, image_url: start.image_url ?? null, favorite: start.favorite ?? false, meal_type: mealType, groups: grouping ? ownGroups : null, base: base || null, protein: protein || null, yield_label: mealType === 'bakken' ? yields.trim() || null : null },
				ings,
				newId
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
		<button class="pm" type="button" onclick={() => set(step(value, -by, min, max))} aria-label={`${label} minder`}>−</button>
		<input type="number" inputmode="numeric" {min} {max} {value} oninput={(e) => set(e.currentTarget.value === '' ? null : Number(e.currentTarget.value))} onkeydown={(e) => { if (e.key === 'Enter') { e.preventDefault(); detail = ''; } }} aria-labelledby="rf-counter" placeholder="—" />
		<button class="pm" type="button" onclick={() => set(step(value, by, min, max))} aria-label={`${label} meer`}>+</button>
	</div>
{/snippet}

{#snippet amount(p: Panel)}
	<div class="amount">
		{#if p.key === null}
			<div class="head"><strong>{p.name}</strong><span class="hint">{p.product_id ? (p.known ? 'zoals jullie vaker doen' : 'uit je producten') : kitchen.stockOn ? 'niet gekoppeld' : ''}</span></div>
		{:else}
			<input class="input" bind:value={p.name} maxlength="120" aria-label="Naam van het ingrediënt" />
		{/if}
		<div class="qty">
			<button class="pm" type="button" onclick={() => (p.qty = showQty(stepQty(readQty(p.qty), p.unit, -1)))} disabled={!readQty(p.qty)} aria-label="Hoeveelheid minder">−</button>
			<input class={{ bad: badQty }} inputmode="decimal" bind:value={p.qty} placeholder="–" maxlength="8" aria-label="Hoeveelheid" aria-invalid={badQty} onfocus={(e) => e.currentTarget.select()} onkeydown={(e) => { if (e.key === 'Enter') { e.preventDefault(); if (!badQty) finish(); } }} />
			<button class="pm" type="button" onclick={() => (p.qty = showQty(stepQty(readQty(p.qty), p.unit, 1)))} aria-label="Hoeveelheid meer">+</button>
		</div>
		{#if inSpoons(p)}<p class="hint conv" aria-live="polite">= {inSpoons(p)}</p>{/if}
		<div class="units" role="group" aria-label="Eenheid">
			{#each units as u (u.id)}<button type="button" class={{ on: p.unit === u.id }} aria-pressed={p.unit === u.id} onclick={() => (p.unit = u.id)}>{u.name}</button>{/each}
			{#if !allUnits}<button type="button" class="moreu" onclick={() => (allUnits = true)} aria-label="Andere eenheden">Meer</button>{/if}
		</div>
		{#if p.key !== null || !p.product_id}
			<div class="from"><span>{kitchen.stockOn ? 'Uit voorraad' : 'Product'}</span><Choice small label={kitchen.stockOn ? 'Product uit je voorraad' : 'Product koppelen'} bind:value={p.product_id} options={productOptions} /></div>
			{#if !p.product_id}<button type="button" class="link look" onclick={() => lookUp(p.name)}>Zoek in Open Food Facts</button>{/if}
		{/if}
		{#if !p.qty.trim() && kitchen.stockOn}<p class="hint">Zonder hoeveelheid telt het niet mee voor je boodschappen.</p>{:else if badQty}<p class="hint warn">Dit getal herken ik niet. Typ bijvoorbeeld 1,5 of 1/2.</p>{/if}
		<div class="do">
			<button type="button" class={['btn', p.key !== null && 'del']} onclick={drop}>{p.key === null ? 'Terug' : 'Verwijderen'}</button>
			<button type="button" class="btn primary" onclick={finish} disabled={badQty}>{p.key === null ? 'Toevoegen' : 'Klaar'}</button>
		</div>
		{#if p.key !== null}<button type="button" class="link" onclick={alternative}>+ Of iets anders</button>{/if}
	</div>
{/snippet}

<form class={['stack', searching && 'room']} onsubmit={save} {@attach toTop}>
	<section class="card">
		<input class="title" bind:this={nameEl} bind:value={name} maxlength="100" placeholder="Naam van het gerecht" aria-label="Naam" />
		<div class="pills">
			<button type="button" class={{ on: detail === 'people' }} aria-expanded={detail === 'people'} onclick={() => flip('people')}>{servings || '?'} {portion[Number(servings) === 1 ? 0 : 1]}</button>
			<button type="button" class={{ on: detail === 'min', none: !prep }} aria-expanded={detail === 'min'} onclick={() => flip('min')}>{prep ? `${prep} min` : 'Minuten'}</button>
			<button type="button" class={{ on: detail === 'type' }} aria-expanded={detail === 'type'} aria-label={`Soort: ${MEAL_TYPES.find((t) => t.id === mealType)?.name}`} onclick={() => flip('type')}>{MEAL_TYPES.find((t) => t.id === mealType)?.name}</button>
			{#if grouping}<button type="button" class={['wide', detail === 'group' && 'on', !groups.length && 'none']} aria-expanded={detail === 'group'} onclick={() => flip('group')}>{groups.map(groupName).join(', ') || 'Groep, zoals soep of ovengerecht'}</button>{/if}
		</div>
		{#if detail === 'people'}{@render counter(mealType === 'bakken' ? 'Porties' : 'Personen', servings, (v) => (servings = v as number), 1, 1, 50)}
		{:else if detail === 'min'}{@render counter('Minuten', prep, (v) => (prep = v), 5, 5, 600)}
		{:else if detail === 'type'}
			<div class="kinds" role="group" aria-label="Soort">{#each MEAL_TYPES as t (t.id)}<button type="button" class={{ on: mealType === t.id }} aria-pressed={mealType === t.id} onclick={() => { mealType = t.id; detail = ''; }}>{t.name}</button>{/each}</div>
		{:else if detail === 'group' && grouping}
			<div class="kinds" role="group" aria-label="Groep">{#each DISH_GROUPS as g (g.id)}<button type="button" class={{ on: groups.includes(g.id) }} aria-pressed={groups.includes(g.id)} onclick={() => flipGroup(g.id)}>{g.name}</button>{/each}</div>
		{/if}
		{#if mealType === 'bakken'}
			<label class="yield"><span>Het recept levert</span><input bind:value={yields} maxlength="40" placeholder="1 taart, 12 koekjes" /></label>
		{/if}
	</section>

	<section class="card" aria-label="Ingrediënten">
		<div class="top">
			<h3>Ingrediënten</h3>
			{#if paste === null}<button type="button" class="link" onclick={() => { commit(); altFor = null; q = ''; paste = ''; }}>Lijst plakken</button>{/if}
		</div>
		{#each view as { r, or } (r.key)}
			{const s = $derived(shown(r))}
			<div class={['ing', or && 'alt']}>
				{#if panel?.key === r.key}
					{@render amount(panel)}
				{:else}
					<button type="button" class="line" onclick={() => openRow(r)} aria-label={`${[or ? 'of' : '', s.qty, r.name].filter(Boolean).join(' ')} wijzigen`}>
						<span class="q">{or ? `of ${s.qty}` : s.qty}</span>
						<span class="n">{r.name}{#if s.prod}<span class="prod">{' · '}{s.prod}</span>{/if}{#if s.look}<ProductMarks look={s.look} />{/if}</span>
						{#if !r.product_id && kitchen.stockOn}<span class="loose">niet gekoppeld</span>{/if}
					</button>
				{/if}
			</div>
		{/each}

		{#if paste !== null}
			<div class="paste">
				<textarea class="input" rows="6" bind:value={paste} placeholder={'Plak of typ hier je lijst, één per regel:\n400 g tomaten\n1 ui\n2 el olie'} aria-label="Lijst met ingrediënten" {@attach focus}></textarea>
				<div class="do">
					<button type="button" class="btn" onclick={() => (paste = null)}>Terug</button>
					<button type="button" class="btn primary" onclick={() => { addLines(paste!); paste = null; }} disabled={!paste.trim()}>Toevoegen</button>
				</div>
			</div>
		{:else if panel?.key === null}
			{@render amount(panel)}
		{:else if !panel}
			<div class="search">
				{#if altRow}<div class="altfor"><span>Keuze naast <strong>{altRow.name}</strong></span><button type="button" class="link" onclick={() => (altFor = null)}>Annuleren</button></div>{/if}
				<div class="find">
					<svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="11" cy="11" r="7" /><path d="M16.5 16.5L21 21" /></svg>
					<input bind:this={searchEl} bind:value={q} oninput={() => (added = '')} onkeydown={onEnter} onpaste={onPaste} onfocus={onFocus} maxlength="120" autocomplete="off" enterkeyhint="done" placeholder="Ingrediënt toevoegen" aria-label="Ingrediënt toevoegen" />
				</div>
				{#if looking}
					<div class="found">
						{#each found as p (p.id)}
							{const have = $derived(pantry.totalOf(p, (id) => pantry.stockOf(id)))}
							<button type="button" onclick={() => pick(p.name, p.id)}><span class="nm">{p.name}{#if p.set.length > 1}<span class="prod">{' · '}{p.set.length} soorten</span>{:else if p.brand}<span class="prod">{' · '}{p.brand}</span>{/if}</span>{#if kitchen.stockOn}<span class="hint">{have > 0 ? fmtStock(p, have) : 'niet in huis'}</span>{/if}</button>
						{/each}
						<button type="button" class="new" onclick={() => lookUp(looking)}>Zoek "{looking}" in Open Food Facts</button>
						<button type="button" class="new" onclick={loose}>"{looking}" zo toevoegen</button>
					</div>
				{:else if !rows.length}
					<p class="hint tip">Typ een paar letters en kies. "200 g tomaten" in één keer mag ook.</p>
				{/if}
			</div>
		{/if}
		<p class={['hint', 'said', !added && 'sr-only']} role="status">{added}</p>
	</section>

	<section class="card">
		<h3 id="rf-steps">Bereiding</h3>
		<!-- Midden in een woord dat het toetsenbord nog aanvult, laten we de tekst met rust. -->
		<textarea class="area" value={steps} oninput={(e) => { if ('isComposing' in e && e.isComposing) steps = e.currentTarget.value; else typeSteps(e.currentTarget); }} oncompositionend={(e) => typeSteps(e.currentTarget)} rows={Math.max(4, steps.split('\n').length + 1)} placeholder="Eén stap per regel" aria-labelledby="rf-steps"></textarea>
		<StepOrder text={steps} ingredients={rows.map((r) => r.name)} onWait={(at, needs) => { stepEdit.type(steps); steps = stepEdit.wait(at, needs); }} onMove={(at, by) => { stepEdit.type(steps); steps = stepEdit.move(at, by); }} />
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
					<p class="hint">Voor afwisseling in de voorstellen.</p>
				{/if}
				<div class="field"><label for="rf-src">Link naar het recept</label><input id="rf-src" class="input" type="url" inputmode="url" bind:value={source} placeholder="https://" /></div>
			</div>
		{/if}
	</section>

	<div class="savebar">
		{#if error}<div class="error" role="alert">{error}</div>{/if}
		<button type="button" class="btn" onclick={onCancel}>Annuleren</button>
		<button class="btn primary" disabled={busy}>{busy ? 'Opslaan…' : 'Opslaan'}</button>
	</div>
</form>

<!-- Buiten het formulier: het productvenster heeft een eigen formulier. -->
<Sheet bind:open={shopOpen} title="Product zoeken"><AddProduct query={shopFor} onOpen={chosen} onDone={chosen} /></Sheet>

<style>
	/* Extra ruimte om het zoekveld naar boven te kunnen schuiven. */
	.room .savebar { margin-top: 45vh; }
	.card { padding: 14px 16px; }
	h3 { margin: 0 0 4px; font-size: 16px; }
	.hint { margin: 0; font-size: 13px; line-height: 1.45; color: var(--muted); }
	.said { padding: 2px 0 6px; }
	.title { width: 100%; height: 48px; margin-top: -8px; padding: 0; border: none; background: none; color: var(--ink); font-size: 20px; font-weight: 700; }
	.title:focus, .area:focus { outline: none; }
	.title:focus { box-shadow: inset 0 -2px 0 var(--green); }
	.pills { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 8px; margin-top: 4px; }
	.pills button, .kinds button { min-height: 44px; padding: 0 6px; border: 1px solid var(--line); border-radius: 12px; background: var(--bg); color: var(--ink); font-size: 14px; font-weight: 600; cursor: pointer; }
	.pills .wide { grid-column: 1 / -1; }
	.pills .none { border-style: dashed; border-color: var(--muted); background: none; color: var(--muted); }
	.pills .on, .kinds .on { border: 1px solid var(--green); background: var(--green-soft); color: var(--green-ink); }
	.kinds { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 12px; }
	.kinds button { padding: 0 14px; border-radius: 22px; background: var(--card); }
	.counter { display: flex; align-items: center; gap: 8px; margin-top: 12px; font-size: 15px; }
	.counter span { flex: 1; }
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
	.top { display: flex; justify-content: space-between; align-items: center; gap: 10px; min-height: 40px; margin-top: -6px; }
	.top h3 { margin: 0; }
	.link { min-height: 44px; padding: 0; border: none; background: none; color: var(--green); font: inherit; font-size: 14px; font-weight: 600; cursor: pointer; }
	.amount { margin: 8px 0; padding: 14px; display: flex; flex-direction: column; gap: 12px; border: 2px solid var(--green); border-radius: 14px; }
	.head { display: flex; justify-content: space-between; align-items: baseline; gap: 10px; }
	.head strong { font-size: 17px; overflow-wrap: anywhere; }
	.conv { text-align: center; }
	.head .hint { flex-shrink: 0; max-width: 50%; text-align: right; }
	.qty { display: flex; justify-content: center; align-items: center; gap: 14px; }
	.qty .pm { width: 48px; height: 48px; font-size: 22px; }
	.qty input { width: 116px; height: 52px; padding: 0 6px; border: 1px solid var(--line); border-radius: 14px; background: var(--bg); color: var(--ink); font: inherit; font-size: 24px; font-weight: 700; text-align: center; }
	.qty .bad { border-color: var(--danger); }
	.units { display: flex; flex-wrap: wrap; gap: 6px; }
	.units button { flex: 1 0 auto; min-width: 38px; min-height: 44px; padding: 0 4px; border: 1px solid var(--line); border-radius: 12px; background: var(--card); color: var(--ink); font-size: 14px; font-weight: 600; cursor: pointer; }
	.units .on { border-color: var(--green); background: var(--green-soft); color: var(--green-ink); }
	.units .moreu { border-style: dashed; color: var(--muted); }
	.from { display: grid; grid-template-columns: auto minmax(0, 1fr); align-items: center; gap: 12px; font-size: 14px; color: var(--muted); }
	.do { display: grid; grid-template-columns: 1fr 1.6fr; gap: 10px; }
	.do .btn { padding: 0 8px; }
	.del { color: var(--danger); }
	.amount > .link { align-self: flex-start; margin: -6px 0 -8px; }
	.amount > .look { margin: -10px 0; }
	.warn { color: var(--danger); }
	.paste { display: flex; flex-direction: column; gap: 10px; padding: 8px 0 4px; }
	.paste textarea { height: auto; padding: 12px 14px; font-size: 16px; line-height: 1.5; resize: none; }
	.search { padding-top: 8px; scroll-margin-top: 8px; }
	.altfor { display: flex; justify-content: space-between; align-items: center; gap: 10px; font-size: 14px; }
	.find { height: 52px; padding: 0 14px; display: flex; align-items: center; gap: 10px; border: 1px solid var(--muted); border-radius: 14px; background: var(--card); color: var(--muted); }
	.find:focus-within { padding: 0 13px; border: 2px solid var(--green); }
	.find input { flex: 1; min-width: 0; height: 44px; padding: 0; border: none; outline: none; background: none; color: var(--ink); font: inherit; font-size: 16px; }
	.found { margin-top: 8px; border: 1px solid var(--line); border-radius: 14px; overflow: hidden; }
	.found button { width: 100%; min-height: 50px; padding: 6px 14px; display: flex; justify-content: space-between; align-items: center; gap: 10px; border: none; background: var(--card); color: var(--ink); font: inherit; font-size: 15px; text-align: left; cursor: pointer; }
	.found button + button { border-top: 1px solid var(--line); }
	.found .nm { min-width: 0; font-weight: 600; overflow-wrap: anywhere; }
	.found .hint { flex-shrink: 0; }
	.found .new { background: var(--bg); color: var(--green-ink); font-weight: 600; }
	.tip { padding-top: 8px; }
	.area { width: 100%; padding: 4px 0; border: none; resize: none; background: none; color: var(--ink); font: inherit; font-size: 16px; line-height: 1.5; field-sizing: content; min-height: 104px; }
	.area:focus { box-shadow: inset 0 -2px 0 var(--green); }

	.opts { padding: 0 16px; }
	.opts .line { min-height: 58px; }
	.opts .hint { display: block; margin-top: 1px; font-weight: 400; }
	.opts svg { flex-shrink: 0; color: var(--muted); }
	.opts .up { transform: rotate(180deg); }
	.in { padding: 4px 0 16px; }
	.two { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); gap: 10px; }
</style>
