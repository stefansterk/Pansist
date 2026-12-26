import type { RealtimeChannel } from '@supabase/supabase-js';
import { supabase } from './supabase';
import { auth } from './auth.svelte';
import type { Product, Store } from './types';
import { convert } from './substitutes';
import { pantry } from './pantry.svelte';
import { kitchen } from './kitchen.svelte';
import { addDaysISO, daysUntil, todayISO } from './format';
import { readSnapshot, saveSnapshot } from './snapshot';

export type ShoppingItem = {
	id: string;
	household_id: string;
	product_id: string | null;
	name: string;
	qty: number | null;
	unit: string | null;
	store_id: string | null;
	source: 'handmatig' | 'auto';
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
const lineId = (l: { product_id: string | null; manual: ShoppingItem | null }) => l.product_id ?? l.manual?.id ?? '';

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
};

export type DeliveryAlert = { store: Store; kind: 'deadline' | 'bezorgd'; date: string; deadline?: Date; open: number; basket: number };

type Pending = { id: string; kind: 'buy' | 'check' | 'uncheck'; line?: { product_id: string; qty: number; name: string; store_id: string | null }; itemId?: string; at: string };

class Shopping {
	loaded = $state(false);
	items = $state<ShoppingItem[]>([]);
	pending = $state<Pending[]>([]);
	trips = $state<Trip[]>([]);
	online = $state(typeof navigator === 'undefined' ? true : navigator.onLine);
	private channel: RealtimeChannel | null = null;
	private household = '';

	constructor() {
		if (typeof window !== 'undefined') {
			window.addEventListener('online', () => { this.online = true; this.flush(); });
			window.addEventListener('offline', () => (this.online = false));
		}
	}

	async load(force = false) {
		const hh = auth.member?.household_id;
		if (!supabase || !hh) return;
		if (!force && this.household === hh && this.loaded) return;
		this.household = hh;
		this.pending = this.readPending();
		const since = new Date(Date.now() - 36 * 3600000).toISOString();
		const [{ data, error }, tr] = await Promise.all([
			supabase.from('shopping_items').select('*').or(`checked_at.is.null,checked_at.gte.${since}`).order('created_at'),
			supabase.from('shopping_trips').select('*').gte('started_at', since).order('started_at')
		]);
		if (tr.data) this.trips = tr.data as Trip[];
		if (error) {
			const snap = readSnapshot<ShoppingItem[]>('shopping', hh);
			this.items = snap?.data ?? [];
			this.loaded = true;
			this.household = '';
			return;
		}
		this.items = (data as ShoppingItem[]).map((x) => ({ ...x, qty: x.qty === null ? null : Number(x.qty) }));
		this.loaded = true;
		this.snapshot();
		if (!force || !this.channel) this.subscribe(hh);
		this.flush();
	}

	private subscribe(hh: string) {
		if (!supabase) return;
		this.channel?.unsubscribe();
		this.channel = supabase
			.channel(`shopping-${hh}`)
			.on('postgres_changes', { event: '*', schema: 'public', table: 'shopping_items', filter: `household_id=eq.${hh}` }, (ev) => {
				if (ev.eventType === 'DELETE') this.items = this.items.filter((x) => x.id !== (ev.old as ShoppingItem).id);
				else {
					const row = { ...(ev.new as ShoppingItem), qty: (ev.new as ShoppingItem).qty === null ? null : Number((ev.new as ShoppingItem).qty) };
					this.items = this.items.some((x) => x.id === row.id) ? this.items.map((x) => (x.id === row.id ? row : x)) : [...this.items, row];
				}
			})
			.on('postgres_changes', { event: '*', schema: 'public', table: 'shopping_trips', filter: `household_id=eq.${hh}` }, (ev) => {
				if (ev.eventType === 'DELETE') this.trips = this.trips.filter((x) => x.id !== (ev.old as Trip).id);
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
	}

	// ---------- de lijst berekenen ----------

	/** Alle open regels: wat de weekplanning en de minimale voorraad vragen, plus handmatige items. */
	get lines(): Line[] {
		const today = todayISO();
		const end = addDaysISO(today, kitchen.prefs.horizon_days);
		const pendingBuys = new Map<string, number>();
		for (const p of this.pending) if (p.kind === 'buy' && p.line) pendingBuys.set(p.line.product_id, (pendingBuys.get(p.line.product_id) ?? 0) + p.line.qty);
		const pendingChecks = new Set(this.pending.filter((p) => p.kind === 'check').map((p) => p.itemId));
		const openManual = this.items.filter((i) => !i.checked_at && !i.ordered_at && !pendingChecks.has(i.id));
		// Besteld bij een bezorgwinkel maar nog niet bezorgd: telt mee vanaf de bezorgdag
		const incoming = this.items.filter((i) => i.ordered_at && !i.checked_at && i.product_id);

		// Wat er is of er al aankomt, per product. Vervangers tellen samen; zie pantry.allocate.
		const avail = new Map<string, number>();
		const have = (id: string) => avail.get(id) ?? 0;
		const add = (id: string, q: number) => avail.set(id, have(id) + q);
		for (const p of pantry.products) add(p.id, pantry.usableOf(p.id) + (pendingBuys.get(p.id) ?? 0));
		for (const i of openManual) if (i.product_id) add(i.product_id, i.qty ?? pantry.product(i.product_id)?.pack ?? 0);
		const arriving = incoming.map((i) => ({ id: i.product_id!, date: i.delivery_date ?? today, qty: i.qty ?? pantry.product(i.product_id!)?.pack ?? 0, used: false }));
		const arrive = (upTo: string) => { for (const a of arriving) if (!a.used && a.date <= upTo) { add(a.id, a.qty); a.used = true; } };

		// Behoefte per dag uit de planning, op volgorde van datum
		const demand: { date: string; pid: string; qty: number; why: string; bio?: boolean | null }[] = [];
		for (const plan of kitchen.plans) {
			if (plan.kind !== 'recept' || !plan.recipe_id || plan.cooked_at || plan.skipped || plan.date < today || plan.date >= end) continue;
			const r = kitchen.recipe(plan.recipe_id);
			const wd = plan.date === today ? 'vandaag' : new Date(plan.date + 'T12:00:00').toLocaleDateString('nl-NL', { weekday: 'short' });
			for (const n of kitchen.needs(plan.recipe_id, kitchen.cookPortions(plan), plan.choices).needs) demand.push({ date: plan.date, pid: n.product_id, qty: n.qty, why: `${wd}: ${r?.name ?? 'gerecht'}`, bio: plan.bio });
		}
		demand.sort((a, b) => a.date.localeCompare(b.date));

		type Buy = { now: number; later: number; laterFrom: string | null; needBy: string | null; laterNeedBy: string | null; due: string | null; bio: boolean; reasons: string[]; laterReasons: string[] };
		const buys = new Map<string, Buy>();
		const buy = (id: string) => {
			if (!buys.has(id)) buys.set(id, { now: 0, later: 0, laterFrom: null, needBy: null, laterNeedBy: null, due: null, bio: false, reasons: [], laterReasons: [] });
			return buys.get(id)!;
		};
		for (const d of demand) {
			const p = pantry.product(d.pid);
			if (!p) continue;
			arrive(d.date);
			const { uses, short } = pantry.allocate(d.pid, d.qty, have);
			for (const u of uses) add(u.product_id, -u.qty);
			if (short <= 0) continue;
			const c = pantry.buyChoice(p, d.bio);
			const qty = convert(short, p, c) ?? short;
			const b = buy(c.id);
			b.bio ||= pantry.wantsBio(c.id, d.bio);
			const shelf = pantry.shelfDays(c);
			if (shelf && daysUntil(d.date) >= shelf) {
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
		for (const p of pantry.products) {
			if (!(p.min_qty > 0)) continue;
			const total = pantry.totalOf(p, have);
			if (total + 1e-9 >= p.min_qty) continue;
			const c = pantry.buyChoice(p);
			const qty = convert(p.min_qty - Math.max(0, total), p, c) ?? p.min_qty;
			const b = buy(c.id);
			b.now += qty;
			b.bio ||= pantry.wantsBio(c.id);
			b.needBy ??= today;
			b.reasons.push(total <= 1e-9 ? 'op' : 'bijna op');
			add(c.id, qty);
		}

		const out: Line[] = [];
		for (const p of pantry.products) {
			const b = buys.get(p.id);
			if (!b) continue;
			const round = (q: number) => Math.ceil(q / p.pack - 1e-9) * p.pack;
			const base = { product_id: p.id, name: p.name, unit: p.unit, store_id: p.store_id, category: p.category, manual: null, bio: b.bio };
			if (b.now > 1e-9) out.push({ ...base, key: `auto-${p.id}`, qty: round(b.now), reasons: b.reasons, later: null, needBy: b.needBy ?? today, due: b.due, over: b.due && p.pack > 1 && (pantry.shelfDays(p) ?? 99) <= 7 ? round(b.now) - b.now : 0 });
			if (b.later > 1e-9) out.push({ ...base, key: `later-${p.id}`, qty: round(b.later), reasons: b.laterReasons, later: b.laterFrom, needBy: b.laterNeedBy ?? today, due: null });
		}
		// Zelf op de lijst gezet, maar wel nodig voor een gepland gerecht: vanaf welke dag?
		const dueOf = (pid: string) => {
			let left = pantry.usableOf(pid);
			for (const d of demand) if (d.pid === pid && (left -= d.qty) < -1e-9) return d.date;
			return null;
		};
		for (const i of openManual) {
			const p = i.product_id ? pantry.product(i.product_id) : undefined;
			out.push({ key: `m-${i.id}`, product_id: i.product_id, name: p?.name ?? i.name, qty: i.qty ?? (p ? p.pack : null), unit: p ? p.unit : i.unit, store_id: i.store_id ?? p?.store_id ?? null, category: p?.category ?? 'overig', reasons: [i.alt_for_store ? `niet op voorraad bij ${pantry.store(i.alt_for_store)?.name ?? 'de andere winkel'}` : 'zelf toegevoegd'], later: null, needBy: today, due: i.product_id ? dueOf(i.product_id) : null, manual: i });
		}
		return out;
	}

	// ---------- bezorgwinkels ----------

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
		const ids = this.items.filter((i) => i.store_id === st.id && i.ordered_at && !i.checked_at && i.delivery_date === cur.date).map((i) => i.id);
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
			const basket = d ? this.items.filter((i) => i.store_id === st.id && i.ordered_at && !i.checked_at && i.delivery_date === d.date).length : 0;
			if (d && d.deadline.getTime() - Date.now() < 24 * 3600000 && open + basket > 0) out.push({ store: st, kind: 'deadline', date: d.date, deadline: d.deadline, open, basket });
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
			const { error } = await supabase!.from('shopping_items').update({ ordered_at: now, delivery_date: date, store_id: storeId }).eq('id', line.manual.id);
			if (error) throw error;
			this.items = this.items.map((x) => (x.id === line.manual!.id ? { ...x, ordered_at: now, delivery_date: date, store_id: storeId } : x));
			return;
		}
		const { data, error } = await supabase!
			.from('shopping_items')
			.insert({ household_id, product_id: line.product_id, name: line.name, qty: line.qty, unit: p?.unit ?? line.unit, store_id: storeId, source: 'auto', added_by: auth.session?.user.id, ordered_at: now, delivery_date: date })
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
		const now = new Date().toISOString();
		for (const i of items) {
			const p = i.product_id ? pantry.product(i.product_id) : undefined;
			if (p) await pantry.add(p.id, i.qty ?? p.pack, pantry.defaultExpiry(p));
			const { error } = await supabase!.from('shopping_items').update({ checked_at: now, checked_by: auth.session?.user.id }).eq('id', i.id);
			if (error) throw error;
			this.items = this.items.map((x) => (x.id === i.id ? { ...x, checked_at: now } : x));
		}
	}

	/** Afgevinkt in de afgelopen uren, met de mogelijkheid om terug te zetten. */
	get done(): { item: ShoppingItem; pending: boolean }[] {
		const unchecks = new Set(this.pending.filter((p) => p.kind === 'uncheck').map((p) => p.itemId));
		// Na het afronden van een ronde hoeft het afgevinkte van die winkel niet meer in beeld.
		const closed = (i: ShoppingItem) => this.trips.some((t) => t.finished_at && t.store_id === i.store_id && i.checked_at! >= t.started_at && i.checked_at! <= t.finished_at);
		const list = this.items.filter((i) => i.checked_at && !unchecks.has(i.id) && !closed(i)).map((item) => ({ item, pending: false }));
		for (const p of this.pending) {
			if (p.kind === 'buy' && p.line) list.push({ item: { id: p.id, household_id: '', product_id: p.line.product_id, name: p.line.name, qty: p.line.qty, unit: null, store_id: p.line.store_id, source: 'auto', checked_at: p.at, checked_by: null, created_at: p.at }, pending: true });
			if (p.kind === 'check') {
				const it = this.items.find((x) => x.id === p.itemId);
				if (it && !it.checked_at) list.push({ item: { ...it, checked_at: p.at }, pending: true });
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

	async addManual(name: string, product_id: string | null, qty: number | null, store_id: string | null) {
		const household_id = this.hh();
		const p = product_id ? pantry.product(product_id) : undefined;
		const { data, error } = await supabase!
			.from('shopping_items')
			.insert({ household_id, product_id, name: (p?.name ?? name).trim().slice(0, 80), qty, unit: p ? p.unit : null, store_id: store_id ?? p?.store_id ?? null, source: 'handmatig', added_by: auth.session?.user.id })
			.select()
			.single();
		if (error) throw error;
		if (!this.items.some((x) => x.id === data.id)) this.items = [...this.items, { ...(data as ShoppingItem), qty: data.qty === null ? null : Number(data.qty) }];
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
		const at = new Date().toISOString();
		if (line.manual && !line.product_id) {
			if (!this.online) return this.queue({ id: crypto.randomUUID(), kind: 'check', itemId: line.manual.id, at });
			return this.doCheckManual(line.manual.id, null, null);
		}
		const qty = line.qty ?? pantry.product(line.product_id!)?.pack ?? 1;
		if (line.manual) {
			if (!this.online) return this.queue({ id: crypto.randomUUID(), kind: 'check', itemId: line.manual.id, at });
			return this.doCheckManual(line.manual.id, line.product_id, qty);
		}
		const l = { product_id: line.product_id!, qty, name: line.name, store_id: line.store_id };
		if (!this.online) return this.queue({ id: crypto.randomUUID(), kind: 'buy', line: l, at });
		return this.doBuy(l);
	}

	/** Een ander aantal gekocht dan er op de lijst staat. Is het minder, dan blijft de rest staan. */
	private async checkPart(line: Line, amount: number) {
		const l = { product_id: line.product_id!, qty: amount, name: line.name, store_id: line.store_id };
		if (!line.manual) return this.online ? this.doBuy(l) : this.queue({ id: crypto.randomUUID(), kind: 'buy', line: l, at: new Date().toISOString() });
		if (!this.online) throw new Error('Een deel afvinken kan pas als je weer internet hebt.');
		const need = line.qty ?? amount;
		await this.setItem(line.manual.id, { qty: amount < need ? need - amount : amount });
		if (amount < need) await this.doBuy(l, 'handmatig');
		else await this.doCheckManual(line.manual.id, l.product_id, amount);
	}
	/** Ander aantal op de lijst. Een berekende regel wordt dan een vaste regel. */
	async setQty(line: Line, qty: number) {
		if (line.manual) return this.setItem(line.manual.id, { qty });
		await this.addManual(line.name, line.product_id, qty, line.store_id);
	}
	private async setItem(id: string, fields: Partial<ShoppingItem>) {
		this.hh();
		const { error } = await supabase!.from('shopping_items').update(fields).eq('id', id);
		if (error) throw error;
		this.items = this.items.map((x) => (x.id === id ? { ...x, ...fields } : x));
	}

	// ---------- niet op voorraad ----------

	/** Niet op voorraad: halen bij een andere winkel. Eén regel, die bij beide winkels te zien is. */
	async elsewhere(line: Line, storeId: string, productId: string | null) {
		const household_id = this.hh();
		if (!this.online) throw new Error('Hiervoor is internet nodig.');
		const want = line.product_id ? pantry.product(line.product_id) : undefined;
		const p = productId ? pantry.product(productId) : want;
		const swapped = !!want && !!p && p.id !== want.id;
		const need = line.qty ?? want?.pack ?? null;
		const qty = swapped ? Math.max(1, Math.ceil((convert(need ?? want.pack, want, p) ?? p.pack) / p.pack - 1e-9)) * p.pack : need;
		const fields = { store_id: storeId, alt_for_store: line.store_id, qty, ...(p ? { product_id: p.id, name: p.name, unit: p.unit } : {}) };
		if (line.manual) return this.setItem(line.manual.id, { ...fields, alt_for_store: line.manual.alt_for_store ?? line.store_id });
		// source auto: haal je hem terug, dan rekent de lijst weer zelf.
		const { data, error } = await supabase!.from('shopping_items').insert({ household_id, name: line.name, ...fields, source: 'auto', added_by: auth.session?.user.id }).select().single();
		if (error) throw error;
		if (!this.items.some((x) => x.id === data.id)) this.items = [...this.items, { ...(data as ShoppingItem), qty: data.qty === null ? null : Number(data.qty) }];
	}
	/** Terug naar de oorspronkelijke winkel. */
	async backToStore(i: ShoppingItem) {
		if (i.source === 'auto') return this.removeManual(i.id);
		await this.setItem(i.id, { store_id: i.alt_for_store ?? null, alt_for_store: null });
	}
	/** Toch gevonden in de oorspronkelijke winkel: daar afvinken. */
	async foundAnyway(i: ShoppingItem) {
		await this.setItem(i.id, { store_id: i.alt_for_store ?? null, alt_for_store: null });
		const p = i.product_id ? pantry.product(i.product_id) : undefined;
		await this.doCheckManual(i.id, p?.id ?? null, p ? (i.qty ?? p.pack) : null);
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
		const snapshot = Object.fromEntries(this.lines.filter((l) => !l.later && l.store_id === storeId).map((l) => [lineId(l), { q: l.qty, n: l.name }]));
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
		if (st?.shoppers?.length) await this.setShoppers(st, []);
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
		if (!t || l.later) return null;
		const was = t.snapshot[lineId(l)];
		if (!was) return this.boughtIn(t).some((i) => i.product_id && i.product_id === l.product_id) ? null : 'nieuw';
		if (was.q === null || l.qty === null) return null;
		if (l.qty > was.q + 1e-9) return 'meer';
		// Minder nodig, en niet omdat er al een deel in de kar ligt.
		return l.qty < was.q - 1e-9 && !this.boughtIn(t).some((i) => i.product_id && i.product_id === l.product_id) ? 'minder' : null;
	}
	/** Stond bij het begin op de lijst, maar is intussen niet meer nodig. */
	goneIn(t: Trip): { id: string; name: string; qty: number | null }[] {
		const now = new Set(this.lines.filter((l) => !l.later).map(lineId));
		const got = new Set(this.items.filter((i) => i.checked_at && i.checked_at >= t.started_at).flatMap((i) => [i.product_id ?? '', i.id]));
		return Object.entries(t.snapshot).filter(([id]) => !now.has(id) && !got.has(id)).map(([id, x]) => ({ id, name: x.n, qty: x.q }));
	}

	/**
	 * Iets anders gekocht dan er op de lijst stond: koppelen als vervanger, in de voorraad zetten en afvinken.
	 * Geeft terug waarom het niet meetelt voor het oorspronkelijke product, of null als het wel meetelt.
	 */
	async buyOther(line: Line, bought: Product, qty: number, bio: boolean): Promise<string | null> {
		const household_id = this.hh();
		if (!this.online) throw new Error('Hiervoor is internet nodig. Vink het product straks af als je weer verbinding hebt.');
		const want = line.product_id ? pantry.product(line.product_id) : undefined;
		if (want && want.id !== bought.id) await pantry.linkSubs(want.id, bought.id, bio);
		if (line.manual) {
			const id = line.manual.id;
			const row = { product_id: bought.id, name: bought.name, qty, unit: bought.unit };
			const { error } = await supabase!.from('shopping_items').update(row).eq('id', id).eq('household_id', household_id);
			if (error) throw error;
			this.items = this.items.map((x) => (x.id === id ? { ...x, ...row } : x));
			await this.doCheckManual(id, bought.id, qty);
		} else {
			await this.doBuy({ product_id: bought.id, qty, name: bought.name, store_id: line.store_id });
		}
		const w = want && pantry.product(want.id);
		const b = pantry.product(bought.id);
		return w && b && w.id !== b.id ? pantry.whyNot(w, b) : null;
	}

	async uncheck(item: ShoppingItem, isPending: boolean) {
		if (isPending) {
			this.pending = this.pending.filter((p) => p.id !== item.id && p.itemId !== item.id);
			return this.savePending();
		}
		if (!this.online) return this.queue({ id: crypto.randomUUID(), kind: 'uncheck', itemId: item.id, at: new Date().toISOString() });
		return this.doUncheck(item);
	}

	private async doBuy(l: { product_id: string; qty: number; name: string; store_id: string | null }, source: 'auto' | 'handmatig' = 'auto') {
		const household_id = this.hh();
		const p = pantry.product(l.product_id);
		if (!p) return;
		await pantry.add(p.id, l.qty, pantry.defaultExpiry(p));
		const { data, error } = await supabase!
			.from('shopping_items')
			.insert({ household_id, product_id: p.id, name: p.name, qty: l.qty, unit: p.unit, store_id: l.store_id, source, added_by: auth.session?.user.id, checked_at: new Date().toISOString(), checked_by: auth.session?.user.id })
			.select()
			.single();
		if (error) throw error;
		if (!this.items.some((x) => x.id === data.id)) this.items = [...this.items, { ...(data as ShoppingItem), qty: Number(data.qty) }];
	}

	private async doCheckManual(id: string, product_id: string | null, qty: number | null) {
		this.hh();
		if (product_id && qty) {
			const p = pantry.product(product_id);
			if (p) await pantry.add(p.id, qty, pantry.defaultExpiry(p));
		}
		const now = new Date().toISOString();
		const { error } = await supabase!.from('shopping_items').update({ checked_at: now, checked_by: auth.session?.user.id }).eq('id', id);
		if (error) throw error;
		this.items = this.items.map((x) => (x.id === id ? { ...x, checked_at: now } : x));
	}

	private async doUncheck(item: ShoppingItem) {
		this.hh();
		if (item.product_id && item.qty) await pantry.use(item.product_id, Math.min(item.qty, pantry.stockOf(item.product_id)));
		if (item.source === 'auto') {
			const { error } = await supabase!.from('shopping_items').delete().eq('id', item.id);
			if (error) throw error;
			this.items = this.items.filter((x) => x.id !== item.id);
		} else {
			const { error } = await supabase!.from('shopping_items').update({ checked_at: null, checked_by: null }).eq('id', item.id);
			if (error) throw error;
			this.items = this.items.map((x) => (x.id === item.id ? { ...x, checked_at: null } : x));
		}
	}

	/** Betaalde prijs vastleggen: voor de uitgaven, en als actuele prijs bij die winkel. */
	/** Prijs per verpakking na het afvinken; een aanbieding telt alleen tot de einddatum. */
	async paid(item: ShoppingItem, price: number, offer: boolean, until: string | null) {
		this.hh();
		const p = item.product_id ? pantry.product(item.product_id) : undefined;
		if (!p) return;
		const total = Math.round(price * ((item.qty ?? p.pack) / p.pack) * 100) / 100;
		const { error } = await supabase!.from('shopping_items').update({ price_paid: total }).eq('id', item.id);
		if (error) throw error;
		this.items = this.items.map((x) => (x.id === item.id ? { ...x, price_paid: total } : x));
		await pantry.addPrice(p.id, item.store_id ?? p.store_id, price, offer, until);
	}
	async setPaid(item: ShoppingItem, total: number) {
		this.hh();
		const { error } = await supabase!.from('shopping_items').update({ price_paid: total }).eq('id', item.id);
		if (error) throw error;
		this.items = this.items.map((x) => (x.id === item.id ? { ...x, price_paid: total } : x));
		const p = item.product_id ? pantry.product(item.product_id) : undefined;
		if (p && item.qty) await pantry.addPrice(p.id, item.store_id ?? p.store_id, Math.round((total / (item.qty / p.pack)) * 100) / 100);
	}

	async clearDone() {
		this.hh();
		const ids = this.items.filter((i) => i.checked_at).map((i) => i.id);
		if (!ids.length) return;
		const { error } = await supabase!.from('shopping_items').delete().in('id', ids);
		if (error) throw error;
		this.items = this.items.filter((i) => !i.checked_at);
	}

	// ---------- zonder internet ----------

	private queue(p: Pending) {
		this.pending = [...this.pending, p];
		this.savePending();
	}
	private pendingKey() {
		return `pansist:pending:${auth.member?.household_id ?? ''}`;
	}
	private readPending(): Pending[] {
		try {
			return JSON.parse(localStorage.getItem(this.pendingKey()) ?? '[]');
		} catch {
			return [];
		}
	}
	private savePending() {
		try {
			localStorage.setItem(this.pendingKey(), JSON.stringify(this.pending));
		} catch {
			/* niets */
		}
	}
	private flushing = false;
	async flush() {
		if (this.flushing || !this.online || !this.pending.length || !auth.member) return;
		this.flushing = true;
		try {
			while (this.pending.length) {
				const p = this.pending[0];
				if (p.kind === 'buy' && p.line) await this.doBuy(p.line);
				if (p.kind === 'check' && p.itemId) {
					const it = this.items.find((x) => x.id === p.itemId);
					if (it && !it.checked_at) {
						const prod = it.product_id ? pantry.product(it.product_id) : undefined;
						await this.doCheckManual(it.id, prod?.id ?? null, prod ? (it.qty ?? prod.pack) : null);
					}
				}
				if (p.kind === 'uncheck' && p.itemId) {
					const it = this.items.find((x) => x.id === p.itemId);
					if (it?.checked_at) await this.doUncheck(it);
				}
				this.pending = this.pending.slice(1);
				this.savePending();
			}
		} catch {
			/* volgende keer opnieuw */
		} finally {
			this.flushing = false;
		}
	}
}

export const shopping = new Shopping();
