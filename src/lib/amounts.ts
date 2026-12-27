import { parseIngredient } from './ingredients.ts';

/** Eenheden bij een ingrediënt. De eerste vijf staan altijd in beeld. */
export const UNITS: { id: string; name: string }[] = [
	{ id: 'g', name: 'g' },
	{ id: 'ml', name: 'ml' },
	{ id: 'st', name: 'stuks' },
	{ id: 'el', name: 'el' },
	{ id: 'tl', name: 'tl' },
	{ id: 'teen', name: 'teen' },
	{ id: 'blik', name: 'blik' },
	{ id: 'pak', name: 'pak' },
	{ id: 'zak', name: 'zak' },
	{ id: 'bos', name: 'bos' },
	{ id: 'plak', name: 'plak' },
	{ id: 'snuf', name: 'snuf' }
];
const fine = (unit: string | null) => unit === 'g' || unit === 'ml';

/** Getypte hoeveelheid: "1,5", "1/2" en "½" mogen allemaal. Leeg of onleesbaar is null. */
export const readQty = (s: string): number | null => (s.trim() ? parseIngredient(`${s.trim()} x`).qty : null);
export const showQty = (n: number | null): string => (n === null ? '' : n.toLocaleString('nl-NL', { maximumFractionDigits: 2, useGrouping: false }));

/** Plus en min: bij gram en milliliter in stappen die passen bij het getal, anders per stuk, met een half als kleinste. */
export function stepQty(qty: number | null, unit: string | null, by: 1 | -1): number | null {
	const n = qty ?? 0;
	if (!fine(unit)) {
		if (by > 0) return n < 0.5 ? (qty === null ? 1 : 0.5) : n < 1 ? 1 : Math.floor(n + 1e-9) + 1;
		return n > 1 ? Math.max(1, Math.ceil(n - 1e-9) - 1) : n > 0.5 ? 0.5 : null;
	}
	const size = (x: number) => (x < 50 ? 5 : x < 200 ? 25 : x < 1000 ? 50 : 100);
	if (by > 0) { const s = size(n); return Math.floor(n / s + 1e-9) * s + s; }
	const s = size(n - 0.01);
	const next = Math.ceil(n / s - 1e-9) * s - s;
	return next > 0 ? next : null;
}

type Earlier = { qty: number | null; unit: string | null; servings: number };
/**
 * Voorstel voor de hoeveelheid: wat jullie in andere gerechten van dit product gebruiken, omgerekend naar dit aantal personen.
 * Anders één stuk, of een heel pak als dat niet te groot is.
 */
export function usualAmount(earlier: Earlier[], servings: number, product: { unit: string; pack: number } | null): { qty: number | null; unit: string; known: boolean } {
	const used = earlier.filter((x) => x.qty && x.unit && x.servings > 0);
	if (used.length) {
		const count = new Map<string, number>();
		for (const x of used) count.set(x.unit!, (count.get(x.unit!) ?? 0) + 1);
		const unit = [...count].sort((a, b) => b[1] - a[1])[0][0];
		const per = used.filter((x) => x.unit === unit).map((x) => x.qty! / x.servings).sort((a, b) => a - b);
		const n = per[per.length >> 1] * (servings || 1);
		const round = fine(unit) ? (n >= 100 ? 25 : n >= 20 ? 10 : 5) : 0.5;
		return { qty: Math.max(round, Math.round(n / round) * round), unit, known: true };
	}
	if (!product) return { qty: null, unit: 'st', known: false };
	if (product.unit === 'st') return { qty: 1, unit: 'st', known: false };
	return { qty: product.pack > 1 && product.pack <= 500 ? product.pack : null, unit: product.unit, known: false };
}

const norm = (s: string) => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
/** Producten bij wat er getypt is: elk woord moet ergens in naam of merk staan. Wat ermee begint en in huis is, staat bovenaan. */
export function findProducts<T extends { name: string; brand?: string | null }>(text: string, products: T[], inHouse: (p: T) => boolean, max = 5): T[] {
	const words = norm(text).split(/\s+/).filter(Boolean);
	if (!words.length) return [];
	const rank = (p: T) => {
		const n = norm(p.name);
		const q = words.join(' ');
		return (n === q ? 0 : n.startsWith(q) ? 2 : n.split(/[\s-]+/).some((w) => w.startsWith(words[0])) ? 4 : 6) + (inHouse(p) ? 0 : 1);
	};
	return products
		.filter((p) => { const all = norm(`${p.name} ${p.brand ?? ''}`); return words.every((w) => all.includes(w)); })
		.sort((a, b) => rank(a) - rank(b) || a.name.localeCompare(b.name, 'nl'))
		.slice(0, max);
}
