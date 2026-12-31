import type { Price } from './types';
import { addDaysISO, dayOf } from './format.ts';
import { minPacks } from './offers.ts';

/** Eén gewone prijs, zoals we hem die dag zagen. */
export type Point = { id: string; day: string; price: number };
/** Eén aanbieding, van de eerste tot de laatste dag. */
export type Deal = { id: string; from: string; until: string; price: number; pr: Price };
/** Het verloop bij één winkel, gewoon en bio apart, oudste eerst. */
export type Track = { store_id: string | null; organic: boolean; points: Point[]; deals: Deal[] };

const startOf = (x: Price) => x.offer_from ?? dayOf(x.recorded_at);
const newestFirst = (l: Price[]) => [...l].sort((a, b) => b.recorded_at.localeCompare(a.recorded_at));

/** Twee keer op één dag is een verbetering: alleen de laatste telt. */
export function pointsOf(list: Price[]): Point[] {
	const seen = new Set<string>();
	return newestFirst(list.filter((x) => !x.is_offer && !x.seen && x.price > 0))
		.flatMap((x) => { const day = dayOf(x.recorded_at); return seen.has(day) ? [] : (seen.add(day), [{ id: x.id, day, price: x.price }]); })
		.reverse();
}
/** Dezelfde aanbieding die opnieuw is ingevuld, telt één keer: de laatste. Wat op de dag zelf al werd gestopt, telt niet. */
export function dealsOf(list: Price[]): Deal[] {
	const out: Deal[] = [];
	for (const pr of newestFirst(list.filter((x) => x.is_offer && !x.seen && x.price > 0))) {
		const d = { id: pr.id, from: startOf(pr), until: pr.offer_until ?? startOf(pr), price: pr.price, pr };
		if (d.until < d.from || out.some((o) => minPacks(o.pr) === minPacks(pr) && o.from <= d.until && d.from <= o.until)) continue;
		out.push(d);
	}
	return out.sort((a, b) => a.from.localeCompare(b.from));
}
export function tracksOf(own: Price[]): Track[] {
	const by = new Map<string, Price[]>();
	for (const x of own) {
		const k = `${x.store_id}|${!!x.organic}`;
		by.set(k, [...(by.get(k) ?? []), x]);
	}
	return [...by.values()]
		.map((l) => ({ store_id: l[0].store_id, organic: !!l[0].organic, points: pointsOf(l), deals: dealsOf(l) }))
		.filter((t) => t.points.length + t.deals.length > 0);
}

const monthOf = (day: string, today: string) => new Date(day + 'T12:00:00').toLocaleDateString('nl-NL', { month: 'long', year: day < addDaysISO(today, -300) ? 'numeric' : undefined });
const when = (day: string, today: string) => (day.slice(0, 7) === today.slice(0, 7) ? 'eerder deze maand' : `in ${monthOf(day, today)}`);
const near = (a: number, b: number) => Math.abs(a - b) < Math.max(0.015, a * 0.015);

/**
 * Is dit een goede aanbieding? Vergeleken met wat jullie zelf eerder zagen, hooguit een jaar terug, en met de winkel die nu
 * goedkoper is. Is er te weinig om mee te vergelijken, dan zeggen we niets: elke eerste aanbieding is anders 'de laagste'.
 */
export function judge(offer: Price, own: Price[], today: string, now: { price: number; store: string } | null, say: (n: number) => string, storeName: (id: string | null) => string): { text: string; good: boolean } | null {
	const at = startOf(offer);
	const price = offer.price;
	if (now && now.price < price && !near(now.price, price)) return { text: `Bij ${now.store} nu goedkoper: ${say(now.price)}`, good: false };
	const from = addDaysISO(today, -365);
	const past = tracksOf(own.filter((x) => !!x.organic === !!offer.organic && x.id !== offer.id)).flatMap((t) => [
		...t.points.map((x) => ({ day: x.day, price: x.price, deal: false, store_id: t.store_id })),
		// Alleen wat al voorbij was: wat nu ergens anders loopt, staat hierboven.
		...t.deals.filter((x) => x.until < at).map((x) => ({ day: x.until, price: x.price, deal: true, store_id: t.store_id }))
	]).filter((x) => x.day < at && x.day >= from);
	if (!past.length) return null;
	// Even laag? Dan de laatste keer.
	const low = past.reduce((a, b) => (near(a.price, b.price) ? (b.day > a.day ? b : a) : b.price < a.price ? b : a));
	const shop = storeName(low.store_id);
	const there = shop && low.store_id !== offer.store_id ? ` bij ${shop}` : '';
	if (near(low.price, price)) return { text: low.deal ? `Even goedkoop als ${when(low.day, today)}${there}` : `Was ${when(low.day, today)}${there} de gewone prijs`, good: low.deal };
	if (low.price < price) return { text: `Was ${when(low.day, today)}${there} ${low.deal ? '' : 'gewoon '}${say(low.price)}`, good: false };
	const first = past.reduce((a, b) => (b.day < a.day ? b : a)).day;
	if (!past.some((x) => x.deal) && first > addDaysISO(today, -60)) return null;
	return { text: first.slice(0, 7) === today.slice(0, 7) ? 'Laagste prijs van deze maand' : `Laagste prijs sinds ${monthOf(first, today)}`, good: true };
}

/**
 * De prijs aan het begin van een periode en nu. Het begin mag een zesde van de periode later zijn; is er daarna geen nieuwe
 * prijs meer ingevuld, dan weten we niet of er iets veranderde.
 */
export function drift(points: Point[], from: string, days: number): { was: number; now: number } | null {
	const late = addDaysISO(from, Math.ceil(days / 6));
	const start = points.filter((x) => x.day <= from).at(-1) ?? points.find((x) => x.day <= late);
	const end = points.at(-1);
	return start && end && end.day > start.day && end.day > from ? { was: start.price, now: end.price } : null;
}
