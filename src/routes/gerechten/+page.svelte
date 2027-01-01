<script lang="ts">
	import Loading from '#lib/components/Loading.svelte';
	import AddButton from '#lib/components/AddButton.svelte';
	import Dock from '#lib/components/Dock.svelte';
	import SearchDock from '#lib/components/SearchDock.svelte';
	import { controls } from '#lib/controls.svelte.js';
	import Nutri from '#lib/components/Nutri.svelte';
	import { goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { places } from '#lib/places.js';
	import { auth, friendlyError } from '#lib/auth.svelte.js';
	import { toast } from '#lib/toast.svelte.js';
	import { pantry } from '#lib/pantry.svelte.js';
	import { kitchen } from '#lib/kitchen.svelte.js';
	import { isConfigured } from '#lib/supabase.js';
	import { DISH_GROUPS, groupsOf, type DishGroup } from '#lib/dishGroups.js';
	import { MEAL_TYPES, type Diet, type MealType, type Recipe } from '#lib/types.js';
	import Empty from '#lib/components/Empty.svelte';
	import { daysUntil, fmtDate, fmtEuro, todayISO } from '#lib/format.js';
	import Sheet from '#lib/components/Sheet.svelte';
	import Confirm from '#lib/components/Confirm.svelte';
	import AiAsk from '#lib/components/AiAsk.svelte';
	import { ai } from '#lib/ai.svelte.js';
	import Ago from '#lib/components/Ago.svelte';
	import GapMark from '#lib/components/GapMark.svelte';
	import Heart from '#lib/components/Heart.svelte';
	import DietMark from '#lib/components/DietMark.svelte';
	import RecipeForm from '#lib/components/RecipeForm.svelte';
	import { stick } from '#lib/stick.js';
	import RecipeDetail from '#lib/components/RecipeDetail.svelte';

	$effect(() => {
		if (auth.member) {
			pantry.load();
			kitchen.load();
		}
	});

	let q = $state('');
	let diet = $state<Diet | 'alle'>(places.diet as Diet | 'alle');
	let type = $state<MealType | 'alle'>(places.type as MealType | 'alle');
	let group = $state<DishGroup | null>(places.group as DishGroup | null);
	$effect(() => { Object.assign(places, { diet, type, group }); });
	const nOf = (t: MealType) => kitchen.recipes.filter((r) => (r.meal_type ?? 'diner') === t).length;
	const inType = $derived(kitchen.recipes.filter((r) => type === 'alle' || (r.meal_type ?? 'diner') === type));
	/** Alleen groepen waar ook iets in zit. */
	const groups = $derived(DISH_GROUPS.map((g) => ({ ...g, n: inType.filter((r) => groupsOf(r).includes(g.id)).length })).filter((g) => g.n));
	const inGroup = $derived(groups.some((g) => g.id === group) ? group : null);
	/** Alleen soorten waar je gerechten van hebt. */
	const types = $derived(MEAL_TYPES.filter((t) => nOf(t.id) || type === t.id));
	const typeName = $derived(MEAL_TYPES.find((t) => t.id === type)?.name.toLowerCase() ?? '');
	let filterOpen = $state(false);
	let listTop: HTMLElement | undefined = $state();
	/** Wat er nu gefilterd is, voor op de knop. */
	const filterNames = $derived([type === 'alle' ? '' : (MEAL_TYPES.find((t) => t.id === type)?.name ?? ''), groups.find((g) => g.id === inGroup)?.name ?? '', { alle: '', vegan: 'Plantaardig', vega: 'Vegetarisch', vis: 'Vis', vlees: 'Vlees' }[diet]].filter(Boolean));
	/** Nieuw gerecht; staat er een soort aan, dan is die alvast ingevuld. */
	const blank = () => ({ name: '', ...(type === 'alle' ? {} : { meal_type: type }) });
	let wiping = $state<Recipe | null>(null);
	let wipeOpen = $state(false);
	async function quickly(fn: () => Promise<unknown>) {
		try {
			await fn();
		} catch (e) {
			toast.show(friendlyError(e), 'warn');
		}
	}
	let addOpen = $state(false);
	let addMode = $state<'kies' | 'link' | 'form' | 'ai'>('kies');
	let draft = $state<Partial<Recipe> & { name: string; lines?: string[] }>({ name: '' });
	let url = $state('');
	let importing = $state(false);
	let importError = $state('');
	let detailOpen = $state(false);
	let detailId = $state('');

	const norm = (s: string) => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
	const list = $derived(
		kitchen.recipes
			.filter((r) => (!q.trim() || norm(r.name).includes(norm(q.trim()))) && (diet === 'alle' || kitchen.dietsOf(r).includes(diet as Diet)) && (type === 'alle' || (r.meal_type ?? 'diner') === type) && (!inGroup || groupsOf(r).includes(inGroup)))
			.sort((a, b) => Number(b.favorite) - Number(a.favorite) || (b.rating ?? 0) - (a.rating ?? 0) || a.name.localeCompare(b.name, 'nl'))
			.map((r) => ({ r, ds: kitchen.dietsOf(r), av: kitchen.availability(r.id), gaps: kitchen.gapsOf(r.id), cost: kitchen.costPerPortion(r.id), ns: kitchen.nutriOf(r.id), last: kitchen.lastCooked(r.id) }))
	);

	const aiEnd = 'Laat me het recept eerst zien en sla het pas op in Pansist als ik akkoord ben. Houd rekening met onze allergieën.';
	const aiPrompts = $derived([
		...(kitchen.stockOn ? [{ label: 'Iets met wat in huis is', q: `Bedenk een nieuw gerecht met zoveel mogelijk wat we in huis hebben. ${aiEnd}` }] : []),
		{ label: 'Snel klaar, binnen 30 minuten', q: `Bedenk een nieuw gerecht dat binnen 30 minuten klaar is en dat we nog niet hebben. ${aiEnd}` },
		{ label: 'Iets vegetarisch', q: `Bedenk een nieuw vegetarisch gerecht dat we nog niet hebben. ${aiEnd}` }
	]);

	function openAdd() {
		addMode = 'kies';
		url = '';
		importError = '';
		addOpen = true;
	}

	async function doImport(e: SubmitEvent) {
		e.preventDefault();
		importError = '';
		importing = true;
		try {
			const d = await kitchen.importFromUrl(url.trim());
			draft = { name: d.name, servings: d.servings ?? 4, prep_minutes: d.prep_minutes, steps: d.steps.join('\n'), source_url: d.source_url, image_url: d.image, lines: d.ingredients, ...(type === 'alle' ? {} : { meal_type: type }) };
			addMode = 'form';
		} catch (err) {
			importError = (err as Error).message;
		} finally {
			importing = false;
		}
	}

	function open(id: string) {
		detailId = id;
		addOpen = false;
		detailOpen = true;
	}
</script>

<!-- Niets gekozen = alles. Nog een keer tikken zet een keuze weer uit. -->
{#snippet filters()}
	{#if types.length > 1}<div class="chips" role="group" aria-label="Voor welke maaltijd">
		{#each types as t (t.id)}<button class={{ on: type === t.id }} aria-pressed={type === t.id} onclick={() => (type = type === t.id ? 'alle' : t.id)}>{t.name} ({nOf(t.id)}){#if type === t.id}<span class="x" aria-hidden="true">×</span>{/if}</button>{/each}
	</div>{/if}
	{#if groups.length}
		<div class="chips" role="group" aria-label="Groep">
			{#each groups as g (g.id)}<button class={{ on: inGroup === g.id }} aria-pressed={inGroup === g.id} onclick={() => (group = inGroup === g.id ? null : g.id)}>{g.name} ({g.n}){#if inGroup === g.id}<span class="x" aria-hidden="true">×</span>{/if}</button>{/each}
		</div>
	{/if}
	<div class="chips" role="group" aria-label="Dieet">
		{#each ['vegan', 'vega', 'vis', 'vlees'] as const as d (d)}
			<button class={{ on: diet === d }} aria-pressed={diet === d} onclick={() => (diet = diet === d ? 'alle' : d)}><DietMark diet={d} plain />{#if diet === d}<span class="x" aria-hidden="true">×</span>{/if}</button>
		{/each}
	</div>
{/snippet}

<svelte:head><title>Gerechten · Pansist</title></svelte:head>

<main class="page stack">
	<div class="head">
		<div>
			<h1>Gerechten</h1>
			<div class="sub">{kitchen.recipes.length} {kitchen.recipes.length === 1 ? 'gerecht' : 'gerechten'}</div>
		</div>
	</div>

	{#if !isConfigured || !auth.member}
		<Empty title="Nog geen gerechten" text="Log in om je gerechten bij te houden." />
	{:else if !kitchen.loaded}
		<Loading />
	{:else if kitchen.recipes.length === 0}
		<div class="card stack">
			<h2>Je eerste gerecht</h2>
			<p class="sub" style="margin: 0">Plak een link van een receptsite, of vul een gerecht zelf in.{kitchen.stockOn ? ' Koppel de ingrediënten aan je voorraad, dan ziet de weekplanning wat je nog moet kopen.' : kitchen.listOn ? ' Zet het in je weekmenu, dan komen de ingrediënten vanzelf op je lijst.' : ''}</p>
			<button class="btn primary" onclick={openAdd}>Gerecht toevoegen</button>
		</div>
	{:else}
		{#if controls.low}<div bind:this={listTop}></div>{:else}<div class="stick" {@attach stick}><input class="input" type="search" placeholder="Zoek een gerecht" bind:value={q} aria-label="Zoek een gerecht" /></div>
		{@render filters()}{/if}
		<ul class="card list">
			{#each list as { r, ds, av, gaps, cost, ns, last } (r.id)}
				<li class="dish">
					<button class="main" onclick={() => open(r.id)}>
						<span class="name">{r.name}</span>
						<span class="meta">
							{#if ns}<Nutri grade={ns.grade} approx={ns.approx} />{/if}
							{#if (r.meal_type ?? 'diner') !== 'diner'}<span>{MEAL_TYPES.find((t) => t.id === r.meal_type)?.name}</span>{/if}
							{#each ds as d (d)}<DietMark diet={d} icon />{/each}
							{#if cost && cost.save >= 0.05}<span class="deal">aanbieding</span>{/if}
							{#if r.prep_minutes}<span>{r.prep_minutes} min</span>{/if}
							{#if av.total && kitchen.stockOn}<span>{av.have}/{av.total} in huis</span>{/if}
							{#if cost}<span>{cost.complete ? '' : '± '}{r.meal_type === 'bakken' ? `${fmtEuro(cost.cost * r.servings)} per ${kitchen.unitOf(r)}` : `${fmtEuro(cost.cost)} p.p.`}</span>{/if}
							{#if gaps.price}<GapMark kind="price" n={gaps.price} label={`${gaps.price} ${gaps.price === 1 ? 'ingrediënt' : 'ingrediënten'} zonder prijs`} />{/if}
							{#if gaps.empty}<GapMark kind="link" label="nog geen ingrediënten" />{:else if gaps.link}<GapMark kind="link" n={gaps.link} label={`${gaps.link} ${gaps.link === 1 ? 'ingrediënt' : 'ingrediënten'} nog niet goed gekoppeld`} />{/if}
							{#if kitchen.isWholegrain(r.id)}<span>volkoren</span>{:else if kitchen.canWholegrain(r.id)}<span>kan volkoren</span>{/if}
							{#if r.rating}<span class="rated"><span aria-hidden="true">★ {r.rating.toLocaleString('nl-NL')}</span><span class="sr-only">{r.rating.toLocaleString('nl-NL')} van 5 sterren</span></span>{/if}
							{#if last}<Ago days={-daysUntil(last)} title={last === todayISO() ? 'vandaag gegeten' : `laatst gegeten op ${fmtDate(last)}`} />{:else}<span>nog nooit</span>{/if}
						</span>
					</button>
					<button class={['fav', r.favorite && 'on']} aria-label={`${r.name} ${r.favorite ? 'geen favoriet meer' : 'favoriet maken'}`} aria-pressed={r.favorite} onclick={() => quickly(() => kitchen.toggleFavorite(r))}><Heart on={r.favorite} size={22} /></button>
				</li>
			{:else}
				<li class="sub" style="padding: 14px 0">{type !== 'alle' && !nOf(type) ? `Nog geen recepten voor ${typeName}.` : 'Niets gevonden.'}</li>
			{/each}
		</ul>
		{#if type !== 'alle'}<button class="btn" onclick={() => { draft = blank(); addMode = 'form'; addOpen = true; }}>+ Nieuw recept voor {typeName}</button>{/if}
	{/if}
	{#if auth.member && kitchen.loaded && kitchen.archived.length}
		<details class="gone">
			<summary>Verwijderde gerechten ({kitchen.archived.length})</summary>
			<p class="sub" style="margin: 0">Tellen nog mee in je eetgeschiedenis.</p>
			<ul class="card list">
				{#each kitchen.archived as r (r.id)}<li class="back"><span class="name">{r.name}</span><button class="btn link" onclick={() => quickly(() => kitchen.restoreRecipe(r.id))} aria-label={`${r.name} terugzetten`}>Terugzetten</button><button class="btn link wipe" onclick={() => { wiping = r; wipeOpen = true; }} aria-label={`${r.name} definitief wissen`}>Wissen</button></li>{/each}
			</ul>
		</details>
	{/if}
	{#if auth.member && controls.low && kitchen.loaded}
		{#if kitchen.recipes.length}
			<SearchDock bind:q placeholder="Zoek een gerecht" top={listTop} active={filterNames.length > 1 ? `${filterNames.length} filters` : (filterNames[0] ?? '')} bind:open={filterOpen}>
				<AddButton label="Gerecht toevoegen" onclick={openAdd} />
			</SearchDock>
		{:else}
			<Dock label="Knoppen van dit scherm"><AddButton label="Gerecht toevoegen" onclick={openAdd} /></Dock>
		{/if}
	{:else if auth.member && !controls.low}<AddButton label="Gerecht toevoegen" onclick={openAdd} />{/if}
</main>

<Sheet bind:open={filterOpen} title="Laat zien">
	<div class="stack wrap">
		{@render filters()}
		<div class="two">
			<button class="btn" onclick={() => { type = 'alle'; group = null; diet = 'alle'; }} disabled={!filterNames.length}>Alles tonen</button>
			<button class="closes btn primary" onclick={() => (filterOpen = false)}>{list.length} {list.length === 1 ? 'gerecht' : 'gerechten'}</button>
		</div>
	</div>
</Sheet>

<Confirm bind:open={wipeOpen} title={`${wiping?.name ?? ''} definitief wissen?`} text="Dit kan niet ongedaan worden. Dagen waarop jullie dit aten, raken de naam van het gerecht kwijt." confirmLabel="Definitief wissen" danger onConfirm={async () => { if (wiping) await kitchen.deleteRecipe(wiping.id); }} />

<Sheet bind:open={addOpen} title="Gerecht toevoegen">
	{#if addMode === 'kies'}
		<div class="stack">
			<button class="btn primary block" onclick={() => (addMode = 'link')}>Importeren van een link</button>
			<button class="btn block" onclick={() => { draft = blank(); addMode = 'form'; }}>Zelf invullen</button>
			{#if ai.button}<button class="btn block" onclick={() => (addMode = 'ai')}>Vraag je AI om een gerecht</button>{/if}
		</div>
	{:else if addMode === 'ai'}
		<AiAsk prompts={aiPrompts} placeholder="Bijvoorbeeld: een ovenschotel met prei" onAsked={() => (addOpen = false)} />
	{:else if addMode === 'link'}
		<form class="stack" onsubmit={doImport}>
			<div class="field">
				<label for="imp-url">Link naar het recept</label>
				<input id="imp-url" class="input" type="url" inputmode="url" placeholder="https://www.ah.nl/allerhande/recept/…" bind:value={url} required />
			</div>
			<p class="sub" style="margin: 0">Werkt met de meeste receptsites.</p>
			{#if importError}<div class="error" role="alert">{importError}</div>{/if}
			<div class="two">
				<button type="button" class="btn" onclick={() => (addMode = 'kies')}>Terug</button>
				<button class="btn primary" disabled={importing || !url.trim()}>{importing ? 'Ophalen…' : 'Ophalen'}</button>
			</div>
		</form>
	{:else}
		{#key draft}
			<RecipeForm initial={draft} onSaved={(r) => open(r.id)} onCancel={() => (addMode = 'kies')} />
		{/key}
	{/if}
</Sheet>

<Sheet bind:open={detailOpen} title={kitchen.recipe(detailId)?.name ?? 'Gerecht'}>
	<RecipeDetail recipeId={detailId} onClose={() => (detailOpen = false)} onPlan={(rid) => goto(resolve('/week') + `?plan=${rid}`)} />
</Sheet>

<style>
	.head { display: flex; justify-content: space-between; align-items: flex-start; gap: 12px; }
	.two { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; }
	.chips { display: flex; gap: 8px; overflow-x: auto; scrollbar-width: none; }
	.chips button { flex-shrink: 0; min-height: 36px; padding: 0 14px; border-radius: 999px; border: 1px solid var(--line); background: var(--card); color: var(--ink); font-size: 14px; cursor: pointer; }
	.chips button.on { background: var(--green); border-color: var(--green); color: #fff; font-weight: 600; }
	@media (prefers-color-scheme: dark) { .chips button.on { color: #0d1f16; } }
	/* In het venster is er plek om alles te laten zien, zonder opzij te schuiven. */
	.wrap .chips { flex-wrap: wrap; overflow: visible; }
	.wrap .chips button { min-height: 44px; }
	.wrap .two { position: sticky; bottom: 0; padding: 8px 0 0; background: var(--bg); }
	.x { margin-left: 6px; font-weight: 700; }
	.list { list-style: none; margin: 0; padding: 0 14px; }
	.list li { border-top: 1px solid var(--line); }
	.list li:first-child { border-top: none; }
	.gone summary { min-height: 44px; display: flex; align-items: center; font-size: 14px; font-weight: 600; color: var(--muted); cursor: pointer; }
	.gone .list { margin-top: 8px; }
	.back .name { flex: 1; min-width: 0; }
	.wipe { color: var(--danger); }
	.back { display: flex; justify-content: space-between; align-items: center; gap: 10px; min-height: 48px; }
	.main { flex: 1; min-width: 0; display: flex; flex-direction: column; align-items: flex-start; gap: 4px; padding: 12px 0; border: none; background: none; color: var(--ink); text-align: left; cursor: pointer; }
	.name { font-weight: 600; }
	.meta { display: flex; gap: 10px; flex-wrap: wrap; font-size: 13px; color: var(--muted); }
	.deal { font-weight: 700; color: #b06a00; }
	@media (prefers-color-scheme: dark) { .deal { color: var(--yellow); } }
	.dish { display: flex; align-items: center; gap: 4px; }
	.rated { color: #8a6200; font-weight: 600; }
	@media (prefers-color-scheme: dark) { .rated { color: var(--yellow); } }
	.fav { width: 44px; height: 44px; flex-shrink: 0; margin-right: -8px; display: grid; place-items: center; padding: 0; border: none; background: none; color: var(--muted); cursor: pointer; }
	.fav.on { color: var(--green); }
</style>
