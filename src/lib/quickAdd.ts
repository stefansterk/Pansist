import type { Product } from './types';
import { parseIngredient } from './ingredients.ts';

/** Eén ding uit een getypte of ingesproken lijst. product = zeker genoeg om te koppelen, maybe = waar het ook om kan gaan. */
export type Wish<T> = { raw: string; name: string; qty: number | null; unit: string | null; product: T | null; maybe: T[] };
type P = Pick<Product, 'name' | 'brand' | 'unit' | 'pack'>;

const plain = (s: string) => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
const NUMBERS: Record<string, string> = { een: '1', twee: '2', drie: '3', vier: '4', vijf: '5', zes: '6', zeven: '7', acht: '8', negen: '9', tien: '10', elf: '11', twaalf: '12' };
const digit = (w: string) => NUMBERS[plain(w)] ?? w;
const isNumber = (w: string) => /^\d+([.,]\d+)?[x×]?$/.test(w) || plain(w) in NUMBERS;
/** Is dit woord een maat, zoals pak, liter of gram? */
const isUnit = (w: string) => { const p = parseIngredient(`1 ${w} x`); return p.name === 'x' && !!p.unit; };

/** Enkelvoud en meervoud op één hoop: tomaat en tomaten, ei en eieren, druif en druiven. */
export function stem(word: string): string {
	let w = plain(word);
	if (/^(ei|eieren|eitjes?)$/.test(w)) return 'ei';
	if (w.length > 4) w = w.replace(/(en|s)$/, '');
	else if (w === 'uien') w = 'ui';
	return w.replace(/(.)\1/g, '$1').replace(/v$/, 'f').replace(/z$/, 's');
}
const stems = (s: string) => plain(s).split(' ').filter(Boolean).map(stem);

/**
 * "2 melk, brood en kaas" in losse dingen. Ook zonder komma's als er een aantal voor staat: "2 melk 3 brood".
 * Een eigen product met een komma, getal of "en" in de naam blijft heel, zoals Peper en zout.
 */
export function splitWishes(text: string, names: string[] = []): string[] {
	const own = new Set(names.map(plain));
	const whole = (s: string) => own.has(plain(s)) || own.has(plain(s.replace(/^\S+\s+/, (w) => (isNumber(w.trim()) ? '' : w))));
	const out: string[] = [];
	for (const chunk of text.split(/[\r\n;]+|,(?!\d)|(?<!\d),/)) {
		const words = chunk.replace(/^[\s•●*·□☐–—-]+/, '').trim().split(/\s+/).filter(Boolean);
		while (words.length > 1 && /^(en|ook|nog|&|\+)$/i.test(words[0])) words.shift();
		if (!words.length) continue;
		if (whole(words.join(' '))) { out.push(words.join(' ')); continue; }
		const parts: string[][] = [[]];
		words.forEach((w, i) => {
			const cur = parts.at(-1)!;
			if (/^(en|&|\+|plus)$/i.test(w) && cur.length && i < words.length - 1) return void parts.push([]);
			// Een aantal met daarna een naam begint iets nieuws; "melk 2 liter" en "wraps 8 stuks" niet.
			const named = cur.some((x) => !isNumber(x) && !isUnit(x));
			let next = i + 1;
			if (words[next] && isUnit(words[next])) next++;
			if (named && isNumber(w) && words[next] && !/^(en|&|\+|plus|pack|procent|%)$/i.test(words[next]) && !isNumber(words[next])) return void parts.push([w]);
			cur.push(w);
		});
		// "Peper en zout" weer aan elkaar als dat een eigen product is.
		const list = parts.filter((p) => p.length).map((p) => p.join(' '));
		for (let i = 0; i < list.length; i++) {
			const two = i + 1 < list.length ? `${list[i]} en ${list[i + 1]}` : '';
			if (two && whole(two)) { out.push(two); i++; } else out.push(list[i]);
		}
	}
	return out;
}

/** Aantal en naam uit één stukje. Het aantal mag ook achteraan staan. */
export function readWish(raw: string, names: string[] = []): { name: string; qty: number | null; unit: string | null } {
	const text = raw.trim();
	if (names.some((n) => plain(n) === plain(text))) return { name: text, qty: null, unit: null };
	let words = text.split(/\s+/).map((w, i) => (i === 0 ? digit(w) : w));
	if (/^(wat|enkele)$/i.test(words[0]) && words.length > 1) words = words.slice(1);
	if (/^\d+$/.test(words[0]) && /^paar$/i.test(words[1] ?? '') && words.length > 2) words = ['2', ...words.slice(2)];
	const n = words.length;
	const tail = n > 1 && isNumber(words[n - 1]) ? 1 : n > 2 && isNumber(words[n - 2]) && isUnit(words[n - 1]) ? 2 : 0;
	if (tail && !isNumber(words[0])) words = [digit(words[n - tail]), ...words.slice(n - tail + 1), ...words.slice(0, n - tail)];
	const got = parseIngredient(words.join(' ').replace(/^(\d+)\s*[x×]\s*/i, '$1 '));
	return got.qty !== null && !(got.qty > 0) ? { name: text, qty: null, unit: null } : { name: got.name, qty: got.qty, unit: got.unit };
}

/**
 * Het eigen product erbij. Alleen als er één duidelijk past, of als het soorten van hetzelfde zijn; past er meer, dan kiest de gebruiker.
 * same: horen deze bij elkaar in een groep? best: welke daarvan kopen we?
 */
export function findOwn<T extends P>(name: string, products: T[], same: (a: T, b: T) => boolean = () => false, best: (list: T[]) => T = (l) => l[0]): { product: T | null; maybe: T[] } {
	const n = plain(name);
	if (n.length < 2) return { product: null, maybe: [] };
	const exact = products.filter((p) => plain(p.name) === n);
	if (exact.length === 1) return { product: exact[0], maybe: exact };
	const want = stems(name);
	const all = products.map((p) => ({ p, own: stems(p.name), brand: stems(p.brand ?? '') })).sort((a, b) => a.own.length - b.own.length);
	// Het merk telt pas mee als de naam alleen niets geeft: "aardappelen" is geen saus van Aardappel Anders.
	const byName = all.filter((x) => want.every((w) => x.own.includes(w)));
	const hits = byName.length ? byName : all.filter((x) => want.some((w) => x.own.includes(w)) && want.every((w) => x.own.includes(w) || x.brand.includes(w)));
	// "Koffie" kan Filterkoffie zijn, maar melk is geen kokosmelk: voorstellen, niet zelf koppelen.
	if (!hits.length) return { product: null, maybe: want.length === 1 && want[0].length > 2 ? all.filter((x) => x.own.some((w) => w.endsWith(want[0]))).map((x) => x.p) : [] };
	const maybe = hits.map((x) => x.p);
	if (maybe.length === 1) return { product: maybe[0], maybe };
	if (maybe.length > 1 && maybe.every((p) => p === maybe[0] || same(maybe[0], p))) return { product: best(maybe), maybe };
	// Precies dit en niets meer, op enkelvoud of meervoud na.
	const only = hits.filter((x) => x.own.length === want.length && want.every((w) => x.own.includes(w)));
	return { product: only.length === 1 ? only[0].p : null, maybe };
}

/** Hoeveel er dan op de lijst komt, in de eenheid van het product en altijd in hele verpakkingen. Geen aantal = null, dus één. */
export function wishQty(qty: number | null, unit: string | null, p: Pick<Product, 'unit' | 'pack'>): number | null {
	if (qty === null || !(p.pack > 0)) return null;
	const packs = (n: number) => Math.min(99, Math.max(1, Math.ceil(n - 1e-9))) * p.pack;
	if ((unit === 'g' || unit === 'ml') && p.unit !== 'st') return packs(qty / p.pack);
	if (unit === 'g' || unit === 'ml' || unit === 'el' || unit === 'tl' || unit === 'snuf' || unit === 'teen' || unit === 'plak') return p.pack;
	// "6 eieren" is een doosje, "2 wraps" zijn twee pakken.
	if (unit === 'st' && p.unit === 'st' && p.pack > 1 && (qty > 3 || qty >= p.pack)) return packs(qty / p.pack);
	return packs(qty);
}
