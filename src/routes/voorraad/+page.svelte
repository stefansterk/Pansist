<script lang="ts">
	import Loading from '#lib/components/Loading.svelte';
	import type { Scanned } from '#lib/haul.js';
	import { getContext, untrack } from 'svelte';
	import { replaceState } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import { PEEK } from '#lib/peek.js';
	import { places } from '#lib/places.js';
	import { piecesText } from '#lib/weighed.js';
	import AddButton from '#lib/components/AddButton.svelte';
	import Dock from '#lib/components/Dock.svelte';
	import SearchDock from '#lib/components/SearchDock.svelte';
	import { controls } from '#lib/controls.svelte.js';
	import { gradeOf } from '#lib/nutri.js';
	import DietMark from '#lib/components/DietMark.svelte';
	import GrainMark from '#lib/components/GrainMark.svelte';
	import { isWhole } from '#lib/variety.js';
	import Nutri from '#lib/components/Nutri.svelte';
	import { auth, friendlyError } from '#lib/auth.svelte.js';
	import { pantry } from '#lib/pantry.svelte.js';
	import { isConfigured } from '#lib/supabase.js';
	import { kitchen } from '#lib/kitchen.svelte.js';
	import { toast } from '#lib/toast.svelte.js';
	import { CATEGORIES, type Product } from '#lib/types.js';
	import { dayOf, fmtStock, fmtPack, fmtQty, fmtDate, daysUntil, nameNextTo } from '#lib/format.js';
	import Empty from '#lib/components/Empty.svelte';
	import Sheet from '#lib/components/Sheet.svelte';
	import AddProduct from '#lib/components/AddProduct.svelte';
	import { stick } from '#lib/stick.js';
	import Grip from '#lib/components/Grip.svelte';
	import { sorter } from '#lib/sorter.svelte.js';
	import MergeCheck, { mergesToCheck } from '#lib/components/MergeCheck.svelte';
	import FillIn from '#lib/components/FillIn.svelte';
	import { fillIn } from '#lib/fillIn.svelte.js';
	import KindCheck, { kindsToCheck } from '#lib/components/KindCheck.svelte';
	import LeftoverForm from '#lib/components/LeftoverForm.svelte';
	import StockCheck from '#lib/components/StockCheck.svelte';
	import Pager from '#lib/components/Pager.svelte';
	import ProductDetail, { backOf, type View } from '#lib/components/ProductDetail.svelte';

	$effect(() => {
		if (auth.member) {
			pantry.load();
			kitchen.load();
		}
	});

	const expired = $derived(pantry.products.filter((p) => { const e = pantry.nextExpiry(p.id); return e && daysUntil(e) < 0 && pantry.stockOf(p.id) > 0; }));
	const soonList = $derived(pantry.products.filter((p) => { const e = pantry.nextExpiry(p.id); return e && daysUntil(e) >= 0 && daysUntil(e) <= 2 && pantry.stockOf(p.id) > 0; }));
	async function bulk(fn: (pid: string) => Promise<void>, ids: string[], msg: string) {
		try {
			for (const id of ids) await fn(id);
			toast.show(msg);
		} catch (e) {
			error = friendlyError(e);
		}
	}

	let q = $state('');
	type Filter = 'alles' | 'standaard' | 'bijna' | 'datum' | 'inhuis';
	const FILTERS: { id: Filter; name: string }[] = [{ id: 'alles', name: 'Alles' }, { id: 'standaard', name: 'Standaard in huis' }, { id: 'inhuis', name: 'In huis' }, { id: 'bijna', name: 'Bijna op' }, { id: 'datum', name: 'Datum' }];
	let filter = $state<Filter>(places.stock as Filter);
	$effect(() => { places.stock = filter; });
	let filterOpen = $state(false);
	const zoek = $derived(kitchen.stockOn ? 'Zoek in je voorraad' : 'Zoek een product');
	let listTop: HTMLElement | undefined = $state();
	const filterN = (id: Filter) => { const n = id === 'standaard' ? counts.standaard : id === 'bijna' ? counts.bijna : id === 'datum' ? counts.datum : 0; return n ? ` (${n})` : ''; };
	let addOpen = $state(false);
	/** Wat voeg je toe: een product, of restjes. */
	let addKind = $state<'product' | 'restjes'>('product');
	let scanNow = $state(false);
	const openAdd = (k: typeof addKind = 'product', camera = false) => { addKind = k; scanNow = camera; addOpen = true; };
	// Vanaf het app-icoon: meteen de camera aan.
	const copy = !!getContext(PEEK);
	let begun = false;
	$effect(() => {
		if (begun || copy || !pantry.loaded || !auth.canEdit || page.url.searchParams.get('doe') !== 'scan') return;
		untrack(() => {
			begun = true;
			replaceState(resolve('/voorraad'), {});
			openAdd('product', true);
		});
	});
	let restOpen = $state(false);
	let restId = $state('');
	const rest = $derived(kitchen.leftovers.find((l) => l.id === restId));
	let detailOpen = $state(false);
	let checkOpen = $state(false);
	let kindOpen = $state(false);
	let fillOpen = $state(false);
	let mergeOpen = $state(false);
	const merges = $derived(auth.canEdit ? mergesToCheck() : []);
	const kinds = $derived(auth.canEdit ? kindsToCheck().length : 0);
	let detailId = $state('');
	let detailView = $state<View>('hoofd');
	let busyId = $state('');
	let error = $state('');

	const norm = (s: string) => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');

	const counts = $derived({
		standaard: pantry.products.filter((p) => p.min_qty > 0).length,
		bijna: pantry.products.filter((p) => ['op', 'bijna'].includes(pantry.statusOf(p))).length,
		datum: pantry.products.filter((p) => pantry.expiringSoon(p.id)).length,
		inhuis: pantry.products.filter((p) => pantry.stockOf(p.id) > 0).length
	});

	const visible = $derived(
		pantry.products.filter((p) => {
			if (q.trim() && !norm(`${p.name} ${p.brand ?? ''}`).includes(norm(q.trim()))) return false;
			if (!kitchen.stockOn) return true;
			if (filter === 'standaard') return p.min_qty > 0;
			if (filter === 'bijna') return ['op', 'bijna'].includes(pantry.statusOf(p));
			if (filter === 'datum') return pantry.expiringSoon(p.id);
			if (filter === 'inhuis') return pantry.stockOf(p.id) > 0;
			return true;
		})
	);

	/** Plantje of eitje, behalve waar plantaardig vanzelf spreekt en bij dingen die je niet eet. */
	const dietMark = (p: Product) => (['huishouden', 'verzorging'].includes(p.category) || (p.diet === 'vegan' && ['groente', 'drinken'].includes(p.category)) || (p.diet !== 'vegan' && p.diet !== 'vega') ? null : p.diet);
	const itemOf = (p: Product) => ({ p, st: pantry.statusOf(p), stock: pantry.stockOf(p.id), exp: pantry.nextExpiry(p.id), alt: pantry.stockOf(p.id) > 0 || pantry.setOf(p).length > 1 ? '' : pantry.subsFor(p).filter((x) => pantry.usableOf(x.id) > 0).map((x) => nameNextTo(x, p)).join(', ') });
	type Item = ReturnType<typeof itemOf>;
	/** Regels van de lijst: een los product, of een groep producten die hetzelfde zijn. Een filter dat één ervan raakt, laat de hele groep zien. */
	const units = $derived.by(() => {
		const seen = new Set<string>();
		return visible
			.flatMap((v) => {
				const set = pantry.setOf(v);
				if (seen.has(set[0].id)) return [];
				seen.add(set[0].id);
				const items = set.map(itemOf);
				const st = items.some((x) => x.st === 'op') ? ('op' as const) : items.some((x) => x.st === 'bijna') ? ('bijna' as const) : null;
				return [{ key: set[0].group_id ?? set[0].id, name: pantry.nameOf(v), items, st, total: pantry.totalOf(set[0], (id) => pantry.stockOf(id)), exp: items.flatMap((x) => (x.stock > 0 && x.exp ? [x.exp] : [])).sort()[0] ?? null }];
			})
			.sort((a, b) => a.name.localeCompare(b.name, 'nl'));
	});
	let unfolded = $state<string[]>([]);
	const groups = $derived(
		CATEGORIES.map((c) => ({ ...c, items: units.filter((u) => u.items[0].p.category === c.id) })).filter((g) => g.items.length)
	);

	/** De producten zoals ze nu op het scherm staan, van boven naar beneden, ook die in een dichtgeklapte groep. */
	const inOrder = () => groups.flatMap((g) => g.items.flatMap((u) => (u.items.length === 1 ? [u.items[0].p.id] : sorter.order(u.items.map((x) => x.p)).map((p) => p.id))));
	/** Vastgelegd bij het openen: wijzig je iets waardoor een product uit het filter valt, dan blader je gewoon door. */
	let walk = $state.raw<string[]>([]);

	const checkedLast = $derived(pantry.products.map((p) => (p.checked_at ? dayOf(p.checked_at) : '')).sort().at(-1) ?? '');
	/** Net gescand: dan kun je de winkel en prijs aanvullen, en meteen door naar het volgende product. */
	let scan = $state<Scanned | null>(null);
	/** Bij een gewogen product vraagt + om het gewicht: elk stuk is anders. */
	let newPiece = $state(false);
	function open(p: Product, view: View = 'hoofd', from: Scanned | null = null, piece = false, along: string[] = inOrder()) {
		walk = along;
		newPiece = piece;
		scan = from;
		detailId = p.id;
		detailView = view;
		addOpen = false;
		detailOpen = true;
	}

	/** Uit de melding bovenaan: dan blader je door wat over datum is of bijna. */
	const dated = () => [...expired, ...soonList].map((p) => p.id);
	const openGroup = (p: Product) => open(p, 'vervanger');
	type Unit = (typeof units)[number];
	/** Het laatst met + toegevoegde product per groep: een tik op − haalt juist dat er weer af. */
	let justAdded: Record<string, string> = {};
	/** Bij een groep komt het bovenste product erbij; was het een ander, dan zet één tik in de melding het om. */
	async function plusSet(u: Unit, p: Product = u.items[0].p) {
		if (pantry.isWeighed(p)) return open(p, 'hoofd', null, true);
		busyId = u.key;
		error = '';
		try {
			const undo = await pantry.undoable(p, () => pantry.add(p.id, p.pack, pantry.defaultExpiry(p)));
			justAdded[u.key] = p.id;
			const all = u.items.map((x) => x.p);
			const other = all[(all.findIndex((x) => x.id === p.id) + 1) % all.length];
			toast.show(`${p.name}: ${p.pack === 1 ? 'één' : 'één pak'} erbij`, 'ok', 6000, { label: 'Andere soort', run: () => { undo().then(() => plusSet(u, other)).catch((e) => (error = friendlyError(e))); } });
		} catch (e) {
			error = friendlyError(e);
		} finally {
			busyId = '';
		}
	}
	function minusSet(u: Unit) {
		const all = u.items.map((x) => x.p);
		const last = all.find((p) => p.id === justAdded[u.key] && pantry.stockOf(p.id) > 1e-9);
		delete justAdded[u.key];
		const p = last ?? pantry.firstOut(all);
		if (p) return quick(p, -1);
	}

	async function quick(p: Product, dir: 1 | -1) {
		if (dir > 0 && pantry.isWeighed(p)) return open(p, 'hoofd', null, true);
		busyId = p.id;
		error = '';
		try {
			if (dir > 0) await pantry.add(p.id, p.pack, pantry.defaultExpiry(p));
			else {
				let what = 'vol' as 'open' | 'vol';
				const undo = await pantry.undoable(p, async () => (what = await pantry.takeOne(p)));
				toast.show(`${p.name}: ${pantry.stockOf(p.id) <= 0 ? 'alles op' : pantry.isWeighed(p) ? 'één stuk op' : p.pack === 1 ? 'één eraf' : what === 'open' ? 'open pak op' : 'één pak op'}`, 'ok', 6000, { label: 'Ongedaan maken', run: () => { undo().catch((e) => (error = friendlyError(e))); } });
			}
		} catch (e) {
			error = friendlyError(e);
		} finally {
			busyId = '';
		}
	}
</script>

<svelte:head><title>{kitchen.stockOn ? 'Voorraad' : 'Restjes en producten'} · Pansist</title></svelte:head>

{#snippet item({ p, st, stock, exp, alt }: Item, set: Product[] | null = null)}
	<li class={{ sub1: !!set, lift: sorter.dragging === p.id }} data-sort={set ? p.id : undefined}>
		{#if set && auth.canEdit}<Grip {set} product={p} onError={(msg) => (error = msg)} />{/if}
		<button class="main" onclick={() => open(p)}>
			<span class="name">{p.name}</span>
			<span class="meta">
				<span class={['qty', kitchen.stockOn && st]}>{#if !kitchen.stockOn}{fmtPack(p)}{:else}{pantry.isWeighed(p) && pantry.partsOf(p).length > 1 ? `${piecesText(pantry.partsOf(p).length)}, ` : ''}{fmtStock(p, stock)}{/if}</span>
				{#if gradeOf(p)}<Nutri grade={gradeOf(p)!} />{/if}
				{#if pantry.isBio(p)}<span class="badge bio">BIO</span>{/if}
				{#if dietMark(p)}<DietMark diet={dietMark(p)!} icon />{/if}
				{#if isWhole(p)}<GrainMark />{/if}
				{#if filter === 'standaard'}<span>minimaal {fmtQty(p.unit, p.min_qty)}</span>{/if}
				{#if alt}<span>wel {alt}</span>{/if}
				{#if p.use_up && stock > 0}<span class="badge bijna">moet op</span>{/if}
				{#if kitchen.stockOn && st === 'bijna'}<span class="badge bijna">bijna op</span>{/if}
				{#if kitchen.stockOn && st === 'op'}<span class="badge op">op</span>{/if}
				{#if exp && daysUntil(exp) <= 2}<span class={['badge', daysUntil(exp) < 0 ? 'op' : 'bijna']}>{daysUntil(exp) < 0 ? 'over datum' : `tot ${fmtDate(exp)}`}</span>{/if}
			</span>
		</button>
		{#if kitchen.stockOn}<div class="quick">
			<button class="pm" onclick={() => quick(p, -1)} disabled={busyId === p.id || stock <= 0} aria-label={pantry.isWeighed(p) ? `Eén stuk ${p.name} op` : `${fmtQty(p.unit, p.pack)} ${p.name} minder`}>−</button>
			<button class="pm" onclick={() => quick(p, 1)} disabled={busyId === p.id} aria-label={pantry.isWeighed(p) ? `Nieuw stuk ${p.name} erbij` : `${fmtQty(p.unit, p.pack)} ${p.name} erbij`}>+</button>
		</div>{/if}
	</li>
{/snippet}

<main class="page stack">
	<div class="head">
		<div>
			{#if !kitchen.stockOn}<a class="back" href={resolve('/meer')}>‹ Meer</a>{/if}
			<h1>{kitchen.stockOn ? 'Voorraad' : 'Restjes en producten'}</h1>
			<div class="sub">{pantry.products.length} {pantry.products.length === 1 ? 'product' : 'producten'}{kitchen.stockOn ? ` · ${counts.inhuis} in huis` : ''}{counts.bijna ? ` · ${counts.bijna} bijna op` : ''}</div>
		</div>
	</div>

	{#if !isConfigured || !auth.member}
		<Empty title="Nog geen producten" text="Log in om je voorraad bij te houden." />
	{:else if !pantry.loaded}
		<Loading />
	{:else if pantry.products.length === 0 && kitchen.stockOn}
		<div class="card empty stack">
			<h2>Begin met je voorraad</h2>
			<p class="sub" style="margin: 0">Zoek een product, scan de barcode of vul het zelf in. Begin met wat je altijd in huis wilt hebben, zoals melk, brood en eieren.</p>
			<button class="btn primary" onclick={() => openAdd()}>Eerste product toevoegen</button>
		</div>
	{:else}
		{#if expired.length || soonList.length}
			<div class="card expcard">
				{#if expired.length}<div><strong class="exp">Over datum:</strong> {#each expired as p, i (p.id)}{i ? ', ' : ''}<button class="pl" onclick={() => open(p, 'datum', null, false, dated())}>{p.name.toLowerCase()}</button>{/each}</div>{/if}
				{#if soonList.length}<div><strong class="soon">Bijna over datum:</strong> {#each soonList as p, i (p.id)}{i ? ', ' : ''}<button class="pl" onclick={() => open(p, 'datum', null, false, dated())}>{p.name.toLowerCase()}</button> ({fmtDate(pantry.nextExpiry(p.id)!)}){/each}</div>{/if}
				{#if expired.length}
					<p class="sub" style="margin: 0">Over datum telt niet mee als voorraad.</p>
					<div class="two">
						<button class="btn" onclick={() => bulk((id) => pantry.discardExpired(id), expired.map((p) => p.id), 'Weggegooid')}>Weggegooid</button>
						<button class="btn" onclick={() => bulk((id) => pantry.extendExpiry(id, 2), expired.map((p) => p.id), 'Houdbaarheid 2 dagen verlengd')}>Nog goed? +2 dagen</button>
					</div>
				{/if}
			</div>
		{/if}

		{#if kitchen.prefs.allergies.length && pantry.allergensMissing.length}
			<a class="card almiss" href={`${resolve('/meer/planning')}#allergie`}><span>Van <strong>{pantry.allergensMissing.length} {pantry.allergensMissing.length === 1 ? 'product' : 'producten'}</strong> zijn de allergenen niet ingevuld. Daarvoor kan Pansist niet waarschuwen.</span><span aria-hidden="true">›</span></a>
		{/if}
		{#if kitchen.leftovers.length}
			<div class="ghead"><h2 class="group">Restjes</h2>{#if auth.canEdit}<button class="btn link" onclick={() => openAdd('restjes')}>Toevoegen</button>{/if}</div>
			<ul class="card list rest">
				{#each kitchen.leftovers as l (l.id)}
					<li>
						<button class="main" onclick={() => { restId = l.id; restOpen = true; }} disabled={!auth.canEdit}><span class="name">{l.name}</span><span class="meta">{l.portions} {l.portions === 1 ? 'portie' : 'porties'} · {l.location} · t/m {fmtDate(l.until)}</span></button>
						<div class="quick wide">
							{#if l.location === 'koelkast'}<button onclick={() => kitchen.moveLeftover(l, 'vriezer')}>Naar vriezer</button>{:else}<button onclick={() => kitchen.moveLeftover(l, 'koelkast')}>Ontdooien</button>{/if}
							<button onclick={() => bulk(() => kitchen.tossLeftover(l), [l.id], 'Weggegooid')}>Weg</button>
						</div>
					</li>
				{/each}
			</ul>
		{/if}

		{#if counts.inhuis > 0}<button class="card check" onclick={() => (checkOpen = true)}><span>{pantry.doubts.length ? `Snelle voorraadcheck, ${pantry.doubts.length} ${pantry.doubts.length === 1 ? 'product' : 'producten'}` : 'Voorraad nalopen'}{#if checkedLast}<span class="last">{' · '}laatst {fmtDate(checkedLast)}</span>{/if}</span><span class="last" aria-hidden="true">›</span></button>{/if}
		{#if auth.canEdit && kitchen.loaded && kitchen.listOn && fillIn.products}<button class="card check" onclick={() => (fillOpen = true)}><span>Gegevens aanvullen, {fillIn.products} {fillIn.products === 1 ? 'product' : 'producten'}</span><span class="last" aria-hidden="true">›</span></button>{/if}
		{#if kinds}<button class="card check" onclick={() => (kindOpen = true)}><span>{kinds} {kinds === 1 ? 'product' : 'producten'} beter indelen</span><span class="last" aria-hidden="true">›</span></button>{/if}
		{#if merges.length}<button class="card check" onclick={() => (mergeOpen = true)}><span>{merges.length === 1 ? `${merges[0].length} producten lijken` : `${merges.length} keer lijken producten`} hetzelfde</span><span class="last" aria-hidden="true">›</span></button>{/if}
		{#if controls.low}
			<div bind:this={listTop}></div>
		{:else}
			<div class="stick" {@attach stick}><input class="input" type="search" placeholder={zoek} bind:value={q} aria-label={zoek} /></div>
			{#if kitchen.stockOn}<div class="chips" role="group" aria-label="Filter">
				{#each FILTERS as f (f.id)}<button class={{ on: filter === f.id }} onclick={() => (filter = f.id)}>{f.name}{filterN(f.id)}</button>{/each}
			</div>{/if}
		{/if}
		{#if error}<div class="error" role="alert">{error}</div>{/if}

		{#each groups as g (g.id)}
			<section aria-labelledby={`g-${g.id}`}>
				<h2 class="group" id={`g-${g.id}`}>{g.name}</h2>
				<ul class="card list" data-sortlist>
					{#each g.items as u (u.key)}
						{#if u.items.length === 1}
							{@render item(u.items[0])}
						{:else}
							{const open = $derived(unfolded.includes(u.key) || !!q.trim())}
							<li>
								<button class="main" aria-expanded={open} onclick={() => (unfolded = open ? unfolded.filter((x) => x !== u.key) : [...unfolded, u.key])}>
									<span class="name fam"><span class="ft">{u.name}</span><svg class={['fold', open && 'up']} aria-hidden="true" width="14" height="14" viewBox="0 0 14 14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 5l4 4 4-4" /></svg></span>
									<span class="meta">
										{#if kitchen.stockOn}<span class="qty">{fmtStock(u.items[0].p, u.total)}</span>{/if}
										<span>{u.items.length} soorten</span>
										{#if u.items.every((x) => pantry.isBio(x.p))}<span class="badge bio">BIO</span>{/if}
										{#if dietMark(u.items[0].p) && u.items.every((x) => dietMark(x.p) === dietMark(u.items[0].p))}<DietMark diet={dietMark(u.items[0].p)!} icon />{/if}
										{#if u.items.every((x) => isWhole(x.p))}<GrainMark />{/if}
										{#if u.items.some((x) => x.p.use_up && x.stock > 0)}<span class="badge bijna">moet op</span>{/if}
										{#if u.st && kitchen.stockOn}<span class={['badge', u.st]}>{u.st === 'op' ? 'op' : 'bijna op'}</span>{/if}
										{#if u.exp && daysUntil(u.exp) <= 2}<span class={['badge', daysUntil(u.exp) < 0 ? 'op' : 'bijna']}>{daysUntil(u.exp) < 0 ? 'over datum' : `tot ${fmtDate(u.exp)}`}</span>{/if}
									</span>
								</button>
								{#if kitchen.stockOn}<div class="quick">
									<button class="pm" onclick={() => minusSet(u)} disabled={!!busyId || u.total <= 0} aria-label={`${u.name} minder`}>−</button>
									<button class="pm" onclick={() => plusSet(u)} disabled={!!busyId} aria-label={`${u.name} erbij`}>+</button>
								</div>{/if}
							</li>
							{#if open}
								{const set = $derived(sorter.order(u.items.map((x) => x.p)))}
								{#each set as m (m.id)}{const x = $derived(u.items.find((y) => y.p.id === m.id))}{#if x}{@render item(x, set)}{/if}{/each}
								{#if auth.canEdit && !q.trim()}<li class="sub1"><button class="edit" onclick={() => openGroup(u.items[0].p)}>Naam of producten wijzigen</button></li>{/if}
							{/if}
						{/if}
					{/each}
				</ul>
			</section>
		{:else}
			<p class="sub" style="text-align: center">{filter === 'standaard' && !counts.standaard ? 'Nog geen vaste producten. Open een product, tik op "Altijd in huis" en kies hoeveel je minimaal wilt hebben.' : !kitchen.stockOn && !pantry.products.length ? 'Nog geen producten. Je hebt ze alleen nodig voor een vaste winkel, prijzen en allergenen.' : 'Niets gevonden.'}</p>
		{/each}
	{/if}
	{#if auth.member && controls.low && pantry.loaded}
		{#if pantry.products.length}
			<SearchDock bind:q filter={kitchen.stockOn} placeholder={zoek} top={listTop} active={filter === 'alles' ? '' : FILTERS.find((f) => f.id === filter)!.name} bind:open={filterOpen}>
				<AddButton label="Product toevoegen, of restjes" onclick={() => openAdd()} />
			</SearchDock>
		{:else}
			<Dock label="Knoppen van dit scherm"><AddButton label="Product toevoegen, of restjes" onclick={() => openAdd()} /></Dock>
		{/if}
	{:else if auth.member && !controls.low}<AddButton label="Product toevoegen, of restjes" onclick={() => openAdd()} />{/if}
	<span class="sr-only" role="status">{sorter.said}</span>
</main>

<Sheet bind:open={filterOpen} title="Laat zien">
	<div class="pickrows" role="radiogroup" aria-label="Filter">
		{#each FILTERS as f (f.id)}<button role="radio" aria-checked={filter === f.id} class={{ on: filter === f.id }} onclick={() => { filter = f.id; filterOpen = false; }}><span>{f.name}</span><span class="n">{filterN(f.id).replace(/[ ()]/g, '')}</span></button>{/each}
	</div>
</Sheet>

<Sheet bind:open={mergeOpen} title="Samenvoegen?"><MergeCheck onClose={() => (mergeOpen = false)} /></Sheet>

<Sheet bind:open={fillOpen} title="Gegevens aanvullen">{#if fillOpen}<FillIn onClose={() => (fillOpen = false)} />{/if}</Sheet>

<Sheet bind:open={kindOpen} title="Andere soort?"><KindCheck onClose={() => (kindOpen = false)} /></Sheet>

<Sheet bind:open={addOpen} title={addKind === 'restjes' ? 'Restjes toevoegen' : 'Product toevoegen'}>
	{#if auth.canEdit}
		<div class="kind" role="radiogroup" aria-label="Wat voeg je toe?">
			{#each [['product', 'Product'], ['restjes', 'Restjes']] as const as [k, label] (k)}<button role="radio" aria-checked={addKind === k} class={{ on: addKind === k }} onclick={() => (addKind = k)}>{label}</button>{/each}
		</div>
	{/if}
	{#if addKind === 'restjes'}
		<LeftoverForm onSaved={(l) => { addOpen = false; toast.show(`${l.name} staat bij Restjes`); }} />
	{:else}
		<AddProduct haul={kitchen.listOn} askStock={kitchen.stockOn} {scanNow} onOpen={(p, s) => open(p, 'hoofd', s)} onDone={(p, s) => open(p, 'hoofd', s)} />
	{/if}
</Sheet>

<Sheet bind:open={restOpen} title="Restjes aanpassen">
	{#if rest}{#key rest.id}<LeftoverForm existing={rest} onSaved={() => { restOpen = false; toast.show('Opgeslagen'); }} onCancel={() => (restOpen = false)} />{/key}{/if}
</Sheet>

<Sheet bind:open={checkOpen} title="Voorraad nalopen">
	{#if checkOpen}<StockCheck onClose={() => (checkOpen = false)} />{/if}
</Sheet>

<Sheet bind:open={detailOpen} bare title={pantry.product(detailId)?.name ?? 'Product'} onBack={() => { const to = backOf(detailView); if (to) detailView = to; return !!to; }}>
	<Pager ids={scan ? [] : walk.filter((id) => pantry.product(id))} id={detailId} still={detailView === 'wijzigen' || detailView === 'zoeken'} onGo={(id) => { newPiece = false; detailId = id; }}>
		{#snippet page(id, walkTo, copy)}
			{#if copy}<ProductDetail productId={id} view={detailView} {walkTo} onClose={() => {}} />
			{:else}<ProductDetail productId={id} {scan} {newPiece} bind:view={detailView} {walkTo} onClose={() => (detailOpen = false)} onNext={() => { detailOpen = false; openAdd('product', true); }} />{/if}
		{/snippet}
	</Pager>
</Sheet>

<style>
	.check { width: 100%; min-height: 48px; padding: 6px 16px; display: flex; align-items: center; justify-content: space-between; gap: 10px; color: var(--ink); font-size: 15px; text-align: left; cursor: pointer; }
	.last { color: var(--muted); }
	.almiss { display: flex; justify-content: space-between; align-items: center; gap: 10px; color: var(--ink); text-decoration: none; font-size: 14px; line-height: 1.45; }
	.pl { border: none; background: none; padding: 4px 0; font: inherit; color: inherit; text-decoration: underline; cursor: pointer; }
	.back { display: inline-flex; align-items: center; min-height: 40px; font-weight: 600; text-decoration: none; }
	.head { display: flex; justify-content: space-between; align-items: flex-start; gap: 12px; }
	.empty { text-align: left; }
	.chips { display: flex; gap: 8px; overflow-x: auto; scrollbar-width: none; }
	.chips button { flex-shrink: 0; min-height: 36px; padding: 0 14px; border-radius: 999px; border: 1px solid var(--line); background: var(--card); color: var(--ink); font-size: 14px; cursor: pointer; }
	.chips button.on { background: var(--green); border-color: var(--green); color: #fff; font-weight: 600; }
	@media (prefers-color-scheme: dark) { .chips button.on { color: #0d1f16; } }
	.kind { display: grid; grid-template-columns: 1fr 1fr; gap: 3px; padding: 3px; margin-bottom: 14px; border: 1px solid var(--line); border-radius: 12px; background: var(--card); }
	.kind button { min-height: 42px; border: none; border-radius: 9px; background: none; color: var(--ink); font: inherit; font-size: 15px; font-weight: 500; cursor: pointer; }
	.kind button.on { background: var(--green); color: #fff; font-weight: 600; }
	@media (prefers-color-scheme: dark) { .kind button.on { color: #0d1f16; } }
	.ghead { display: flex; justify-content: space-between; align-items: center; }
	.ghead .group { margin: 0; }
	.group { font-size: 12px; font-weight: 700; letter-spacing: 0.06em; text-transform: uppercase; color: var(--muted); margin: 6px 0 8px; }
	.list { list-style: none; margin: 0; padding: 0 0 0 14px; }
	.list li { display: flex; align-items: center; gap: 8px; border-top: 1px solid var(--line); min-height: 58px; }
	.list li:first-child { border-top: none; }
	.list li.sub1 { margin-left: 14px; padding-left: 12px; border-left: 2px solid var(--line); }
	.list li.lift { background: var(--green-soft); border-left-color: var(--green); }
	.sub1 .name { font-weight: 500; white-space: normal; }
	.fam { display: flex; align-items: center; gap: 8px; }
	.ft { min-width: 0; overflow: hidden; text-overflow: ellipsis; }
	.edit { min-height: 44px; padding: 0; border: none; background: none; color: var(--green-ink); font: inherit; font-size: 15px; font-weight: 600; cursor: pointer; }
	.fold { flex-shrink: 0; color: var(--muted); transition: transform 0.15s; }
	.fold.up { transform: rotate(180deg); }
	.main { flex: 1; min-width: 0; display: flex; flex-direction: column; align-items: flex-start; gap: 3px; padding: 8px 0; border: none; background: none; color: var(--ink); text-align: left; cursor: pointer; }
	.name { font-weight: 600; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; max-width: 100%; }
	.meta { display: flex; gap: 6px; align-items: center; flex-wrap: wrap; font-size: 13px; color: var(--muted); }
	.qty.op, .qty.leeg { color: var(--muted); }
	.badge { font-size: 11px; font-weight: 700; padding: 2px 7px; border-radius: 999px; }
	.badge.bijna { background: #fdf0d2; color: #8a5300; }
	.badge.bio { background: #e3f1d8; color: #2f5c12; }
	.badge.op { background: var(--danger-soft); color: var(--danger); }
	@media (prefers-color-scheme: dark) { .badge.bijna { background: #3d3214; color: var(--yellow); } }
	.quick { display: flex; gap: 6px; padding-right: 10px; }
	.quick button:not(.pm) { width: 40px; height: 40px; border-radius: 12px; border: 1px solid var(--line); background: var(--bg); color: var(--ink); font-size: 20px; cursor: pointer; }
	.quick button:not(.pm):disabled { opacity: 0.4; }
	.quick.wide button { width: auto; padding: 0 12px; font-size: 14px; }
	.static { cursor: default; }
	.expcard { display: flex; flex-direction: column; gap: 8px; border-color: #ebc9a8; background: color-mix(in srgb, #fdf0d2 40%, var(--card)); font-size: 15px; line-height: 1.45; }
	@media (prefers-color-scheme: dark) { .expcard { border-color: color-mix(in srgb, var(--yellow) 30%, var(--line)); background: color-mix(in srgb, var(--yellow) 9%, var(--card)); } }
	.exp { color: var(--danger); }
	.soon { color: var(--amber); }
	.two { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; }
</style>
