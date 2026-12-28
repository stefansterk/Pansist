import type { TextLine } from './ocr.ts';

/** Wat er op een schaplabel staat. */
export type Label = {
	/** Prijs voor één verpakking, zoals je hem nu betaalt; null als hij niet zeker genoeg te lezen is. */
	price: number | null;
	/** De gewone prijs per stuk als de actie pas vanaf meer stuks geldt. */
	single: number | null;
	/** De kiloprijs of literprijs op het label bevestigt de prijs. */
	checked: boolean;
	offer: boolean;
	offerText: string | null;
	/** Zoveel moet je er kopen voor deze prijs. */
	minQty: number;
	/** Laatste dag, als die erop staat. */
	until: string | null;
	card: boolean;
	size: { n: number; unit: 'g' | 'ml' | 'st' } | null;
	/** Tekst die bij de naam kan horen. */
	words: string[];
};

const MONTHS = ['jan', 'feb', 'maa', 'apr', 'mei', 'jun', 'jul', 'aug', 'sep', 'okt', 'nov', 'dec'];
const plain = (s: string) => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
const near = (a: number, b: number) => Math.abs(a - b) <= Math.max(0.011, b * 0.012);
const cents = (n: number) => Math.round(n * 100) / 100;

const UNIT = '(kg|kilo|l|ltr|liter|100 ?g|100 ?gram|100 ?ml|stuk)';
const PER = new RegExp(`(?:per|1)\\s*${UNIT}\\s*[=:]?\\s*€?\\s*(\\d{1,3}[.,]\\d{2})(?!\\d)`);
const PER_AFTER = new RegExp(`(\\d{1,3}[.,]\\d{2})\\s*(?:/|per|p/)\\s*${UNIT}\\b`);
const LOOKS_PER = /\bper\b|\bkg\b.*=|=\s*€?\s*\d|\/\s*(kg|l)\b|\b(kilo|liter)prijs/;
const PRICE = /(?<![\d.,])(\d{1,3})\s?[.,]\s?(\d{2})(?![\d%])/g;
const DEAL = /gratis|halve prijs|bonus|\bactie\b|aanbieding|korting|voordeel\b|\bvoor\s*€?\s*\d|\bvan\s*€?\s*\d|\bnu\b|-\s*\d{2}\s*%/;

function sizeOf(t: string): Label['size'] {
	const m = /(?:(\d+)\s*x\s*)?(\d+(?:[.,]\d+)?)\s*(kg|kilo|gram|gr|g|ml|cl|liter|ltr|l|stuks|stuk|st)\b/.exec(t);
	if (!m) return null;
	const n = Number(m[2].replace(',', '.')) * Number(m[1] ?? 1);
	if (!(n > 0)) return null;
	const u = m[3];
	if (u === 'kg' || u === 'kilo') return { n: n * 1000, unit: 'g' };
	if (u.startsWith('g')) return { n, unit: 'g' };
	if (u === 'ml') return { n, unit: 'ml' };
	if (u === 'cl') return { n: n * 10, unit: 'ml' };
	if (u.startsWith('l')) return { n: n * 1000, unit: 'ml' };
	return { n, unit: 'st' };
}

function untilOf(t: string, today: string): string | null {
	const m = /(?:t\s*\/?\s*m|tot en met|geldig tot)\D{0,14}?(\d{1,2})(?:\s*[-/]\s*(\d{1,2})(?!\d)|\s*([a-z]{3})[a-z]*)/.exec(t);
	if (!m) return null;
	const day = Number(m[1]);
	const month = m[2] ? Number(m[2]) : MONTHS.indexOf(m[3] === 'mrt' ? 'maa' : m[3]) + 1;
	if (!(day >= 1 && day <= 31 && month >= 1 && month <= 12)) return null;
	let year = Number(today.slice(0, 4));
	const iso = (y: number) => `${y}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
	if (iso(year) < today) year++;
	const d = new Date(`${iso(year)}T12:00:00Z`);
	// Een aanbieding loopt nooit maanden door: dan is de datum verkeerd gelezen.
	return !Number.isNaN(d.getTime()) && d.getUTCDate() === day && d.getTime() - Date.parse(`${today}T12:00:00Z`) < 62 * 86400000 ? iso(year) : null;
}

/** Van losse regels tekst naar prijs, actie en naam. */
export function readLabel(lines: TextLine[], today: string): Label {
	const rows = lines.map((l) => ({ ...l, t: plain(l.text).replace(/(?<![a-z\d])[l1i|]\s*\+\s*[l1i|](?![a-z\d])/, '1+1').replace(/(?<=\d)[o](?=\d|$)/g, '0') }));
	const all = rows.map((r) => r.t).join(' \n ');
	const text = rows.filter((r) => /[a-z]{3}/.test(r.t)).map((r) => r.h).sort((a, b) => a - b);
	const normal = text[Math.floor(text.length / 2)] ?? 20;

	// ---------- inhoud, en de prijs per kilo of liter ----------
	let size: Label['size'] = null;
	let per: { v: number; each: number; unit: 'g' | 'ml' | 'st' } | null = null;
	for (const r of rows) {
		const m = PER.exec(r.t);
		const k = m ? null : PER_AFTER.exec(r.t);
		const v = m?.[2] ?? k?.[1];
		const u = m?.[1] ?? k?.[2];
		if (v && u && !per) per = { v: Number(v.replace(',', '.')), each: /^100/.test(u) ? 100 : u === 'stuk' ? 1 : 1000, unit: /ml|^l/.test(u) ? 'ml' : u === 'stuk' ? 'st' : 'g' };
		const rest = r.t.replace(PER, ' ').replace(PER_AFTER, ' ');
		if (!LOOKS_PER.test(rest) || m) size ??= sizeOf(rest);
	}
	const expect = per && size && per.unit === size.unit && per.unit !== 'st' ? cents((per.v * size.n) / per.each) : null;
	const fits = (p: number) => expect !== null && near(p, expect);

	// ---------- alle bedragen ----------
	type Amount = { v: number; h: number; t: string; x: number; y: number };
	const amounts: Amount[] = [];
	const add = (v: number, r: { h: number; t: string; x: number; y: number }) => { if (v > 0 && v < 1000) amounts.push({ v: cents(v), h: r.h, t: r.t, x: r.x, y: r.y }); };
	for (const r of rows) {
		if (PER.test(r.t) || PER_AFTER.test(r.t) || (LOOKS_PER.test(r.t) && r.h < normal * 1.6)) continue;
		let hit = false;
		for (const m of r.t.matchAll(PRICE)) { add(Number(m[1]) + Number(m[2]) / 100, r); hit = true; }
		if (hit) continue;
		const d = r.t.replace(/[€\s.,'-]/g, '');
		if (!/^\d+$/.test(d) || r.h < normal * 1.3) continue;
		// Grote cijfers zonder punt: 249 is 2,49.
		if (d.length === 3 || d.length === 4) add(Number(d) / 100, r);
		// Kleine centen naast een groot getal: 2 en daarnaast, hoger, 49.
		if (d.length <= 2) {
			const c = rows.find((o) => o !== r && /^[.,]?\d{2}$/.test(o.t.trim()) && o.h < r.h * 0.95 && o.h > r.h * 0.3 && o.x > r.x && o.x - o.w / 2 - (r.x + r.w / 2) < r.h * 0.5 && o.x - o.w / 2 - (r.x + r.w / 2) > -r.h * 0.5 && Math.abs(o.y - r.y) < r.h * 0.6);
			if (c) add(Number(d) + Number(c.t.replace(/\D/g, '')) / 100, r);
			// Alleen de centen gevonden: alleen goed als de kiloprijs het bevestigt.
			else if (d.length === 2 && expect !== null && near(expect % 1, Number(d) / 100)) add(expect, r);
			else if (/^\d{1,2}\s*[.,]\s*-/.test(r.t)) add(Number(d), r);
		}
	}
	amounts.sort((a, b) => b.h - a.h);
	// Staan er veel grotere cijfers op die we niet als prijs konden lezen, dan is de rest niet de prijs.
	const digits = Math.max(0, ...rows.filter((r) => /^[\d€\s.,'-]+$/.test(r.t)).map((r) => r.h));
	if (amounts.length && digits > amounts[0].h * 1.4 && !amounts.some((a) => fits(a.v))) amounts.length = 0;

	// ---------- actie ----------
	const until = untilOf(all, today);
	const card = /klantenkaart|\bpas\b|met de app|\bplus\b.*korting/.test(all);
	let offerText: string | null = null;
	let minQty = 1;
	let offer = /bonus|\bactie\b|aanbieding|korting|gratis|halve prijs|voordeel\b/.test(all) || !!until;
	let price: number | null = null;
	const best = amounts.find((a) => fits(a.v)) ?? amounts[0];
	const unit = () => {
		// De gewone prijs per stuk: niet het bedrag uit "2 voor 5,00".
		const single = amounts.filter((a) => !/\bvoor\b/.test(a.t));
		return single.find((a) => fits(a.v)) ?? single[0];
	};
	const plus = /(\d)\s*\+\s*(\d)\s*(?:gratis)?/.exec(all);
	const half = /2e?\s*(?:de)?\s*halve\s*prijs/.test(all);
	const second = /2e?\s*(?:de)?\s*gratis/.test(all);
	const forN = /(?<![\d.,])(\d)\s*(?:stuks\s*)?voor\s*€?\s*(\d{1,3})(?:[.,](\d{2}))?/.exec(all);
	const pct = /(\d{2})\s*%\s*korting/.exec(all);
	if (forN && Number(forN[1]) >= 2) {
		minQty = Number(forN[1]);
		const sum = Number(forN[2]) + Number(forN[3] ?? 0) / 100;
		price = cents(sum / minQty);
		offerText = `${minQty} voor ${sum.toFixed(2).replace('.', ',')}`;
		offer = true;
	} else if ((plus && /gratis/.test(all)) || half || second) {
		const buy = plus ? Number(plus[1]) : 1;
		const free = plus ? Number(plus[2]) : 1;
		const u = unit();
		minQty = plus ? buy + free : 2;
		if (u && minQty <= 9) price = cents(half ? u.v * 0.75 : (u.v * buy) / (buy + free));
		offerText = plus ? `${buy}+${free} gratis` : half ? '2e halve prijs' : '2e gratis';
		offer = true;
	} else if (best) {
		price = best.v;
		// Een lager bedrag dat even groot is, is de nieuwe prijs.
		const rival = amounts.find((a) => a !== best && a.h > best.h * 0.85 && a.v !== best.v);
		if (rival && !fits(best.v)) price = /\bvan\b|\bvoor\b/.test(all) || offer ? Math.min(best.v, rival.v) : null;
		if (offer) offerText = pct ? `${pct[1]}% korting` : /bonus/.test(all) ? 'Bonus' : null;
	}
	const u = minQty > 1 ? unit()?.v : price;
	return {
		price: price && price > 0 ? price : null,
		single: price && minQty > 1 && u && u > price ? u : null,
		checked: !!u && fits(u),
		offer,
		offerText,
		minQty: price ? minQty : 1,
		until: offer ? until : null,
		card,
		size,
		words: rows.filter((r) => (r.t.match(/[a-z]/g) ?? []).length >= 3 && !DEAL.test(r.t) && !PER.test(r.t) && !/^per\b|t\s*\/\s*m\b/.test(r.t)).flatMap((r) => tokens(r.text))
	};
}

// ---------- welk product is het? ----------
const SKIP = new Set(['de', 'het', 'een', 'met', 'en', 'in', 'van', 'per', 'stuk', 'stuks', 'gram', 'liter', 'the', 'of', 'ca']);
const SAME: Record<string, string> = { bio: 'biologisch', biologische: 'biologisch', organic: 'biologisch', plantaardige: 'plantaardig', vegan: 'plantaardig', vegetarische: 'vegetarisch', veggie: 'vegetarisch', mayo: 'mayonaise' };
export function tokens(s: string): string[] {
	return (plain(s).replace(/albert heijn/g, 'ah').match(/[a-z]{2,}|\d{2,}%/g) ?? []).filter((w) => !SKIP.has(w)).map((w) => SAME[w] ?? w);
}
function alike(a: string, b: string): number {
	if (a === b) return 1;
	const [s, l] = a.length < b.length ? [a, b] : [b, a];
	// "kastanje champignons" en "kastanjechampignons", of een afgebroken woord.
	if ((s.length >= 4 && l.startsWith(s)) || (s.length >= 5 && l.length - s.length > 1 && l.includes(s))) return s.length / l.length > 0.7 ? 0.9 : 0.7;
	// Eén letter verkeerd gelezen; bij korte woorden is dat een ander woord (rood en brood).
	if (s.length < 6 || l.length - s.length > 1) return 0;
	let i = 0;
	while (i < s.length && s[i] === l[i]) i++;
	let j = 0;
	while (j < s.length - i && s[s.length - 1 - j] === l[l.length - 1 - j]) j++;
	return l.length - i - j <= 1 ? 0.85 : 0;
}

export type Item = { id: string; name: string; brand?: string | null; pack: number; unit: string; listed?: boolean };
export type Match = { id: string; score: number };

/** De producten die bij het label passen, de beste eerst. */
export function matchLabel(label: Pick<Label, 'words' | 'size'>, items: Item[]): Match[] {
	const seen = [...new Set(label.words)];
	if (!seen.length) return [];
	const lists = items.map((i) => ({ i, t: [...new Set(tokens(`${i.brand ?? ''} ${i.name}`))] }));
	const count = new Map<string, number>();
	for (const l of lists) for (const w of l.t) count.set(w, (count.get(w) ?? 0) + 1);
	// Een woord dat bij veel producten staat (zoals het merk) zegt weinig.
	const weight = (w: string) => (w === 'ah' ? 0.15 : 1 / Math.sqrt(count.get(w) ?? 1)) * Math.min(1, w.length / 5 + 0.2);
	return lists
		.map(({ i, t }) => {
			const total = t.reduce((s, w) => s + weight(w), 0);
			const got = t.reduce((s, w) => s + weight(w) * Math.max(0, ...seen.map((x) => alike(w, x))), 0);
			const extra = seen.filter((x) => x !== 'ah' && x.length > 3 && !t.some((w) => alike(w, x)));
			let score = total ? got / total : 0;
			// Woorden op het label die niet bij het product horen: waarschijnlijk een ander product.
			score -= Math.min(0.35, 0.12 * extra.length);
			// Plantaardig, vegetarisch en biologisch moeten allebei kloppen: dat is echt een ander product.
			for (const w of ['plantaardig', 'vegetarisch', 'biologisch']) if (t.includes(w) !== seen.includes(w)) score -= 0.12;
			const s = label.size;
			if (s && s.unit !== 'st' && (i.unit === 'g' || i.unit === 'ml') && i.pack > 1) {
				const r = s.n / i.pack;
				score += r > 0.97 && r < 1.03 ? 0.15 : -0.2;
			}
			if (i.listed) score += 0.08;
			return { id: i.id, score };
		})
		.filter((m) => m.score >= 0.35)
		.sort((a, b) => b.score - a.score);
}

/** Zeker genoeg om zelf in te vullen: duidelijk beter dan de rest. */
export const isSure = (m: Match[]) => m.length > 0 && m[0].score >= 0.62 && (m.length === 1 || m[0].score - m[1].score >= 0.12);
