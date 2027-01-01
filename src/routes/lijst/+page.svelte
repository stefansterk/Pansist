<script lang="ts">
	import Loading from '#lib/components/Loading.svelte';
	import { flushSync, getContext, untrack } from 'svelte';
	import { afterNavigate, replaceState } from '$app/navigation';
	import { page } from '$app/state';
	import DeliveryAlerts from '#lib/components/DeliveryAlerts.svelte';
	import RouteOrder from '#lib/components/RouteOrder.svelte';
	import FillOrder from '#lib/components/FillOrder.svelte';
	import PlanDelivery from '#lib/components/PlanDelivery.svelte';
	import AskPrice from '#lib/components/AskPrice.svelte';
	import QuickAdd from '#lib/components/QuickAdd.svelte';
	import GearButton from '#lib/components/GearButton.svelte';
	import QuickSettings from '#lib/components/QuickSettings.svelte';
	import { canStayAwake, stayAwake } from '#lib/awake.js';
	import { PEEK } from '#lib/peek.js';
	import Avatar from '#lib/components/Avatar.svelte';
	import AddButton from '#lib/components/AddButton.svelte';
	import Dock from '#lib/components/Dock.svelte';
	import { controls } from '#lib/controls.svelte.js';
	import BoughtOther from '#lib/components/BoughtOther.svelte';
	import Sheet from '#lib/components/Sheet.svelte';
	import SwapPrice from '#lib/components/SwapPrice.svelte';
	import StoreDot from '#lib/components/StoreDot.svelte';
	import { routes } from '#lib/route.svelte.js';
	import type { Category, Product } from '#lib/types.js';
	import { toast } from '#lib/toast.svelte.js';
	import { resolve } from '$app/paths';
	import { places } from '#lib/places.js';
	import { auth, friendlyError } from '#lib/auth.svelte.js';
	import { pantry } from '#lib/pantry.svelte.js';
	import { kitchen } from '#lib/kitchen.svelte.js';
	import { shopping, type Line, type ShoppingItem, type Trip } from '#lib/shopping.svelte.js';
	import { isConfigured } from '#lib/supabase.js';
	import { CATEGORIES } from '#lib/types.js';
	import { addDaysISO, dayOf, fmtQty, fmtDate, fmtEuro, todayISO, fmtPacks } from '#lib/format.js';
	import { CHEAPEST, planSum } from '#lib/listPlan.js';
	import { minPacks, offerTerms, packsFor } from '#lib/offers.js';
	import { fmtIngredientQty } from '#lib/ingredients.js';
	import Empty from '#lib/components/Empty.svelte';
	import Confirm from '#lib/components/Confirm.svelte';
	import UsualCard from '#lib/components/UsualCard.svelte';
	import CompareStores from '#lib/components/CompareStores.svelte';
	import LabelScan from '#lib/components/LabelScan.svelte';

	$effect(() => {
		if (auth.member) {
			pantry.load();
			kitchen.load();
			shopping.load();
		}
	});

	// Via een melding kom je direct bij de juiste winkel uit.
	let store = $state<string>(page.url.searchParams.get('winkel') ?? (places.store === 'geen' || pantry.store(places.store) ? places.store : 'alle'));
	$effect(() => { places.store = store; });
	afterNavigate(() => {
		const w = page.url.searchParams.get('winkel');
		if (w) store = w;
	});
	let error = $state('');
	let busy = $state('');
	let showLater = $state(false);
	let showDone = $state(false);

	const ready = $derived(pantry.loaded && kitchen.loaded && shopping.loaded);
	/** Alleen getekend als plaatje voor het vegen: dan niets starten. */
	const copy = !!getContext(PEEK);
	// Een winkel die niet meer bestaat, bijvoorbeeld uit een oude link.
	$effect(() => { if (ready && store !== 'alle' && store !== 'geen' && !pantry.store(store)) store = 'alle'; });
	const all = $derived(ready ? shopping.lines : []);
	const now = $derived(all.filter((l) => !l.later));
	const later = $derived(all.filter((l) => l.later));
	const done = $derived(shopping.done);

	const storeTabs = $derived([
		...pantry.stores.map((s) => ({ id: s.id, name: s.name, color: s.color, color2: s.color2 ?? null, n: now.filter((l) => l.store_id === s.id).length })),
		{ id: 'geen', name: 'Geen winkel', color: null, color2: null, n: now.filter((l) => !l.store_id || !pantry.store(l.store_id)).length }
	].filter((t) => t.id !== 'geen' || t.n > 0 || t.id === store));

	// Alleen wat vandaag of morgen op tafel moet komen
	let when = $state<'' | 'vandaag' | 'morgen'>('');
	const isDue = (l: Line, w: 'vandaag' | 'morgen') => (w === 'vandaag' ? !!l.due && l.due <= todayISO() : l.due === addDaysISO(todayISO(), 1));
	const dueN = $derived({ vandaag: now.filter((l) => isDue(l, 'vandaag')).length, morgen: now.filter((l) => isDue(l, 'morgen')).length });
	const whenOn = $derived(when && dueN[when] ? when : '');

	// ---------- knoppen onderin ----------
	let whereOpen = $state(false);
	const whereName = $derived(store === 'alle' ? 'Alle winkels' : (storeTabs.find((t) => t.id === store)?.name ?? 'Alle winkels'));
	const whereN = $derived(now.filter((l) => inStore(l) && (!whenOn || isDue(l, whenOn))).length);
	const whereCount = $derived(`${whereN} ${whenOn ? `voor ${whenOn}` : whereN === 1 ? 'product' : 'producten'}`);
	/** Een andere winkel of dag: begin weer bovenaan de lijst. */
	function goStore(id: string) {
		store = id;
		whereOpen = false;
		window.scrollTo(0, 0);
	}
	function goWhen(w: typeof when) {
		when = w;
		whereOpen = false;
		window.scrollTo(0, 0);
	}

	// Vanaf het app-icoon: meteen iets toevoegen.
	let begun = false;
	$effect(() => {
		if (begun || copy || !ready || page.url.searchParams.get('doe') !== 'toevoegen') return;
		untrack(() => {
			begun = true;
			replaceState(resolve('/lijst'), {});
			openAdd();
		});
	});

	const inStore = (l: Line) => store === 'alle' || (store === 'geen' ? !l.store_id || !pantry.store(l.store_id) : l.store_id === store);
	const activeStore = $derived(store !== 'alle' && store !== 'geen' ? pantry.store(store) : undefined);
	const groups = $derived(
		CATEGORIES.map((c) => ({ ...c, items: now.filter((l) => l.category === c.id && inStore(l) && (!whenOn || isDue(l, whenOn))).sort((a, b) => a.name.localeCompare(b.name, 'nl')) }))
			.filter((g) => g.items.length)
			.sort((a, b) => (activeStore ? routes.pos(activeStore.id, a.id) - routes.pos(activeStore.id, b.id) : 0))
	);
	let routeOpen = $state(false);
	const routeLearned = $derived(activeStore?.kind === 'winkel' && routes.learned(activeStore.id));


	const qtyText = (l: Line, packs = false) => {
		if (l.text) return l.text;
		const p = l.product_id ? pantry.product(l.product_id) : undefined;
		// Zonder voorraad: wat er echt nodig is. Of daar een heel pak voor nodig is, zie je in de winkel en onder ⋯.
		if (p && l.need && !packs) return fmtQty(p.unit, Math.round(l.need * 10) / 10);
		if (p && l.qty) return p.pack > 1 || p.unit !== 'st' ? fmtPacks(p, Math.round(l.qty / p.pack)) : fmtQty(p.unit, l.qty);
		return fmtIngredientQty(l.qty, l.unit);
	};

	async function run(key: string, fn: () => Promise<unknown>) {
		busy = key;
		error = '';
		try {
			await fn();
		} catch (e) {
			error = friendlyError(e);
		} finally {
			busy = '';
		}
	}

	let addOpen = $state(false);
	let quick = $state<{ focus: () => void }>();
	let addRound = $state(0);
	function openAdd() {
		addRound++;
		addOpen = true;
		// Meteen tekenen en focussen binnen de tik, anders opent het toetsenbord op de telefoon niet.
		flushSync();
		quick?.focus();
	}

	// Kosten: per regel de prijs bij de winkel van die regel, anders de goedkoopste bekende
	/** Zoveel verpakkingen staan er in totaal op de lijst bij deze winkel; een prijs vanaf 2 stuks telt pas mee als het er genoeg zijn. */
	const wanted = $derived(shopping.lines.reduce((m, x) => { const k = `${x.product_id}|${x.store_id}`; return m.set(k, (m.get(k) ?? 0) + (x.qty ?? 0)); }, new Map<string, number>()));
	const onList = (l: Line) => {
		const p = l.product_id ? pantry.product(l.product_id) : undefined;
		return p ? Math.max(1, packsFor(wanted.get(`${l.product_id}|${l.store_id}`) ?? 0, p.pack)) : 1;
	};
	const costOf = (l: Line) => (l.product_id && l.qty ? pantry.costOf(l.product_id, l.qty, l.store_id, l.bio, onList(l)) : null);
	/** Geschat met een prijs die een ander huishouden zag. */
	const guess = (l: Line) => !!l.product_id && !!pantry.pick(l.product_id, l.store_id, l.bio, onList(l))?.seen;
	const cheaperElsewhere = (l: Line) => {
		if (!l.product_id || !l.qty) return null;
		const bio = bioPrice(l);
		const here = pantry.priceAt(l.product_id, l.store_id, bio, onList(l));
		const best = pantry.pricesOf(l.product_id, bio, onList(l))[0];
		if (!here || !best || best.store_id === l.store_id || best.price >= here.price - 0.05) return null;
		const p = pantry.product(l.product_id)!;
		return { seen: !!(best.seen || here.seen), store: pantry.store(best.store_id)?.name ?? 'elders', save: (here.price - best.price) * (l.qty / p.pack) };
	};
	/** Kort geleden duurder geworden bij deze winkel: dan was de oude prijs … */
	const dearer = (l: Line) => {
		const c = l.product_id && !offerOf(l) ? pantry.changeAt(l.product_id, l.store_id, bioPrice(l)) : null;
		return c && c.diff > 0 && dayOf(c.since) >= addDaysISO(todayISO(), -21) ? c : null;
	};
	const offerOf = (l: Line) => {
		if (!l.product_id) return null;
		const pr = pantry.priceAt(l.product_id, l.store_id, bioPrice(l), onList(l));
		return pr?.is_offer ? pr : null;
	};
	/** Voordeliger als je er meer neemt dan nu op de lijst staat. */
	const moreOf = (l: Line) => (l.product_id ? pantry.moreDeal(l.product_id, l.store_id, bioPrice(l), onList(l)) : null);
	const visibleLines = $derived(groups.flatMap((g) => g.items));
	const total = $derived(visibleLines.reduce((s, l) => s + (costOf(l) ?? 0), 0));
	const priced = $derived(visibleLines.filter((l) => costOf(l) !== null).length);

	// ---------- bezorgwinkels ----------
	const deliveryOf = (l: Line) => (l.store_id && pantry.store(l.store_id)?.kind === 'bezorg' ? shopping.nextDelivery(l.store_id) : null);
	// Alleen wat een gepland gerecht eerder nodig heeft, moet je zelf halen. Minimumvoorraad en eigen items gaan in het mandje.
	const tooLate = (l: Line) => { const d = deliveryOf(l); return d ? !!l.due && l.due < d.date : false; };
	const fmtDeadline = (d: Date) => d.toLocaleDateString('nl-NL', { weekday: 'short' }) + ' ' + d.toLocaleTimeString('nl-NL', { hour: '2-digit', minute: '2-digit' });
	const activeDelivery = $derived(activeStore?.kind === 'bezorg' ? shopping.nextDelivery(activeStore.id) : null);
	const orderTotal = (sid: string, date: string) =>
		shopping.orders.filter((o) => o.store_id === sid && o.date === date).flatMap((o) => o.items).reduce((s, i) => s + (i.product_id && i.qty ? (pantry.costOf(i.product_id, i.qty, sid) ?? 0) : 0), 0);
	const basketSum = $derived(activeStore && activeDelivery ? orderTotal(activeStore.id, activeDelivery.date) : 0);
	// Wat er straks in de bestelling zit: het mandje plus wat er nog in moet
	const orderLines = $derived(activeStore && activeDelivery ? now.filter((l) => l.store_id === activeStore.id && !tooLate(l)) : []);
	const orderSum = $derived(basketSum + orderLines.reduce((s, l) => s + (costOf(l) ?? 0), 0));
	const orderShort = $derived(activeStore?.min_order ? activeStore.min_order - orderSum : 0);
	let fillOpen = $state(false);
	let planOpen = $state(false);
	const activePlan = $derived(activeStore ? shopping.planOf(activeStore) : null);
	const activeBasket = $derived(activeStore && activeDelivery ? shopping.basketOf(activeStore.id, activeDelivery.date) : []);
	const undecided = $derived(ready && activeStore && activePlan ? shopping.undecided(activeStore) : []);
	const chosenDay = $derived(!!activeDelivery && activeStore?.chosen_delivery === activeDelivery.date);
	let cancelOpen = $state(false);
	async function cancelDelivery() {
		const st = activeStore;
		if (!st || !activeDelivery) return;
		const n = activeBasket.length;
		await shopping.cancelDelivery(st, activeDelivery.date);
		toast.show(`Bezorging geannuleerd${n ? `. Haal de producten ook uit je mandje bij ${st.name}` : ''}`, 'ok', n ? 8000 : 4000);
	}
	// Deadline voorbij zonder dat alles is afgevinkt
	const missed = $derived(ready ? pantry.stores.filter((s) => store === 'alle' || s.id === store).map((s) => shopping.missedOf(s)).find((x) => !!x) : undefined);
	let missedOpen = $state(false);
	let notOrdered = $state<string[]>([]);
	async function settle(ordered: boolean) {
		const m = missed;
		if (!m) return;
		missedOpen = false;
		const got = ordered ? m.lines.filter((l) => !notOrdered.includes(l.key)) : [];
		await run('missed', () => shopping.settleMissed(m.store, m.date, got));
		if (!error) toast.show(got.length ? `${got.length} onderweg met ${m.store.name}` : 'Alles staat bij je gewone winkels');
	}
	// Bestelling bij de winkel zelf afgerond
	const placed = $derived(!!activePlan?.placed);
	let placeOpen = $state(false);
	let placeLines = $state<Line[]>([]);
	function askPlaced() {
		placeLines = [...orderLines];
		notOrdered = [];
		placeOpen = true;
	}
	async function placeOrder() {
		const st = activeStore;
		const d = activeDelivery;
		if (!st || !d) return;
		placeOpen = false;
		await run('place', () => shopping.placeOrder(st, d.date, placeLines.filter((l) => !notOrdered.includes(l.key)), placeLines.filter((l) => notOrdered.includes(l.key))));
		if (!error) toast.show(`Genoteerd: besteld bij ${st.name}, komt ${fmtDate(d.date)}`);
	}
	async function copyList() {
		const text = orderLines.map((l) => [qtyText(l, true), l.name].filter(Boolean).join(' ')).join('\n');
		try {
			await navigator.clipboard.writeText(text);
			toast.show(`${orderLines.length} ${orderLines.length === 1 ? 'product' : 'producten'} gekopieerd`);
		} catch {
			toast.show('Kopiëren lukte niet', 'warn');
		}
	}
	let missing = $state<string[]>([]);
	async function confirmDelivered() {
		deliverOpen = false;
		await run('deliver', async () => {
			const gone = deliverItems.filter((i) => missing.includes(i.id));
			await shopping.delivered(deliverItems.filter((i) => !missing.includes(i.id)));
			for (const i of gone) await shopping.unorder(i);
			toast.show(`${deliverItems.length - gone.length} ${kitchen.stockOn ? 'in je voorraad gezet' : 'afgevinkt'}${gone.length ? `, ${gone.length} ontbrak en staat weer op de lijst` : ''}`);
		});
	}
	let deliverOpen = $state(false);
	let deliverDate = $state('');
	let deliverItems = $state<ShoppingItem[]>([]);
	let deliverLabel = $state('');

	async function tap(l: Line) {
		const d = deliveryOf(l);
		if (d && !tooLate(l)) return run(l.key, () => shopping.order(l, l.store_id!, d.date));
		routes.record(l.store_id, l.category as Category);
		const known = new Set(shopping.done.map((x) => x.item.id));
		await run(l.key, () => shopping.check(l));
		askPrice(l, known);
		// In een winkel aan het afvinken zonder ronde? Bied hem één keer per winkel aan.
		if (!error && !priceOpen && l.store_id && !offered.has(l.store_id) && pantry.store(l.store_id)?.kind === 'winkel' && !shopping.tripAt(l.store_id) && shopping.online && now.some((x) => x.store_id === l.store_id)) {
			offered.add(l.store_id);
			const sid = l.store_id;
			toast.show(`Ben je aan het winkelen bij ${pantry.store(sid)?.name}?`, 'ok', 7000, { label: 'Start ronde', run: () => { store = sid; run('trip', () => shopping.startTrip(sid)); } });
		}
	}
	// Schaplabel scannen: afvinken vanuit het scherm met de camera
	let labelOpen = $state(false);
	async function tick(l: Line): Promise<ShoppingItem | null> {
		routes.record(l.store_id, l.category as Category);
		const known = new Set(shopping.done.map((x) => x.item.id));
		await shopping.check(l);
		return shopping.done.find((x) => !x.pending && x.item.product_id === l.product_id && !known.has(x.item.id))?.item ?? null;
	}
	const offered = new Set<string>();
	// Prijs invullen zonder af te vinken
	let priceLine = $state<Line | null>(null);
	let priceLineOpen = $state(false);
	async function allInBasket() {
		const lines = [...orderLines];
		await run('basket', async () => { for (const l of lines) await shopping.order(l, l.store_id!, deliveryOf(l)!.date); });
	}
	/** Alleen als het huishouden dat wil, en als er internet is. */
	let priceItem = $state<ShoppingItem | null>(null);
	let priceOpen = $state(false);
	function askPrice(l: Line, known: Set<string>) {
		// Wat een gewogen stuk kostte, staat pas op het etiket: dat komt bij het scannen.
		const w = l.product_id ? pantry.product(l.product_id) : undefined;
		if (w && pantry.isWeighed(w)) return;
		if (!kitchen.pricesOn || !kitchen.prefs.price_on_check || !shopping.online || !l.product_id || !auth.canEdit) return;
		const it = shopping.done.find((x) => !x.pending && x.item.product_id === l.product_id && !known.has(x.item.id))?.item;
		if (!it) return;
		priceItem = it;
		priceOpen = true;
	}
	const toggleShopper = (id: string) => { const st = activeStore; if (st) return run('who', () => shopping.setShoppers(st, st.shoppers?.includes(id) ? st.shoppers.filter((x) => x !== id) : [...(st.shoppers ?? []), id])); };
	const fairShopper = () => { const st = activeStore; if (st) return run('who', async () => { const id = await shopping.fairShopper(); if (id) await shopping.setShoppers(st, [id]); }); };

	let menuFor = $state<string>('');
	// Aantal verpakkingen in het menu van een regel
	let packs = $state(1);
	const packOf = (l: Line) => (l.product_id ? (pantry.product(l.product_id)?.pack ?? 0) : 0);
	const packsOf = (l: Line) => (packOf(l) && l.qty ? Math.max(1, Math.round(l.qty / packOf(l))) : 1);
	const packText = (l: Line, n: number) => { const p = pantry.product(l.product_id ?? '')!; return p.pack > 1 || p.unit !== 'st' ? fmtPacks(p, n) : fmtQty(p.unit, n); };
	const inBasket = (l: Line) => !!deliveryOf(l) && !tooLate(l);
	function openMenu(l: Line) {
		menuFor = menuFor === l.key ? '' : l.key;
		packs = packsOf(l);
	}
	async function buyPacks(l: Line) {
		const qty = packs * packOf(l);
		menuFor = '';
		if (inBasket(l)) return run(l.key, () => shopping.order({ ...l, qty }, l.store_id!, deliveryOf(l)!.date));
		routes.record(l.store_id, l.category as Category);
		return run(l.key, () => shopping.check(l, qty));
	}
	function listPacks(l: Line) {
		menuFor = '';
		return run(l.key, () => shopping.setQty(l, packs * packOf(l)));
	}

	// ---------- niet op voorraad ----------
	let outOpen = $state(false);
	let outLine = $state<Line | null>(null);
	let outStore = $state('');
	let outProduct = $state('');
	const outStores = $derived(pantry.stores.filter((s) => s.kind === 'winkel' && s.id !== outLine?.store_id).map((s) => ({ s, n: now.filter((l) => l.store_id === s.id).length })).sort((a, b) => b.n - a.n));
	const outSubs = $derived.by(() => { const p = outLine?.product_id ? pantry.product(outLine.product_id) : undefined; return p ? pantry.subsFor(p) : []; });
	function openOut(l: Line) {
		menuFor = '';
		outLine = l;
		outStore = '';
		outProduct = l.product_id ?? '';
		outOpen = true;
	}
	/** Wat het gekozen product bij deze winkel kost, als die prijs bekend is. */
	function outCost(storeId: string) {
		const p = pantry.product(outProduct);
		const s = outLine && p ? shopping.swap(outLine, p, storeId) : null;
		return s?.price && s.price.store_id === storeId ? `${s.price.seen ? '± ' : ''}${fmtEuro(s.price.price * s.packs)}` : '';
	}
	/** Een ander product: is er nog geen winkel gekozen, dan alvast de winkel van dat product. */
	function pickOut(p: Product) {
		outProduct = p.id;
		if (!outStore && p.id !== outLine?.product_id && outStores.some((x) => x.s.id === p.store_id)) outStore = p.store_id!;
	}
	async function saveOut() {
		if (!outLine || !outStore) return;
		const l = outLine;
		outOpen = false;
		await run(l.key, () => shopping.elsewhere(l, outStore, outProduct || null));
		if (error) return;
		const from = l.store_id;
		const to = outStore;
		const p = l.product_id ? pantry.product(l.product_id) : undefined;
		const n = p && from && auth.canEdit ? (p.out_counts?.[from] ?? 0) + 1 : 0;
		if (p && from && n) await run(l.key, () => pantry.patchProduct(p.id, { out_counts: { ...(p.out_counts ?? {}), [from]: n } }));
		// Vaker op bij de vaste winkel: stel voor om te wisselen.
		if (p && n >= 2 && p.store_id === from) toast.show(`${p.name} was al ${n}× op bij ${pantry.store(from)?.name}`, 'ok', 10000, { label: `Voortaan ${pantry.store(to)?.name}`, run: () => run(l.key, () => pantry.patchProduct(p.id, { store_id: to })) });
		else toast.show(`${pantry.product(outProduct)?.name ?? l.name} staat nu op de lijst van ${pantry.store(to)?.name}`);
	}
	const outHere = $derived(activeStore ? shopping.outAt(activeStore.id) : []);

	// ---------- winkelronde ----------
	const trip = $derived(shopping.tripAt(activeStore?.id));
	const others = $derived(shopping.openTrips.filter((t) => t.id !== trip?.id && t.shoppers.some((m) => m !== auth.member?.id)));
	const who = (t: Trip) => { const n = [...t.shoppers].sort((a, b) => Number(b === auth.member?.id) - Number(a === auth.member?.id)).map((m) => (m === auth.member?.id ? 'Jij' : (kitchen.member(m)?.name ?? ''))).filter(Boolean); return n.length > 1 ? `${n.slice(0, -1).join(', ')} en ${n.at(-1)}` : (n[0] ?? 'Iemand'); };
	const iShop = $derived(!!trip?.shoppers.includes(auth.member?.id ?? ''));
	$effect(() => { if (iShop && !copy) return stayAwake(); });
	let gearOpen = $state(false);
	async function finish(t: Trip) {
		const left = now.filter((l) => l.store_id === t.store_id && l.state !== 'weg').length;
		await run('trip', async () => {
			const n = await shopping.finishTrip(t);
			toast.show(`Klaar bij ${pantry.store(t.store_id)?.name}: ${n} ${n === 1 ? 'product' : 'producten'}${left ? `, ${left} niet gehaald` : ''}`);
		});
	}
	// Van de lijst halen terwijl een ander daar winkelt: misschien ligt het al in de kar.
	let rmOpen = $state(false);
	let rmLine = $state<Line | null>(null);
	function remove(l: Line) {
		menuFor = '';
		const t = shopping.tripAt(l.store_id);
		if (t && t.shoppers.some((m) => m !== auth.member?.id)) {
			rmLine = l;
			rmOpen = true;
			return;
		}
		return run(l.key, () => removeNow(l));
	}
	async function removeNow(l: Line) {
		await shopping.removeManual(l.manual!.id);
		await shopping.accept(l.store_id, l.product_id);
	}
	// Bio kan een eigen product zijn (bio-variant) of alleen een bio-prijs bij hetzelfde product.
	const bioPrice = (l: Line) => !!l.product_id && pantry.wantsBio(l.product_id, l.bio) && pantry.hasBioPrice(l.product_id);
	const isBio = (l: Line) => { const p = l.product_id ? pantry.product(l.product_id) : undefined; return !!p && (pantry.isBio(p) || bioPrice(l)); };
	const bioPossible = (l: Line) => {
		const p = l.product_id ? pantry.product(l.product_id) : undefined;
		return !!p && !l.manual && (!!p.bio_of || !!pantry.bioVariant(p) || pantry.hasBioPrice(p.id));
	};
	// ---------- één regel onder de naam; alles voluit staat onder ⋯ ----------
	const overText = (l: Line) => { if (!kitchen.stockOn) return ''; const p = l.product_id ? pantry.product(l.product_id) : undefined; return p && l.over && l.over > 1e-6 ? `${fmtQty(p.unit, l.over)} blijft over` : ''; };
	const storeOf = (id: string | null) => pantry.store(id)?.name ?? 'een andere winkel';
	const storeName = (l: Line) => pantry.store(l.store_id)?.name ?? '';
	/** Korte labels, het belangrijkste eerst: wat niet past, valt weg. */
	function tagsOf(l: Line): { kind: string; text: string }[] {
		const out: { kind: string; text: string }[] = [];
		const add = (kind: string, text: string | null | undefined | false) => { if (text) out.push({ kind, text }); };
		const change = !l.state && shopping.changeOf(l);
		const offer = offerOf(l);
		const more = moreOf(l);
		const cheap = cheaperElsewhere(l);
		add('late', deliveryOf(l) && tooLate(l) && 'zelf halen');
		add('new', change && (change === 'nieuw' ? 'nieuw' : `${change} nodig`));
		add('bio', isBio(l) && 'BIO');
		add('via', l.moved?.similar && 'soortgelijk');
		add('offer', offer && (offer.offer_text && offer.offer_text.length <= 16 ? offer.offer_text : 'actie'));
		add('offer', more && `vanaf ${minPacks(more)}: ${fmtEuro(more.price)}`);
		add('late', dearer(l) && 'duurder');
		add('via', store === 'alle' && deliveryOf(l) && !tooLate(l) && `via ${storeName(l)}`);
		add('cheaper', cheap && `${cheap.store} −${fmtEuro(cheap.save)}`);
		add('late', l.product_id && pantry.wasteOf(l.product_id) && 'vaak weggegooid');
		return out;
	}
	const restOf = (l: Line) => [store === 'alle' && !(deliveryOf(l) && !tooLate(l)) ? storeName(l) : '', ...l.reasons, overText(l)].filter(Boolean).join(' · ');
	const wasteText = (l: Line) => { const p = l.product_id ? pantry.product(l.product_id) : undefined; const h = p && pantry.wasteOf(p.id); return h ? `${h.times}× weggegooid in 3 maanden, samen ${fmtQty(p.unit, h.qty)}. ${kitchen.wasteTip(p)}` : ''; };
	function detailsOf(l: Line): string[] {
		const offer = offerOf(l);
		const more = moreOf(l);
		const cheap = cheaperElsewhere(l);
		const late = deliveryOf(l) && tooLate(l);
		return [
			l.name.length > 22 ? l.name : '',
			l.moved?.insteadOf ? `In plaats van ${l.moved.insteadOf}` : '',
			l.moved?.similar ? `Huismerk van ${storeOf(l.moved.from)}. Neem hier iets soortgelijks.` : l.moved?.from ? `Normaal bij ${storeOf(l.moved.from)}` : '',
			l.need && qtyText(l, true) !== qtyText(l) ? `Genoeg: ${qtyText(l, true)}` : '',
			l.reasons.length ? `Waarom op de lijst: ${l.reasons.join(' · ')}` : '',
			overText(l),
			late ? 'Nodig vóór de bezorging. Afvinken is zelf halen.' : deliveryOf(l) ? `Via ${storeName(l)}, bezorgt ${fmtDate(deliveryOf(l)!.date)}` : '',
			offer ? `Aanbieding: ${offerTerms(offer, todayISO()).replace(/^aanbieding, /, '')}` : '',
			more ? `${fmtEuro(more.price)} per stuk: ${offerTerms(more, todayISO())}` : '',
			dearer(l) ? `Duurder, was ${fmtEuro(dearer(l)!.from)}` : '',
			cheap ? `${fmtEuro(cheap.save)} goedkoper bij ${cheap.store}${cheap.seen ? ', volgens anderen' : ''}` : '',
			wasteText(l)
		].filter(Boolean);
	}
	let otherOpen = $state(false);
	let otherLine = $state<Line | null>(null);
	async function toggleBio(l: Line) {
		menuFor = '';
		const p = l.product_id ? pantry.product(l.product_id) : undefined;
		if (!p) return;
		const want = !isBio(l);
		// Bij een bio-variant geldt de keuze voor het paar: het gewone product en de bio-variant.
		const pair = [p, p.bio_of ? pantry.product(p.bio_of) : pantry.bioVariant(p)].filter((x) => !!x);
		const name = (p.bio_of ? pantry.product(p.bio_of)?.name : p.name) ?? p.name;
		await run(l.key, async () => {
			for (const x of pair) await pantry.patchProduct(x.id, { bio_pref: want ? 'ja' : 'nee' });
			for (const x of pair) await shopping.accept(l.store_id, x.id);
		});
		toast.show(want ? `${name} voortaan biologisch` : `${name} voortaan niet biologisch`);
	}
	async function moveStore(l: Line, sid: string | null) {
		menuFor = '';
		await run(l.key, async () => {
			if (l.manual) await shopping.moveManual(l.manual.id, sid);
			else if (l.meals && !l.product_id) await shopping.toStore(l, sid);
			else if (l.product_id) await pantry.patchProduct(l.product_id, { store_id: sid });
			await shopping.accept(l.store_id, l.product_id);
		});
	}

	let compareOpen = $state(false);
	const plan = $derived(ready ? shopping.listPlan : null);
	/** Wat een winkelkeuze scheelt, voor zover we de prijzen kennen. */
	const planText = (rows: ReturnType<typeof shopping.preview>) => {
		const x = planSum(rows);
		return x.diff === null || Math.abs(x.diff) < 0.005 ? '' : `${x.known === x.moved ? '' : '± '}${fmtEuro(Math.abs(x.diff))} ${x.diff < 0 ? 'goedkoper' : 'duurder'}`;
	};
	const planRows = $derived(plan ? shopping.preview(plan) : []);
	const planDiff = $derived(planText(planRows));
	/** Huismerken die niet meegaan: hoeveel, en bij welke winkel ze blijven. */
	const planStays = $derived.by(() => {
		const own = planRows.filter((x) => x.own);
		const at = [...new Set(own.map((x) => x.from.store_id))];
		return own.length ? `${own.length === 1 ? '1 huismerk blijft' : `${own.length} huismerken blijven`} bij ${at.length === 1 && pantry.store(at[0]) ? pantry.store(at[0])!.name : 'de eigen winkel'}` : '';
	});
	// In een winkel kijken en de rest daar ook willen halen: één tik.
	const restHere = $derived.by(() => {
		if (!ready || plan || !auth.canEdit || activeStore?.kind !== 'winkel') return null;
		const rows = shopping.preview({ to: activeStore.id });
		const n = rows.filter((x) => x.moved).length;
		return n ? { n, diff: planText(rows) } : null;
	});
	let priceFor = $state<string>('');
	let priceText = $state('');
	async function savePaid(item: ShoppingItem) {
		const n = Number(priceText.replace(',', '.').replace('€', '').trim());
		if (!(n >= 0) || !priceText.trim()) return;
		await run(item.id, () => shopping.setPaid(item, n));
		priceFor = '';
		priceText = '';
	}

	// ---------- zonder voorraad ----------
	const mealsOf = (l: Line) => l.meals ?? l.manual?.meals ?? null;
	/** Al in huis: van de lijst, met een weg terug. */
	async function had(l: Line) {
		menuFor = '';
		await run(l.key, () => shopping.had(l));
		if (!error) toast.show(`${l.name}: heb je al`, 'ok', 7000, { label: 'Ongedaan', run: () => { const x = shopping.done.find((y) => y.item.source === 'thuis' && y.item.name === l.name); if (x) run(x.item.id, () => shopping.uncheck(x.item, x.pending)); } });
	}
	/** Thuis loop je de kast na; in de winkel is die knop alleen maar in de weg. */
	const quickHad = (l: Line) => !kitchen.stockOn && !!mealsOf(l) && !l.state && !shopping.openTrips.length;
	const stapleNames = (l: Line) => { const p = l.product_id ? pantry.product(l.product_id) : undefined; return p ? [pantry.nameOf(p), p.name] : [l.name]; };
	async function always(l: Line) {
		menuFor = '';
		const names = stapleNames(l);
		await run(l.key, () => kitchen.setStaple(names, true));
		if (!error) toast.show(`${l.name} staat altijd in de kast`, 'ok', 7000, { label: 'Ongedaan', run: () => run(l.key, () => kitchen.setStaple(names, false)) });
	}
	let staplesOpen = $state(false);
	/** Deze keer toch nodig: op de lijst als los item, de volgende keer weer niet. */
	async function runOut(s: { name: string; product_id: string | null }) {
		await run(`s-${s.name}`, () => shopping.addManual(s.name.charAt(0).toUpperCase() + s.name.slice(1), s.product_id, null, null));
		if (!error) toast.show(`${s.name} staat op je lijst`);
	}
	const staples = $derived(ready && !kitchen.stockOn ? shopping.staples.filter((s) => !now.some((l) => (s.product_id && l.product_id === s.product_id) || l.name.toLowerCase() === s.name.toLowerCase())) : []);

	const doneName = (i: ShoppingItem) => (i.product_id ? (pantry.product(i.product_id)?.name ?? i.name) : i.name);
</script>

<svelte:head><title>Boodschappen · Pansist</title></svelte:head>

<main class="page stack">
	<div class="head">
		<div>
		<h1>Boodschappen</h1>
		<div class="sub">{ready ? `${now.length} op de lijst${later.length ? ` · ${later.length} voor later` : ''}${total > 0 ? ` · ± ${fmtEuro(total)}` : ''}` : (auth.household?.name ?? '')}</div>
		</div>
		{#if ready && auth.canEdit}<GearButton label="Instellingen voor de lijst" onclick={() => (gearOpen = true)} />{/if}
	</div>

	{#if !shopping.online}
		<div class="offline" role="status">Geen internet. Je kunt gewoon afvinken; het wordt verwerkt zodra je weer online bent{shopping.waiting.length ? ` (${shopping.waiting.length} wachtend)` : ''}.</div>
	{:else if shopping.waiting.length}
		<div class="note waits" role="status">
			{#if shopping.flushing}Bezig met verwerken van {shopping.waiting.length} {shopping.waiting.length === 1 ? 'boodschap' : 'boodschappen'}…
			{:else}<span>Slecht bereik: {shopping.waiting.length} {shopping.waiting.length === 1 ? 'boodschap wacht' : 'boodschappen wachten'} nog. Je kunt gewoon verder afvinken.</span><button class="btn link" onclick={() => shopping.flush()}>Nu proberen</button>{/if}
		</div>
	{/if}
	{#if shopping.failed.length}
		<section class="error stack" role="alert">
			<strong>Niet verwerkt</strong>
			{#each shopping.failed as f (f.id)}
				<div class="failed">
					<span><strong>{f.name}</strong>: {f.error}</span>
					<button class="btn link" onclick={() => run(f.id, () => shopping.retry(f.id))} disabled={busy === f.id}>Opnieuw</button>
					<button class="btn link" onclick={() => shopping.drop(f.id)}>Weghalen</button>
				</div>
			{/each}
		</section>
	{/if}

	{#if !isConfigured || !auth.member}
		<Empty title="Je lijst is leeg" text="Log in om je boodschappenlijst te gebruiken." />
	{:else if !ready}
		<Loading />
	{:else}
		{#if pantry.stores.length && !controls.low}
			<div class="chips" role="tablist" aria-label="Winkel">
				<button role="tab" aria-selected={store === 'alle'} class={{ on: store === 'alle' }} onclick={() => (store = 'alle')}>Alle ({now.length})</button>
				{#each storeTabs as t (t.id)}
					<button role="tab" aria-selected={store === t.id} class={{ on: store === t.id }} onclick={() => (store = t.id)}>
						{#if t.color}<StoreDot color={t.color} color2={t.color2} />{/if}{t.name} ({t.n}){#each pantry.store(t.id)?.shoppers ?? [] as id (id)}{#if kitchen.member(id)}<Avatar {id} size={20} />{/if}{/each}
					</button>
				{/each}
			</div>
		{/if}

		{#if plan}
			<div class="note trip"><span>{plan.to === CHEAPEST ? 'Zo goedkoop mogelijk' : `Alles bij ${pantry.store(plan.to)?.name}`}{planDiff ? `, ${planDiff}` : ''}{#if planStays}<span class="stays">{planStays}</span>{/if}</span>{#if auth.canEdit}<span class="planbtns"><button class="btn link" onclick={() => (compareOpen = true)}>Wijzig</button><button class="btn link" onclick={() => run('keuze', () => shopping.setListPlan(null))} disabled={busy === 'keuze'}>Terug</button></span>{/if}</div>
		{/if}
		{#if missed && store !== 'alle' && auth.canEdit}
			<div class="card stack missed">
				<div><strong>De deadline van {missed.store.name} is voorbij.</strong> Heb je de bestelling voor {fmtDate(missed.date)} toch geplaatst?</div>
				<div class="sub" style="margin: 0">{missed.lines.length === 1 ? '1 product zat' : `${missed.lines.length} producten zaten`} nog niet in je mandje. Tot je antwoordt, {missed.lines.length === 1 ? 'staat dat' : 'staan die'} weer bij je gewone winkel.</div>
				<div class="tripbtns">
					<button class="btn" onclick={() => settle(false)} disabled={busy === 'missed'}>Nee</button>
					<button class="btn primary" onclick={() => { notOrdered = []; missedOpen = true; }} disabled={busy === 'missed'}>Ja, besteld</button>
				</div>
			</div>
		{/if}
		{#if activeStore?.kind === 'bezorg' && auth.canEdit}
			<div class="card delivery">
				{#if activeDelivery}
					<div><strong>{activeStore.name}</strong> bezorgt <strong>{fmtDate(activeDelivery.date)}</strong>{activePlan?.slot ? `, ${activePlan.slot}` : ''} · {placed && !orderLines.length ? 'aanpassen' : 'bestellen'} vóór {fmtDeadline(activeDelivery.deadline)}</div>
					{#if placed}<div class="placed" role="status">{orderLines.length ? `Besteld. Daarna ${orderLines.length === 1 ? 'kwam er 1 product' : `kwamen er ${orderLines.length} producten`} bij: pas je bestelling bij ${activeStore.name} nog aan, of haal het zelf.` : '✓ Besteld. Geef aan wanneer het bezorgd is.'}</div>{/if}
					{#if activeStore.min_order && kitchen.pricesOn && !(placed && !orderLines.length)}
						<div class="sub" style="margin: 0">In je mandje {fmtEuro(basketSum)}, met de rest van de lijst ± {fmtEuro(orderSum)}. Minimum {fmtEuro(activeStore.min_order)}{orderShort > 0 ? `: nog ${fmtEuro(orderShort)}` : ' ✓'}</div>
						<progress max={activeStore.min_order} value={Math.min(orderSum, activeStore.min_order)} aria-label="Tot het minimum"></progress>
					{/if}
					{#if undecided.length && !placed}<button class="can" onclick={() => (planOpen = true)}>{undecided.length === 1 ? '1 nieuw product kan' : `${undecided.length} nieuwe producten kunnen`} ook mee <span aria-hidden="true">›</span></button>{/if}
					{#if !activePlan}<button class="btn primary" onclick={() => (planOpen = true)}>Bezorging plannen</button>{/if}
					{#if (activePlan || activeBasket.length) && (activeBasket.length || orderLines.length) && !(placed && !orderLines.length)}<button class="btn primary" onclick={askPlaced} disabled={busy === 'place'}>{placed ? 'Ook besteld' : 'Ik heb besteld'}</button>{/if}
					<div class="dbtns">
						{#if activePlan}<button onclick={() => (planOpen = true)}>Planning aanpassen</button>{/if}
						{#if orderLines.length > 1}<button onclick={allInBasket} disabled={busy === 'basket'}>Alles in mandje</button>{/if}
						{#if orderLines.length}<button onclick={copyList}>Lijst kopiëren</button>{/if}
						{#if activeStore.min_order && kitchen.pricesOn}<button onclick={() => (fillOpen = true)}>Aanvullen</button>{/if}
						{#if placed}<button onclick={() => run('place', () => shopping.unplace(activeStore!))} disabled={busy === 'place'}>Toch niet besteld</button>{/if}
						{#if activePlan || chosenDay || activeBasket.length}<button class="rm" onclick={() => (cancelOpen = true)}>Annuleren</button>{/if}
					</div>
					{#if !placed || orderLines.length}<div class="sub" style="margin: 0">{activePlan || orderLines.length ? `Vink aan wat je in het mandje van ${activeStore.name} doet.${kitchen.stockOn ? ' Het gaat pas in je voorraad als het bezorgd is.' : ''}` : `Kies de bezorgdag en kijk na wat er mee mag. Pansist bestelt zelf niets bij ${activeStore.name}.`}</div>{/if}
				{:else}
					<div>Stel onder <strong>Meer → Winkels</strong> de bezorgdagen van {activeStore.name} in, dan houdt Pansist de bestelling en de deadline bij.</div>
				{/if}
			</div>
		{/if}

		{#if store === 'alle' && auth.canEdit}<DeliveryAlerts />{/if}
		{#each others as t (t.id)}
			<div class="note trip"><span>🛒 {who(t)} {t.shoppers.length > 1 ? 'zijn' : 'is'} aan het winkelen bij {pantry.store(t.store_id)?.name}</span>{#if t.store_id !== store}<button class="btn link" onclick={() => (store = t.store_id)}>Bekijk</button>{/if}</div>
		{/each}
		{#if trip}
			<div class="card trip on">
				<div><strong>{who(trip)} {trip.shoppers.length > 1 ? 'zijn' : iShop ? 'bent' : 'is'} aan het winkelen</strong><div class="sub" style="margin: 0">De lijst blijft staan zoals hij is. Wat erbij komt, krijgt het label nieuw.{iShop && canStayAwake() ? ' Je scherm blijft aan.' : ''}</div></div>
				<div class="tripbtns">
					{#if !iShop}<button class="btn small" onclick={() => run('trip', () => shopping.startTrip(trip.store_id))} disabled={busy === 'trip'}>Doe mee</button>{/if}
					{#if !controls.low}<button class="btn primary small" onclick={() => finish(trip)} disabled={busy === 'trip'}>Afronden</button>{/if}
				</div>
			</div>
		{:else if activeStore?.kind === 'winkel' && groups.length && !controls.low}
			<button class="btn" onclick={() => run('trip', () => shopping.startTrip(activeStore.id))} disabled={busy === 'trip'}>Ik ga winkelen bij {activeStore.name}</button>
		{/if}

		{#if restHere && activeStore}
			<button class="btn takeall" onclick={() => run('keuze', () => shopping.setListPlan({ to: activeStore!.id }))} disabled={busy === 'keuze'}><span>Haal de rest ook bij {activeStore.name}</span><span class="sub">{restHere.n} {restHere.n === 1 ? 'product' : 'producten'}{restHere.diff ? `, ${restHere.diff}` : ''}</span></button>
		{/if}

		{#if activeStore?.kind === 'winkel' && auth.canEdit && !controls.low && kitchen.pricesOn}
			<button class="btn scan" onclick={() => (labelOpen = true)}>
				<svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 8V6a2 2 0 0 1 2-2h2M16 4h2a2 2 0 0 1 2 2v2M20 16v2a2 2 0 0 1-2 2h-2M8 20H6a2 2 0 0 1-2-2v-2M8 10h8M8 14h5" /></svg>
				Schaplabel scannen
			</button>
		{/if}

		{#if activeStore?.kind === 'winkel' && groups.length && !trip && kitchen.members.length > 1 && auth.canEdit}
			<div class="whoget" role="group" aria-label="Wie haalt dit?">
				<span>Wie haalt dit?</span>
				{#each kitchen.members as m (m.id)}<button class={{ on: activeStore.shoppers?.includes(m.id) }} aria-pressed={!!activeStore.shoppers?.includes(m.id)} onclick={() => toggleShopper(m.id)} disabled={busy === 'who'}><Avatar id={m.id} size={22} />{m.name}</button>{/each}
				{#if !activeStore.shoppers?.length && kitchen.helpers.length > 1}<button class="fair" onclick={fairShopper} disabled={busy === 'who'}>Eerlijk kiezen</button>{/if}
			</div>
		{/if}

		{#if (dueN.vandaag || dueN.morgen) && !controls.low}
			<div class="chips" role="group" aria-label="Wanneer nodig">
				<button class={{ on: !whenOn }} onclick={() => (when = '')}>Alles</button>
				{#if dueN.vandaag}<button class={{ on: whenOn === 'vandaag' }} onclick={() => (when = 'vandaag')}>Voor vandaag ({dueN.vandaag})</button>{/if}
				{#if dueN.morgen}<button class={{ on: whenOn === 'morgen' }} onclick={() => (when = 'morgen')}>Voor morgen ({dueN.morgen})</button>{/if}
			</div>
		{/if}

		{#if error}<div class="error" role="alert">{error}</div>{/if}

		{#if groups.length === 0}
			<div class="card emptylist">
				<h2>Niets {whenOn ? `voor ${whenOn}` : 'nodig'}{store !== 'alle' ? ' bij deze winkel' : ''}</h2>
				<p class="sub" style="margin: 0">{activeStore?.kind === 'bezorg' && !activePlan ? 'Plan een bezorging, dan zie je wat er van je andere winkels mee kan.' : kitchen.stockOn ? 'Wat je weekmenu nodig heeft en wat onder het minimum komt, verschijnt hier vanzelf.' : 'Zet gerechten in je weekmenu, dan komen de ingrediënten hier vanzelf.'}</p>
			</div>
		{/if}

		{#if activeStore?.kind === 'winkel' && groups.length > 1 && auth.canEdit}
			<p class="route sub">
				{#if routeLearned}
					Op volgorde van jullie {routes.fixed(activeStore.id) ? 'eigen indeling' : 'looproute'} bij {activeStore.name}. <button class="linkish" onclick={() => (routeOpen = true)}>Aanpassen</button>
				{:else}
					Vink af in de volgorde waarin je door de winkel loopt; de lijst leert die volgorde. <button class="linkish" onclick={() => (routeOpen = true)}>Zelf instellen</button>
				{/if}
			</p>
		{/if}

		{#each groups as g (g.id)}
			<section aria-labelledby={`lg-${g.id}`}>
				<h2 class="group" id={`lg-${g.id}`}>{g.name}</h2>
				<ul class="card list">
					{#each g.items as l (l.key)}
						<li>
							<button class="check" onclick={() => tap(l)} disabled={busy === l.key} aria-label={deliveryOf(l) && !tooLate(l) ? `${l.name} in het mandje bij ${pantry.store(l.store_id)?.name}` : `${l.name} afvinken`}>
								<span class={['box', deliveryOf(l) && !tooLate(l) && 'cart']} aria-hidden="true"></span>
							</button>
							<div class="txt">
								<span class="name">{l.name}</span>
								<div class="under">
									<span class="meta">{#if qtyText(l)}<span>{qtyText(l)}</span>{/if}{#each tagsOf(l) as t (t.text)}<span class={t.kind}>{t.text}</span>{/each}{#if restOf(l)}<span class="rest">{restOf(l)}</span>{/if}</span>
									{#if costOf(l) !== null}<span class="cost">{guess(l) ? '± ' : ''}{fmtEuro(costOf(l)!)}</span>{/if}
								</div>
								{#if l.state}
									<div class="choose">
										<span class="late">{l.state === 'weg' ? 'niet meer nodig' : `minder nodig: ${qtyText({ ...l, qty: l.less! })}`}</span>
										<button onclick={() => run(l.key, () => shopping.keep(l))} disabled={busy === l.key} aria-label={`${l.name} laten staan`}>Laten staan</button>
										<button onclick={() => run(l.key, () => shopping.accept(l.store_id, l.product_id))} disabled={busy === l.key} aria-label={l.state === 'weg' ? `${l.name} van de lijst halen` : `${l.name} verlagen`}>{l.state === 'weg' ? 'Verwijderen' : 'Verlagen'}</button>
									</div>
								{/if}
							</div>
							{#if quickHad(l)}<button class="had" onclick={() => had(l)} disabled={busy === l.key} aria-label={`${l.name} heb ik al`}>Heb ik al</button>{/if}
							<button class="x" onclick={() => openMenu(l)} aria-label={`Meer voor ${l.name}`} aria-expanded={menuFor === l.key}>⋯</button>
						</li>
						{#if menuFor === l.key}
							<li class="menu">
								{#if detailsOf(l).length}<div class="details">{#each detailsOf(l) as t (t)}<span>{t}</span>{/each}</div>{/if}
								{#if packOf(l)}
									<div class="amount">
										<span class="sub" style="margin: 0">Aantal</span>
										<button class="pm" onclick={() => (packs = Math.max(1, packs - 1))} disabled={packs <= 1} aria-label="Eén minder">−</button>
										<output>{packText(l, packs)}</output>
										<button class="pm" onclick={() => (packs = Math.min(99, packs + 1))} aria-label="Eén meer">+</button>
									</div>
									{#if packs !== packsOf(l)}
										<div class="amount">
											{#if !(l.manual && inBasket(l))}<button class="go" onclick={() => buyPacks(l)}>{inBasket(l) ? 'Zoveel in het mandje' : 'Zoveel gekocht'}</button>{/if}
											{#if l.manual || packs > packsOf(l)}<button onclick={() => listPacks(l)}>Lijst aanpassen</button>{/if}
										</div>
										{#if packs < packsOf(l)}<span class="sub full" style="margin: 0">{l.manual && inBasket(l) ? '' : 'De rest blijft op de lijst.'}</span>{/if}
									{/if}
								{/if}
								{#if !auth.canEdit && !l.manual}
									<!-- alleen lijst: de vaste winkel van een product blijft zoals hij is -->
								{:else if l.moved}
									<button onclick={() => { menuFor = ''; run(l.key, () => shopping.planLine(l.moved!.of, false)); }}>Toch bij {pantry.store(l.moved.from)?.name ?? 'geen winkel'}</button>
								{:else if plan && plan.stay.includes(l.product_id ?? l.manual?.id ?? '')}
									<button onclick={() => { menuFor = ''; run(l.key, () => shopping.planLine(l.product_id ?? l.manual!.id, true)); }}>{plan.to === CHEAPEST ? 'Weer bij de goedkoopste' : `Ook bij ${pantry.store(plan.to)?.name}`}</button>
								{:else if l.plan}
									<button onclick={() => { menuFor = ''; run(l.key, () => shopping.skipPick(l)); }}>Toch zelf halen{pantry.store(pantry.product(l.product_id!)?.store_id ?? null) ? ` bij ${pantry.store(pantry.product(l.product_id!)!.store_id)!.name}` : ''}</button>
								{:else}
									<span class="sub" style="margin: 0">{l.manual || !l.product_id ? 'Halen bij' : 'Vaste winkel'}:</span>
									{#each pantry.stores as st (st.id)}
										<button class={{ on: l.store_id === st.id }} onclick={() => moveStore(l, st.id)}>{st.name}</button>
									{/each}
									<button class={{ on: !l.store_id }} onclick={() => moveStore(l, null)}>Geen</button>
								{/if}
								{#if mealsOf(l) && !kitchen.stockOn && !l.state}
									{#if !quickHad(l)}<button onclick={() => had(l)}>Heb ik al</button>{/if}
									{#if auth.canEdit}<button onclick={() => always(l)}>Altijd in de kast</button>{/if}
								{/if}
								{#if l.manual?.alt_for_store}<button onclick={() => { menuFor = ''; run(l.key, () => shopping.backToStore(l.manual!)); }}>Toch bij {pantry.store(l.manual.alt_for_store)?.name}</button>{:else if l.manual}<button class="rm" onclick={() => remove(l)}>Van de lijst halen</button>{/if}
								{#if l.product_id && auth.canEdit && kitchen.pricesOn}<button onclick={() => { menuFor = ''; priceLine = l; priceLineOpen = true; }}>Prijs invullen</button>{/if}
								{#if l.store_id && pantry.stores.some((s) => s.kind === 'winkel' && s.id !== l.store_id)}<button onclick={() => openOut(l)}>Niet op voorraad</button>{/if}
								{#if auth.canEdit}<button onclick={() => { menuFor = ''; otherLine = l; otherOpen = true; }}>Iets anders gekocht</button>{/if}
								{#if bioPossible(l) && auth.canEdit}<button onclick={() => toggleBio(l)}>{isBio(l) ? 'Niet BIO' : 'BIO'}</button>{/if}
								{#if !l.manual && l.product_id && auth.canEdit && kitchen.stockOn}<a class="rm" href={resolve('/voorraad')}>Minimum aanpassen bij Voorraad</a>{/if}
							</li>
						{/if}
					{/each}
				</ul>
			</section>
		{/each}

		{#if staples.length && !whenOn && auth.canEdit}
			<div class="staples">
				<button class="sline" onclick={() => (staplesOpen = !staplesOpen)} aria-expanded={staplesOpen}><span>Niet op de lijst, want altijd in de kast: {staples.map((s) => s.name.toLowerCase()).join(', ')}</span><span class="link">{staplesOpen ? 'Sluiten' : 'Aanpassen'}</span></button>
				{#if staplesOpen}
					<ul class="card list">
						{#each staples as s (s.name)}
							<li class="out">
								<div class="txt"><span class="name">{s.name.charAt(0).toUpperCase() + s.name.slice(1)}</span></div>
								<button class="btn link" onclick={() => runOut(s)} disabled={busy === `s-${s.name}`} aria-label={`${s.name} is op, op de lijst`}>Is op</button>
								<button class="btn link" onclick={() => run(`s-${s.name}`, () => kitchen.setStaple([s.name, ...(s.product_id && pantry.product(s.product_id) ? [pantry.product(s.product_id)!.name, pantry.nameOf(pantry.product(s.product_id)!)] : [])], false))} disabled={busy === `s-${s.name}`} aria-label={`${s.name} voortaan op de lijst`}>Niet altijd</button>
							</li>
						{/each}
					</ul>
				{/if}
			</div>
		{/if}

		{#if outHere.length}
			<section aria-labelledby="lg-op">
				<h2 class="group" id="lg-op">Hier niet op voorraad</h2>
				<ul class="card list">
					{#each outHere as i (i.id)}
						<li class="out">
							<div class="txt"><span class="name">{i.name}</span><span class="meta">→ {pantry.store(i.store_id)?.name ?? 'andere winkel'}</span></div>
							<button class="btn link" onclick={() => run(i.id, () => shopping.foundAnyway(i))} disabled={busy === i.id}>Toch gevonden</button>
							<button class="btn link" onclick={() => run(i.id, () => shopping.backToStore(i))} disabled={busy === i.id}>Terug</button>
						</li>
					{/each}
				</ul>
			</section>
		{/if}

		{#if !whenOn}<UsualCard lines={all} {store} />{/if}

		{#if priced > 0}
			<div class="total"><span>Geschat{priced < visibleLines.length ? ` (${priced} van ${visibleLines.length} met prijs)` : ''}</span><strong>{fmtEuro(total)}</strong></div>
		{/if}
		{#if store === 'alle' && !whenOn && now.length && pantry.stores.length > 1 && kitchen.pricesOn}<button class="compare card" onclick={() => (compareOpen = true)}><span>Vergelijk winkels</span><span aria-hidden="true">›</span></button>{/if}

		{#each shopping.orders as o (`${o.store_id}|${o.date}`)}
			<section class="card order">
				<div class="ohead">
					<div><strong>Onderweg · {pantry.store(o.store_id)?.name ?? 'Bezorging'}</strong><div class="sub" style="margin: 0">bezorgt {fmtDate(o.date)} · {o.items.length} {o.items.length === 1 ? 'item' : 'items'}</div></div>
					<button class="btn primary small" onclick={() => { deliverItems = o.items; deliverDate = o.date; missing = []; deliverLabel = `${pantry.store(o.store_id)?.name ?? 'De bestelling'} van ${fmtDate(o.date)}`; deliverOpen = true; }}>Bezorgd</button>
				</div>
				<ul class="olist">
					{#each o.items as i (i.id)}
						<li><span>{i.product_id ? (pantry.product(i.product_id)?.name ?? i.name) : i.name}{i.qty && i.product_id && pantry.product(i.product_id) ? ` · ${fmtQty(pantry.product(i.product_id)!.unit, i.qty)}` : ''}</span>
						<button class="btn link" onclick={() => run(i.id, () => shopping.unorder(i))} disabled={busy === i.id}>Uit mandje</button></li>
					{/each}
				</ul>
			</section>
		{/each}

		{#if later.length}
			<button class="toggle" onclick={() => (showLater = !showLater)} aria-expanded={showLater}>
				{showLater ? '▾' : '▸'} Later kopen ({later.length}) <span class="sub">vers, voor later in de week</span>
			</button>
			{#if showLater}
				<ul class="card list">
					{#each later as l (l.key)}
						<li>
							<button class="check" onclick={() => run(l.key, () => shopping.check(l))} disabled={busy === l.key} aria-label={`${l.name} nu al afvinken`}><span class="box" aria-hidden="true"></span></button>
							<div class="txt">
								<span class="name">{l.name}</span>
								<span class="meta">{qtyText(l)} · vanaf {fmtDate(l.later!)} · {l.reasons.join(' · ')}</span>
							</div>
							<button class="btn link" onclick={() => run(l.key, () => shopping.addManual(l.name, l.product_id, l.qty, l.store_id, null, l.meals))} disabled={busy === l.key} aria-label={`${l.name} nu al op de lijst`}>Nu al</button>
						</li>
					{/each}
				</ul>
			{/if}
		{/if}

		{#if done.length}
			<button class="toggle" onclick={() => (showDone = !showDone)} aria-expanded={showDone}>
				{showDone ? '▾' : '▸'} Afgevinkt ({done.length})
			</button>
			{#if showDone}
				<ul class="card list donelist">
					{#each done as { item, pending } (`${item.id}-${pending}`)}
						<li>
							<span class="box on" aria-hidden="true">✓</span>
							<div class="txt">
								<span class="name">{doneName(item)}</span>
								<span class="meta">{item.qty && item.product_id && pantry.product(item.product_id) && item.source !== 'thuis' ? `${fmtQty(pantry.product(item.product_id)!.unit, item.qty)} · ` : ''}{pending ? 'wacht op internet' : item.source === 'thuis' ? 'had je al' : item.product_id && kitchen.stockOn ? 'in voorraad gezet' : 'gekocht'}</span>
							</div>
							{#if !pending && item.product_id && item.source !== 'thuis' && kitchen.pricesOn}
								{#if priceFor === item.id}
									<form class="paid" onsubmit={(e) => { e.preventDefault(); savePaid(item); }}>
										<input class="input" inputmode="decimal" placeholder="€" bind:value={priceText} aria-label="Betaalde prijs" />
										<button class="btn">OK</button>
									</form>
								{:else if auth.canEdit}
									<button class="btn link" onclick={() => { priceFor = item.id; priceText = ''; }}>{item.price_paid != null ? fmtEuro(item.price_paid) : 'Prijs'}</button>
								{/if}
							{/if}
							<button class="btn link" onclick={() => run(item.id, () => shopping.uncheck(item, pending))} disabled={busy === item.id}>Terug</button>
						</li>
					{/each}
				</ul>
				<button class="btn link" onclick={() => { shopping.hideDone(); showDone = false; }}>Afgevinkte lijst verbergen</button>
			{/if}
		{/if}
	{/if}
	{#if ready && controls.low}
		<Dock label="Knoppen van dit scherm">
			{#if pantry.stores.length || dueN.vandaag || dueN.morgen}
				<button class={['dk', 'grow', 'where', whenOn && 'on']} onclick={() => (whereOpen = true)} aria-haspopup="dialog" aria-label={`Winkel kiezen, nu ${whereName}, ${whereCount}`}>
					<span class="wt"><span class="wx">{whereName}</span><span class="ws">{whereCount}</span></span>
					<svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M5 15l7-7 7 7" /></svg>
				</button>
			{:else}<span class="wt"></span>{/if}
			{#if activeStore?.kind === 'winkel' && auth.canEdit && kitchen.pricesOn}
				<button class="dk" onclick={() => (labelOpen = true)} aria-label="Schaplabel scannen"><svg aria-hidden="true" width="23" height="23" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 8V6a2 2 0 0 1 2-2h2M16 4h2a2 2 0 0 1 2 2v2M20 16v2a2 2 0 0 1-2 2h-2M8 20H6a2 2 0 0 1-2-2v-2M8 10h8M8 14h5" /></svg></button>
			{/if}
			{#if trip}
				<button class="dk on" onclick={() => finish(trip)} disabled={busy === 'trip'}>Afronden</button>
			{:else if activeStore?.kind === 'winkel' && groups.length}
				<button class="dk" onclick={() => run('trip', () => shopping.startTrip(activeStore.id))} disabled={busy === 'trip'} aria-label={`Ik ga winkelen bij ${activeStore.name}`}>Winkelen</button>
			{/if}
			<AddButton label="Iets toevoegen" onclick={openAdd} />
		</Dock>
	{:else if ready}<AddButton label="Iets toevoegen" onclick={openAdd} />{/if}
</main>

<Sheet bind:open={gearOpen} title="Instellingen voor de lijst">{#if gearOpen}<QuickSettings kind="lijst" />{/if}</Sheet>

<Sheet bind:open={deliverOpen} title="Bestelling bezorgd?">
	<div class="stack">
		{#if deliverDate > todayISO()}<div class="note">De bezorging staat pas op {fmtDate(deliverDate)}. Is hij echt al binnen?</div>{/if}
		<p style="margin: 0">Haal het vinkje weg bij wat er niet bij zat. De rest van {deliverLabel} {kitchen.stockOn ? 'gaat naar je voorraad' : 'wordt afgevinkt'}.</p>
		<div class="card">
			{#each deliverItems as i (i.id)}
				<label class={['got', missing.includes(i.id) && 'no']}><input type="checkbox" checked={!missing.includes(i.id)} onchange={() => (missing = missing.includes(i.id) ? missing.filter((x) => x !== i.id) : [...missing, i.id])} />{doneName(i)}</label>
			{/each}
		</div>
		{#if missing.length}<p class="sub" style="margin: 0">Wat ontbrak, komt terug op je lijst.</p>{/if}
		<button class="btn primary" onclick={confirmDelivered}>{missing.length === deliverItems.length ? 'Niets geleverd, alles terug op de lijst' : kitchen.stockOn ? 'In voorraad zetten' : 'Afvinken'}</button>
	</div>
</Sheet>

<Sheet bind:open={priceOpen} title={priceItem ? `Afgevinkt: ${doneName(priceItem)}` : 'Prijs'}>
	{#if priceItem}{#key priceItem.id}<AskPrice item={priceItem} onDone={() => (priceOpen = false)} />{/key}{/if}
</Sheet>

<Sheet bind:open={priceLineOpen} title={priceLine ? `Prijs van ${priceLine.name}` : 'Prijs'}>
	{#if priceLine}{#key priceLine.key}<AskPrice product={priceLine.product_id} storeId={priceLine.store_id} onDone={() => (priceLineOpen = false)} />{/key}{/if}
</Sheet>

<Sheet bind:open={labelOpen} title="Schaplabel scannen">
	{#if labelOpen && activeStore}<LabelScan store={activeStore} lines={now.filter((l) => l.store_id === activeStore.id && l.product_id)} onCheck={tick} />{/if}
</Sheet>

<Sheet bind:open={compareOpen} title="Vergelijk winkels"><CompareStores lines={now} /></Sheet>

<Sheet bind:open={planOpen} title={activeStore ? `Bezorging ${activeStore.name}` : 'Bezorging'}>
	{#if planOpen && activeStore}<PlanDelivery store={activeStore} onDone={(m, ms) => { planOpen = false; toast.show(m, 'ok', ms); }} />{/if}
</Sheet>

<Confirm bind:open={cancelOpen} title="Bezorging annuleren?" text={`De producten gaan terug naar je gewone winkels.${activeBasket.length ? ` Ook wat al in je mandje zit (${activeBasket.length}). Annuleer de bestelling zelf bij ${activeStore?.name}.` : ''}`} confirmLabel="Ja, annuleren" cancelLabel="Nee, terug" danger onConfirm={cancelDelivery} />

<Sheet bind:open={placeOpen} title={`Besteld bij ${activeStore?.name ?? ''}?`}>
	{#if activeStore && activeDelivery}
		<div class="stack">
			{#if activeBasket.length}<p style="margin: 0">{activeBasket.length === 1 ? '1 product zit' : `${activeBasket.length} producten zitten`} al in je mandje.</p>{/if}
			{#if placeLines.length}
				<p style="margin: 0">Dit had je nog niet afgevinkt. Haal het vinkje weg bij wat niet in je bestelling zit; dat haal je dan zelf.</p>
				<div class="card">
					{#each placeLines as l (l.key)}
						<label class={['got', notOrdered.includes(l.key) && 'no']}><input type="checkbox" checked={!notOrdered.includes(l.key)} onchange={() => (notOrdered = notOrdered.includes(l.key) ? notOrdered.filter((x) => x !== l.key) : [...notOrdered, l.key])} />{l.name}</label>
					{/each}
				</div>
			{/if}
			<p class="sub" style="margin: 0">Rond de bestelling eerst af bij {activeStore.name}. Pansist noteert dit alleen en bestelt niets.</p>
			<button class="btn primary" onclick={placeOrder}>Ja, besteld voor {fmtDate(activeDelivery.date)}</button>
		</div>
	{/if}
</Sheet>

<Sheet bind:open={routeOpen} title={`Volgorde bij ${activeStore?.name ?? ''}`}>
	{#if activeStore && routeOpen}<RouteOrder store={activeStore} onDone={(m) => { routeOpen = false; toast.show(m); }} />{/if}
</Sheet>

<Sheet bind:open={missedOpen} title="Wat heb je besteld?">
	{#if missed}
		<div class="stack">
			<p style="margin: 0">Haal het vinkje weg bij wat niet in je bestelling zit. Dat haal je dan zelf.</p>
			<div class="card">
				{#each missed.lines as l (l.key)}
					<label class={['got', notOrdered.includes(l.key) && 'no']}><input type="checkbox" checked={!notOrdered.includes(l.key)} onchange={() => (notOrdered = notOrdered.includes(l.key) ? notOrdered.filter((x) => x !== l.key) : [...notOrdered, l.key])} />{l.name}</label>
				{/each}
			</div>
			<button class="btn primary" onclick={() => settle(true)}>Opslaan</button>
		</div>
	{/if}
</Sheet>

<Sheet bind:open={fillOpen} title="Aanvullen">
	{#if activeStore}<FillOrder store={activeStore} short={orderShort} onClose={() => (fillOpen = false)} />{/if}
</Sheet>

<Sheet bind:open={addOpen} title={activeStore ? `Toevoegen aan ${activeStore.name}` : 'Toevoegen aan je lijst'}>
	{#key addRound}<QuickAdd bind:this={quick} store={store !== 'alle' && store !== 'geen' ? store : null} />{/key}
</Sheet>

<Confirm bind:open={rmOpen} title="Van de lijst halen?" text={`Er wordt nu gewinkeld bij ${pantry.store(rmLine?.store_id ?? '')?.name ?? 'deze winkel'}. Misschien ligt ${rmLine?.name ?? 'dit'} al in de kar.`} confirmLabel="Toch weghalen" danger onConfirm={() => run('rm', () => removeNow(rmLine!))} />

<Sheet bind:open={whereOpen} title="Laat zien">
	<div class="stack">
		{#if pantry.stores.length}
			<div class="pickrows" role="radiogroup" aria-label="Winkel">
				<button role="radio" aria-checked={store === 'alle'} class={{ on: store === 'alle' }} onclick={() => goStore('alle')}><span>Alle winkels</span><span class="n">{now.length}</span></button>
				{#each storeTabs as t (t.id)}
					<button role="radio" aria-checked={store === t.id} class={{ on: store === t.id }} onclick={() => goStore(t.id)}>{#if t.color}<StoreDot color={t.color} color2={t.color2} />{/if}<span>{t.name}</span>{#each pantry.store(t.id)?.shoppers ?? [] as id (id)}{#if kitchen.member(id)}<Avatar {id} size={22} />{/if}{/each}<span class="n">{t.n}</span></button>
				{/each}
			</div>
		{/if}
		{#if dueN.vandaag || dueN.morgen}
			<div class="chips" role="group" aria-label="Wanneer nodig">
				<button class={{ on: !whenOn }} onclick={() => goWhen('')}>Alles</button>
				{#if dueN.vandaag}<button class={{ on: whenOn === 'vandaag' }} onclick={() => goWhen('vandaag')}>Voor vandaag ({dueN.vandaag})</button>{/if}
				{#if dueN.morgen}<button class={{ on: whenOn === 'morgen' }} onclick={() => goWhen('morgen')}>Voor morgen ({dueN.morgen})</button>{/if}
			</div>
		{/if}
	</div>
</Sheet>

<Sheet bind:open={outOpen} title="Niet op voorraad">
	{#if outLine}
		<div class="stack">
			<p style="margin: 0"><strong>{outLine.name}</strong> is op bij {pantry.store(outLine.store_id)?.name}. Waar haal je het?</p>
			<div class="picks" role="radiogroup" aria-label="Winkel">
				{#each outStores as { s, n } (s.id)}
					<button role="radio" aria-checked={outStore === s.id} class={{ on: outStore === s.id }} onclick={() => (outStore = s.id)}><span>{s.name}</span><span class="sub" style="margin: 0">{[outCost(s.id), n ? `al ${n} op de lijst` : ''].filter(Boolean).join(' · ')}</span></button>
				{/each}
			</div>
			{#if outSubs.length}
				<div class="picks" role="radiogroup" aria-label="Product">
					{#each [pantry.product(outLine.product_id!)!, ...outSubs] as p (p.id)}
						<button role="radio" aria-checked={outProduct === p.id} class={{ on: outProduct === p.id }} onclick={() => pickOut(p)}><SwapPrice line={outLine} product={p} storeId={outStore} /></button>
					{/each}
				</div>
			{/if}
			<button class="btn primary" onclick={saveOut} disabled={!outStore}>{outStore ? `Op de lijst van ${pantry.store(outStore)?.name}` : 'Kies een winkel'}</button>
			<p class="sub" style="margin: 0">Vink je het bij de ene winkel af, dan verdwijnt het ook bij de andere.</p>
		</div>
	{/if}
</Sheet>

<Sheet bind:open={otherOpen} title="Iets anders gekocht">
	{#if otherOpen && otherLine}
		{#key otherLine.key}<BoughtOther line={otherLine} onDone={(m, warn) => { otherOpen = false; toast.show(m, warn ? 'warn' : 'ok', warn ? 8000 : 4000); }} />{/key}
	{/if}
</Sheet>

<style>
	.head { display: flex; justify-content: space-between; align-items: flex-start; gap: 12px; }
	.whoget { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; font-size: 14px; }
	.whoget > span:first-child { font-weight: 600; }
	.whoget button { display: inline-flex; align-items: center; gap: 7px; min-height: 44px; padding: 0 13px 0 9px; border-radius: 999px; border: 1px solid var(--line); background: var(--card); color: var(--ink); font: inherit; font-size: 14px; cursor: pointer; }
	.whoget button.on { background: var(--green-soft); border-color: var(--green); color: var(--green-ink); font-weight: 600; }
	.whoget .fair { padding: 0 13px; border-style: dashed; }
	.waits { display: flex; align-items: center; justify-content: space-between; gap: 10px; }
	.failed { display: flex; align-items: center; gap: 10px; }
	.failed > span { flex: 1; min-width: 0; }
	.offline { background: var(--yellow); color: #13251d; border-radius: 12px; padding: 12px 14px; font-size: 14px; font-weight: 600; }
	.chips { display: flex; gap: 8px; overflow-x: auto; scrollbar-width: none; }
	.chips button { flex-shrink: 0; display: inline-flex; align-items: center; gap: 6px; min-height: 36px; padding: 0 14px; border-radius: 999px; border: 1px solid var(--line); background: var(--card); color: var(--ink); font-size: 14px; cursor: pointer; }
	.chips button.on { background: var(--green); border-color: var(--green); color: #fff; font-weight: 600; }
	@media (prefers-color-scheme: dark) { .chips button.on { color: #0d1f16; } }
	.group { font-size: 12px; font-weight: 700; letter-spacing: 0.06em; text-transform: uppercase; color: var(--muted); margin: 6px 0 8px; }
	.where { justify-content: space-between; }
	.wt { flex: 1; min-width: 0; display: flex; flex-direction: column; align-items: flex-start; line-height: 1.25; }
	.wx { max-width: 100%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
	.ws { max-width: 100%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 12px; font-weight: 500; color: var(--muted); }
	.emptylist { text-align: center; }
	.list { list-style: none; margin: 0; padding: 0 6px 0 4px; }
	.list li { display: flex; align-items: center; gap: 4px; border-top: 1px solid var(--line); min-height: 58px; }
	.list li:first-child { border-top: none; }
	.check { width: 48px; height: 48px; flex-shrink: 0; display: grid; place-items: center; border: none; background: none; cursor: pointer; }
	.box { width: 24px; height: 24px; border-radius: 7px; border: 2px solid var(--muted); display: grid; place-items: center; font-size: 14px; font-weight: 700; flex-shrink: 0; }
	.box.on { background: var(--green); border-color: var(--green); color: #fff; margin: 0 12px; }
	.check:hover .box { border-color: var(--green); }
	.txt { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 2px; padding: 8px 0; }
	.name { font-weight: 600; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
	.meta { min-width: 0; font-size: 13px; line-height: 20px; color: var(--muted); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
	.under { display: flex; align-items: baseline; gap: 8px; }
	/* Eén regel hoog: een label dat er niet meer bij past, springt naar een regel die je niet ziet. */
	.under .meta { flex: 1; height: 20px; display: flex; flex-wrap: wrap; align-items: center; align-content: flex-start; gap: 6px; }
	.under .meta > * { flex-shrink: 0; line-height: 16px; }
	.under .meta > .rest { flex: 1 1 56px; min-width: 0; line-height: 20px; overflow: hidden; text-overflow: ellipsis; }
	.details { width: 100%; display: grid; gap: 2px; padding-bottom: 4px; font-size: 14px; line-height: 1.4; }
	.menu { display: flex; flex-wrap: wrap; gap: 6px; align-items: center; padding: 8px 8px 12px 52px !important; min-height: 0 !important; border-top: none !important; }
	.menu button:not(.pm), .menu a { min-height: 32px; padding: 0 10px; border-radius: 999px; border: 1px solid var(--line); background: var(--bg); color: var(--ink); font-size: 13px; cursor: pointer; text-decoration: none; display: inline-flex; align-items: center; }
	.menu button.on { background: var(--green-soft); border-color: var(--green); color: var(--green-ink); font-weight: 600; }
	.menu .rm { color: var(--danger); border-color: transparent; background: none; }
	.menu a.rm { color: var(--green); }
	.amount { display: flex; align-items: center; gap: 8px; width: 100%; }
	.menu .amount button:not(.pm) { min-height: 38px; min-width: 40px; justify-content: center; font-size: 14px; font-weight: 600; }
	.menu .amount .go { background: var(--green); border-color: var(--green); color: #fff; }
	@media (prefers-color-scheme: dark) { .menu .amount .go { color: #0d1f16; } }
	.amount output { min-width: 90px; text-align: center; font-weight: 600; font-size: 14px; }
	.full { width: 100%; }
	.new { font-size: 11px; font-weight: 700; background: var(--green); color: #fff; padding: 2px 7px; border-radius: 999px; }
	@media (prefers-color-scheme: dark) { .new { color: #0d1f16; } }
	.out { padding: 0 8px 0 12px; }
	.out .name { color: var(--muted); }
	.trip { display: flex; justify-content: space-between; align-items: center; gap: 10px; flex-wrap: wrap; }
	.trip.on { border-color: var(--green); }
	.stays { display: block; font-size: 13px; }
	.takeall { flex-direction: column; gap: 0; min-height: 52px; padding: 6px 18px; }
	.takeall .sub { margin: 0; font-size: 13px; font-weight: 400; }
	.planbtns { display: flex; gap: 4px; margin-left: auto; }
	.tripbtns { display: flex; gap: 8px; }
	.picks { display: grid; gap: 8px; }
	.picks button { display: flex; justify-content: space-between; align-items: center; gap: 10px; min-height: 48px; padding: 0 14px; border-radius: 12px; border: 1px solid var(--line); background: var(--card); color: var(--ink); font-size: 16px; font-weight: 600; text-align: left; cursor: pointer; }
	.picks button.on { border-color: var(--green); background: var(--green-soft); color: var(--green-ink); }
	.dbtns .rm { color: var(--danger); border-color: transparent; background: none; }
	.can { min-height: 44px; padding: 0 14px; border-radius: 12px; border: none; background: var(--green-soft); color: var(--green-ink); font: inherit; font-weight: 600; text-align: left; cursor: pointer; display: flex; justify-content: space-between; align-items: center; }
	.missed { border-color: var(--yellow); }
	.placed { font-weight: 600; color: var(--green-ink); }
	.choose { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; margin-top: 4px; }
	.choose .late { margin-right: 100%; white-space: nowrap; }
	.choose button { min-height: 40px; padding: 0 13px; border-radius: 999px; border: 1px solid var(--line); background: var(--bg); color: var(--ink); font: inherit; font-size: 14px; font-weight: 600; cursor: pointer; }
	.dbtns { display: flex; flex-wrap: wrap; gap: 8px; }
	.dbtns button { min-height: 38px; padding: 0 14px; border-radius: 999px; border: 1px solid var(--line); background: var(--bg); color: var(--ink); font-size: 14px; font-weight: 600; cursor: pointer; }
	progress { width: 100%; height: 6px; accent-color: var(--green); }
	.got { display: flex; gap: 12px; align-items: center; min-height: 48px; font-weight: 600; }
	.got input { width: 24px; height: 24px; accent-color: var(--green); flex-shrink: 0; }
	.got.no { color: var(--muted); text-decoration: line-through; }
	.x { width: 40px; height: 40px; border: none; background: none; color: var(--muted); font-size: 22px; cursor: pointer; }
	.toggle { border: none; background: none; color: var(--ink); font-weight: 600; font-size: 15px; text-align: left; padding: 8px 0; cursor: pointer; display: flex; gap: 6px; align-items: baseline; }
	.cost { font-size: 14px; font-weight: 600; color: var(--muted); white-space: nowrap; }
	.bio { font-size: 11px; font-weight: 700; background: #e3f1d8; color: #2f5c12; padding: 2px 7px; border-radius: 999px; }
	.offer { font-size: 11px; font-weight: 700; background: #fdf0d2; color: #8a5300; padding: 2px 7px; border-radius: 999px; }
	.cheaper { font-size: 11px; font-weight: 700; background: var(--green-soft); color: var(--green-ink); padding: 2px 7px; border-radius: 999px; }
	.total { display: flex; justify-content: space-between; align-items: baseline; padding: 4px 4px 0; color: var(--muted); }
	.scan { display: flex; align-items: center; justify-content: center; gap: 9px; }
	.compare { width: 100%; min-height: 48px; padding: 6px 16px; display: flex; align-items: center; justify-content: space-between; gap: 10px; color: var(--ink); font: inherit; font-size: 15px; text-align: left; cursor: pointer; }
	.total strong { color: var(--ink); font-size: 18px; }
	.paid { display: grid; grid-template-columns: 70px auto; gap: 4px; }
	.paid .input { min-height: 38px; padding: 0 8px; font-size: 15px; }
	.paid .btn { min-height: 38px; padding: 0 10px; }
	.box.cart { border-style: dashed; border-color: var(--green); }
	.via { font-size: 11px; font-weight: 600; color: var(--green-ink); background: var(--green-soft); padding: 2px 7px; border-radius: 999px; }
	.late { font-size: 11px; font-weight: 700; color: #8a5300; background: #fdf0d2; padding: 2px 7px; border-radius: 999px; }
	.delivery { display: flex; flex-direction: column; gap: 6px; font-size: 15px; line-height: 1.45; border-color: var(--green); }
	.order { display: flex; flex-direction: column; gap: 8px; border-color: var(--green); }
	.ohead { display: flex; justify-content: space-between; align-items: center; gap: 10px; }
	.small { min-height: 40px; padding: 0 14px; }
	.olist { list-style: none; margin: 0; padding: 0; }
	.olist li { display: flex; justify-content: space-between; align-items: center; gap: 8px; border-top: 1px solid var(--line); min-height: 42px; font-size: 15px; }
	.donelist .name { text-decoration: line-through; color: var(--muted); font-weight: 500; }
	.route { margin: 0; font-size: 13px; }
	.linkish { border: none; background: none; padding: 0; font: inherit; color: var(--green); text-decoration: underline; cursor: pointer; }
	.had { align-self: center; flex-shrink: 0; min-height: 44px; padding: 0 10px; border: 1px solid var(--line); border-radius: 12px; background: none; color: var(--green-ink); font-size: 14px; font-weight: 600; cursor: pointer; }
	.sline { display: flex; align-items: center; justify-content: space-between; gap: 12px; width: 100%; min-height: 44px; padding: 4px 0; border: none; background: none; color: var(--muted); font-size: 14px; line-height: 1.4; text-align: left; cursor: pointer; }
	.sline .link { flex-shrink: 0; color: var(--green); font-weight: 600; }
</style>
