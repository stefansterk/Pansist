/** Deze keer de lijst ergens anders halen: alles bij één winkel, of waar het het goedkoopst is. */
import { addDaysISO, dayOf } from './format.ts';

export const CHEAPEST = 'goedkoopst';
export type ListPlan = { /** Id van een winkel, of 'goedkoopst'. */ to: string; since: string; /** Blijft toch bij de eigen winkel. */ stay: string[]; /** Huismerk dat toch mee gaat: daar iets soortgelijks. */ also: string[] };

/** Vergeten terug te zetten: na een week geldt het niet meer. */
export const planUntil = (p: ListPlan) => addDaysISO(dayOf(p.since), 7);
export const isActive = (p: ListPlan | null | undefined, today: string): p is ListPlan => !!p?.to && !!p.since && today <= planUntil(p);

const plain = (s: string | null | undefined) => (s ?? '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim();
/** Huismerken van Lidl die hun winkel niet noemen. */
const LIDL = /^(lidl|milbona|vemondo|freeway|combino|baresa|alesto|crownfield|solevita|maribel|kania|vitasia|bellarom|dulano|saskia|harvest basket|chef select|snack day|sondey|belbake|freshona|vita d.?or|primadonna|golden sun|mcennedy|favorina|tastino|bio organic|w5|cien)\b/;
const CHAINS = ['jumbo', 'picnic', 'pieter pot', 'plus', 'dirk', 'aldi', 'coop', 'spar', 'hoogvliet', 'vomar', 'ekoplaza', 'dekamarkt', 'nettorama', 'poiesz'];

/** De keten waar een winkel bij hoort. */
export const chainOf = (store: string) => { const s = plain(store); return /^(ah|albert heijn)\b/.test(s) ? 'ah' : /^lidl\b/.test(s) ? 'lidl' : (CHAINS.find((c) => s === c || s.startsWith(`${c} `)) ?? s); };
/** Van welke keten dit het huismerk is, of null bij een merk dat overal te koop kan zijn. */
export function houseOf(p: { name: string; brand?: string | null }): string | null {
	const b = plain(p.brand);
	const n = plain(p.name);
	if (/^(ah|albert heijn)\b/.test(b) || /^(ah )?terra$/.test(b) || /^ah\b|\(ah\)/.test(n)) return 'ah';
	if (LIDL.test(b) || /\blidl\b/.test(n)) return 'lidl';
	return CHAINS.find((c) => b === c || b.startsWith(`${c} `)) ?? null;
}
/** Huismerk van een andere keten. Groente en fruit tellen niet: een ui is overal een ui. */
export const onlyElsewhere = (p: { name: string; brand?: string | null; category: string }, store: string) => { const h = p.category === 'groente' ? null : houseOf(p); return !!h && h !== chainOf(store); };

export type PlanRow = { /** Gaat naar een andere winkel. */ moved: boolean; /** Wat het nu kost, en straks; null = niet bekend. */ now: number | null; then: number | null };
export type PlanSum = { moved: number; /** Van zoveel verplaatste producten kennen we beide prijzen. */ known: number; /** Meer dan nul is duurder; null als we van geen enkel product het verschil weten. */ diff: number | null };
export function planSum(rows: PlanRow[]): PlanSum {
	const moved = rows.filter((r) => r.moved);
	const known = moved.filter((r) => r.now !== null && r.then !== null);
	return { moved: moved.length, known: known.length, diff: known.length || !moved.length ? known.reduce((s, r) => s + r.then! - r.now!, 0) : null };
}
