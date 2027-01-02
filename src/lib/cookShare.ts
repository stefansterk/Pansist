/**
 * Het rekenwerk achter samen koken: vinkjes en timers omzetten naar losse onderdelen die elk toestel kan samenvoegen.
 * Per onderdeel wint de laatste wijziging. Sleutels:
 * - g:<ingrediënt>  klaargezet        - d:<stap>      gedaan
 * - r:<stap>|<n>    timer klaar       - t:<stap>|<n>  de timer zelf
 * - x               dit gerecht is klaar of gestopt: alles van daarvoor vervalt
 * Bij een vinkje is de waarde de dag, want gisteren telt niet meer. Weg is null.
 */
import { active, doneOf, readTimer, tidy, type Timer } from './timers';

export type Item = { v: unknown; at: number };
export type Items = Record<string, Item>;
export type Marks = { day: string; got: string[]; done: number[]; /** Timers die klaar gemeld zijn. */ ran?: string[] };
export type Cooking = { list: Timer[]; marks: Record<string, Marks> };

/** Vergelijken los van de volgorde van de velden: de database bewaart die niet. */
const text = (v: unknown): string =>
	v && typeof v === 'object' && !Array.isArray(v) ? `{${Object.entries(v).filter(([, x]) => x !== undefined).sort(([a], [b]) => (a < b ? -1 : 1)).map(([k, x]) => `${k}:${text(x)}`).join()}}` : JSON.stringify(v ?? null);
const same = (a: unknown, b: unknown) => text(a) === text(b);

/** Tijdstippen in de tijd van de server, zodat een toestel met een verkeerde klok toch goed aftelt. */
const shift = (t: Timer, ms: number): Timer => ({ ...t, end: t.end === null ? null : t.end + ms, fixed: t.fixed === null ? null : t.fixed + ms, ...(t.seen ? { seen: t.seen + ms } : {}) });

/** De stand van een gerecht als losse onderdelen. */
function parts({ list, marks }: Cooking, rid: string, skew: number, now: number): Record<string, unknown> {
	const out: Record<string, unknown> = {};
	const m = marks[rid];
	for (const g of m?.got ?? []) out[`g:${g}`] = m.day;
	for (const d of m?.done ?? []) out[`d:${d}`] = m.day;
	for (const r of m?.ran ?? []) out[`r:${r.slice(rid.length + 1)}`] = m.day;
	for (const t of list) {
		if (t.rid !== rid) continue;
		// Een eigen timer blijft op dit toestel. Mikt deze daarop, dan gaat het tijdstip mee.
		const own = list.find((x) => x.id === t.goal && x.rid === null);
		out[`t:${t.step}|${t.n}`] = shift(own ? { ...t, goal: null, fixed: doneOf(list, own, now) } : t, skew);
	}
	return out;
}

/** Wat er door één handeling veranderd is, per gerecht. */
export function changes(from: Cooking, to: Cooking, skew: number, now: number): Record<string, Record<string, unknown>> {
	const out: Record<string, Record<string, unknown>> = {};
	const rids = new Set([...from.list, ...to.list].flatMap((t) => t.rid ?? []).concat(Object.keys(from.marks), Object.keys(to.marks)));
	for (const rid of rids) {
		const a = parts(from, rid, skew, now);
		const b = parts(to, rid, skew, now);
		for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) if (!same(a[k], b[k])) (out[rid] ??= {})[k] = b[k] ?? null;
	}
	return out;
}

/** Het tijdstip van een wijziging: altijd na wat we al kenden, ook als de klok van dit toestel achterloopt. */
export const nextAt = (items: Items, key: string, now: number) =>
	Math.max(now, ...(key === 'x' ? Object.values(items).map((i) => i.at + 1) : [(items[key]?.at ?? 0) + 1, (items.x?.at ?? 0) + 1]));

/** Voegt samen wat een ander toestel heeft gedaan. changed = wat er hier door verandert. */
export function merge(mine: Items, theirs: Items): { items: Items; changed: string[] } {
	const items = { ...mine };
	const changed = new Set<string>();
	for (const [k, i] of Object.entries(theirs)) {
		const had = items[k];
		// Precies gelijktijdig: dan geldt wat de server bewaarde, zodat iedereen hetzelfde ziet.
		if (had && (i.at < had.at || (i.at === had.at && same(i.v, had.v)))) continue;
		items[k] = i;
		changed.add(k);
	}
	if (items.x)
		for (const k of Object.keys(items))
			if (k !== 'x' && items[k].at <= items.x.at) {
				delete items[k];
				// Nieuw én meteen vervallen: dan verandert er niets.
				if (k in mine) changed.add(k);
				else changed.delete(k);
			}
	return { items, changed: [...changed] };
}

/** Zet wat er veranderd is om in vinkjes en timers. */
export function apply(c: Cooking, rid: string, items: Items, keys: string[], today: string, skew: number, now: number): Cooking {
	const over = keys.includes('x');
	let list = over ? c.list.filter((t) => t.rid !== rid) : c.list;
	const had = over ? undefined : c.marks[rid];
	const got = new Set(had?.got);
	const done = new Set(had?.done);
	const ran = new Set(had?.ran);
	const put = <T>(s: Set<T>, x: T, on: boolean) => void (on ? s.add(x) : s.delete(x));
	for (const k of over ? Object.keys(items) : keys) {
		const v = items[k]?.v ?? null;
		const id = k.slice(2);
		if (k.startsWith('g:')) put(got, id, v === today);
		else if (k.startsWith('d:')) put(done, Number(id), v === today);
		else if (k.startsWith('r:')) put(ran, `${rid}|${id}`, v === today);
		else if (k.startsWith('t:')) {
			const t = v && readTimer({ ...(v as object), id: `${rid}|${id}`, rid });
			const at = list.findIndex((x) => x.id === `${rid}|${id}`);
			if (!t) list = list.filter((x) => x.id !== `${rid}|${id}`);
			else if (at < 0) list = [...list, shift(t, -skew)];
			else list = list.with(at, shift(t, -skew));
		}
	}
	// Wijst een timer naar iets dat hier niet loopt, dan kun je hem gewoon zelf starten.
	const ids = new Set(list.map((t) => t.id));
	list = list.map((t) => (!active(t) && ((t.goal && !ids.has(t.goal)) || (t.after && !ids.has(t.after))) ? { ...t, goal: null, after: null, fixed: now + t.total * 1000 } : t));
	const marks = { ...c.marks };
	if (got.size || done.size || ran.size) marks[rid] = { day: today, got: [...got], done: [...done], ran: [...ran] };
	else delete marks[rid];
	return { list: tidy(list, now), marks };
}
