import type { Product } from './types';
import { addDaysISO } from './format.ts';

/** Zo ver kijken we vooruit: wat langer goed blijft, komt een volgende week wel op. */
export const AHEAD = 7;
/** Tot zoveel van wat het gerecht vraagt, kan de rest er meestal nog bij. */
const ADD = 0.75;
const EPS = 1e-6;

/**
 * Hoeveel dagen iets ongeveer goed blijft als de verpakking open is; null als dat lang is of als we het niet weten.
 * Voorzichtig gekozen: zuivel 4 dagen, blik en pot 2, vers vlees en vis 1. Wat op de verpakking staat gaat voor.
 */
export function openDays(p: Pick<Product, 'name' | 'category' | 'diet'>): number | null {
	const n = p.name.toLowerCase();
	if (p.category === 'diepvries' || /poeder|chocola|gedroogd/.test(n)) return null;
	if (p.category === 'vlees') return p.diet === 'vega' || p.diet === 'vegan' ? 2 : 1;
	if (p.category === 'conserven' || /kokosmelk|kokosroom/.test(n)) return 2;
	if (/kaas|boter|margarine|bakken/.test(n) || /\bei(eren)?\b/.test(n)) return null;
	if (/pastasaus|passata|pesto/.test(n) || p.category === 'zuivel' || /room|cr[eèé]me|melk|yoghurt|kwark/.test(n)) return ['zuivel', 'sauzen', 'overig'].includes(p.category) ? 4 : null;
	return null;
}

/** Aardappelen, uien en knoflook blijven weken goed; de datum in de app is daar een grove schatting. */
export const keeps = (p: Pick<Product, 'name' | 'category'>) => p.category === 'groente' && (/knoflook|gember|aardappel|citroen|limoen/i.test(p.name) || (/\b(ui|uien|sjalot\w*)\b/i.test(p.name) && !/lente|bos/i.test(p.name)));

export type Lot = { qty: number; expires_on: string | null };
export type Surplus = { /** Wat er overblijft, in de eenheid van het product. */ rest: number; /** Tot en met welke dag het goed is. */ until: string; /** Komt die dag door het openen? */ opened: boolean; /** Weinig genoeg om er meteen bij te doen. */ add: boolean };

/**
 * Wat er na het koken overblijft en niet meer opgaat voordat het over datum is. lots op volgorde van gebruik, later = wat er de
 * komende dagen nog van gepland staat. Wat nu al over datum is telt niet mee: dat raden we niemand aan.
 */
export function surplus(x: { lots: Lot[]; pack: number; use: number; open: number | null; later: { date: string; qty: number }[]; today: string }): Surplus | null {
	if (!(x.use > EPS)) return null;
	let take = x.use;
	const left: Lot[] = [];
	for (const l of x.lots) {
		const n = Math.min(l.qty, take);
		take -= n;
		if (l.qty - n > EPS) left.push({ qty: l.qty - n, expires_on: l.expires_on });
	}
	const parts: { qty: number; until: string; opened: boolean }[] = [];
	const put = (qty: number, until: string | null, opened: boolean) => { if (qty > EPS && until && until >= x.today) parts.push({ qty, until, opened }); };
	// Het deel dat geen heel pak meer is, zit in een open verpakking.
	const total = left.reduce((s, l) => s + l.qty, 0);
	let loose = x.open !== null && x.pack > 1 ? total - Math.floor(total / x.pack + EPS) * x.pack : 0;
	for (const l of left) {
		const n = Math.min(loose, l.qty);
		loose -= n;
		const short = addDaysISO(x.today, x.open ?? 0);
		const byOpen = !l.expires_on || short < l.expires_on;
		put(n, byOpen ? short : l.expires_on, byOpen);
		put(l.qty - n, l.expires_on, false);
	}
	parts.sort((a, b) => a.until.localeCompare(b.until));
	for (const u of [...x.later].sort((a, b) => a.date.localeCompare(b.date))) {
		let need = u.qty;
		for (const p of parts) {
			if (p.until < u.date) continue;
			const n = Math.min(p.qty, need);
			p.qty -= n;
			need -= n;
		}
	}
	const small = Math.max(EPS, x.pack > 1 ? x.pack * 0.02 : 0);
	const first = parts.find((p) => p.qty > small);
	if (!first || first.until > addDaysISO(x.today, AHEAD)) return null;
	const rest = parts.filter((p) => p.until === first.until).reduce((s, p) => s + p.qty, 0);
	return { rest, until: first.until, opened: first.opened, add: rest <= x.use * ADD + EPS };
}
