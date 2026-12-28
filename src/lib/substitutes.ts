import type { Diet, Product } from './types';
import { piecesIn } from './format';
import { allergyHits, counted } from './allergens';

/**
 * Rekenregels voor vervangers, zonder app-gegevens zodat ze los te testen zijn.
 * Vervangen werkt één kant op als dat moet: tofu mag kip vervangen, maar kip nooit tofu. Vegetarisch en plantaardig
 * mogen elkaar wel vervangen; het icoontje bij het gerecht volgt wat er echt in gaat.
 */
export type Sub = Pick<Product, 'id' | 'name' | 'unit' | 'pack' | 'diet'> & { pieces?: number | null; allergens?: string[] | null; traces?: string[] | null };

const RANK: Record<Diet, number> = { vegan: 0, vega: 1, vis: 2, vlees: 3 };
const plain = (s: string) => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');

/** Hoeveelheid van het ene product uitgedrukt in de eenheid van het andere; null als dat niet om te rekenen is. */
export function convert(qty: number, from: Sub, to: Sub): number | null {
	if (from.unit === to.unit) return qty;
	if (from.unit !== 'st' && to.unit !== 'st') return qty; // g en ml: voor de keuken gelijk genoeg
	if (from.unit === 'st') {
		const n = piecesIn(to);
		return n ? (qty * to.pack) / n : null;
	}
	const n = piecesIn(from);
	return n ? (qty / from.pack) * n : null;
}

/** Waarom `sub` niet vanzelf in plaats van `want` gebruikt wordt, of null als het mag. */
export function whyNot(want: Sub, sub: Sub, allergies: string[], traces = false): string | null {
	const inWant = allergyHits(allergies, counted(want, traces));
	const known = allergyHits(allergies, counted(sub, traces)).find((a) => !inWant.includes(a));
	const w = known ?? allergies.find((a) => a.trim() && plain(sub.name).includes(plain(a.trim())) && !plain(want.name).includes(plain(a.trim())));
	if (w) return `${known && !allergyHits(allergies, sub.allergens).includes(known) ? 'kan sporen bevatten van' : 'bevat'} ${w} (allergie)`;
	if (RANK[sub.diet] > Math.max(RANK[want.diet], RANK.vega)) return RANK[want.diet] <= RANK.vega ? 'is niet vegetarisch' : 'is vlees in plaats van vis';
	if (convert(1, want, sub) === null) return 'vul eerst het aantal stuks per verpakking in';
	return null;
}

export type Use = { product_id: string; qty: number };

/**
 * Verdeelt een behoefte (in de eenheid van `want`) over het product zelf en zijn vervangers.
 * Wat het eerst over datum gaat, gaat eerst op; bij gelijke stand het product zelf.
 */
export function allocate(want: Sub, qty: number, subs: Sub[], have: (id: string) => number, expiry: (id: string) => string | null): { uses: Use[]; short: number } {
	const order = [want, ...subs]
		.map((p, i) => ({ p, i, e: expiry(p.id) ?? '9999' }))
		.sort((a, b) => a.e.localeCompare(b.e) || a.i - b.i);
	let left = qty;
	const uses: Use[] = [];
	for (const { p } of order) {
		if (left <= 1e-9) break;
		const stock = have(p.id);
		if (stock <= 1e-9) continue;
		const inWant = convert(stock, p, want);
		if (inWant === null || inWant <= 0) continue;
		const take = Math.min(left, inWant);
		uses.push({ product_id: p.id, qty: take === inWant ? stock : (stock * take) / inWant });
		left -= take;
	}
	return { uses, short: left > 1e-6 ? left : 0 };
}
