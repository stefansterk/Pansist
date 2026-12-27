import { CATEGORIES, SPLIT_FROM, type Category } from './types';
import { pantry } from './pantry.svelte';
import { auth } from './auth.svelte';

/**
 * Looproute leren. Tijdens het winkelen onthoudt de app in welke volgorde de afdelingen worden
 * afgevinkt. Na drie afdelingen schuift de geleerde volgorde van die winkel een stukje op naar wat
 * je deze keer deed; één afwijkende keer verandert de lijst dus niet meteen helemaal.
 * Een volgorde die iemand zelf heeft gezet (route.vast) blijft staan zoals hij is.
 * Een nieuwe ronde begint als er 45 minuten niets is afgevinkt bij die winkel.
 */
type Trip = { start: number; last: number; seq: Category[]; base: Record<string, number> };

const GAP = 45 * 60 * 1000;
const WEIGHT = 0.4;
const KEY = 'pansist:routes';
const defaultPos = (c: Category) => CATEGORIES.findIndex((x) => x.id === c) / Math.max(1, CATEGORIES.length - 1);

function load(): Record<string, Trip> {
	try {
		return JSON.parse(localStorage.getItem(KEY) ?? '{}');
	} catch {
		return {};
	}
}

/** Nieuwe posities: de afdelingen van deze ronde gelijk verdeeld over de ruimte die ze eerder innamen. */
export function blend(base: Record<string, number>, seq: Category[]): Record<string, number> {
	const known = seq.map((c) => base[c]).filter((v) => typeof v === 'number');
	const lo = known.length >= 2 ? Math.min(...known) : 0;
	const hi = known.length >= 2 ? Math.max(...known) : 1;
	const out = { ...base };
	seq.forEach((c, i) => {
		const target = lo + ((hi - lo) * i) / Math.max(1, seq.length - 1);
		const old = base[c];
		out[c] = Math.round((typeof old === 'number' ? old * (1 - WEIGHT) + target * WEIGHT : target) * 1000) / 1000;
	});
	return out;
}

class Routes {
	private trips: Record<string, Trip> = typeof localStorage === 'undefined' ? {} : load();
	private timers: Record<string, ReturnType<typeof setTimeout>> = {};

	/** Positie van een afdeling in een winkel: geleerd, of anders de standaardvolgorde. */
	pos(storeId: string | null | undefined, c: Category): number {
		const r = storeId ? pantry.store(storeId)?.route : undefined;
		if (r && typeof r[c] === 'number') return r[c];
		// Een soort van na de splitsing: vlak na de soort waar hij vandaan komt.
		const from = SPLIT_FROM[c];
		return r && from && typeof r[from] === 'number' ? r[from] + 0.001 : defaultPos(c);
	}

	learned(storeId: string | null | undefined): boolean {
		const r = storeId ? pantry.store(storeId)?.route : undefined;
		return !!r && Object.keys(r).length >= 3;
	}

	/** Zelf ingesteld, dus afvinken past hem niet aan. */
	fixed(storeId: string | null | undefined): boolean {
		return !!(storeId && pantry.store(storeId)?.route?.vast);
	}

	async setOrder(storeId: string, order: Category[]) {
		const st = pantry.store(storeId);
		if (!st) return;
		this.forget(storeId);
		const route = Object.fromEntries(order.map((c, i) => [c, Math.round((i / Math.max(1, order.length - 1)) * 1000) / 1000]));
		await pantry.saveStore({ id: st.id, name: st.name, route: { ...route, vast: 1 } });
	}

	/** De lopende ronde vergeten, zodat die de nieuwe volgorde niet alsnog overschrijft. */
	private forget(storeId: string) {
		clearTimeout(this.timers[storeId]);
		delete this.trips[storeId];
		try {
			localStorage.setItem(KEY, JSON.stringify(this.trips));
		} catch {
			/* privé-venster */
		}
	}

	record(storeId: string | null | undefined, c: Category) {
		const st = storeId ? pantry.store(storeId) : undefined;
		if (!st || st.kind !== 'winkel' || st.route?.vast || !auth.canEdit) return;
		const now = Date.now();
		let t = this.trips[st.id];
		if (!t || now - t.last > GAP) t = { start: now, last: now, seq: [], base: { ...(st.route ?? {}) } };
		t.last = now;
		if (!t.seq.includes(c)) t.seq.push(c);
		this.trips[st.id] = t;
		try {
			localStorage.setItem(KEY, JSON.stringify(this.trips));
		} catch {
			/* privé-venster: dan alleen in het geheugen */
		}
		if (t.seq.length < 3) return;
		const route = blend(t.base, t.seq);
		clearTimeout(this.timers[st.id]);
		this.timers[st.id] = setTimeout(() => {
			const cur = pantry.store(st.id);
			if (cur && !cur.route?.vast) pantry.saveStore({ id: cur.id, name: cur.name, route }).catch(() => {});
		}, 2500);
	}

	async reset(storeId: string) {
		const st = pantry.store(storeId);
		if (!st) return;
		this.forget(storeId);
		await pantry.saveStore({ id: st.id, name: st.name, route: {} });
	}
}

export const routes = new Routes();
