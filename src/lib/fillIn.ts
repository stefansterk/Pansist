import type { Product } from './types';

/** Eén vraag over één product. */
export type Ask = { id: string; kind: 'winkel' | 'prijs' | 'altijd' };
type P = Pick<Product, 'id' | 'name' | 'store_id' | 'min_qty'>;
type Facts = { /** Hoe vaak het in gerechten, op de lijst en in huis voorkomt. */ use: (id: string) => number; priced: (id: string) => boolean; /** Vaak genoeg gebruikt om te vragen of het altijd in huis moet zijn. */ often: (id: string) => boolean; /** Al beantwoord of overgeslagen. */ said: (a: Ask) => boolean };

/** Wat er nog ontbreekt, belangrijkste eerst en per product achter elkaar. Producten die nergens voorkomen slaan we over. */
export function asks(products: P[], f: Facts): Ask[] {
	return [...products]
		.map((p) => ({ p, n: f.use(p.id) }))
		.filter((x) => x.n > 0)
		.sort((a, b) => b.n - a.n || a.p.name.localeCompare(b.p.name, 'nl') || a.p.id.localeCompare(b.p.id))
		.flatMap(({ p }) => {
			const out: Ask[] = [];
			const need = (kind: Ask['kind'], yes: boolean) => { const a = { id: p.id, kind }; if (yes && !f.said(a)) out.push(a); };
			const store = { id: p.id, kind: 'winkel' as const };
			need('winkel', !p.store_id);
			// Zonder vaste winkel weten we niet waar een prijs bij hoort.
			need('prijs', !f.priced(p.id) && (!!p.store_id || !f.said(store)));
			need('altijd', p.min_qty === 0 && f.often(p.id));
			return out;
		});
}
