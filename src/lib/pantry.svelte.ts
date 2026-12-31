import { lookupFacts, lookupNutriScores } from './off';
import { allocate, convert, whyNot } from './substitutes';
import { setName } from './sets';
import { bestOffer, minPacks, packsFor } from './offers';
import type { RealtimeChannel } from '@supabase/supabase-js';
import { supabase, settled } from './supabase';
import { auth } from './auth.svelte';
import type { Batch, Price, Product, Store, Used } from './types';
import { CATEGORIES, isFood } from './types';
import { addDaysISO, dayOf, dayText, daysUntil, fmtEuro, todayISO } from './format';
import { groupBy } from './group';
import { habitOf, WASTE_DAYS, type Habit, type Tossed } from './waste';
import { unitPrice } from './unitPrice';
import { readSnapshot, saveSnapshot } from './snapshot';
import { onDeleted, without } from './live';
import { isLoose, partsOf, type Part } from './packs';
import { codeKey, isPublicCode, lookupCode } from './barcode';
import { isWeighed } from './weighed';
import { isTerra } from './terra';
import { asPrice, plausible, type SharedPrice } from './sharedPrices';
import { changeOf, type PriceChange } from './priceChange';
import { judge } from './priceHistory';

export type Status = 'op' | 'bijna' | 'ok' | 'leeg';

/** Gedeelde gegevens van het huishouden: winkels, producten en voorraad, live bijgewerkt. */
class Pantry {
	loaded = $state(false);
	error = $state('');
	stores = $state<Store[]>([]);
	products = $state<Product[]>([]);
	batches = $state<Batch[]>([]);
	/** Zelf ingevulde prijzen, nieuwste eerst. */
	prices = $state<Price[]>([]);
	/** Deelt dit huishouden prijzen? null = nog niet bekend of niet beschikbaar. */
	sharing = $state<boolean | null>(null);
	/** Prijzen van andere huishoudens; een eigen prijs gaat altijd voor. */
	private shared = $state<Price[]>([]);
	private channel: RealtimeChannel | null = null;
	private household = '';

	/** De laatst bewaarde stand laten zien; false als die er niet is. */
	private restore(hh: string): boolean {
		const snap = readSnapshot<{ stores: Store[]; products: Product[]; batches: Batch[]; prices?: Price[] }>('pantry', hh);
		if (!snap) return false;
		this.stores = snap.data.stores;
		this.products = snap.data.products;
		this.batches = snap.data.batches;
		this.prices = snap.data.prices ?? [];
		this.loaded = true;
		return true;
	}

	async load(force = false) {
		const hh = auth.member?.household_id;
		if (!supabase || !hh) return;
		if (!force && this.household === hh && this.loaded) return;
		this.household = hh;
		const since = new Date(Date.now() - 365 * 86400000).toISOString();
		// Niet wachten op internet: meteen de laatste stand laten zien, en daarna bijwerken.
		if (!this.loaded) this.restore(hh);
		const [s, p, b, pr] = await settled(() => Promise.all([
			supabase!.from('stores').select('*').order('sort').order('name'),
			supabase!.from('products').select('*').order('name'),
			supabase!.from('pantry_batches').select('*').order('expires_on', { nullsFirst: false }),
			this.fetchPrices(since)
		]));
		if (this.household !== hh) return; // intussen gewisseld
		const err = s.error ?? p.error ?? b.error;
		if (err) {
			if (!this.loaded && !this.restore(hh)) this.error = err.message;
			this.household = '';
			return;
		}
		this.stores = s.data as Store[];
		this.products = (p.data as Product[]).map((x) => ({ ...x, pack: Number(x.pack), min_qty: Number(x.min_qty) }));
		this.batches = (b.data as Batch[]).map((x) => ({ ...x, qty: Number(x.qty) }));
		this.prices = ((pr.data as Price[] | null) ?? []).map((x) => ({ ...x, price: Number(x.price) }));
		this.loaded = true;
		this.snapshot();
		if (!force || !this.channel) this.subscribe(hh);
		this.loadShared().catch(() => {});
		this.loadWaste().catch(() => {});
		if (!force) this.fillNutriScores().then(() => this.fillFacts()).catch(() => {});
	}

	/** De server geeft hooguit duizend regels per keer. Na een paar maanden zijn het er meer, dus per duizend ophalen. */
	private async fetchPrices(since: string): Promise<{ data: Price[] | null }> {
		const data: Price[] = [];
		for (let n = 0; ; n += 1000) {
			const r = await supabase!.from('product_prices').select('*').gte('recorded_at', since).order('recorded_at', { ascending: false }).order('id').range(n, n + 999);
			if (r.error) return { data: n ? data : null };
			data.push(...(r.data as Price[]));
			if (r.data.length < 1000) return { data };
		}
	}
	/** Prijzen van meer dan een jaar terug, per product pas opgehaald als je het verloop bekijkt. */
	private older = $state.raw<Record<string, Price[]>>({});
	async loadOlder(pid: string) {
		const hh = this.household;
		if (!supabase || !hh || this.older[pid]) return;
		const { data, error } = await supabase.from('product_prices').select('*').eq('product_id', pid).lt('recorded_at', new Date(Date.now() - 365 * 86400000).toISOString()).order('recorded_at', { ascending: false }).limit(1000);
		if (error || this.household !== hh) return;
		this.older = { ...this.older, [pid]: (data as Price[]).filter((x) => x.product_id === pid).map((x) => ({ ...x, price: Number(x.price) })) };
	}
	/** Alle eigen prijzen van een product, nieuwste eerst, met wat er van vroeger is opgehaald. */
	historyOf(pid: string): Price[] {
		const own = this.ownOf(pid);
		const old = this.older[pid];
		if (!old?.length) return own;
		const ids = new Set(own.map((x) => x.id));
		return [...own, ...old.filter((x) => !ids.has(x.id))];
	}
	/** Een verkeerd ingevulde prijs weghalen. Geeft de weg terug voor ongedaan maken. */
	async removePrice(pr: Price): Promise<() => Promise<void>> {
		this.hh();
		const { error } = await supabase!.from('product_prices').delete().eq('id', pr.id);
		if (error) throw error;
		this.prices = without(this.prices, pr.id);
		const { [pr.product_id]: old, ...rest } = this.older;
		if (old) this.older = { ...rest, [pr.product_id]: without(old, pr.id) };
		return async () => {
			const { error } = await supabase!.from('product_prices').insert(pr);
			if (error) throw error;
			if (!this.prices.some((x) => x.id === pr.id)) this.prices = [...this.prices, pr].sort((a, b) => b.recorded_at.localeCompare(a.recorded_at));
		};
	}
	/** Of een aanbieding echt goedkoop is, voor zover we dat weten. */
	judge(pr: Price): { text: string; good: boolean } | null {
		const p = this.product(pr.product_id);
		if (!p) return null;
		const now = this.pricesOf(p.id, !!pr.organic).find((x) => x.store_id !== pr.store_id && !x.seen);
		return judge(pr, this.historyOf(p.id), todayISO(), now ? { price: now.price, store: this.store(now.store_id)?.name ?? 'een andere winkel' } : null, (n) => this.priceSay(p, n), (id) => this.store(id)?.name ?? '');
	}

	/** Haalt op de achtergrond de Nutri-Score op voor producten met een barcode die nog niet opgezocht zijn. */
	private async fillNutriScores() {
		const todo = this.products.filter((p) => isPublicCode(lookupCode(p)) && p.nutriscore == null);
		if (!todo.length || !supabase || !auth.canEdit) return;
		const found = await lookupNutriScores(todo.map(lookupCode));
		const byGrade: Record<string, string[]> = {};
		for (const p of todo) {
			const g = found[lookupCode(p)];
			if (g) (byGrade[g] ??= []).push(p.id);
		}
		for (const [g, ids] of Object.entries(byGrade)) {
			const { error } = await supabase.from('products').update({ nutriscore: g }).in('id', ids);
			if (error) return;
			this.products = this.products.map((x) => (ids.includes(x.id) ? { ...x, nutriscore: g as Product['nutriscore'] } : x));
		}
	}

	/**
	 * Vezels, zout en genoemde sporen ophalen voor producten die nog niet zijn opgezocht.
	 * Sporen vullen we alleen aan als er iets genoemd wordt: dat geeft hooguit een waarschuwing te veel.
	 */
	private async fillFacts() {
		const todo = this.products.filter((p) => isPublicCode(lookupCode(p)) && !p.nutrition && isFood(p.category)).slice(0, 24);
		if (!todo.length || !supabase || !auth.canEdit) return;
		const hh = this.household;
		const found = await lookupFacts(todo.map(lookupCode));
		for (const p of todo) {
			if (this.household !== hh) return;
			const f = found[lookupCode(p)];
			if (!f) continue;
			await this.patchProduct(p.id, { nutrition: f.nutrition, ...(f.traces.length && !p.traces ? { traces: f.traces } : {}) });
		}
	}

	private subscribe(hh: string) {
		if (!supabase) return;
		this.channel?.unsubscribe();
		const filter = `household_id=eq.${hh}`;
		const apply = <T extends { id: string }>(list: T[], ev: { eventType: string; new: unknown; old: unknown }, norm: (x: T) => T = (x) => x): T[] => {
			if (ev.eventType === 'DELETE') return without(list, (ev.old as T).id);
			const row = norm(ev.new as T);
			const i = list.findIndex((x) => x.id === row.id);
			if (i === -1) return [...list, row];
			const copy = [...list];
			copy[i] = row;
			return copy;
		};
		this.channel = onDeleted(supabase.channel(`pantry-${hh}`), {
			stores: (id) => (this.stores = without(this.stores, id)),
			products: (id) => (this.products = without(this.products, id)),
			product_prices: (id) => (this.prices = without(this.prices, id)),
			pantry_batches: (id) => (this.batches = without(this.batches, id))
		})
			.on('postgres_changes', { event: '*', schema: 'public', table: 'stores', filter }, (ev) => (this.stores = apply(this.stores, ev)))
			.on('postgres_changes', { event: '*', schema: 'public', table: 'products', filter }, (ev) =>
				(this.products = apply(this.products, ev, (x: Product) => ({ ...x, pack: Number(x.pack), min_qty: Number(x.min_qty) })))
			)
			.on('postgres_changes', { event: '*', schema: 'public', table: 'product_prices', filter }, (ev) =>
				(this.prices = apply(this.prices, ev, (x: Price) => ({ ...x, price: Number(x.price) })).sort((a, b) => b.recorded_at.localeCompare(a.recorded_at)))
			)
			.on('postgres_changes', { event: '*', schema: 'public', table: 'pantry_batches', filter }, (ev) =>
				(this.batches = apply(this.batches, ev, (x: Batch) => ({ ...x, qty: Number(x.qty) })))
			)
			.subscribe();
	}

	snapshot() {
		if (this.household) saveSnapshot('pantry', this.household, { stores: this.stores, products: this.products, batches: this.batches, prices: this.prices });
	}

	reset() {
		this.channel?.unsubscribe();
		this.channel = null;
		this.loaded = false;
		this.household = '';
		this.stores = [];
		this.products = [];
		this.batches = [];
		this.prices = [];
		this.older = {};
		this.shared = [];
		this.sharing = null;
		this.waste = [];
	}

	// ---------- prijzen delen ----------

	/** Los van de rest: lukt dit niet, dan rekent de app gewoon met de eigen prijzen. */
	async loadShared() {
		const hh = this.household;
		if (!supabase || !hh) return;
		const s = await supabase.from('price_sharing').select('household_id');
		if (this.household !== hh || s.error) return;
		const on = s.data.length > 0;
		const r = on ? await supabase.rpc('shared_prices') : null;
		if (this.household !== hh) return;
		this.sharing = on;
		this.shared = r && !r.error ? (r.data as SharedPrice[]).map(asPrice) : [];
	}
	async setSharing(on: boolean) {
		this.hh();
		const { error } = await supabase!.rpc('set_price_sharing', { p_on: on });
		if (error) throw error;
		this.sharing = on;
		if (!on) this.shared = [];
		await this.loadShared();
	}
	/** Is er zelf al eens een prijs ingevuld? */
	priced(pid: string): boolean {
		return this.ownOf(pid).length > 0;
	}
	private ownOf(pid: string) {
		return this.priceBy.get(pid) ?? [];
	}
	private sharedOf(pid: string) {
		const list = this.shared.filter((x) => x.product_id === pid);
		if (!list.length) return list;
		const own = this.ownOf(pid);
		return list.filter((x) => plausible(x, own));
	}

	// ---------- afgeleide gegevens ----------

	// Opzoeklijsten, één keer per wijziging gemaakt: schermen vragen per regel tientallen keren naar een product.
	private byId = $derived(new Map(this.products.map((p) => [p.id, p])));
	private byGroup = $derived(groupBy(this.products.filter((p) => p.group_id), (p) => p.group_id!));
	private byBioOf = $derived(new Map(this.products.filter((p) => p.bio_of).reverse().map((p) => [p.bio_of!, p])));
	private byProduct = $derived(groupBy([...this.batches].sort((a, b) => (a.expires_on ?? '9999').localeCompare(b.expires_on ?? '9999') || (a.added_at ?? '').localeCompare(b.added_at ?? '')), (b) => b.product_id));
	private priceBy = $derived(groupBy(this.prices, (x) => x.product_id));

	product(id: string) {
		return this.byId.get(id);
	}
	store(id: string | null) {
		return id ? this.stores.find((s) => s.id === id) : undefined;
	}
	batchesOf(pid: string) {
		return [...(this.byProduct.get(pid) ?? [])];
	}
	stockOf(pid: string) {
		return (this.byProduct.get(pid) ?? []).reduce((s, b) => s + b.qty, 0);
	}

	// ---------- vervangers ----------

	/** Voorraad die nog niet over datum is; dit telt voor de planning en de lijst. */
	usableOf(pid: string) {
		return (this.byProduct.get(pid) ?? []).reduce((s, b) => (!b.expires_on || daysUntil(b.expires_on) >= 0 ? s + b.qty : s), 0);
	}
	/** Alle producten die aan dit product gekoppeld zijn. */
	groupOf(p: Product): Product[] {
		return p.group_id ? (this.byGroup.get(p.group_id) ?? []).filter((x) => x.id !== p.id) : [];
	}
	/** Reden waarom een gekoppeld product niet vanzelf meetelt, of null. */
	whyNot(want: Product, sub: Product) {
		return whyNot(want, sub, kitchenPrefs.allergies, kitchenPrefs.traces);
	}
	/** Vervangers die vanzelf mee mogen tellen: passend dieet, geen allergie, en om te rekenen. */
	subsFor(p: Product): Product[] {
		return this.groupOf(p).filter((x) => !this.whyNot(p, x));
	}
	/** Producten die over en weer hetzelfde zijn; die staan als één regel in de voorraad. Een gewoon product is zijn eigen groep. */
	setOf(p: Product): Product[] {
		const all = [p, ...this.groupOf(p)];
		if (all.length < 2 || all.some((a) => all.some((b) => a.id !== b.id && this.whyNot(a, b)))) return [p];
		const at = (x: Product) => x.group_order ?? 999;
		return all.sort((a, b) => at(a) - at(b) || Number(b.min_qty > 0) - Number(a.min_qty > 0) || a.name.localeCompare(b.name, 'nl') || a.id.localeCompare(b.id));
	}
	/** Naam van de groep, of gewoon van het product. */
	nameOf(p: Product): string {
		const set = this.setOf(p);
		return set.length > 1 ? (p.group_name ?? setName(set.map((x) => x.name))) : p.name;
	}
	/** Eigen naam voor de groep; leeg of gelijk aan wat de app zelf kiest, dan weer automatisch. */
	async renameSet(p: Product, name: string) {
		this.hh();
		const all = [p, ...this.groupOf(p)];
		const clean = name.trim().slice(0, 60);
		const group_name = clean && clean !== setName(all.map((x) => x.name)) ? clean : null;
		if (group_name === (p.group_name ?? null)) return;
		const ids = all.map((x) => x.id);
		const { error } = await supabase!.from('products').update({ group_name }).in('id', ids);
		if (error) throw error;
		this.products = this.products.map((x) => (ids.includes(x.id) ? { ...x, group_name } : x));
	}
	/** Zet de producten van een groep in deze volgorde; bovenaan staat de voorkeur. */
	async sortSet(ids: string[]) {
		this.hh();
		const before = this.products;
		const moved = ids.map((id, i) => ({ id, i })).filter(({ id, i }) => this.product(id) && this.product(id)!.group_order !== i);
		this.products = before.map((x) => { const m = moved.find((y) => y.id === x.id); return m ? { ...x, group_order: m.i } : x; });
		for (const { id, i } of moved) {
			const { error } = await supabase!.from('products').update({ group_order: i }).eq('id', id);
			if (error) {
				this.products = this.products.map((x) => (ids.includes(x.id) ? { ...x, group_order: before.find((y) => y.id === x.id)?.group_order ?? null } : x));
				throw error;
			}
		}
	}
	/** Welk product van een groep eraf gaat: een open pak, dan wat het eerst over datum gaat. */
	firstOut(set: Product[]): Product | undefined {
		const at = (p: Product) => this.nextExpiry(p.id) ?? '9999';
		return set.filter((p) => this.stockOf(p.id) > 1e-9).sort((a, b) => Number(!!this.openOf(b)) - Number(!!this.openOf(a)) || at(a).localeCompare(at(b)))[0];
	}
	/** Wat er echt gebruikt wordt als een gerecht dit vraagt: wat in huis is, en voor de rest wat er gekocht wordt. */
	actual(p: Product, qty: number): Product[] {
		if (!p.group_id) return [p];
		const { uses, short } = this.allocate(p.id, qty);
		const ids = [...uses.map((u) => u.product_id), ...(short > 0 || !uses.length ? [this.buyChoice(p).id] : [])];
		return ids.map((id) => this.product(id)).filter((x): x is Product => !!x);
	}
	allocate(pid: string, qty: number, have: (id: string) => number = (id) => this.usableOf(id), exact = false) {
		const p = this.product(pid);
		if (!p) return { uses: [], short: qty };
		return allocate(p, qty, exact ? [] : this.subsFor(p), have, (id) => this.nextExpiry(id));
	}
	/** Of een hoeveelheid in huis is, eventueel met een vervanger. */
	covered(pid: string, qty: number, exact = false) {
		return this.allocate(pid, qty, undefined, exact).short === 0;
	}
	/** Voorraad van het product en zijn vervangers samen, in de eenheid van het product. */
	totalOf(p: Product, have: (id: string) => number = (id) => this.usableOf(id)) {
		return this.subsFor(p).reduce((s, x) => s + (convert(have(x.id), x, p) ?? 0), have(p.id));
	}
	/** Of het product zelf biologisch is: zo aangevinkt, of gekoppeld als bio-variant. */
	isBio(p: Product) {
		return !!p.organic || !!p.bio_of;
	}
	bioVariant(p: Product) {
		return this.byBioOf.get(p.id);
	}
	/** Welk product op de lijst komt: de bio-variant als het huishouden bio wil, anders het product zelf. */
	buyChoice(p: Product, want?: boolean | null): Product {
		if (p.bio_of) return p.bio_pref === 'nee' || (want === false && p.bio_pref !== 'ja') ? (this.product(p.bio_of) ?? p) : p;
		const bio = this.bioVariant(p);
		if (bio && this.wantsBio(p.id, want) && !this.whyNot(p, bio)) return bio;
		// Uit een groep: liefst van een winkel waar jullie komen, dan de goedkoopste. Weten we dat niet, dan het product zelf.
		const set = this.setOf(p).filter((x) => !x.bio_of);
		if (set.length < 2) return p;
		const near = set.filter((x) => this.store(x.store_id));
		const list = near.length ? near : set;
		// Zelf gesorteerd: dan is de bovenste de keuze, ook als een andere goedkoper is.
		if (list[0].group_order != null) return list[0];
		const price = (x: Product) => { const pr = this.pick(x.id, undefined, want); const n = convert(x.pack, x, p); return pr && n ? pr.price / n : null; };
		const costs = list.map((x) => ({ x, c: price(x) }));
		const own = list.includes(p) ? p : list[0];
		if (costs.some((k) => k.c === null)) return own;
		return costs.reduce((a, b) => (b.c! < a.c! - 1e-9 || (b.x === own && b.c! <= a.c! + 1e-9) ? b : a)).x;
	}

	/** Twee producten mogen elkaar vervangen. Zitten ze al in een groep, dan worden die groepen samengevoegd. */
	async linkSubs(aId: string, bId: string, bio = false) {
		this.hh();
		const a = this.product(aId);
		const b = this.product(bId);
		if (!a || !b || a.id === b.id) return;
		const gid = a.group_id ?? b.group_id ?? crypto.randomUUID();
		const group_name = a.group_name ?? b.group_name ?? null;
		const ids = [a, b, ...this.groupOf(a), ...this.groupOf(b)].filter((x) => x.group_id !== gid || (x.group_name ?? null) !== group_name).map((x) => x.id);
		if (ids.length) {
			const { error } = await supabase!.from('products').update({ group_id: gid, group_name }).in('id', ids);
			if (error) throw error;
			this.products = this.products.map((x) => (ids.includes(x.id) ? { ...x, group_id: gid, group_name } : x));
		}
		if (bio) await this.patchProduct(b.id, { bio_of: a.bio_of ?? a.id, organic: true });
	}
	/** Haalt een product uit zijn groep; blijft er één over, dan vervalt de groep. */
	async unlinkSub(id: string) {
		this.hh();
		const p = this.product(id);
		if (!p) return;
		const rest = this.groupOf(p);
		const ids = rest.length <= 1 ? [id, ...rest.map((x) => x.id)] : [id];
		const { error } = await supabase!.from('products').update({ group_id: null, group_name: null, group_order: null, bio_of: null }).in('id', ids);
		if (error) throw error;
		const kids = this.products.filter((x) => x.bio_of === id && !ids.includes(x.id)).map((x) => x.id);
		if (kids.length) {
			const { error: e2 } = await supabase!.from('products').update({ bio_of: null }).in('id', kids);
			if (e2) throw e2;
		}
		this.products = this.products.map((x) => (ids.includes(x.id) ? { ...x, group_id: null, group_name: null, group_order: null, bio_of: null } : kids.includes(x.id) ? { ...x, bio_of: null } : x));
	}

	statusOf(p: Product): Status {
		const q = this.stockOf(p.id);
		if (p.min_qty > 0 && q < p.min_qty && this.subsFor(p).length && this.totalOf(p) + 1e-9 >= p.min_qty) return q > 0 ? 'ok' : 'leeg';
		if (p.min_qty > 0 && q <= 0) return 'op';
		if (p.min_qty > 0 && q < p.min_qty) return 'bijna';
		return q > 0 ? 'ok' : 'leeg';
	}
	/** Eerstvolgende houdbaarheidsdatum, of null */
	nextExpiry(pid: string) {
		return this.batchesOf(pid).find((b) => b.expires_on)?.expires_on ?? null;
	}
	shelfDays(p: Pick<Product, 'shelf_days' | 'category'>) {
		return p.shelf_days ?? CATEGORIES.find((c) => c.id === p.category)?.shelf ?? null;
	}
	defaultExpiry(p: Pick<Product, 'shelf_days' | 'category'>) {
		const d = this.shelfDays(p);
		return d ? addDaysISO(todayISO(), d) : null;
	}
	expiringSoon(pid: string, within = 2) {
		const e = this.nextExpiry(pid);
		return e !== null && daysUntil(e) <= within;
	}

	/** Waarom de voorraad van dit product misschien niet klopt, of null als er niets te twijfelen valt. */
	doubt(p: Product): string | null {
		const list = this.batchesOf(p.id).filter((b) => b.qty > 1e-9);
		if (!list.length) return null;
		const checked = p.checked_at ? dayOf(p.checked_at) : null;
		if (list.some((b) => b.expires_on && daysUntil(b.expires_on) < 0) && checked !== todayISO()) return 'over datum';
		// Nog nooit nagekeken: tel vanaf het moment dat het in huis kwam.
		const since = -daysUntil(checked ?? list.map((b) => dayOf(b.added_at)).sort()[0]);
		const rest = this.stockOf(p.id) % p.pack;
		if (p.pack > 1 && !this.isWeighed(p) && rest > p.pack * 0.01 && rest < p.pack * 0.99 && since >= 3) return 'aangebroken';
		if (since >= 14) return 'lang niet nagekeken';
		return null;
	}
	get doubts() {
		return this.products.map((p) => ({ p, why: this.doubt(p) })).filter((x): x is { p: Product; why: string } => !!x.why);
	}
	/** Voedsel waarvan nog niet is ingevuld welke allergenen erin zitten. */
	get allergensMissing() {
		return this.products.filter((p) => !p.allergens && isFood(p.category)).sort((a, b) => a.name.localeCompare(b.name, 'nl'));
	}
	/** Producten die op moeten en er nog zijn. */
	get mustUse() {
		return this.products.filter((p) => p.use_up && this.usableOf(p.id) > 0);
	}
	/** Voorraad klopt: onthoud wanneer dat is nagekeken. */
	async markChecked(id: string) {
		this.hh();
		const checked_at = new Date().toISOString();
		const { error } = await supabase!.from('products').update({ checked_at }).eq('id', id);
		if (error) throw error;
		this.products = this.products.map((x) => (x.id === id ? { ...x, checked_at } : x));
	}

	// ---------- prijzen ----------

	/** Laatst bekende prijs per verpakking bij een winkel (aanbieding alleen zolang die geldt). */
	/**
	 * Laatst bekende prijs per verpakking bij een winkel (aanbieding alleen zolang die geldt).
	 * bio: true = de biologische prijs, met de bio-korting van de winkel (niet op aanbiedingen);
	 * zonder bio = wat het huishouden voor dit product zou kopen (bio als dat gewenst en bekend is).
	 * packs = zoveel verpakkingen koop je; "vanaf 2 stuks" telt alleen mee als dat er genoeg zijn.
	 */
	priceAt(pid: string, storeId: string | null, bio?: boolean, packs = 1): Price | null {
		if (bio === undefined) return (this.wantsBio(pid) ? this.priceAt(pid, storeId, true, packs) : null) ?? this.priceAt(pid, storeId, false, packs);
		// Eigen prijzen staan vooraan en gaan dus voor.
		const list = [...this.ownOf(pid), ...this.sharedOf(pid)].filter((x) => x.store_id === storeId && !!x.organic === bio);
		const offer = bestOffer(list, todayISO(), packs);
		let regular = list.find((x) => !x.is_offer) ?? null;
		const disc = this.discountAt(pid, storeId, bio);
		if (regular && disc > 0) regular = { ...regular, price: Math.round(regular.price * (100 - disc)) / 100 };
		if (offer && (!regular || offer.price < regular.price)) return offer;
		return regular;
	}
	/** Bio-korting van de winkel in procenten: voor een bio-prijs en voor producten die zelf biologisch zijn. */
	discountAt(pid: string, storeId: string | null, bio: boolean): number {
		const own = this.product(pid);
		const st = this.store(storeId ?? '');
		// Mijn AH Premium geeft dezelfde korting ook op AH Terra.
		return bio || (own && (this.isBio(own) || (st && isAH(st) && isTerra(own)))) ? (st?.bio_discount ?? 0) : 0;
	}
	/** De prijs zoals hij op het schap staat, dus zonder de bio-korting die priceAt eraf haalt. */
	shelfPrice(pr: Price): number {
		return (this.prices.find((x) => x.id === pr.id) ?? this.shared.find((x) => x.id === pr.id) ?? pr).price;
	}
	/** Is de gewone prijs bij deze winkel veranderd? Alleen uit eigen prijzen. */
	changeAt(pid: string, storeId: string | null, bio = false): PriceChange | null {
		return changeOf(this.ownOf(pid), storeId, bio);
	}
	/** Alle prijzen die sinds een dag veranderden, grootste verschil eerst. */
	changesSince(from: string): { p: Product; store: Store | undefined; organic: boolean; c: PriceChange }[] {
		const seen = new Set<string>();
		return this.prices.flatMap((x) => {
			const k = `${x.product_id}|${x.store_id}|${!!x.organic}`;
			const p = this.product(x.product_id);
			if (x.is_offer || !p || seen.has(k)) return [];
			seen.add(k);
			const c = this.changeAt(p.id, x.store_id, !!x.organic);
			return c && dayOf(c.since) >= from ? [{ p, store: this.store(x.store_id), organic: !!x.organic, c }] : [];
		}).sort((a, b) => Math.abs(b.c.diff / b.c.from) - Math.abs(a.c.diff / a.c.from));
	}
	/** Na het invullen: "€ 0,20 duurder dan op 3 dec", of niets als het gelijk bleef. */
	changeText(pid: string, storeId: string | null, bio = false): string {
		const c = this.changeAt(pid, storeId, bio);
		const p = this.product(pid);
		return c ? `${p ? this.priceSay(p, Math.abs(c.diff)) : fmtEuro(Math.abs(c.diff))} ${c.diff > 0 ? 'duurder' : 'goedkoper'} dan ${dayText(c.was)}` : '';
	}
	/** Per winkel de geldende prijs, goedkoopste eerst. */
	pricesOf(pid: string, bio?: boolean, packs = 1): Price[] {
		if (bio === undefined && this.wantsBio(pid) && this.hasBioPrice(pid)) bio = true;
		const stores = [...new Set([...this.ownOf(pid), ...this.sharedOf(pid)].map((x) => x.store_id))];
		return stores.map((s) => this.priceAt(pid, s, bio, packs)).filter((x): x is Price => !!x).sort((a, b) => a.price - b.price);
	}
	/** De prijs bij precies deze winkel: bio als dat gewenst en daar bekend is, anders de gewone. */
	private priceIn(pid: string, storeId: string | null, want?: boolean | null, packs = 1): Price | null {
		return (this.wantsBio(pid, want) ? this.priceAt(pid, storeId, true, packs) : null) ?? this.priceAt(pid, storeId, false, packs);
	}
	/** Kosten bij precies deze winkel, of null als we de prijs daar niet kennen. */
	costIn(pid: string, qty: number, storeId: string, want?: boolean | null): number | null {
		const p = this.product(pid);
		const pr = p && this.priceIn(pid, storeId, want, packsFor(qty, p.pack));
		return pr ? (qty / p.pack) * pr.price : null;
	}
	/** Prijs die telt: bij de opgegeven winkel, anders de vaste winkel, anders de goedkoopste. want = bio voor dit gerecht. */
	pick(pid: string, storeId?: string | null, want?: boolean | null, packs = 1): Price | null {
		const p = this.product(pid);
		if (!p) return null;
		const bio = this.wantsBio(pid, want);
		const at = (s: string | null) => this.priceIn(pid, s, want, packs);
		return (storeId !== undefined ? at(storeId) : null) ?? at(p.store_id) ?? this.pricesOf(pid, bio && this.hasBioPrice(pid), packs)[0] ?? null;
	}
	/** Gewone prijs zonder aanbieding bij dezelfde winkel. */
	regularOf(pr: Price): Price | null {
		return [...this.ownOf(pr.product_id), ...this.sharedOf(pr.product_id)].find((x) => x.store_id === pr.store_id && !!x.organic === !!pr.organic && !x.is_offer) ?? null;
	}
	/** Loopt hier een aanbieding waarvoor je er meer moet kopen dan dit? */
	moreDeal(pid: string, storeId: string | null, bio: boolean, packs = 1): Price | null {
		const now = this.priceAt(pid, storeId, bio, packs);
		const more = this.priceAt(pid, storeId, bio, 99);
		return more?.is_offer && minPacks(more) > packs && (!now || more.price < now.price) ? more : null;
	}
	/** Lopende en komende aanbiedingen, per product, winkel en voorwaarde de laatste. */
	get offers(): { pr: Price; p: Product; regular: Price | null; coming: boolean }[] {
		const today = todayISO();
		const seen = new Set<string>();
		const out: { pr: Price; p: Product; regular: Price | null; coming: boolean }[] = [];
		for (const pr of [...this.prices, ...this.products.flatMap((p) => this.sharedOf(p.id))]) {
			const coming = !!pr.offer_from && pr.offer_from > today;
			const k = `${pr.product_id}|${pr.store_id}|${!!pr.organic}|${minPacks(pr)}|${coming ? pr.offer_from : ''}`;
			const p = this.product(pr.product_id);
			if (!pr.is_offer || !p || seen.has(k) || (pr.offer_until && pr.offer_until < today)) continue;
			seen.add(k);
			out.push({ pr, p, regular: this.regularOf(pr), coming });
		}
		return out.sort((a, b) => (a.pr.offer_until ?? '9999').localeCompare(b.pr.offer_until ?? '9999') || a.p.name.localeCompare(b.p.name, 'nl'));
	}
	/** Aanbieding stopt: vanaf nu geldt de gewone prijs weer. Wat nog moest beginnen, gaat helemaal weg. */
	async endOffer(id: string) {
		this.hh();
		const from = this.prices.find((x) => x.id === id)?.offer_from;
		if (from && from > todayISO()) {
			const { error } = await supabase!.from('product_prices').delete().eq('id', id);
			if (error) throw error;
			this.prices = this.prices.filter((x) => x.id !== id);
			return;
		}
		const offer_until = addDaysISO(todayISO(), -1);
		const { error } = await supabase!.from('product_prices').update({ offer_until }).eq('id', id);
		if (error) throw error;
		this.prices = this.prices.map((x) => (x.id === id ? { ...x, offer_until } : x));
	}

	/** Prijs voor een hoeveelheid (in de eenheid van het product), bij de vaste winkel of anders de goedkoopste. */
	costOf(pid: string, qty: number, storeId?: string | null, want?: boolean | null, packs?: number): number | null {
		const p = this.product(pid);
		if (!p) return null;
		const pr = this.pick(pid, storeId, want, packs ?? packsFor(qty, p.pack));
		return pr ? (qty / p.pack) * pr.price : null;
	}

	/** Of het huishouden dit product biologisch wil kopen (keuze per product gaat voor de huishoudkeuze). */
	wantsBio(pid: string, want?: boolean | null): boolean {
		const p = this.product(pid);
		if (!p || p.bio_pref === 'nee') return false;
		if (p.bio_pref === 'ja') return true;
		if (want !== undefined && want !== null) return want; // gekozen bij het gerecht
		const mode = kitchenPrefs.bio_mode;
		return mode === 'altijd' || (mode === 'vers' && (p.category === 'groente' || p.category === 'zuivel'));
	}
	hasBioPrice(pid: string) {
		return this.prices.some((x) => x.product_id === pid && x.organic) || this.sharedOf(pid).some((x) => x.organic);
	}

	/** like = de aanbieding waar dit bij hoort: bij dezelfde prijs is er niets nieuws, bij een andere blijven de voorwaarden staan. */
	async addPrice(pid: string, storeId: string | null, price: number, isOffer = false, offerUntil: string | null = null, organic = false, like: Price | null = null, extra: { offer_text?: string | null; offer_min_qty?: number; offer_card?: boolean } = {}) {
		const household_id = this.hh();
		const same = isOffer && like?.is_offer && !like.seen && like.offer_until === offerUntil ? like : null;
		if (same && Math.abs(same.price - price) < 0.005) return;
		const terms = same ? { offer_from: same.offer_from ?? null, offer_text: same.offer_text ?? null, offer_min_qty: minPacks(same), offer_card: !!same.offer_card } : isOffer ? extra : {};
		const { data, error } = await supabase!
			.from('product_prices')
			.insert({ household_id, product_id: pid, store_id: storeId, price, is_offer: isOffer, offer_until: isOffer ? offerUntil : null, ...terms, organic, recorded_by: auth.session?.user.id })
			.select()
			.single();
		if (error) throw error;
		if (!this.prices.some((x) => x.id === data.id)) this.prices = [{ ...(data as Price), price: Number(data.price) }, ...this.prices];
	}

	// ---------- wijzigen ----------

	private hh() {
		const h = auth.member?.household_id;
		if (!supabase || !h) throw new Error('Niet ingelogd.');
		return h;
	}

	async saveProduct(p: Partial<Product> & { name: string }) {
		const household_id = this.hh();
		const row = { ...p, household_id, name: p.name.trim(), brand: p.brand?.trim() || null, ...(p.barcode ? { barcode: codeKey(p.barcode.trim()) } : {}) };
		if (p.id) {
			const was = this.product(p.id);
			const { data, error } = await supabase!.from('products').update(row).eq('id', p.id).select().single();
			if (error) throw error;
			this.products = this.products.map((x) => (x.id === p.id ? { ...(data as Product), pack: Number(data.pack), min_qty: Number(data.min_qty) } : x));
			const now = this.product(p.id)!;
			if (was && this.isWeighed(was) && this.isWeighed(now) && Math.abs(was.pack - now.pack) > 1e-9) await this.rescale(now, was.pack);
			if (this.sharing && data.barcode) this.loadShared().catch(() => {});
			return data as Product;
		}
		const { data, error } = await supabase!.from('products').insert({ ...row, created_by: auth.session?.user.id }).select().single();
		if (error) throw error;
		const np = { ...(data as Product), pack: Number(data.pack), min_qty: Number(data.min_qty) };
		if (!this.products.some((x) => x.id === np.id)) this.products = [...this.products, np];
		if (this.sharing && np.barcode) this.loadShared().catch(() => {});
		return np;
	}

	/** Alleen de opgegeven velden wijzigen. */
	async patchProduct(id: string, fields: Partial<Pick<Product, 'barcode' | 'off_code' | 'store_id' | 'min_qty' | 'diet' | 'bio_pref' | 'bio_of' | 'use_up' | 'out_counts' | 'organic' | 'allergens' | 'traces' | 'nutrition'>>) {
		this.hh();
		const { error } = await supabase!.from('products').update(fields).eq('id', id);
		if (error) throw error;
		this.products = this.products.map((x) => (x.id === id ? { ...x, ...fields } : x));
	}

	async deleteProduct(id: string) {
		this.hh();
		const { error } = await supabase!.from('products').delete().eq('id', id);
		if (error) throw error;
		this.products = this.products.filter((p) => p.id !== id);
		this.batches = this.batches.filter((b) => b.product_id !== id);
	}

	/** Het product bij een gescande code; bij gewogen producten telt alleen het vaste deel. */
	byCode(code: string): Product | null {
		const key = codeKey(code);
		return this.products.find((p) => p.barcode === key) ?? this.products.find((p) => p.barcode && codeKey(p.barcode) === key) ?? null;
	}
	/** Wordt per stuk gewogen, zoals kaas: elk stuk heeft een eigen gewicht en bedrag, de kiloprijs is wat telt. */
	isWeighed = isWeighed;
	/** "€ 14,00 per liter", om soorten van verschillende grootte te vergelijken. Leeg als het niets toevoegt. */
	unitSay(p: Product, price: number | null | undefined): string {
		const u = price == null ? null : unitPrice(p, price);
		return u ? `${fmtEuro(u.value)} per ${u.per}` : '';
	}
	/** Een prijs in tekst: van gewogen producten per kilo, anders per verpakking. */
	priceSay(p: Product, price: number): string {
		return this.isWeighed(p) ? `${fmtEuro((price / p.pack) * 1000)} per kilo` : fmtEuro(price);
	}
	/** Laatst bekende gewone prijs per kilo, zoals op het etiket: zonder aanbieding of bio-korting van de winkel. */
	kiloPrice(pid: string, storeId: string | null = null): number | null {
		const p = this.product(pid);
		if (!p || p.unit !== 'g') return null;
		const list = this.prices.filter((x) => x.product_id === pid && !x.is_offer);
		const at = storeId ?? p.store_id;
		const pr = (at ? list.find((x) => x.store_id === at) : undefined) ?? list[0];
		return pr ? (pr.price / p.pack) * 1000 : null;
	}
	/** Kiloprijs naar de prijs van één verpakking, zoals we prijzen bewaren. Niet op centen: bij een licht stuk klopt de kiloprijs dan niet meer. */
	packPrice = (p: Product, kilo: number): number => Math.round(kilo * p.pack * 100) / 100000;
	async saveKiloPrice(p: Product, kilo: number, storeId: string | null = null) {
		// Geen winkel aangegeven: de vaste winkel, en anders waar het de vorige keer vandaan kwam.
		const own = this.prices.filter((x) => x.product_id === p.id && !x.is_offer);
		const at = storeId ?? p.store_id ?? own.find((x) => x.store_id)?.store_id ?? null;
		const old = own.find((x) => x.store_id === at);
		// Gelijk gebleven is ook goed om te weten, maar één keer per dag is genoeg.
		if (old && Math.abs((old.price / p.pack) * 1000 - kilo) < 0.005 && dayOf(old.recorded_at) === todayISO()) return;
		await this.addPrice(p.id, at, this.packPrice(p, kilo));
	}
	/** Gewogen stuk in de voorraad, met de kiloprijs voor de volgende keer. */
	async addWeighed(p: Product, key: string, grams: number, kilo: number | null, storeId: string | null = null, instead: string | null = null) {
		if (instead) await this.setPiece(p, instead, grams);
		else await this.add(p.id, grams, this.defaultExpiry(p), 'los');
		if (p.barcode !== key) await this.patchProduct(p.id, { barcode: key });
		if (kilo) await this.saveKiloPrice(p, kilo, storeId);
	}
	/** Ander gewicht als gewone verpakking: de kiloprijs blijft gelijk, dus alle bewaarde prijzen gaan mee. */
	private async rescale(p: Product, was: number) {
		await this.loadOlder(p.id);
		for (const x of this.historyOf(p.id)) {
			const price = Math.round(((x.price * p.pack) / was) * 100000) / 100000;
			const { error } = await supabase!.from('product_prices').update({ price }).eq('id', x.id);
			if (error) throw error;
			this.prices = this.prices.map((y) => (y.id === x.id ? { ...y, price } : y));
		}
		const { [p.id]: _, ...rest } = this.older;
		this.older = rest;
	}

	/** Voorraad erbij, als nieuwe partij met eventueel een houdbaarheidsdatum. */
	async add(pid: string, qty: number, expires_on: string | null, how: 'stukken' | 'los' | 'erbij' = 'stukken') {
		const p = this.product(pid);
		const apart = !!p && this.isWeighed(p);
		// Gewogen stukken blijven los van elkaar, ook met dezelfde datum. Van de lijst komt een aantal gewone stukken: elk een eigen partij.
		const n = apart && how === 'stukken' ? Math.round(qty / p.pack) : 1;
		if (n > 1 && Math.abs(qty / p!.pack - n) < 1e-6) {
			for (let i = 0; i < n; i++) await this.add(pid, p!.pack, expires_on, 'los');
			return;
		}
		const household_id = this.hh();
		if (qty <= 0) return;
		// Was het op, dan geldt "moet op" niet voor wat er nu nieuw bij komt.
		if (this.product(pid)?.use_up && this.stockOf(pid) <= 1e-9) await this.patchProduct(pid, { use_up: false });
		const same = apart && how !== 'erbij' ? undefined : this.batchesOf(pid).find((b) => b.expires_on === expires_on);
		if (same) {
			const { error } = await supabase!.from('pantry_batches').update({ qty: same.qty + qty }).eq('id', same.id);
			if (error) throw error;
			this.batches = this.batches.map((b) => (b.id === same.id ? { ...b, qty: b.qty + qty } : b));
			return;
		}
		const { data, error } = await supabase!
			.from('pantry_batches')
			.insert({ household_id, product_id: pid, qty, expires_on, added_by: auth.session?.user.id })
			.select()
			.single();
		if (error) throw error;
		if (!this.batches.some((b) => b.id === data.id)) this.batches = [...this.batches, { ...(data as Batch), qty: Number(data.qty) }];
	}

	/** Verbruiken: haalt eerst weg uit de partij die het eerst over datum gaat. */
	async use(pid: string, qty: number): Promise<Used[]> {
		this.hh();
		const used: Used[] = [];
		let left = qty;
		for (const b of this.batchesOf(pid)) {
			if (left <= 1e-9) break;
			if (b.qty <= left + 1e-9) {
				const { error } = await supabase!.from('pantry_batches').delete().eq('id', b.id);
				if (error) throw error;
				this.batches = this.batches.filter((x) => x.id !== b.id);
				used.push({ product_id: pid, qty: b.qty, expires_on: b.expires_on });
				left -= b.qty;
			} else {
				const nq = b.qty - left;
				const { error } = await supabase!.from('pantry_batches').update({ qty: nq }).eq('id', b.id);
				if (error) throw error;
				this.batches = this.batches.map((x) => (x.id === b.id ? { ...x, qty: nq } : x));
				const p = this.product(pid);
				used.push({ product_id: pid, qty: left, expires_on: b.expires_on, ...(p && this.isWeighed(p) ? { part: true as const } : {}) });
				left = 0;
			}
		}
		return used;
	}

	/** Een aankoop terugdraaien. Bij gewogen producten gaan de stukken die er het laatst bij kwamen eruit, niet een stukje van een ander. */
	async takeBack(pid: string, qty: number) {
		const p = this.product(pid);
		if (!p || !this.isWeighed(p)) return void (await this.use(pid, qty));
		for (let n = Math.max(1, Math.round(qty / p.pack)); n > 0; n--) {
			const last = this.batchesOf(pid).sort((a, b) => b.added_at.localeCompare(a.added_at))[0];
			if (last) await this.removeBatch(last.id);
		}
	}
	/** Het gewicht van één gewogen stuk; 0 is op. */
	async setPiece(p: Product, id: string, grams: number) {
		if (grams <= 0) await this.removeBatch(id);
		else await this.setBatchQty(id, grams);
		await this.markChecked(p.id);
	}

	/** Voorraad per pak: open pakken en volle pakken, elk met hun eigen datum. */
	partsOf(p: Product): Part[] {
		return partsOf(p, this.batchesOf(p.id));
	}
	/** Het open pak dat het eerst op moet. */
	openOf(p: Product): Part | undefined {
		return this.partsOf(p).find((x) => x.open);
	}
	/** Haalt een hoeveelheid uit één partij. */
	private async takeFrom(id: string, qty: number) {
		this.hh();
		const b = this.batches.find((x) => x.id === id);
		if (!b) return;
		if (b.qty - qty <= 1e-9) return this.removeBatch(id);
		await this.setBatchQty(id, b.qty - qty);
	}
	private async setBatchQty(id: string, qty: number) {
		const { error } = await supabase!.from('pantry_batches').update({ qty }).eq('id', id);
		if (error) throw error;
		this.batches = this.batches.map((x) => (x.id === id ? { ...x, qty } : x));
	}
	/** Eén pak op: eerst het open pak, anders een vol pak (dat het eerst over datum gaat). */
	async takeOne(p: Product): Promise<'open' | 'vol'> {
		if (this.isWeighed(p)) {
			const first = this.batchesOf(p.id)[0];
			if (first) await this.removeBatch(first.id);
			return 'vol';
		}
		const open = this.openOf(p);
		if (open) {
			await this.takeFrom(open.batch, open.qty);
			return 'open';
		}
		await this.use(p.id, Math.min(p.pack, this.stockOf(p.id)));
		return 'vol';
	}
	/** Hoeveel er nog in het open pak zit. Is er geen open pak, dan breekt dit een vol pak aan. */
	async setOpen(p: Product, qty: number) {
		if (isLoose(p)) return this.setStock(p, qty);
		const n = Math.min(p.pack, Math.max(0, qty));
		const open = this.openOf(p);
		if (open) {
			const b = this.batches.find((x) => x.id === open.batch)!;
			if (n < open.qty) await this.takeFrom(b.id, open.qty - n);
			else if (n > open.qty) await this.setBatchQty(b.id, b.qty + n - open.qty);
		} else if (n > 0) {
			const parts = this.partsOf(p);
			const full = parts.find((x) => !x.expires_on || daysUntil(x.expires_on) >= 0) ?? parts[0];
			if (full) await this.takeFrom(full.batch, p.pack - n);
			else await this.add(p.id, n, this.defaultExpiry(p));
		}
		await this.markChecked(p.id);
	}
	/** Datum van één open pak of van de volle pakken; die krijgen dan zo nodig een eigen partij. Geeft de partij terug. */
	async setPartExpiry(part: Part, expires_on: string | null): Promise<string> {
		const household_id = this.hh();
		const b = this.batches.find((x) => x.id === part.batch);
		if (!b || b.expires_on === expires_on) return part.batch;
		if (b.qty - part.qty <= 1e-9) {
			await this.setBatchExpiry(b.id, expires_on);
			return b.id;
		}
		const { data, error } = await supabase!
			.from('pantry_batches')
			.insert({ household_id, product_id: b.product_id, qty: part.qty, expires_on, added_at: b.added_at, added_by: auth.session?.user.id })
			.select()
			.single();
		if (error) throw error;
		if (!this.batches.some((x) => x.id === data.id)) this.batches = [...this.batches, { ...(data as Batch), qty: Number(data.qty) }];
		await this.takeFrom(b.id, part.qty);
		return data.id as string;
	}
	/** Eén open pak of volle pakken weggegooid; telt mee als verspilling. */
	async discardPart(p: Product, part: Part) {
		await this.takeFrom(part.batch, part.qty);
		await this.logWaste(p, part.qty);
	}
	private async logWaste(p: Product, qty: number) {
		const { error } = await supabase!.from('waste_log').insert({ household_id: this.hh(), product_id: p.id, name: p.name, qty, unit: p.unit });
		if (error) throw error;
		this.waste = [...this.waste, { product_id: p.id, qty, unit: p.unit }];
	}
	/** Wat er de afgelopen maanden is weggegooid. Los van de rest: lukt dit niet, dan zegt de app er niets over. */
	private waste = $state.raw<Tossed[]>([]);
	private async loadWaste() {
		const hh = this.household;
		if (!supabase || !hh) return;
		const { data, error } = await supabase.from('waste_log').select('product_id, qty, unit').gte('created_at', new Date(Date.now() - WASTE_DAYS * 86400000).toISOString());
		if (this.household === hh && !error) this.waste = (data ?? []) as Tossed[];
	}
	private habits = $derived(new Map(this.products.flatMap((p) => { const h = habitOf(this.waste, p); return h ? [[p.id, h] as const] : []; })));
	/** Gooien jullie dit vaak (deels) weg? */
	wasteOf(pid: string): Habit | null {
		return this.habits.get(pid) ?? null;
	}
	/** Producten die vaak weggaan, het meeste geld voorop. */
	get wasted(): { p: Product; h: Habit; cost: number | null }[] {
		return this.products
			.flatMap((p) => { const h = this.wasteOf(p.id); return h ? [{ p, h, cost: this.wasteCost(p, h) }] : []; })
			.sort((a, b) => (b.cost ?? 0) - (a.cost ?? 0) || b.h.times - a.h.times);
	}
	wasteCost(p: Product, h: Habit): number | null {
		const pr = this.pick(p.id);
		return pr ? (h.qty / p.pack) * pr.price : null;
	}
	/** Hetzelfde in een kleinere verpakking, uit de groep van dit product. Alleen als die ook echt minder kost: anders bespaar je niets. */
	smaller(p: Product): Product | null {
		const size = (x: Product) => convert(x.pack, x, p);
		const now = this.pick(p.id)?.price;
		return this.subsFor(p).filter((x) => { const n = size(x); return n !== null && n <= p.pack * 0.7 && (now === undefined || (this.pick(x.id)?.price ?? 0) < now); }).sort((a, b) => size(b)! - size(a)!)[0] ?? null;
	}

	/**
	 * Voert een wijziging in de voorraad van een product uit en geeft terug hoe je die ongedaan maakt.
	 * Alleen de eigen wijziging wordt teruggedraaid; wat een huisgenoot intussen aanpaste blijft staan.
	 */
	async undoable(p: Product, fn: () => Promise<unknown>, wasted = false): Promise<() => Promise<void>> {
		const before = this.batches.filter((b) => b.product_id === p.id);
		await fn();
		const after = this.batches.filter((b) => b.product_id === p.id);
		const total = (l: Batch[]) => l.reduce((s, b) => s + b.qty, 0);
		return async () => {
			const household_id = this.hh();
			for (const a of after) {
				const old = before.find((b) => b.id === a.id);
				const now = this.batches.find((b) => b.id === a.id);
				if (!now) continue;
				if (!old) await this.takeFrom(a.id, a.qty);
				else {
					const qty = now.qty + old.qty - a.qty;
					if (qty <= 1e-9) await this.removeBatch(a.id);
					else if (qty !== now.qty) await this.setBatchQty(a.id, qty);
					if (old.expires_on !== a.expires_on && qty > 1e-9) await this.setBatchExpiry(a.id, old.expires_on);
				}
			}
			for (const old of before.filter((b) => !after.some((a) => a.id === b.id))) {
				const { data, error } = await supabase!
					.from('pantry_batches')
					.insert({ household_id, product_id: p.id, qty: old.qty, expires_on: old.expires_on, added_at: old.added_at, added_by: auth.session?.user.id })
					.select()
					.single();
				if (error) throw error;
				if (!this.batches.some((x) => x.id === data.id)) this.batches = [...this.batches, { ...(data as Batch), qty: Number(data.qty) }];
			}
			// Een regel in de verspilling kan niet weg; een tegenregel haalt hem uit de telling.
			if (wasted) await this.logWaste(p, total(after) - total(before));
		};
	}

	/** Zet de totale voorraad op een exact getal (na tellen). */
	async setStock(p: Product, qty: number) {
		const cur = this.stockOf(p.id);
		if (qty > cur) {
			// Een deel van een verpakking erbij is een correctie: dat hoort bij wat er al ligt, met dezelfde datum.
			const last = this.batchesOf(p.id).filter((b) => !b.expires_on || daysUntil(b.expires_on) >= 0).at(-1);
			await this.add(p.id, qty - cur, last && (this.isWeighed(p) || qty - cur < p.pack) ? last.expires_on : this.defaultExpiry(p), last ? 'erbij' : 'los');
		}
		else if (qty < cur) await this.use(p.id, cur - qty);
		await this.markChecked(p.id);
	}

	/** Over datum weggooien: partijen weg, en bijhouden wat er verspild is. */
	async discardExpired(pid: string) {
		const household_id = this.hh();
		const p = this.product(pid);
		const expired = this.batchesOf(pid).filter((b) => b.expires_on && daysUntil(b.expires_on) < 0);
		const qty = expired.reduce((s, b) => s + b.qty, 0);
		for (const b of expired) await this.removeBatch(b.id);
		if (p && qty > 0) await this.logWaste(p, qty);
	}

	/** Nog goed: houdbaarheid van partijen die over (of bijna over) datum zijn een paar dagen opschuiven. */
	async extendExpiry(pid: string, days = 2) {
		this.hh();
		for (const b of this.batchesOf(pid).filter((x) => x.expires_on && daysUntil(x.expires_on) <= 1)) {
			const until = addDaysISO(todayISO(), days);
			const { error } = await supabase!.from('pantry_batches').update({ expires_on: until }).eq('id', b.id);
			if (error) throw error;
			this.batches = this.batches.map((x) => (x.id === b.id ? { ...x, expires_on: until } : x));
		}
	}

	/** Houdbaarheidsdatum van een partij aanpassen (leeg = lang houdbaar). */
	async setBatchExpiry(id: string, expires_on: string | null) {
		this.hh();
		const { error } = await supabase!.from('pantry_batches').update({ expires_on }).eq('id', id);
		if (error) throw error;
		this.batches = this.batches.map((x) => (x.id === id ? { ...x, expires_on } : x));
	}

	async removeBatch(id: string) {
		this.hh();
		const { error } = await supabase!.from('pantry_batches').delete().eq('id', id);
		if (error) throw error;
		this.batches = this.batches.filter((b) => b.id !== id);
	}

	async saveStore(s: Partial<Store> & { name: string }) {
		const household_id = this.hh();
		const row = { ...s, household_id, name: s.name.trim() };
		const q = s.id ? supabase!.from('stores').update(row).eq('id', s.id).select().single() : supabase!.from('stores').insert({ ...row, sort: this.stores.length }).select().single();
		const { data, error } = await q;
		if (error) throw error;
		const st = data as Store;
		this.stores = this.stores.some((x) => x.id === st.id) ? this.stores.map((x) => (x.id === st.id ? st : x)) : [...this.stores, st];
		return st;
	}

	async deleteStore(id: string) {
		this.hh();
		const { error } = await supabase!.from('stores').delete().eq('id', id);
		if (error) throw error;
		this.stores = this.stores.filter((s) => s.id !== id);
		this.products = this.products.map((p) => (p.store_id === id ? { ...p, store_id: null } : p));
	}
}

export const pantry = new Pantry();

/** Huishoudkeuze voor biologisch; gezet door kitchen bij het laden van de instellingen (voorkomt een kringverwijzing). */
export const kitchenPrefs: { bio_mode: 'niet' | 'vers' | 'altijd'; allergies: string[]; /** Sporen tellen mee als allergie. */ traces: boolean } = $state({ bio_mode: 'niet', allergies: [], traces: false });

export const isAH = (s: Pick<Store, 'name'>) => /^(ah|albert heijn)$/i.test(s.name.trim());
export { isTerra } from './terra';
