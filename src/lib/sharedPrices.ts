import type { Price } from './types';

/** Een prijs van andere huishoudens, voor ons product bij onze winkel. Van wie, is niet bekend. */
export type SharedPrice = { product_id: string; store_id: string; price: number; organic: boolean; is_offer: boolean; offer_until: string | null; seen_on: string; households: number };

/** In dezelfde vorm als een eigen prijs, met erbij dat hij van anderen komt. */
export const asPrice = (s: SharedPrice): Price => ({
	id: `gedeeld-${s.product_id}-${s.store_id}-${s.organic}-${s.is_offer}`,
	household_id: '',
	product_id: s.product_id,
	store_id: s.store_id,
	price: Number(s.price),
	organic: s.organic,
	is_offer: s.is_offer,
	offer_until: s.offer_until,
	recorded_at: s.seen_on,
	seen: { on: s.seen_on, households: Number(s.households) }
});

/**
 * Wijkt een prijs heel sterk af van wat we zelf ooit voor dit product invulden, dan is het vast een tikfout
 * of een andere verpakking. Een aanbieding mag flink lager zijn, zoals bij 1+1 of 2+1 gratis.
 */
export function plausible(x: Price, own: Price[]): boolean {
	const ref = own.filter((o) => !o.is_offer && o.price > 0 && !!o.organic === !!x.organic).map((o) => o.price);
	if (!ref.length) return true;
	return x.price <= Math.max(...ref) * 2.5 && x.price >= Math.min(...ref) * (x.is_offer ? 0.2 : 0.4);
}
