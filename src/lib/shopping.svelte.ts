import type { RealtimeChannel } from '@supabase/supabase-js';
import { supabase, settled } from './supabase';
import { auth, friendlyError } from './auth.svelte';
import type { Batch, DeliveryPlan, Price, Product, StockNow, Store } from './types';
import { packsFor } from './offers';
import { convert } from './substitutes';
import { pantry } from './pantry.svelte';
import { kitchen } from './kitchen.svelte';
import { addDaysISO, daysUntil, todayISO } from './format';
import { clock } from './clock.svelte';
import { readSnapshot, saveSnapshot } from './snapshot';
import { allRows } from './allRows';
import { limits, NoReach, reach } from './reach';
import { toast } from './toast.svelte';
import { onDeleted, without } from './live';
import { rhythmOf, type Rhythm } from './rhythm';
import { CHEAPEST, isActive, onlyElsewhere, type ListPlan } from './listPlan';
import { categoryFromName } from './categorize';
import { fmtIngredientQty } from './ingredients';
import { nameKey } from './useMode';

/** Voor welk gepland gerecht dit is, en hoeveel daarvan. key = zie kitchen.wishes. Alleen zonder voorraad. */
export type ForMeal = { plan: string; key: string; qty: number | null };

export type ShoppingItem = {
	id: string;
	household_id: string;
	product_id: string | null;
	name: string;
	qty: number | null;
	unit: string | null;
	store_id: string | null;
	/** thuis = had je al, niet gekocht. */
	source: 'handmatig' | 'auto' | 'thuis';
	meals?: ForMeal[] | null;
	checked_at: string | null;
	checked_by: string | null;
	created_at: string;
	price_paid?: number | null;
	ordered_at?: string | null;
	delivery_date?: string | null;
	/** Was niet op voorraad bij deze winkel en wordt ergens anders gehaald. */
	alt_for_store?: string | null;
};

/** Een ronde bij een winkel. snapshot = wat er bij het begin op de lijst stond. */
export type Trip = {
	id: string;
	store_id: string;
	shoppers: string[];
	snapshot: Record<string, { q: number | null; n: string }>;
	started_at: string;
	finished_at: string | null;
	items: number;
	total: number | null;
};
const TRIP_MAX = 12 * 3600_000; // een ronde die niet is afgerond, telt na 12 uur niet meer
const lineId = (l: { product_id: string | null; manual: ShoppingItem | null; key?: string }) => l.product_id ?? l.manual?.id ?? l.key ?? '';
/** Zo lang geleden gekocht telt nog mee voor wat er gepland staat. */
const MEAL_DAYS = 45;

/** Een regel op de lijst: automatisch berekend of handmatig toegevoegd. */
export type Line = {
	key: string;
	product_id: string | null;
	name: string;
	qty: number | null; // in de eenheid van het product (of vrije eenheid bij handmatig)
	unit: string | null;
	store_id: string | null;
	category: string;
	reasons: string[];
	later: string | null; // vanaf deze datum kopen (verse producten voor later in de week)
	needBy: string; // eerste dag waarop het nodig is
	due: string | null; // eerste geplande dag die dit nodig heeft; null = alleen voor de minimumvoorraad of zelf toegevoegd
	manual: ShoppingItem | null;
	over?: number; // wat er van een vers product overblijft na het koken
	bio?: boolean; // minstens één gerecht vraagt dit biologisch
	plan?: boolean; // gaat mee met een geplande bezorging, maar heeft een andere vaste winkel
	/** Tijdens een ronde blijft de lijst staan: niet meer nodig, of minder dan bij het begin. */
	state?: 'weg' | 'minder';
	less?: number; // zoveel is er nog nodig bij 'minder'
	/** Door de winkelkeuze voor deze keer verplaatst. of = het product of eigen item waar het om gaat. */
	/** Zonder voorraad: voor welke gerechten, met n = de hoeveelheid in de eenheid van deze regel. */
	meals?: (ForMeal & { n: number })[];
	/** Zoveel is er echt nodig, zonder naar hele pakken af te ronden. */
	need?: number;
	/** Hele pakken in de eenheid van het product waar de regel om begon. */
	full?: number;
	/** Een losse hoeveelheid in meer eenheden, zoals "2 + 100 g". */
	text?: string;
	moved?: { of: string; from: string | null; /** Een ander product uit dezelfde groep. */ insteadOf?: string; /** Huismerk van de andere winkel: daar iets soortgelijks nemen. */ similar?: boolean };
};

/** Een bezorging waar producten van andere winkels mee mogen. */
type Route = { store: string; date: string; has: (p: Product) => boolean };

export type DeliveryAlert = { store: Store; kind: 'deadline' | 'bezorgd' | 'voorbij'; date: string; deadline?: Date; open: number; basket: number };

/** Iets wat jullie steeds opnieuw zelf op de lijst zetten. */
export type Usual = Rhythm & { key: string; product_id: string | null; name: string; qty: number | null; unit: string | null; store_id: string | null };
type Bought = Pick<ShoppingItem, 'id' | 'product_id' | 'name' | 'qty' | 'unit' | 'store_id' | 'source' | 'checked_at' | 'alt_for_store'>;
/** De dag op de klok hier, niet in UTC. */
const localDay = (at: string) => new Date(at).toLocaleDateString('sv-SE');
const readLocal = <T,>(key: string, empty: T): T => {
	try {
		return JSON.parse(localStorage.getItem(key) ?? 'null') ?? empty;
	} catch {
		return empty;
	}
};
const writeLocal = (key: string, v: unknown) => {
	try {
		localStorage.setItem(key, JSON.stringify(v));
	} catch {
		// geen opslag: dan geldt het tot de app sluit
	}
};

type Bag = { product_id: string | null; qty: number | null; name: string; store_id: string | null; unit?: string | null; /** Zonder voorraad: voor welke gerechten. */ meals?: ForMeal[]; /** Had je al. */ had?: boolean; /** Een deel van deze eigen regel; de rest blijft op de lijst staan. */ from?: string };
/** Iets wat op internet wacht. Het id gaat mee naar de database, zodat nog een keer versturen niets dubbel telt. Op telefoons kunnen er nog staan van een vorige versie: die hebben alleen id, kind, line, itemId, set en at. */
type Pending = { id: string; kind: 'buy' | 'check' | 'uncheck'; line?: Bag; itemId?: string; /** Eerst nog bij de regel aan te passen: winkel en product van deze keer. */ set?: Partial<ShoppingItem>; at: string; /** Om hem te kunnen noemen als het niet lukt. */ name?: string; /** Houdbaarheidsdatum, gerekend vanaf de dag dat je het kocht. */ expires?: string | null; /** Bij terugzetten: wanneer het was afgevinkt. */ seen?: string | null; /** Al eens verstuurd: misschien heeft de database hem al. */ tried?: boolean; /** Waarom het nooit gaat lukken, in gewone taal. Blijft staan tot je zelf kiest wat ermee moet. */ error?: string };

type LooseWish = { date: string; name: string; of?: string; qty: number | null; unit: string | null; why: string; plan: string; key: string };
const bare = (meals: NonNullable<Line['meals']>): ForMeal[] => meals.map(({ plan, key, qty }) => ({ plan, key, qty }));
/** Welk deel van de gerechten gedekt is met wat je koopt. Neem je het hele aantal, dan telt ook wat er van het pak overblijft bij het laatste gerecht. */
function shareOf(l: Line, amount = l.qty): ForMeal[] {
	const meals = l.meals ?? [];
	if (!l.qty || !l.full || !l.need || amount === null) return bare(meals);
	let left = (amount / l.qty) * l.full;
	const out: ForMeal[] = [];
	for (const [k, m] of meals.entries()) {
		if (left <= 1e-9 || !m.n) break;
		const take = k === meals.length - 1 ? left : Math.min(left, m.n);
		out.push({ plan: m.plan, key: m.key, qty: (m.qty ?? 0) * (take / m.n) });
		left -= take;
	}
	return out;
}

class Shopping {
	loaded = $state(false);
	error = $state('');
	items = $state<ShoppingItem[]>([]);
	/** Wat nog niet verwerkt is, ook wat nooit gaat lukken (failed). */
	pending = $state<Pending[]>([]);
	/** Wacht op bereik. */
	waiting = $derived(this.pending.filter((p) => !p.error));
	/** Kon niet verwerkt worden, en opnieuw proberen helpt niet vanzelf. */
	failed = $derived(this.pending.filter((p) => p.error).map((p) => ({ id: p.id, error: p.error!, name: p.name ?? p.line?.name ?? this.items.find((x) => x.id === p.itemId)?.name ?? 'Een boodschap' })));
	trips = $state<Trip[]>([]);
	online = $state(typeof navigator === 'undefined' ? true : navigator.onLine);
	/** Zelf toegevoegde en gekochte boodschappen van het afgelopen halfjaar, om vaste boodschappen te herkennen. */
	private history = $state<Bought[]>([]);
	/** Voorstel overgeslagen tot deze datum, op dit apparaat. */
	private snoozed = $state<Record<string, string>>({});
	/** Afgevinkt tot dit moment is uit beeld gehaald, op dit apparaat. De aankopen zelf blijven bewaard. */
	private hiddenUntil = $state('');
	private channel: RealtimeChannel | null = null;
	private household = '';

	constructor() {
		if (typeof window !== 'undefined') {
			window.addEventListener('online', () => { this.online = true; this.flush(); });
			window.addEventListener('offline', () => (this.online = false));
		}
	}

	/** De laatst bewaarde stand laten zien; false als die er niet is. */
	private restore(hh: string): boolean {
		const snap = readSnapshot<ShoppingItem[]>('shopping', hh);
		if (!snap) return false;
		this.items = snap.data;
		this.loaded = true;
		return true;
	}

	async load(force = false) {
		const hh = auth.member?.household_id;
		if (!supabase || !hh) return;
		if (!force && this.household === hh && this.loaded) return;
		this.household = hh;
		this.error = '';
		this.pending = this.readPending(hh);
		this.snoozed = readLocal(`pansist-overslaan-${hh}`, {});
		this.hiddenUntil = readLocal(`pansist-afgevinkt-${hh}`, '');
		this.loadHistory(hh);
		const since = new Date(Date.now() - 36 * 3600000).toISOString();
		// Niet wachten op internet: meteen de laatste stand laten zien, en daarna bijwerken.
		if (!this.loaded) this.restore(hh);
		const long = new Date(Date.now() - MEAL_DAYS * 86400000).toISOString();
		const [{ data: recent, error: e1 }, tr, { data: meals, error: e2 }] = await settled(() => Promise.all([
			allRows<ShoppingItem>(() => supabase!.from('shopping_items').select('*').or(`checked_at.is.null,checked_at.gte.${since}`).order('created_at')),
			supabase!.from('shopping_trips').select('*').gte('started_at', since).order('started_at'),
			// Zonder voorraad: wat er al gehaald is voor gerechten die nog komen.
			allRows<ShoppingItem>(() => supabase!.from('shopping_items').select('*').not('meals', 'is', null).gte('checked_at', long).lt('checked_at', since).order('created_at'))
		]));
		// Kent de database deze kolom nog niet, dan is er ook geen lijst zonder voorraad.
		const error = e1 ?? ((e2 as { code?: string } | null)?.code === '42703' ? null : e2);
		const data = [...(meals ?? []), ...(recent ?? [])];
		if (this.household !== hh) return; // intussen gewisseld
		if (tr.data) this.trips = tr.data as Trip[];
		if (error) {
			// Geen lege lijst laten zien alsof er niets nodig is.
			if (!this.loaded && !this.restore(hh)) this.error = error.message;
			this.household = '';
			return;
		}
		this.items = data.map((x) => ({ ...x, qty: x.qty === null ? null : Number(x.qty) }));
		this.loaded = true;
		this.settle();
		this.snapshot();
		if (!force || !this.channel) this.subscribe(hh);
		this.flush();
	}

	/** Los van de lijst zelf: lukt dit niet, dan zijn er alleen geen voorstellen. */
	private async loadHistory(hh: string) {
		const from = new Date(Date.now() - 180 * 86400000).toISOString();
		const { data } = await allRows<Bought>(() => supabase!.from('shopping_items').select('id, product_id, name, qty, unit, store_id, source, checked_at, alt_for_store').eq('source', 'handmatig').gte('checked_at', from).order('checked_at', { ascending: false }));
		if (data && this.household === hh) this.history = data;
	}

	private subscribe(hh: string) {
		if (!supabase) return;
		this.channel?.unsubscribe();
		this.channel = onDeleted(supabase.channel(`shopping-${hh}`), {
			shopping_items: (id) => (this.items = without(this.items, id)),
			shopping_trips: (id) => (this.trips = without(this.trips, id))
		})
			.on('postgres_changes', { event: '*', schema: 'public', table: 'shopping_items', filter: `household_id=eq.${hh}` }, (ev) => {
				if (ev.eventType === 'DELETE') this.items = without(this.items, (ev.old as ShoppingItem).id);
				else {
					const row = { ...(ev.new as ShoppingItem), qty: (ev.new as ShoppingItem).qty === null ? null : Number((ev.new as ShoppingItem).qty) };
					this.items = this.items.some((x) => x.id === row.id) ? this.items.map((x) => (x.id === row.id ? row : x)) : [...this.items, row];
					this.settle();
				}
			})
			.on('postgres_changes', { event: '*', schema: 'public', table: 'shopping_trips', filter: `household_id=eq.${hh}` }, (ev) => {
				if (ev.eventType === 'DELETE') this.trips = without(this.trips, (ev.old as Trip).id);
				else this.putTrip(ev.new as Trip);
			})
			.subscribe();
	}
	private putTrip(t: Trip) {
		this.trips = this.trips.some((x) => x.id === t.id) ? this.trips.map((x) => (x.id === t.id ? t : x)) : [...this.trips, t];
	}

	snapshot() {
		const hh = auth.member?.household_id;
		if (hh) saveSnapshot('shopping', hh, this.items);
	}

	reset() {
		this.channel?.unsubscribe();
		this.channel = null;
		this.loaded = false;
		this.household = '';
		this.items = [];
		this.trips = [];
		this.history = [];
		this.pending = [];
		this.sending = [];
	}

	// ---------- de lijst berekenen ----------

	/** Alle open regels: wat de weekplanning en de minimale voorraad vragen, plus handmatige items. */
	private current = $derived.by(() => {
		void clock.tick;
		return this.freeze(this.compute());
	});
	get lines(): Line[] {
		return this.current;
	}

	// ---------- winkelkeuze voor deze keer ----------

	/** De keuze die nu geldt, of null. Een winkel die niet meer bestaat telt niet. */
	get listPlan(): ListPlan | null {
		const p = kitchen.settings?.list_plan;
		return isActive(p, todayISO()) && (p.to === CHEAPEST || pantry.store(p.to)) ? { to: p.to, since: p.since, stay: p.stay ?? [], also: p.also ?? [] } : null;
	}
	async setListPlan(p: Pick<ListPlan, 'to'> & Partial<ListPlan> | null) {
		if (!this.online) throw new Error('Hiervoor is internet nodig.');
		await kitchen.saveSettings({ list_plan: p ? { to: p.to, since: p.since ?? new Date().toISOString(), stay: p.stay ?? [], also: p.also ?? [] } : null });
		// Wie al aan het winkelen is, ziet de nieuwe verdeling zonder "niet meer nodig" bij alles wat verhuist.
		const lines = this.compute().filter((l) => !l.later);
		for (const t of this.openTrips) {
			const snapshot: Trip['snapshot'] = {};
			for (const l of lines.filter((x) => x.store_id === t.store_id)) {
				const id = lineId(l);
				snapshot[id] = { q: l.qty === null ? null : l.qty + (snapshot[id]?.q ?? (l.product_id ? this.boughtQty(t, l.product_id) : 0)), n: l.name };
			}
			await this.patchTrip(t, { snapshot });
		}
	}
	/** Eén product toch bij de eigen winkel houden, of juist weer mee laten gaan. */
	async planLine(of: string, go: boolean) {
		const p = this.listPlan;
		if (!p) return;
		const without = (list: string[]) => list.filter((x) => x !== of);
		await this.setListPlan({ ...p, stay: go ? without(p.stay) : [...without(p.stay), of], also: go ? [...without(p.also), of] : without(p.also) });
	}

	/** Dezelfde regel bij een andere winkel: het product zelf, of wat er uit de groep daar vandaan komt. */
	private at(l: Line, st: Store, swap = true): { line: Line; cost: number | null } {
		const p = l.product_id ? pantry.product(l.product_id) : undefined;
		const moved = { of: lineId(l), from: l.store_id };
		if (!p) return { line: { ...l, store_id: st.id, moved }, cost: null };
		const cost = (x: Product, q: number) => pantry.costIn(x.id, q, st.id, l.bio);
		const need = l.qty ?? p.pack;
		const own = cost(p, need);
		if (own !== null) return { line: { ...l, store_id: st.id, moved }, cost: own };
		if (swap) {
			const here = pantry.setOf(p).filter((x) => x.id !== p.id && (x.store_id === st.id || pantry.priceAt(x.id, st.id)) && !onlyElsewhere(x, st.name));
			const x = (l.bio || pantry.isBio(p) ? here.find((y) => pantry.isBio(y)) : undefined) ?? here[0];
			const q = x && convert(need, p, x);
			if (x && q) {
				const qty = Math.max(1, Math.ceil(q / x.pack - 1e-9)) * x.pack;
				return { line: { ...l, product_id: x.id, name: x.name, unit: x.unit, category: x.category, qty, over: undefined, store_id: st.id, moved: { ...moved, insteadOf: p.name } }, cost: cost(x, qty) };
			}
		}
		return { line: { ...l, store_id: st.id, moved: { ...moved, similar: onlyElsewhere(p, st.name) || undefined } }, cost: null };
	}
	/** Waar deze regel heen gaat bij een keuze; null = blijft staan. own = blijft omdat het een huismerk is. */
	private place(l: Line, plan: Pick<ListPlan, 'to' | 'stay' | 'also'>): { line: Line | null; own?: boolean } {
		const from = pantry.store(l.store_id);
		const id = lineId(l);
		// Met een bezorging meegenomen, of al bewust ergens anders neergezet: dat blijft zo.
		if (l.plan || l.manual?.alt_for_store || plan.stay.includes(id)) return { line: null };
		if (plan.to !== CHEAPEST) {
			const st = pantry.store(plan.to);
			if (!st || l.store_id === st.id) return { line: null };
			if (from?.kind === 'bezorg' && (this.planOf(from) || this.items.some((i) => i.store_id === from.id && i.ordered_at && !i.checked_at))) return { line: null };
			const { line } = this.at(l, st);
			return line.moved!.similar && !plan.also.includes(id) ? { line: null, own: true } : { line };
		}
		if (from?.kind === 'bezorg' || !l.product_id || !l.qty) return { line: null };
		const p = pantry.product(l.product_id);
		const here = from ? pantry.costIn(l.product_id, l.qty, from.id, l.bio) : Infinity;
		if (here === null || !p) return { line: null };
		// Zelf een volgorde gekozen in een groep: dan wel een andere winkel, maar geen ander product.
		const best = pantry.stores.filter((s) => s.kind === 'winkel' && s.id !== l.store_id).map((s) => this.at(l, s, p.group_order == null)).filter((x) => x.cost !== null).sort((a, b) => a.cost! - b.cost!)[0];
		return { line: best && here - best.cost! >= 0.045 ? best.line : null };
	}
	/** De lijst volgens een keuze. Komt hetzelfde product er twee keer bij één winkel uit, dan wordt het één regel. */
	private placed(lines: Line[], plan: ListPlan): Line[] {
		const out: Line[] = [];
		for (const l of lines.map((x) => this.place(x, plan).line ?? x)) {
			const i = l.manual || !l.product_id ? -1 : out.findIndex((x) => !x.manual && x.product_id === l.product_id && x.store_id === l.store_id && !x.later === !l.later && !x.plan && !l.plan);
			if (i < 0) { out.push(l); continue; }
			const a = out[i];
			out[i] = { ...a, qty: (a.qty ?? 0) + (l.qty ?? 0), reasons: [...new Set([...a.reasons, ...l.reasons])], needBy: a.needBy < l.needBy ? a.needBy : l.needBy, due: a.due && l.due ? (a.due < l.due ? a.due : l.due) : (a.due ?? l.due), later: a.later && l.later && l.later < a.later ? l.later : a.later, bio: a.bio || l.bio, over: undefined, moved: a.moved ?? l.moved };
		}
		return out;
	}
	/** Wat er zou veranderen: per regel van nu waar hij heen gaat en wat dat scheelt. Er wordt niets bewaard. */
	preview(plan: Pick<ListPlan, 'to'> & Partial<ListPlan>) {
		const full = { to: plan.to, stay: plan.stay ?? [], also: plan.also ?? [] };
		const cost = (l: Line) => (l.product_id && l.qty && l.store_id ? pantry.costIn(l.product_id, l.qty, l.store_id, l.bio) : null);
		return this.base().filter((l) => !l.later).map((l) => { const { line, own } = this.place(l, full); return { from: l, to: line, own: !!own, moved: !!line, now: cost(l), then: line ? cost(line) : null }; });
	}

	// ---------- zonder voorraad ----------

	/** Wat er voor welk gepland gerecht al gehaald, besteld of in huis is. Ook wat nog op internet wacht. */
	private covered = $derived.by(() => {
		const out = new Map<string, number>();
		const put = (list: ForMeal[] | null | undefined) => { for (const m of list ?? []) out.set(`${m.plan}|${m.key}`, (out.get(`${m.plan}|${m.key}`) ?? 0) + (m.qty ?? Infinity)); };
		const undone = new Set(this.pending.filter((p) => p.kind === 'uncheck').map((p) => p.itemId));
		for (const i of this.items) if (!(undone.has(i.id) && i.source !== 'handmatig')) put(i.meals);
		for (const p of this.pending) {
			if (p.kind === 'buy') put(p.line?.meals);
			if (p.kind === 'check' && !this.items.find((i) => i.id === p.itemId)?.meals) put(p.set?.meals);
		}
		return out;
	});
	/** Alles wat de geplande gerechten nog nodig hebben, per dag: linked = een product, loose = alleen een naam, staples = staat altijd in de kast. */
	private wishes = $derived.by(() => {
		void clock.tick;
		const today = todayISO();
		const end = addDaysISO(today, kitchen.prefs.horizon_days);
		const linked: { date: string; pid: string; qty: number; why: string; bio?: boolean | null; exact?: boolean; plan: string; key: string }[] = [];
		const loose: LooseWish[] = [];
		const staples = new Map<string, { name: string; product_id: string | null }>();
		const typed = new Set(this.items.filter((i) => !i.product_id && !i.checked_at && !i.meals).map((i) => nameKey(i.name)));
		const plans = kitchen.plans.filter((p) => p.kind === 'recept' && p.recipe_id && !p.cooked_at && !p.skipped && p.date >= today && p.date < end).sort((a, b) => a.date.localeCompare(b.date));
		for (const plan of plans) {
			const day = plan.date === today ? 'vandaag' : new Date(plan.date + 'T12:00:00').toLocaleDateString('nl-NL', { weekday: 'short' });
			const why = `${day}: ${kitchen.recipe(plan.recipe_id)?.name ?? 'gerecht'}`;
			for (const w of kitchen.wishes(plan.recipe_id!, kitchen.cookPortions(plan), plan.choices)) {
				const got = this.covered.get(`${plan.id}|${w.key}`) ?? 0;
				const left = w.qty === null ? (got ? 0 : null) : w.qty - got;
				if (left !== null && left <= Math.max(1e-6, (w.qty ?? 0) * 0.005)) continue;
				if (kitchen.isStaple(w)) { staples.set(nameKey(w.name), { name: w.name, product_id: w.product_id }); continue; }
				if (w.product_id) linked.push({ date: plan.date, pid: w.product_id, qty: left!, why, bio: plan.bio, exact: w.exact, plan: plan.id, key: w.key });
				else if (!typed.has(nameKey(w.name))) loose.push({ date: plan.date, name: w.name, of: w.of, qty: left, unit: w.unit, why, plan: plan.id, key: w.key });
			}
		}
		return { linked, loose, staples: [...staples.values()].sort((a, b) => a.name.localeCompare(b.name, 'nl')) };
	});
	/** Nodig voor wat er gepland staat, maar niet op de lijst omdat het altijd in de kast staat. */
	get staples() {
		return kitchen.stockOn ? [] : this.wishes.staples;
	}
	/** Hoeveel ingrediënten er per gepland gerecht nog gehaald moeten worden. */
	get openPerPlan(): Map<string, number> {
		const out = new Map<string, number>();
		if (kitchen.mode !== 'boodschappen') return out;
		const { linked, loose } = this.wishes;
		for (const w of [...linked, ...loose]) out.set(w.plan, (out.get(w.plan) ?? 0) + 1);
		return out;
	}
	/** Ingrediënten die geen product zijn: dezelfde naam is één regel, ook met verschillende eenheden. */
	private looseLines(list: LooseWish[]): Line[] {
		const shops = pantry.stores.filter((s) => s.kind === 'winkel');
		const groups = new Map<string, LooseWish[]>();
		for (const w of list) groups.set(nameKey(w.name), [...(groups.get(nameKey(w.name)) ?? []), w]);
		return [...groups].map(([name, all]) => {
			const sums = new Map<string, number | null>();
			for (const w of all) { const u = w.unit ?? ''; const had = sums.get(u); sums.set(u, w.qty === null ? (had ?? null) : (had ?? 0) + w.qty); }
			const known = [...sums].filter(([, q]) => q !== null);
			const one = sums.size === 1 ? [...sums][0] : null;
			const p = all.map((w) => pantry.product(w.of ?? '')).find((x) => !!x);
			return {
				key: `n-${name}`, product_id: null, name: all[0].name.charAt(0).toUpperCase() + all[0].name.slice(1), qty: one ? one[1] : null, unit: one ? one[0] || null : null,
				...(one ? {} : { text: known.map(([u, q]) => fmtIngredientQty(q, u || null)).join(' + ') }),
				store_id: p?.store_id ?? (shops.length === 1 ? shops[0].id : null), category: p?.category ?? categoryFromName(name) ?? 'overig', reasons: [...new Set(all.map((w) => w.why))], later: null, needBy: all[0].date, due: all[0].date, manual: null,
				meals: all.map((w) => ({ plan: w.plan, key: w.key, qty: w.qty, n: w.qty ?? 0 }))
			};
		});
	}
	/** Voor welke geplande gerechten een eigen regel is: wat je zelf op de lijst zette telt daar ook voor mee. */
	private coverOf(i: Pick<ShoppingItem, 'id' | 'product_id' | 'name' | 'qty'>): ForMeal[] | undefined {
		const { linked } = this.wishes;
		const p = i.product_id ? pantry.product(i.product_id) : undefined;
		if (!p) {
			// De eigen regel zelf houdt dit ingrediënt van de lijst; tel het hier dus los daarvan.
			const out: ForMeal[] = [];
			const today = todayISO();
			for (const plan of kitchen.plans) {
				if (plan.kind !== 'recept' || !plan.recipe_id || plan.cooked_at || plan.skipped || plan.date < today) continue;
				for (const w of kitchen.wishes(plan.recipe_id, kitchen.cookPortions(plan), plan.choices)) if (!w.product_id && nameKey(w.name) === nameKey(i.name) && !this.covered.get(`${plan.id}|${w.key}`)) out.push({ plan: plan.id, key: w.key, qty: w.qty });
			}
			return out.length ? out : undefined;
		}
		const same = pantry.setOf(p).map((x) => x.id);
		let left = i.qty ?? p.pack;
		const out: ForMeal[] = [];
		for (const d of linked) {
			const q = pantry.product(d.pid);
			if (left <= 1e-9 || !q || !(same.includes(d.pid) || pantry.subsFor(q).some((x) => x.id === p.id))) continue;
			const have = q.id === p.id ? left : convert(left, p, q);
			if (!have) continue;
			const take = Math.min(have, d.qty);
			out.push({ plan: d.plan, key: d.key, qty: take });
			left -= left * (take / have);
		}
		return out.length ? out : undefined;
	}
	/** Alleen zonder voorraad: de gerechten erbij zetten. again = ook als ze er al bij staan. */
	private forMeals(i: ShoppingItem, again = false): { meals?: ForMeal[] } {
		if (kitchen.stockOn || (i.meals && !again)) return {};
		const meals = i.meals ?? this.coverOf(i);
		return meals ? { meals } : {};
	}

	private compute(): Line[] {
		const plan = this.listPlan;
		return plan ? this.placed(this.base(), plan) : this.base();
	}
	/** De lijst met iedere regel bij zijn eigen winkel. */
	private base(extra?: Route): Line[] {
		const today = todayISO();
		const end = addDaysISO(today, kitchen.prefs.horizon_days);
		const off = !kitchen.stockOn;
		const pendingBuys = new Map<string, number>();
		for (const p of this.pending) if (p.kind === 'buy' && p.line?.product_id && !off) pendingBuys.set(p.line.product_id, (pendingBuys.get(p.line.product_id) ?? 0) + (p.line.qty ?? 0));
		const pendingChecks = new Set(this.pending.filter((p) => p.kind === 'check').map((p) => p.itemId));
		// Is er al een deel van een eigen regel gekocht, dan staat alleen de rest er nog.
		const part = (i: ShoppingItem) => this.pending.reduce((s, p) => s + (p.line?.from === i.id ? (p.line.qty ?? 0) : 0), 0);
		const openManual = this.items
			.filter((i) => !i.checked_at && !i.ordered_at && !pendingChecks.has(i.id))
			.flatMap((i) => {
				const got = part(i);
				if (!got) return [i];
				const qty = (i.qty ?? pantry.product(i.product_id ?? '')?.pack ?? 0) - got;
				return qty > 1e-9 ? [{ ...i, qty }] : [];
			});
		// Besteld bij een bezorgwinkel maar nog niet bezorgd: telt mee vanaf de bezorgdag
		const incoming = this.items.filter((i) => i.ordered_at && !i.checked_at && i.product_id && !(off && i.meals));

		// Wat er is of er al aankomt, per product. Vervangers tellen samen; zie pantry.allocate.
		const avail = new Map<string, number>();
		const have = (id: string) => avail.get(id) ?? 0;
		const add = (id: string, q: number) => avail.set(id, have(id) + q);
		for (const p of pantry.products) add(p.id, pantry.usableOf(p.id) + (pendingBuys.get(p.id) ?? 0));
		for (const i of openManual) if (i.product_id && !(off && i.meals)) add(i.product_id, i.qty ?? pantry.product(i.product_id)?.pack ?? 0);
		const arriving = incoming.map((i) => ({ id: i.product_id!, date: i.delivery_date ?? today, qty: i.qty ?? pantry.product(i.product_id!)?.pack ?? 0, used: false }));
		const arrive = (upTo: string) => { for (const a of arriving) if (!a.used && a.date <= upTo) { add(a.id, a.qty); a.used = true; } };

		// Behoefte per dag uit de planning, op volgorde van datum
		const demand: { date: string; pid: string; qty: number; why: string; bio?: boolean | null; exact?: boolean; plan?: string; key?: string }[] = [];
		const wishes = off ? this.wishes : null;
		if (wishes) demand.push(...wishes.linked);
		for (const plan of wishes ? [] : kitchen.plans) {
			if (plan.kind !== 'recept' || !plan.recipe_id || plan.cooked_at || plan.skipped || plan.date < today || plan.date >= end) continue;
			const r = kitchen.recipe(plan.recipe_id);
			const wd = plan.date === today ? 'vandaag' : new Date(plan.date + 'T12:00:00').toLocaleDateString('nl-NL', { weekday: 'short' });
			for (const n of kitchen.needs(plan.recipe_id, kitchen.cookPortions(plan), plan.choices).needs) demand.push({ date: plan.date, pid: n.product_id, qty: n.qty, why: `${wd}: ${r?.name ?? 'gerecht'}`, bio: plan.bio, exact: n.exact });
		}
		demand.sort((a, b) => a.date.localeCompare(b.date));

		// Geplande bezorgingen: wat mee mag en vanaf de bezorgdag nodig is, gaat naar die winkel.
		const routes = [...this.activePlans.filter((x) => x.st.id !== extra?.store).map(({ st, plan }): Route => ({ store: st.id, date: plan.date, has: (p) => plan.picks.includes(p.id) && this.canBring(st, p) })), ...(extra ? [extra] : [])].sort((a, b) => a.date.localeCompare(b.date));
		const routeFor = (p: Product, d: string) => routes.find((r) => r.date <= d && r.has(p));
		// Blijft er van een houdbaar product al genoeg over uit de gewone winkel, dan hoeft dat deel niet mee.
		const spare = (p: Product, q: number) => {
			const b = buys.get(`${p.id}|`);
			if (!b || pantry.shelfDays(p)) return 0;
			const take = Math.min(q, Math.ceil(b.now / p.pack - 1e-9) * p.pack - b.now);
			b.now += take;
			return take;
		};

		type Buy = { now: number; later: number; laterFrom: string | null; needBy: string | null; laterNeedBy: string | null; due: string | null; bio: boolean; reasons: string[]; laterReasons: string[]; meals: NonNullable<Line['meals']>; laterMeals: NonNullable<Line['meals']> };
		const buys = new Map<string, Buy>();
		const buy = (pid: string, store = '') => {
			const id = `${pid}|${store}`;
			if (!buys.has(id)) buys.set(id, { now: 0, later: 0, laterFrom: null, needBy: null, laterNeedBy: null, due: null, bio: false, reasons: [], laterReasons: [], meals: [], laterMeals: [] });
			return buys.get(id)!;
		};
		for (const d of demand) {
			const p = pantry.product(d.pid);
			if (!p) continue;
			arrive(d.date);
			const { uses, short } = pantry.allocate(d.pid, d.qty, have, d.exact);
			for (const u of uses) add(u.product_id, -u.qty);
			if (short <= 0) continue;
			const c = d.exact ? p : pantry.buyChoice(p, d.bio);
			let qty = convert(short, p, c) ?? short;
			const shelf = pantry.shelfDays(c);
			let route = routeFor(c, d.date);
			// Ook na de bezorging nog te vroeg gekocht? Dan blijft het later kopen bij de gewone winkel.
			if (route && shelf && daysUntil(d.date) - daysUntil(route.date) >= shelf) route = undefined;
			if (route && (qty -= spare(c, qty)) <= 1e-9) continue;
			const b = buy(c.id, route?.store);
			b.bio ||= d.exact ? pantry.isBio(c) : pantry.wantsBio(c.id, d.bio);
			const isLater = !!shelf && !route && daysUntil(d.date) >= shelf;
			if (d.plan) (isLater ? b.laterMeals : b.meals).push({ plan: d.plan, key: d.key!, qty: short, n: qty });
			if (isLater && shelf) {
				b.later += qty;
				b.laterFrom ??= addDaysISO(d.date, -Math.min(2, shelf - 1));
				b.laterNeedBy ??= d.date;
				b.laterReasons.push(d.why);
			} else {
				b.now += qty;
				b.needBy ??= d.date;
				b.due ??= d.date;
				b.reasons.push(d.why);
			}
		}
		arrive('9999-12-31');
		// Minimale voorraad: een vervanger in huis telt ook, en twee gekoppelde producten vragen niet dubbel.
		for (const p of off ? [] : pantry.products) {
			if (!(p.min_qty > 0)) continue;
			const total = pantry.totalOf(p, have);
			if (total + 1e-9 >= p.min_qty) continue;
			const c = pantry.buyChoice(p);
			const qty = convert(p.min_qty - Math.max(0, total), p, c) ?? p.min_qty;
			const b = buy(c.id, routeFor(c, '9999-12-31')?.store);
			b.now += qty;
			b.bio ||= pantry.wantsBio(c.id);
			b.needBy ??= today;
			b.reasons.push(total <= 1e-9 ? 'op' : 'bijna op');
			add(c.id, qty);
		}

		const out: Line[] = [];
		for (const p of pantry.products) {
			const round = (q: number) => Math.ceil(q / p.pack - 1e-9) * p.pack;
			const link = (q: number, meals: NonNullable<Line['meals']>) => (off ? { meals, need: q, full: round(q) } : {});
			const base = { product_id: p.id, name: p.name, unit: p.unit, store_id: p.store_id, category: p.category, manual: null, };
			for (const r of routes) {
				const b = buys.get(`${p.id}|${r.store}`);
				if (b && b.now > 1e-9) out.push({ ...base, key: `auto-${p.id}-${r.store}`, store_id: r.store, plan: true, bio: b.bio, qty: round(b.now), ...link(b.now, b.meals), reasons: b.reasons, later: null, needBy: b.needBy ?? r.date, due: b.due });
			}
			const b = buys.get(`${p.id}|`);
			if (!b) continue;
			if (b.now > 1e-9) out.push({ ...base, bio: b.bio, key: `auto-${p.id}`, qty: round(b.now), ...link(b.now, b.meals), reasons: b.reasons, later: null, needBy: b.needBy ?? today, due: b.due, over: b.due && p.pack > 1 && (pantry.shelfDays(p) ?? 99) <= 7 ? round(b.now) - b.now : 0 });
			if (b.later > 1e-9) out.push({ ...base, bio: b.bio, key: `later-${p.id}`, qty: round(b.later), ...link(b.later, b.laterMeals), reasons: b.laterReasons, later: b.laterFrom, needBy: b.laterNeedBy ?? today, due: null });
		}
		if (wishes) out.push(...this.looseLines(wishes.loose));
		// Zelf op de lijst gezet, maar wel nodig voor een gepland gerecht: vanaf welke dag?
		const dueOf = (pid: string) => {
			let left = pantry.usableOf(pid);
			for (const d of demand) if (d.pid === pid && (left -= d.qty) < -1e-9) return d.date;
			return null;
		};
		for (const i of openManual) {
			const p = i.product_id ? pantry.product(i.product_id) : undefined;
			out.push({ key: `m-${i.id}`, product_id: i.product_id, name: p?.name ?? i.name, qty: i.qty ?? (p ? p.pack : null), unit: p ? p.unit : i.unit, store_id: i.store_id ?? p?.store_id ?? null, category: p?.category ?? (off ? categoryFromName(nameKey(i.name)) : null) ?? 'overig', reasons: [i.alt_for_store ? `niet op voorraad bij ${pantry.store(i.alt_for_store)?.name ?? 'de andere winkel'}` : 'zelf toegevoegd'], later: null, needBy: today, due: i.product_id ? dueOf(i.product_id) : null, manual: i });
		}
		return out;
	}

	/**
	 * Vaste boodschappen die weer aan de beurt zijn. Alleen wat jullie zelf steeds op de lijst zetten:
	 * wat voor een gerecht nodig is of een minimum heeft, komt er al vanzelf op.
	 */
	usual(lines: Line[]): Usual[] {
		const today = todayISO();
		const all = new Map<string, Bought>();
		for (const i of [...this.history, ...this.items]) if (i.checked_at && i.source === 'handmatig' && !i.alt_for_store) all.set(i.id, i);
		const groups = new Map<string, Bought[]>();
		for (const i of all.values()) {
			// Een los woord dat nu een product is, hoort bij dat product.
			const p = i.product_id ? pantry.product(i.product_id) : pantry.products.find((x) => nameKey(x.name) === nameKey(i.name));
			if (i.product_id && !p) continue;
			const key = p?.id ?? nameKey(i.name);
			groups.set(key, [...(groups.get(key) ?? []), i]);
		}
		const onList = new Set([...lines.flatMap((l) => [l.product_id ?? '', l.moved?.of ?? '', nameKey(l.name)]), ...this.items.filter((i) => i.ordered_at && !i.checked_at).flatMap((i) => [i.product_id ?? '', nameKey(i.name)])]);
		const out: Usual[] = [];
		for (const [key, list] of groups) {
			const p = pantry.product(key);
			if (p && p.min_qty > 0 && kitchen.stockOn) continue;
			if ((this.snoozed[key] ?? '') > today) continue;
			const last = list.reduce((a, b) => (a.checked_at! > b.checked_at! ? a : b));
			if (onList.has(key) || onList.has(nameKey(p?.name ?? last.name))) continue;
			const r = rhythmOf(list.map((i) => localDay(i.checked_at!)), today);
			if (r?.due) out.push({ ...r, key, product_id: p?.id ?? null, name: p?.name ?? last.name, qty: last.product_id || !p ? (last.qty === null ? null : Number(last.qty)) : null, unit: p?.unit ?? last.unit, store_id: pantry.store(last.store_id) ? last.store_id : null });
		}
		return out.sort((a, b) => b.ago / b.every - a.ago / a.every || a.name.localeCompare(b.name, 'nl'));
	}
	/** Nu niet: pas later weer vragen. Geeft de vorige stand terug voor ongedaan maken. */
	snooze(u: Usual, until: string | null = addDaysISO(todayISO(), Math.max(3, Math.round(u.every / 2)))) {
		const { [u.key]: _, ...rest } = this.snoozed;
		this.snoozed = until ? { ...rest, [u.key]: until } : rest;
		writeLocal(`pansist-overslaan-${this.hh()}`, this.snoozed);
	}

	/** Tijdens een ronde blijft de lijst van die winkel staan: niets verdwijnt en geen aantal gaat vanzelf omlaag. */
	private freeze(lines: Line[]): Line[] {
		let out = lines;
		for (const t of this.openTrips) {
			for (const [id, was] of Object.entries(t.snapshot)) {
				const p = pantry.product(id);
				if (!p || was.q === null) continue;
				const rest = was.q - this.boughtQty(t, id);
				const cur = out.filter((l) => !l.later && l.store_id === t.store_id && lineId(l) === id);
				const sum = cur.reduce((s, l) => s + (l.qty ?? 0), 0);
				if (rest <= 1e-9 || sum >= rest - 1e-9) continue;
				const auto = cur.find((l) => !l.manual);
				if (auto) out = out.map((l) => (l === auto ? { ...l, qty: l.qty! + rest - sum, state: 'minder', less: l.qty! } : l));
				else if (!cur.length) out = [...out, { key: `auto-${id}@${t.store_id}`, product_id: id, name: p.name, qty: rest, unit: p.unit, store_id: t.store_id, category: p.category, reasons: [], later: null, needBy: todayISO(), due: null, manual: null, state: 'weg' }];
			}
		}
		return out;
	}
	/** Al gekocht in deze ronde, ook wat nog op internet wacht. */
	private boughtQty(t: Trip, pid: string): number {
		const waiting = new Map(this.pending.filter((p) => p.kind === 'check').map((p) => [p.itemId, p.set]));
		const got = [...this.boughtIn(t), ...this.items.filter((i) => !i.checked_at && waiting.has(i.id)).map((i) => ({ ...i, ...waiting.get(i.id) })).filter((i) => i.store_id === t.store_id)].filter((i) => i.product_id === pid);
		// Zonder voorraad: wat je tijdens de ronde als "heb ik al" aanwees, hoef je ook niet meer te halen.
		got.push(...this.items.filter((i) => i.source === 'thuis' && i.product_id === pid && i.checked_at && i.checked_at >= t.started_at));
		return got.reduce((s, i) => s + (i.qty ?? pantry.product(pid)?.pack ?? 0), 0) + this.pending.reduce((s, p) => s + (p.kind === 'buy' && p.line?.product_id === pid && (p.line.had || p.line.store_id === t.store_id) ? (p.line.qty ?? 0) : 0), 0);
	}
	/** Na een eigen keuze tijdens een ronde: de lijst volgt voor dit product weer wat er nu nodig is. */
	async accept(storeId: string | null, productId: string | null) {
		const t = this.tripAt(storeId);
		if (!t || !productId) return;
		const need = this.compute().filter((l) => !l.later && l.store_id === storeId && lineId(l) === productId).reduce((s, l) => s + (l.qty ?? 0), 0);
		const snapshot = { ...t.snapshot };
		if (need > 1e-9) snapshot[productId] = { q: need + this.boughtQty(t, productId), n: pantry.product(productId)?.name ?? '' };
		else delete snapshot[productId];
		await this.patchTrip(t, { snapshot });
	}
	/** Niet meer (zoveel) nodig, maar toch laten staan: dan is het een eigen keuze en blijft het ook na de ronde. */
	keep(line: Line) {
		return this.addManual(line.name, line.product_id, line.qty, line.store_id);
	}

	// ---------- bezorgwinkels ----------

	/** Kan dit product mee? Niet als het al een bezorgwinkel als vaste winkel heeft, of als de winkel het niet levert. */
	private canBring(st: Store, p: Product) {
		return p.store_id !== st.id && pantry.store(p.store_id)?.kind !== 'bezorg' && (!st.delivers || st.delivers.includes(p.category));
	}
	/** De planning van deze winkel, zolang je nog kunt bestellen. */
	planOf(st: Store): DeliveryPlan | null {
		return st.kind === 'bezorg' && st.delivery_plan && this.nextDelivery(st.id)?.date === st.delivery_plan.date ? st.delivery_plan : null;
	}
	private get activePlans() {
		return pantry.stores.flatMap((st) => { const plan = this.planOf(st); return plan ? [{ st, plan }] : []; });
	}
	/** Producten van andere winkels die met deze bezorging mee kunnen. Er verandert nog niets. */
	candidates(st: Store, date: string): Line[] {
		const taken = new Set(this.activePlans.filter((x) => x.st.id !== st.id).flatMap((x) => x.plan.picks));
		return this.base({ store: st.id, date, has: (p) => !taken.has(p.id) && this.canBring(st, p) })
			.filter((l) => l.plan && l.store_id === st.id)
			.sort((a, b) => a.name.localeCompare(b.name, 'nl'));
	}
	/** Kan mee, maar daar is nog niet over beslist. */
	undecided(st: Store): Line[] {
		const plan = this.planOf(st);
		return plan ? this.candidates(st, plan.date).filter((l) => !plan.picks.includes(l.product_id!) && !plan.skips.includes(l.product_id!)) : [];
	}
	/** Wat al bij deze winkel hoort en op tijd komt. */
	fixedFor(st: Store, date: string): Line[] {
		return this.base().filter((l) => l.store_id === st.id && !l.plan && !l.later && !(l.due && l.due < date));
	}
	basketOf(storeId: string, date: string) {
		return this.items.filter((i) => i.store_id === storeId && i.ordered_at && !i.checked_at && i.delivery_date === date);
	}
	/** Bezorging vastleggen. Geeft terug hoeveel er in het mandje meeverhuist naar een andere dag. */
	async planDelivery(st: Store, date: string, picks: string[], skips: string[], slot = ''): Promise<number> {
		const old = this.planOf(st);
		const moved = await this.chooseDelivery(st, date);
		// Eerdere keuzes voor producten die nu even niet nodig zijn, blijven gelden.
		const rest = (ids: string[] | undefined) => (ids ?? []).filter((x) => !picks.includes(x) && !skips.includes(x) && pantry.product(x));
		await pantry.saveStore({ id: st.id, name: st.name, chosen_delivery: date, delivery_plan: { date, picks: [...picks, ...rest(old?.picks)], skips: [...skips, ...rest(old?.skips)], ...(slot ? { slot } : {}) } });
		return moved;
	}
	/**
	 * De bestelling is bij de winkel geplaatst: wat erin zit is onderweg, wat er niet in zit gaat terug naar de gewone winkel.
	 * Pansist bestelt zelf niets; dit is alleen wat iemand hier aangeeft.
	 */
	async placeOrder(st: Store, date: string, ordered: Line[], not: Line[]) {
		this.hh();
		for (const l of ordered) await this.order(l, st.id, date);
		const ids = (ls: { product_id: string | null }[]) => ls.map((l) => l.product_id).filter((x): x is string => !!x);
		const cur = pantry.store(st.id);
		const plan = (cur && this.planOf(cur)) ?? { date, picks: ids(this.basketOf(st.id, date)), skips: [] };
		const gone = ids(not).filter((id) => plan.picks.includes(id));
		await pantry.saveStore({ id: st.id, name: st.name, chosen_delivery: date, delivery_plan: { ...plan, picks: plan.picks.filter((x) => !gone.includes(x)), skips: [...plan.skips, ...gone.filter((x) => !plan.skips.includes(x))], placed: true } });
	}
	async unplace(st: Store) {
		const cur = pantry.store(st.id);
		if (cur?.delivery_plan) await pantry.saveStore({ id: cur.id, name: cur.name, delivery_plan: { ...cur.delivery_plan, placed: false } });
	}
	/** Eén product toch zelf halen. */
	async skipPick(l: Line) {
		const st = pantry.store(l.store_id);
		const plan = st && this.planOf(st);
		if (!st || !plan || !l.product_id) return;
		await pantry.saveStore({ id: st.id, name: st.name, delivery_plan: { ...plan, picks: plan.picks.filter((x) => x !== l.product_id), skips: [...plan.skips, l.product_id] } });
	}
	/** Bezorging annuleren: ook wat al in het mandje zat, komt terug op de lijst. */
	async cancelDelivery(st: Store, date: string) {
		this.hh();
		for (const i of this.basketOf(st.id, date)) await this.unorder(i);
		await pantry.saveStore({ id: st.id, name: st.name, chosen_delivery: null, delivery_plan: null });
	}
	/** De deadline is voorbij en niet alles is als besteld afgevinkt. */
	missedOf(st: Store): { store: Store; date: string; lines: Line[] } | null {
		const plan = st.kind === 'bezorg' ? st.delivery_plan : null;
		// Al besteld: wat er daarna nog bij kwam, haal je gewoon zelf.
		if (!plan || plan.placed || plan.date < addDaysISO(todayISO(), -2) || this.deliveryOptions(st).some((o) => o.date === plan.date)) return null;
		const lines = this.base({ store: st.id, date: plan.date, has: (p) => plan.picks.includes(p.id) && this.canBring(st, p) }).filter((l) => l.store_id === st.id && !l.later && !(l.due && l.due < plan.date));
		return lines.length ? { store: st, date: plan.date, lines } : null;
	}
	/** Antwoord op 'toch besteld?': wat besteld is komt eraan, de rest blijft bij de gewone winkel. */
	async settleMissed(st: Store, date: string, ordered: Line[]) {
		for (const l of ordered) await this.order(l, st.id, date);
		await pantry.saveStore({ id: st.id, name: st.name, delivery_plan: null });
	}

	/** Eerstvolgende bezorgmoment waarvoor je nog kunt bestellen. */
	nextDelivery(storeId: string | null): { date: string; deadline: Date } | null {
		const st = pantry.store(storeId);
		if (!st || st.kind !== 'bezorg' || !st.delivery_days?.length) return null;
		const list = this.deliveryOptions(st);
		// Zelf gekozen dag, zolang je daarvoor nog kunt bestellen; daarna vanzelf weer de eerstvolgende.
		return list.find((x) => x.date === st.chosen_delivery) ?? list[0] ?? null;
	}
	/** Bezorgdagen in de komende twee weken waarvoor je nog kunt bestellen. */
	deliveryOptions(st: Store): { date: string; deadline: Date }[] {
		const now = new Date();
		return Array.from({ length: 15 }, (_, i) => addDaysISO(todayISO(), i))
			.filter((date) => st.delivery_days?.includes(new Date(date + 'T12:00:00').getDay()))
			.map((date) => ({ date, deadline: new Date(new Date(date + 'T00:00:00').getTime() - (st.order_cutoff_hours ?? 24) * 3600000) }))
			.filter((x) => x.deadline > now);
	}
	/** Andere bezorgdag. Wat al in het mandje zit voor de huidige dag, verhuist mee; zo blijft het één bestelling. */
	async chooseDelivery(st: Store, date: string): Promise<number> {
		this.hh();
		const cur = this.nextDelivery(st.id);
		if (!cur || cur.date === date) return 0;
		const ids = this.basketOf(st.id, cur.date).map((i) => i.id);
		await pantry.saveStore({ id: st.id, name: st.name, chosen_delivery: date });
		if (ids.length) {
			const { error } = await supabase!.from('shopping_items').update({ delivery_date: date }).in('id', ids);
			if (error) throw error;
			this.items = this.items.map((x) => (ids.includes(x.id) ? { ...x, delivery_date: date } : x));
		}
		return ids.length;
	}
	/** Wat nu aandacht vraagt bij bezorgwinkels: bijna de deadline, of bezorgd maar nog niet verwerkt. */
	get deliveryAlerts(): DeliveryAlert[] {
		const out: DeliveryAlert[] = [];
		const lines = this.lines;
		for (const st of pantry.stores.filter((s) => s.kind === 'bezorg')) {
			const d = this.nextDelivery(st.id);
			const open = d ? lines.filter((l) => l.store_id === st.id && !l.later && !(l.due && l.due < d.date)).length : 0;
			const basket = d ? this.basketOf(st.id, d.date).length : 0;
			const missed = this.missedOf(st);
			if (missed) out.push({ store: st, kind: 'voorbij', date: missed.date, open: missed.lines.length, basket: 0 });
			if (d && d.deadline.getTime() - Date.now() < 24 * 3600000 && (open > 0 || (basket > 0 && !this.planOf(st)?.placed))) out.push({ store: st, kind: 'deadline', date: d.date, deadline: d.deadline, open, basket });
			for (const o of this.orders) if (o.store_id === st.id && o.date <= todayISO()) out.push({ store: st, kind: 'bezorgd', date: o.date, open: 0, basket: o.items.length });
		}
		return out;
	}

	/** Besteld en nog niet bezorgd, per winkel en bezorgdag. */
	get orders(): { store_id: string | null; date: string; items: ShoppingItem[] }[] {
		const map = new Map<string, { store_id: string | null; date: string; items: ShoppingItem[] }>();
		for (const i of this.items.filter((x) => x.ordered_at && !x.checked_at)) {
			const k = `${i.store_id}|${i.delivery_date}`;
			if (!map.has(k)) map.set(k, { store_id: i.store_id, date: i.delivery_date ?? todayISO(), items: [] });
			map.get(k)!.items.push(i);
		}
		return [...map.values()].sort((a, b) => a.date.localeCompare(b.date));
	}

	/** In het mandje van een bezorgwinkel: nog niet in de voorraad, wel van de lijst. */
	async order(line: Line, storeId: string, date: string) {
		const household_id = this.hh();
		const now = new Date().toISOString();
		const p = line.product_id ? pantry.product(line.product_id) : undefined;
		if (line.manual) {
			const fields = { ordered_at: now, delivery_date: date, store_id: storeId, ...this.forMeals(line.manual) };
			const { error } = await supabase!.from('shopping_items').update(fields).eq('id', line.manual.id);
			if (error) throw error;
			this.items = this.items.map((x) => (x.id === line.manual!.id ? { ...x, ...fields } : x));
			return;
		}
		const { data, error } = await supabase!
			.from('shopping_items')
			.insert({ household_id, product_id: line.product_id, name: line.name, qty: line.qty, unit: p?.unit ?? line.unit, store_id: storeId, source: 'auto', added_by: auth.session?.user.id, ordered_at: now, delivery_date: date, ...(line.meals ? { meals: bare(line.meals) } : {}) })
			.select()
			.single();
		if (error) throw error;
		if (!this.items.some((x) => x.id === data.id)) this.items = [...this.items, { ...(data as ShoppingItem), qty: data.qty === null ? null : Number(data.qty) }];
	}

	async unorder(item: ShoppingItem) {
		this.hh();
		if (item.source === 'auto') {
			const { error } = await supabase!.from('shopping_items').delete().eq('id', item.id);
			if (error) throw error;
			this.items = this.items.filter((x) => x.id !== item.id);
		} else {
			const { error } = await supabase!.from('shopping_items').update({ ordered_at: null, delivery_date: null }).eq('id', item.id);
			if (error) throw error;
			this.items = this.items.map((x) => (x.id === item.id ? { ...x, ordered_at: null, delivery_date: null } : x));
		}
	}

	/** Bezorgd: alles van deze bestelling gaat in één keer in de voorraad. */
	async delivered(items: ShoppingItem[]) {
		this.hh();
		if (items.length) await this.checkItems(items.map((i) => ({ id: i.id, set: this.forMeals(i), expires_on: this.expiryOf(i.id) })), limits.queue);
	}

	/** Afgevinkt in de afgelopen uren, met de mogelijkheid om terug te zetten. */
	get done(): { item: ShoppingItem; pending: boolean }[] {
		const unchecks = new Set(this.pending.filter((p) => p.kind === 'uncheck').map((p) => p.itemId));
		// Na het afronden van een ronde hoeft het afgevinkte van die winkel niet meer in beeld.
		const closed = (i: ShoppingItem) => this.trips.some((t) => t.finished_at && t.store_id === i.store_id && i.checked_at! >= t.started_at && i.checked_at! <= t.finished_at);
		const list = this.items.filter((i) => i.checked_at && Date.parse(i.checked_at) > Math.max(Date.parse(this.hiddenUntil) || 0, Date.now() - 36 * 3600_000) && !unchecks.has(i.id) && !closed(i)).map((item) => ({ item, pending: false }));
		for (const p of this.waiting) {
			if (p.kind === 'buy' && p.line) list.push({ item: { id: p.id, household_id: '', product_id: p.line.product_id, name: p.line.name, qty: p.line.qty, unit: p.line.unit ?? null, store_id: p.line.store_id, source: p.line.had ? 'thuis' : 'auto', checked_at: p.at, checked_by: null, created_at: p.at }, pending: true });
			if (p.kind === 'check') {
				const it = this.items.find((x) => x.id === p.itemId);
				if (it && !it.checked_at) list.push({ item: { ...it, ...p.set, checked_at: p.at }, pending: true });
			}
		}
		return list.sort((a, b) => (b.item.checked_at ?? '').localeCompare(a.item.checked_at ?? ''));
	}

	// ---------- acties ----------

	private hh() {
		const h = auth.member?.household_id;
		if (!supabase || !h) throw new Error('Niet ingelogd.');
		return h;
	}

	async addManual(name: string, product_id: string | null, qty: number | null, store_id: string | null, unit: string | null = null, meals?: Line['meals']) {
		const household_id = this.hh();
		const p = product_id ? pantry.product(product_id) : undefined;
		const { data, error } = await supabase!
			.from('shopping_items')
			.insert({ household_id, product_id, name: (p?.name ?? name).trim().slice(0, 80), qty, unit: p ? p.unit : qty ? unit : null, store_id: store_id ?? p?.store_id ?? null, source: 'handmatig', added_by: auth.session?.user.id, ...(meals ? { meals: bare(meals) } : {}) })
			.select()
			.single();
		if (error) throw error;
		if (!this.items.some((x) => x.id === data.id)) this.items = [...this.items, { ...(data as ShoppingItem), qty: data.qty === null ? null : Number(data.qty) }];
		return data.id as string;
	}

	async moveManual(id: string, store_id: string | null) {
		this.hh();
		const { error } = await supabase!.from('shopping_items').update({ store_id }).eq('id', id);
		if (error) throw error;
		this.items = this.items.map((x) => (x.id === id ? { ...x, store_id } : x));
	}

	async removeManual(id: string) {
		this.hh();
		const { error } = await supabase!.from('shopping_items').delete().eq('id', id);
		if (error) throw error;
		this.items = this.items.filter((x) => x.id !== id);
	}

	/** Afvinken: het gekochte gaat meteen in de voorraad. Zonder internet wordt het bewaard en later verwerkt. */
	async check(line: Line, amount?: number) {
		if (amount && line.product_id && amount !== line.qty) return this.checkPart(line, amount);
		if (line.manual) return this.checkOwn(line.manual.id, line.name, this.movedFields(line));
		if (line.meals) return this.buy({ product_id: line.product_id, qty: line.qty, unit: line.unit, name: line.name, store_id: line.store_id, meals: shareOf(line) });
		return this.buy({ product_id: line.product_id!, qty: line.qty ?? pantry.product(line.product_id!)?.pack ?? 1, name: line.name, store_id: line.store_id });
	}
	/** Al in huis, zonder voorraad: van de lijst voor de gerechten die gepland staan. Telt niet als gekocht. */
	async had(line: Line) {
		await this.buy({ product_id: line.product_id, qty: line.qty, unit: line.unit, name: line.name, store_id: null, had: true, meals: line.meals ? shareOf(line) : (line.manual?.meals ?? this.coverOf(line.manual!) ?? []) });
		// Door jou ergens anders neergezet: die regel is dan ook klaar.
		if (line.manual) await this.removeManual(line.manual.id);
	}
	/** Een berekende losse regel bij een winkel zetten; hij blijft bij dezelfde gerechten horen. */
	async toStore(line: Line, store_id: string | null) {
		await this.addManual(line.name, line.product_id, line.qty, store_id, line.unit, line.meals);
	}
	private buy(line: Bag) {
		const p = line.product_id ? pantry.product(line.product_id) : undefined;
		return this.act({ id: crypto.randomUUID(), kind: 'buy', line, name: line.name, ...(p ? { expires: pantry.defaultExpiry(p) } : {}), at: new Date().toISOString() });
	}
	/** set = wat er deze keer anders was, zoals de winkel of het product. */
	private checkOwn(itemId: string, name: string, own?: Partial<ShoppingItem>) {
		const item = this.items.find((x) => x.id === itemId);
		const meals = item && this.forMeals({ ...item, ...own });
		const set = own || meals ? { ...own, ...meals } : undefined;
		return this.act({ id: crypto.randomUUID(), kind: 'check', itemId, name, set, expires: this.expiryOf(itemId, set), at: new Date().toISOString() });
	}
	private expiryOf(itemId: string, set?: Partial<ShoppingItem>) {
		const p = pantry.product(set?.product_id ?? this.items.find((x) => x.id === itemId)?.product_id ?? '');
		return p ? pantry.defaultExpiry(p) : null;
	}

	/** Een eigen item dat deze keer ergens anders gehaald wordt: bij het afvinken klopt de winkel, en het product als dat een ander is. */
	private movedFields(l: Line): Partial<ShoppingItem> | undefined {
		if (!l.manual || !l.moved) return undefined;
		return { store_id: l.store_id, ...(l.moved.insteadOf ? { product_id: l.product_id, name: l.name, unit: l.unit, qty: l.qty } : {}) };
	}

	/** Een ander aantal gekocht dan er op de lijst staat. Is het minder, dan blijft de rest staan. */
	private async checkPart(line: Line, amount: number) {
		const l = { product_id: line.product_id!, qty: amount, name: line.name, store_id: line.store_id, ...(line.manual ? this.forMeals({ ...line.manual, qty: amount }, true) : line.meals ? { meals: shareOf(line, amount) } : {}) };
		if (!line.manual) return this.buy(l);
		const need = line.qty ?? amount;
		const set = this.movedFields(line);
		if (amount >= need) return this.checkOwn(line.manual.id, line.name, { ...set, qty: amount });
		if (set && !this.online) throw new Error('Een deel afvinken bij een andere winkel kan pas als je weer internet hebt.');
		if (set) await this.setItem(line.manual.id, set);
		await this.buy({ ...l, from: line.manual.id });
	}
	/** Ander aantal op de lijst. Een berekende regel wordt dan een vaste regel. */
	async setQty(line: Line, qty: number) {
		if (line.manual) return this.setItem(line.manual.id, { ...(line.moved?.insteadOf ? this.movedFields(line) : {}), qty });
		await this.addManual(line.name, line.product_id, qty, line.store_id, null, line.meals);
	}
	private async setItem(id: string, fields: Partial<ShoppingItem>) {
		this.hh();
		const { error } = await supabase!.from('shopping_items').update(fields).eq('id', id);
		if (error) throw error;
		this.items = this.items.map((x) => (x.id === id ? { ...x, ...fields } : x));
	}

	// ---------- niet op voorraad ----------

	/**
	 * Wat je nodig hebt en betaalt als je dit product neemt in plaats van wat er op de lijst staat.
	 * Is er bij storeId geen prijs bekend, dan de prijs van een andere winkel (zie price.store_id).
	 */
	swap(line: Line, p: Product, storeId?: string | null): { packs: number; price: Price | null } {
		const want = line.product_id ? pantry.product(line.product_id) : undefined;
		const need = line.qty ?? want?.pack ?? p.pack;
		const packs = Math.max(1, packsFor(want && want.id !== p.id ? (convert(need, want, p) ?? p.pack) : need, p.pack));
		const price = pantry.pick(p.id, storeId || undefined, line.bio, packs);
		// Een aanbieding van een andere winkel zegt hier niets: dan de gewone prijs daar.
		return { packs, price: price?.is_offer && storeId && price.store_id !== storeId ? (pantry.regularOf(price) ?? price) : price };
	}

	/** Niet op voorraad: halen bij een andere winkel. Eén regel, die bij beide winkels te zien is. */
	async elsewhere(line: Line, storeId: string, productId: string | null) {
		const household_id = this.hh();
		if (!this.online) throw new Error('Hiervoor is internet nodig.');
		const want = line.product_id ? pantry.product(line.product_id) : undefined;
		const p = productId ? pantry.product(productId) : want;
		const swapped = !!want && !!p && p.id !== want.id;
		const need = line.qty ?? want?.pack ?? null;
		const qty = swapped ? this.swap(line, p).packs * p.pack : need;
		const fields = { store_id: storeId, alt_for_store: line.store_id, qty, ...(line.meals ? { unit: line.unit, meals: bare(line.meals) } : {}), ...(p ? { product_id: p.id, name: p.name, unit: p.unit } : {}) };
		if (line.manual) {
			await this.setItem(line.manual.id, { ...fields, alt_for_store: line.manual.alt_for_store ?? line.store_id });
			return this.accept(line.store_id, line.product_id);
		}
		// source auto: haal je hem terug, dan rekent de lijst weer zelf.
		const { data, error } = await supabase!.from('shopping_items').insert({ household_id, name: line.name, ...fields, source: 'auto', added_by: auth.session?.user.id }).select().single();
		if (error) throw error;
		if (!this.items.some((x) => x.id === data.id)) this.items = [...this.items, { ...(data as ShoppingItem), qty: data.qty === null ? null : Number(data.qty) }];
		await this.accept(line.store_id, line.product_id);
	}
	/** Terug naar de oorspronkelijke winkel. */
	async backToStore(i: ShoppingItem) {
		if (i.source === 'auto') await this.removeManual(i.id);
		else await this.setItem(i.id, { store_id: i.alt_for_store ?? null, alt_for_store: null });
		await this.accept(i.alt_for_store ?? null, i.product_id);
	}
	/** Toch gevonden in de oorspronkelijke winkel: daar afvinken. */
	async foundAnyway(i: ShoppingItem) {
		await this.checkOwn(i.id, i.name, { store_id: i.alt_for_store ?? null, alt_for_store: null });
	}
	/** Wat bij deze winkel op was en nu ergens anders op de lijst staat. */
	outAt(storeId: string) {
		return this.items.filter((i) => i.alt_for_store === storeId && !i.checked_at && !i.ordered_at);
	}

	// ---------- winkelronde ----------

	tripAt(storeId: string | null | undefined): Trip | undefined {
		return storeId ? this.trips.find((t) => t.store_id === storeId && !t.finished_at && Date.now() - Date.parse(t.started_at) < TRIP_MAX) : undefined;
	}
	get openTrips() {
		return this.trips.filter((t) => this.tripAt(t.store_id)?.id === t.id);
	}
	async startTrip(storeId: string) {
		const household_id = this.hh();
		if (!this.online) throw new Error('Een winkelronde starten kan pas als je weer internet hebt. Afvinken werkt wel.');
		const me = auth.member!.id;
		const now = new Date().toISOString();
		// Oude ronde die nooit is afgerond: sluiten. Bezig: meedoen.
		const { data: open, error: e0 } = await supabase!.from('shopping_trips').select('*').eq('store_id', storeId).is('finished_at', null);
		if (e0) throw e0;
		for (const t of ((open ?? []) as Trip[]).filter((x) => !x.finished_at)) {
			const busy = Date.now() - Date.parse(t.started_at) < TRIP_MAX;
			await this.patchTrip(t, busy ? { shoppers: [...new Set([...t.shoppers, me])] } : { finished_at: now });
			if (busy) return;
		}
		const snapshot: Trip['snapshot'] = {};
		for (const l of this.lines.filter((x) => !x.later && x.store_id === storeId)) {
			const had = snapshot[lineId(l)]?.q;
			snapshot[lineId(l)] = { q: l.qty === null ? null : l.qty + (had ?? 0), n: l.name };
		}
		const { data, error } = await supabase!.from('shopping_trips').insert({ household_id, store_id: storeId, shoppers: [me], snapshot }).select().single();
		if (error) throw error;
		this.putTrip(data as Trip);
	}
	private async patchTrip(t: Trip, fields: Partial<Trip>) {
		const { error } = await supabase!.from('shopping_trips').update(fields).eq('id', t.id);
		if (error) throw error;
		this.putTrip({ ...t, ...fields });
	}
	private boughtIn(t: Trip) {
		return this.items.filter((i) => i.checked_at && i.checked_at >= t.started_at && i.store_id === t.store_id);
	}
	async finishTrip(t: Trip) {
		this.hh();
		const got = this.boughtIn(t);
		const total = got.reduce((s, i) => s + (i.price_paid ?? (i.product_id && i.qty ? (pantry.costOf(i.product_id, i.qty, i.store_id) ?? 0) : 0)), 0);
		await this.patchTrip(t, { finished_at: new Date().toISOString(), items: got.length, total: Math.round(total * 100) / 100 });
		const st = pantry.store(t.store_id);
		if (st?.shoppers?.length && auth.canEdit) await this.setShoppers(st, []);
		// Klaar bij de winkel waar alles deze keer vandaan kwam: daarna geldt weer de gewone verdeling.
		if (this.listPlan?.to === t.store_id && auth.canEdit) await this.setListPlan(null);
		return got.length;
	}
	/** Wie de volgende boodschappen bij deze winkel haalt. */
	async setShoppers(st: Store, shoppers: string[]) {
		await pantry.saveStore({ id: st.id, name: st.name, shoppers });
	}
	/** Wie de afgelopen 30 dagen het minst boodschappen deed, geteld met wat al is afgesproken. */
	async fairShopper(): Promise<string | null> {
		this.hh();
		const since = new Date(Date.now() - 30 * 86400000).toISOString();
		const { data, error } = await supabase!.from('shopping_trips').select('shoppers, items').gte('started_at', since).not('finished_at', 'is', null);
		if (error) throw error;
		const n = new Map(kitchen.helpers.map((m) => [m.id, 0]));
		const count = (ids: string[]) => ids.forEach((id) => n.has(id) && n.set(id, n.get(id)! + 1));
		for (const t of (data ?? []) as Pick<Trip, 'shoppers' | 'items'>[]) if (t.items > 0) count(t.shoppers);
		for (const s of pantry.stores) count(s.shoppers ?? []);
		return [...n.entries()].sort((a, b) => a[1] - b[1])[0]?.[0] ?? null;
	}
	/** Tijdens een ronde: is deze regel er later bijgekomen, of is er meer nodig? */
	changeOf(l: Line): 'nieuw' | 'meer' | 'minder' | null {
		const t = this.tripAt(l.store_id);
		if (!t || l.later || l.state === 'weg') return null;
		if (l.state) return l.state;
		const was = t.snapshot[lineId(l)];
		if (!was) return this.boughtIn(t).some((i) => i.product_id && i.product_id === l.product_id) ? null : 'nieuw';
		if (was.q === null || l.qty === null) return null;
		if (l.qty > was.q + 1e-9) return 'meer';
		// Minder nodig, en niet omdat er al een deel in de kar ligt.
		return l.qty < was.q - 1e-9 && !this.boughtIn(t).some((i) => i.product_id && i.product_id === l.product_id) ? 'minder' : null;
	}

	/**
	 * Iets anders gekocht dan er op de lijst stond: koppelen als vervanger, in de voorraad zetten en afvinken.
	 * Geeft terug waarom het niet meetelt voor het oorspronkelijke product, of null als het wel meetelt.
	 */
	async buyOther(line: Line, bought: Product, qty: number, bio: boolean): Promise<string | null> {
		this.hh();
		if (!this.online) throw new Error('Hiervoor is internet nodig. Vink het product straks af als je weer verbinding hebt.');
		const want = line.product_id ? pantry.product(line.product_id) : undefined;
		if (want && want.id !== bought.id) await pantry.linkSubs(want.id, bought.id, bio);
		if (line.manual) {
			await this.checkOwn(line.manual.id, bought.name, { product_id: bought.id, name: bought.name, qty, unit: bought.unit });
		} else {
			await this.buy({ product_id: bought.id, qty, name: bought.name, store_id: line.store_id, ...(line.meals ? { meals: bare(line.meals) } : {}) });
		}
		const w = want && pantry.product(want.id);
		const b = pantry.product(bought.id);
		const why = w && b && w.id !== b.id ? pantry.whyNot(w, b) : null;
		if (!why && line.product_id !== bought.id) await this.accept(line.store_id, line.product_id);
		return why;
	}

	async uncheck(item: ShoppingItem, isPending: boolean) {
		const back = (itemId: string, seen: string | null) => this.act({ id: crypto.randomUUID(), kind: 'uncheck', itemId, seen, name: item.name, at: new Date().toISOString() });
		if (!isPending) return back(item.id, item.checked_at);
		const p = this.pending.find((x) => x.id === item.id || (x.kind === 'check' && x.itemId === item.id));
		if (!p) return;
		this.forget(p.id);
		// Misschien kwam hij toch aan en raakte alleen het antwoord kwijt. Dan moet het ook daar terug.
		if (p.tried) await back(p.kind === 'buy' ? p.id : p.itemId!, null);
	}

	/**
	 * Verstuurt één actie. Elk soort is één transactie in de database en mag zo vaak herhaald worden als nodig:
	 * een aankoop met een bekend id, of een regel die al is afgevinkt, verandert niets meer.
	 */
	private async send(p: Pending, ms: number) {
		// Uit een oudere wachtrij: dan staat de houdbaarheidsdatum er nog niet bij, en die hangt van het product af.
		if (p.expires === undefined && p.kind !== 'uncheck' && !pantry.loaded) await pantry.load();
		if (p.kind === 'buy' && p.line) {
			const l = p.line;
			const prod = l.product_id ? pantry.product(l.product_id) : undefined;
			if (l.meals || !l.product_id) {
				const p_line = { product_id: l.product_id, name: l.name, qty: l.qty, unit: l.unit ?? null, store_id: l.store_id, source: l.had ? 'thuis' : l.from ? 'handmatig' : 'auto', meals: l.meals ?? null, from: l.from ?? null, expires_on: p.expires ?? null };
				this.take(await reach((signal) => supabase!.rpc('buy_for_meals', { p_id: p.id, p_line, p_at: new Date().toISOString() }).abortSignal(signal), ms));
				return;
			}
			const args = { p_id: p.id, p_product: l.product_id, p_qty: l.qty, p_store: l.store_id, p_expires: p.expires !== undefined ? p.expires : prod ? pantry.defaultExpiry(prod) : null, p_source: l.from ? 'handmatig' : 'auto', p_from: l.from ?? null, p_at: new Date().toISOString() };
			this.take(await reach((signal) => supabase!.rpc('buy_item', args).abortSignal(signal), ms));
		} else if (p.kind === 'check' && p.itemId) {
			const got = await this.checkItems([{ id: p.itemId, set: p.set, expires_on: p.expires !== undefined ? p.expires : this.expiryOf(p.itemId, p.set) }], ms);
			if (got.length) return;
			this.items = this.items.filter((x) => x.id !== p.itemId);
			throw new Error('Deze regel staat niet meer op de lijst. Misschien heeft een huisgenoot hem weggehaald.');
		} else if (p.kind === 'uncheck' && p.itemId) {
			this.take(await reach((signal) => supabase!.rpc('uncheck_item', { p_id: p.itemId, p_checked_at: p.seen ?? null }).abortSignal(signal), ms));
		}
	}
	private async checkItems(p_items: { id: string; set?: Partial<ShoppingItem>; expires_on: string | null }[], ms: number): Promise<ShoppingItem[]> {
		this.hh();
		return this.take(await reach((signal) => supabase!.rpc('check_items', { p_items, p_at: new Date().toISOString() }).abortSignal(signal), ms));
	}
	/** Neemt over wat de database van de lijst en de voorraad heeft gemaakt. */
	private take(data: unknown): ShoppingItem[] {
		const now = data as StockNow & { items: ShoppingItem[]; removed: string[] };
		const rows = new Map(now.items.map((x) => [x.id, { ...x, qty: x.qty === null ? null : Number(x.qty) }]));
		const known = this.items.filter((x) => !now.removed.includes(x.id)).map((x) => rows.get(x.id) ?? x);
		this.items = [...known, ...[...rows.values()].filter((x) => !known.some((y) => y.id === x.id))];
		pantry.put(now);
		return [...rows.values()];
	}

	/** Het stuk van een gewogen product dat bij het afvinken in de voorraad kwam met het gewone gewicht, en nog niet echt gewogen is. */
	guessedPiece(p: Product): Batch | null {
		const near = (a: string, b: string) => Math.abs(Date.parse(a) - Date.parse(b)) < 10 * 60_000;
		const bought = this.items.filter((i) => i.product_id === p.id && i.checked_at);
		return pantry.batchesOf(p.id).find((b) => Math.abs(b.qty - p.pack) < 1e-6 && bought.some((i) => near(i.checked_at!, b.added_at))) ?? null;
	}

	/** Betaalde prijs vastleggen: voor de uitgaven, en als actuele prijs bij die winkel. */
	/** Prijs per verpakking na het afvinken; een aanbieding telt alleen tot de einddatum. */
	async paid(item: ShoppingItem, price: number, offer: boolean, until: string | null, bio = false, like: Price | null = null) {
		this.hh();
		const p = item.product_id ? pantry.product(item.product_id) : undefined;
		if (!p) return;
		// price is de prijs van het schap; betaald is die min de bio-korting (niet op aanbiedingen).
		const store = item.store_id ?? p.store_id;
		const paid = offer ? price : price * (1 - pantry.discountAt(p.id, store, bio) / 100);
		const total = Math.round(paid * ((item.qty ?? p.pack) / p.pack) * 100) / 100;
		const { error } = await supabase!.from('shopping_items').update({ price_paid: total }).eq('id', item.id);
		if (error) throw error;
		this.items = this.items.map((x) => (x.id === item.id ? { ...x, price_paid: total } : x));
		await pantry.addPrice(p.id, store, price, offer, until, bio, like);
	}
	/** Alleen noteren wat dit kostte; de prijs van het product is al bewaard. */
	async notePaid(item: ShoppingItem, total: number) {
		this.hh();
		const { error } = await supabase!.from('shopping_items').update({ price_paid: total }).eq('id', item.id);
		if (error) throw error;
		this.items = this.items.map((x) => (x.id === item.id ? { ...x, price_paid: total } : x));
	}
	async setPaid(item: ShoppingItem, total: number) {
		this.hh();
		const { error } = await supabase!.from('shopping_items').update({ price_paid: total }).eq('id', item.id);
		if (error) throw error;
		this.items = this.items.map((x) => (x.id === item.id ? { ...x, price_paid: total } : x));
		const p = item.product_id ? pantry.product(item.product_id) : undefined;
		if (!p || !item.qty) return;
		// Hier vul je in wat je betaalde; bewaard wordt de prijs van het schap, dus zonder bio-korting.
		const store = item.store_id ?? p.store_id;
		const known = pantry.priceAt(p.id, store, undefined, packsFor(item.qty, p.pack));
		const bio = !!known?.organic;
		// Loopt er een aanbieding, dan is dit de actieprijs en niet ineens de gewone prijs.
		const offer = !!known?.is_offer;
		const disc = offer ? 0 : pantry.discountAt(p.id, store, bio);
		await pantry.addPrice(p.id, store, Math.round((total / (item.qty / p.pack) / (1 - disc / 100)) * 100) / 100, offer, known?.offer_until ?? null, bio, known);
	}

	/** Uit beeld, niet weg: de aankopen tellen mee voor de statistieken en de vaste boodschappen. */
	hideDone() {
		const last = this.items.reduce((m, i) => (i.checked_at && Date.parse(i.checked_at) > m ? Date.parse(i.checked_at) : m), Date.now());
		this.hiddenUntil = new Date(last).toISOString();
		writeLocal(`pansist-afgevinkt-${this.hh()}`, this.hiddenUntil);
	}

	// ---------- zonder internet ----------

	/** Nu onderweg na een tik. Staat al wel in de opslag: sluit je de app terwijl er nog geen antwoord is, dan is het niet weg. */
	private sending: Pending[] = [];

	/** Voert een actie meteen uit. Is er geen bereik, dan gaat hij met hetzelfde id in de wachtrij. */
	private async act(p: Pending) {
		const hh = this.hh();
		// Wacht er al iets, dan hoort dit daarachter: zo blijft de volgorde kloppen.
		if (!this.online || this.waiting.length) {
			this.pending = [...this.pending, p];
			this.savePending(hh);
			void this.flush();
			return;
		}
		this.sending = [...this.sending, { ...p, tried: true }];
		this.savePending(hh);
		let late = false;
		try {
			await this.send(p, limits.direct);
		} catch (e) {
			if (!(e instanceof NoReach)) throw e;
			late = true;
		} finally {
			this.sending = this.sending.filter((x) => x.id !== p.id);
			if (auth.member?.household_id === hh) {
				if (late) this.pending = [...this.pending, { ...p, tried: true }];
				this.savePending(hh);
			}
		}
	}
	/** Staat een aankoop al bij de regels uit de database, dan raakte alleen het antwoord kwijt en hoeft hij niet meer te wachten. */
	private settle() {
		const rest = this.pending.filter((p) => !(p.kind === 'buy' && this.items.some((i) => i.id === p.id)));
		if (rest.length === this.pending.length) return;
		this.pending = rest;
		this.savePending(this.hh());
	}
	/** Uit de wachtrij halen. */
	private forget(id: string) {
		this.pending = this.pending.filter((p) => p.id !== id);
		this.savePending(this.hh());
	}
	/** Iets wat niet verwerkt kon worden nog eens proberen. Bestaat de winkel niet meer, dan zonder winkel. */
	async retry(id: string) {
		const store = (s: string | null | undefined) => (s && pantry.store(s) ? s : null);
		this.pending = this.pending.map((p) => {
			if (p.id !== id) return p;
			const { error: _, ...rest } = p;
			return { ...rest, ...(p.line ? { line: { ...p.line, store_id: store(p.line.store_id) } } : {}), ...(p.set && 'store_id' in p.set ? { set: { ...p.set, store_id: store(p.set.store_id) } } : {}) };
		});
		this.savePending(this.hh());
		await this.flush();
	}
	/** Bewust weghalen wat niet verwerkt kon worden. */
	drop(id: string) {
		this.forget(id);
	}
	private readPending(hh: string): Pending[] {
		try {
			const list: Pending[] = JSON.parse(localStorage.getItem(`pansist:pending:${hh}`) ?? '[]');
			return list.filter((p) => !this.sending.some((x) => x.id === p.id));
		} catch {
			return [];
		}
	}
	private savePending(hh: string) {
		try {
			localStorage.setItem(`pansist:pending:${hh}`, JSON.stringify([...this.pending, ...this.sending]));
		} catch {
			/* niets */
		}
	}
	/** Bezig met versturen. */
	flushing = $state(false);
	/** Verstuurt wat er wacht, op volgorde. Bij geen bereik stoppen we tot de volgende keer; wat nooit gaat lukken, houdt de rest niet op. */
	flush(): Promise<void> {
		// Loopt er al een, dan wachten we op die.
		return (this.run ??= this.work().finally(() => (this.run = null)));
	}
	private run: Promise<void> | null = null;
	private async work() {
		const hh = auth.member?.household_id;
		if (!this.online || !supabase || !hh) return;
		// Nog niet op de lijst geweest sinds de app openging: dan staat de wachtrij alleen nog in de opslag.
		if (!this.pending.length) this.pending = this.readPending(hh);
		if (!this.waiting.length) return;
		this.flushing = true;
		let failed = 0;
		try {
			for (let p = this.waiting[0]; p; p = this.waiting[0]) {
				const { id } = p;
				this.pending = this.pending.map((x) => (x.id === id ? { ...x, tried: true } : x));
				this.savePending(hh);
				let error: string | undefined;
				try {
					await this.send(p, limits.queue);
				} catch (e) {
					if (e instanceof NoReach) return;
					error = friendlyError(e);
					failed++;
				}
				if (auth.member?.household_id !== hh) return; // intussen gewisseld of uitgelogd
				this.pending = error ? this.pending.map((x) => (x.id === id ? { ...x, error } : x)) : this.pending.filter((x) => x.id !== id);
				this.savePending(hh);
			}
		} finally {
			this.flushing = false;
			if (failed) toast.show(failed === 1 ? 'Eén boodschap kon niet verwerkt worden. Kijk bij Boodschappen.' : `${failed} boodschappen konden niet verwerkt worden. Kijk bij Boodschappen.`, 'warn', 8000);
		}
	}
}

export const shopping = new Shopping();
