import type { Price } from './types';
import { dayOf } from './format.ts';

/** Een prijs die veranderde: van welke prijs naar welke, en sinds wanneer we dat weten. */
export type PriceChange = { from: number; /** Laatste dag waarop de oude prijs nog gold. */ was: string; to: number; since: string; diff: number };

/**
 * Laatste verandering van de gewone prijs bij één winkel, uit onze eigen prijzen. Aanbiedingen tellen niet:
 * die zijn tijdelijk. Een paar cent verschil ook niet, want dan komt er te vaak een seintje.
 */
export function changeOf(own: Price[], storeId: string | null, organic: boolean): PriceChange | null {
	const list = own.filter((x) => !x.is_offer && !x.seen && x.price > 0 && x.store_id === storeId && !!x.organic === organic).sort((a, b) => b.recorded_at.localeCompare(a.recorded_at))
		// Twee keer op één dag is een verbetering: alleen de laatste telt.
		.filter((x, i, l) => !i || dayOf(l[i - 1].recorded_at) !== dayOf(x.recorded_at));
	if (list.length < 2) return null;
	const same = (a: number, b: number) => Math.abs(a - b) < Math.max(0.045, a * 0.03);
	const now = list[0];
	const i = list.findIndex((x) => !same(now.price, x.price));
	if (i < 0) return null;
	return { from: list[i].price, was: list[i].recorded_at, to: now.price, since: list[i - 1].recorded_at, diff: now.price - list[i].price };
}
