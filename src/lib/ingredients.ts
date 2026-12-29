import type { Product, Unit } from './types';

export type Parsed = { qty: number | null; unit: string | null; name: string };

const UNIT_ALIASES: [RegExp, string, number][] = [
	[/^(kg|kilo|kilogram)$/, 'g', 1000],
	[/^(g|gr|gram)$/, 'g', 1],
	[/^(l|liter|ltr)$/, 'ml', 1000],
	[/^(dl|deciliter)$/, 'ml', 100],
	[/^(cl|centiliter)$/, 'ml', 10],
	[/^(ml|milliliter)$/, 'ml', 1],
	[/^(el|eetl|eetlepels?)$/, 'el', 1],
	[/^(tl|theel|theelepels?)$/, 'tl', 1],
	[/^(st|stuks?)$/, 'st', 1],
	[/^(tenen|teentjes?|teen)$/, 'teen', 1],
	[/^(blikken|blikjes?|blik)$/, 'blik', 1],
	[/^(pakken|pakjes?|pak)$/, 'pak', 1],
	[/^(zakken|zakjes?|zak)$/, 'zak', 1],
	[/^(bossen|bosjes?|bos)$/, 'bos', 1],
	[/^(snufjes?|snuf|mespunt)$/, 'snuf', 1],
	[/^(plakken|plakjes?|plak)$/, 'plak', 1]
];

function num(s: string): number | null {
	s = s.replace(',', '.').trim();
	const frac: Record<string, number> = { '½': 0.5, '¼': 0.25, '¾': 0.75, '⅓': 1 / 3, '⅔': 2 / 3 };
	if (frac[s] !== undefined) return frac[s];
	const mixed = s.match(/^(\d+)\s*([½¼¾⅓⅔])$/);
	if (mixed) return Number(mixed[1]) + frac[mixed[2]];
	const f = s.match(/^(?:(\d+)\s+)?(\d+)\/(\d+)$/);
	if (f) return Number(f[3]) ? Number(f[1] ?? 0) + Number(f[2]) / Number(f[3]) : null;
	const r = s.match(/^(\d+(?:\.\d+)?)\s*-\s*(\d+(?:\.\d+)?)$/);
	if (r) return Number(r[2]);
	const n = Number(s);
	return isFinite(n) && s !== '' ? n : null;
}

/** "200 g rundergehakt" → {qty: 200, unit: 'g', name: 'rundergehakt'} */
export function parseIngredient(line: string): Parsed {
	const text = line.replace(/\s+/g, ' ').trim();
	const m = text.match(/^((?:\d+\s*[½¼¾⅓⅔])|[½¼¾⅓⅔]|(?:\d+\s+)?\d+\/\d+|\d+(?:[.,]\d+)?(?:\s*-\s*\d+(?:[.,]\d+)?)?)\s*(.*)$/);
	if (!m) return { qty: null, unit: null, name: text };
	let qty = num(m[1]);
	let rest = m[2];
	let unit: string | null = null;
	const w = rest.match(/^([a-zA-Zé.]+)\.?\s+(.*)$/) ?? rest.match(/^([a-zA-Z]+)$/);
	if (w) {
		const word = w[1].toLowerCase().replace(/\.$/, '');
		const hit = UNIT_ALIASES.find(([re]) => re.test(word));
		if (hit) {
			unit = hit[1];
			if (qty !== null) qty *= hit[2];
			rest = w[2] ?? '';
		}
	}
	return { qty, unit: unit ?? (qty !== null ? 'st' : null), name: rest.trim() || text };
}

/** Een getypte of geplakte lijst in losse ingrediënten. alt: hoort als "of" bij het ingrediënt ervoor. */
export function splitIngredients(text: string): { text: string; alt: boolean }[] {
	const out: { text: string; alt: boolean }[] = [];
	for (const raw of text.split(/\r?\n/)) {
		let line = raw.replace(/^[\s•●▪◦*·□☐▢–—-]+/, '').replace(/\s+/g, ' ').trim();
		// Tussenkopjes horen er niet bij, zoals "Voor de saus:".
		if (!line || line.endsWith(':') || /^ingredi[eë]nten$/i.test(line)) continue;
		const alt = /^of\s+/i.test(line);
		if (alt) line = line.replace(/^of\s+/i, '');
		// "200 g linzen of 300 g gehakt" zijn twee keuzes; "1 of 2 uien" en "peper of zout" niet.
		const parts = line.split(/\s+of\s+/i);
		const full = parts.length > 1 && parts.every((x) => { const p = parseIngredient(x); return p.qty !== null && p.name !== x; });
		(full ? parts : [line]).forEach((t, i) => out.push({ text: t, alt: alt || i > 0 }));
	}
	return out;
}

/** Naam van een ingrediënt. Is alleen een hoeveelheid ingevuld ("4" of "200 g"), dan de naam van het gekozen product. */
export function ingredientName(name: string, productName?: string | null): string {
	const n = name.trim();
	if (!productName || (n && parseIngredient(n).name !== n)) return n;
	const p = parseIngredient(n);
	return !n || p.qty !== null ? productName.replace(/\s+/g, ' ').trim() : n;
}

const norm = (s: string) =>
	s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim();

/** Zoekt het best passende product uit de eigen voorraad bij een ingrediëntnaam. */
export function matchProduct(name: string, products: Product[]): Product | null {
	const n = norm(name);
	if (!/[a-z]{2}/.test(n)) return null; // alleen een getal zegt niets over het product
	let best: Product | null = null;
	let score = 0;
	for (const p of products) {
		const pn = norm(p.name);
		let s = 0;
		if (pn === n) s = 100;
		else if (n.includes(pn) || pn.includes(n)) s = 60 + Math.min(pn.length, n.length);
		else {
			const words = n.split(' ').filter((x) => x.length > 2);
			const hits = words.filter((x) => pn.includes(x) || pn.includes(x.replace(/(en|s)$/, ''))).length;
			if (hits) s = 20 * hits;
		}
		if (s > score) {
			score = s;
			best = p;
		}
	}
	return score >= 40 ? best : null;
}

/** Milliliter in een eetlepel en een theelepel. */
const SPOON_ML = new Map([['el', 15], ['tl', 5]]);
/** Eetlepels en theelepels altijd als el en tl; andere eenheden blijven zoals ze zijn. */
export function shortUnit<T extends string | null>(unit: T): T | 'el' | 'tl' {
	const word = (unit ?? '').trim().toLowerCase();
	const u = UNIT_ALIASES.find(([re]) => re.test(word))?.[1];
	return u === 'el' || u === 'tl' ? u : unit;
}
export const isSpoon = (unit: string | null): boolean => SPOON_ML.has(shortUnit(unit) ?? '');

/**
 * Hoeveelheid van een ingrediënt in de eenheid van het product, of null als dat niet om te rekenen is.
 * Tussen g en ml gaat het via het gewicht van een eetlepel (15 ml): spoon_g, leeg = 15 g.
 * Dezelfde regels staan in de database in private.unit_fits.
 */
export function inProductUnit(qty: number | null, unit: string | null, product: Pick<Product, 'unit' | 'pack' | 'pieces' | 'spoon_g'>): number | null {
	if (qty === null) return null;
	// Ook zoals mensen en AI het schrijven: kg, zakje, tenen.
	const word = (unit ?? '').trim().toLowerCase();
	const alias = UNIT_ALIASES.find(([re]) => re.test(word));
	const u = alias?.[1] ?? (word || 'st');
	qty *= alias?.[2] ?? 1;
	if (u === product.unit) return qty;
	if (product.unit !== 'st' && (u === 'g' || u === 'ml' || SPOON_ML.has(u))) {
		const perSpoon = Number(product.spoon_g) || 15;
		const ml = u === 'g' ? (qty * 15) / perSpoon : qty * (SPOON_ML.get(u) ?? 1);
		return product.unit === 'ml' ? ml : (ml * perSpoon) / 15;
	}
	if (u === 'pak' || u === 'blik' || u === 'zak') return qty * product.pack;
	if ((u === 'st' || u === 'plak') && product.unit !== 'st' && product.pieces) return (qty * product.pack) / product.pieces;
	if (product.unit === 'st' && u === 'teen') return qty / 10; // ongeveer 10 tenen per bol knoflook
	return null;
}

export const UNIT_LABEL = (u: string | null, qty: number | null): string => {
	if (!u) return '';
	if (u === 'g' && qty !== null && qty >= 1000) return 'kg';
	if (u === 'ml' && qty !== null && qty >= 1000) return 'l';
	return u;
};

/** Zoals je het in de app ziet: "4 el", ook als er "4 eetlepels" bewaard is. */
export const fmtIngredientQty = (qty: number | null, unit: string | null): string => rawIngredientQty(qty, shortUnit(unit));

/** Met de eenheid zoals hij bewaard is. Alleen voor de naam van een variant: die staat in de planning en komt ook uit de database. */
export function rawIngredientQty(qty: number | null, unit: string | null): string {
	if (qty === null) return '';
	let q = qty;
	if ((unit === 'g' || unit === 'ml') && q >= 1000) q = q / 1000;
	const n = q.toLocaleString('nl-NL', { maximumFractionDigits: 2 });
	const u = UNIT_LABEL(unit, qty);
	return u && u !== 'st' ? `${n} ${u}` : n;
}

export type { Unit };
