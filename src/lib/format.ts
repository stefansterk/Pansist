import { isWeighed, piecesText } from './weighed.ts';
import type { Product, Unit } from './types';

const nf = (n: number, max = 1) => n.toLocaleString('nl-NL', { maximumFractionDigits: max });

/** 1500 g → "1,5 kg", 750 ml → "750 ml", 3 st → "3 st" */
export function fmtQty(unit: Unit, q: number): string {
	if (unit === 'g') return q >= 1000 ? `${nf(q / 1000, 2)} kg` : `${nf(q, 0)} g`;
	if (unit === 'ml') return q >= 1000 ? `${nf(q / 1000, 2)} l` : `${nf(q, 0)} ml`;
	return `${nf(q, 2)} st`;
}

/** Verpakking als tekst: "pak van 500 g", "per stuk", "doos van 10 st" */
export function fmtPack(p: Packed): string {
	if (p.unit === 'st' && p.pack === 1) return 'per stuk';
	return `per ${fmtQty(p.unit, p.pack)}${p.unit !== 'st' && p.pieces ? ` (${p.pieces} stuks)` : ''}`;
}

type Packed = Pick<Product, 'unit' | 'pack'> & { pieces?: number | null; barcode?: string | null };

/** Aantal stuks in één verpakking, als dat bekend is (en meer dan 1). */
export function piecesIn(p: Packed): number | null {
	if (p.unit === 'st') return Number.isInteger(p.pack) && p.pack > 1 ? p.pack : null;
	return p.pieces && p.pieces > 1 ? p.pieces : null;
}

const fmtPieces = (n: number) => `${nf(n)} ${same1(n) ? 'stuk' : 'stuks'}`;
const same1 = (n: number) => Math.abs(n - 1) < 0.05;

/** Hoeveelheid met stuks erbij waar dat bekend is: "281 g (6 stuks)" */
export function fmtAmount(p: Packed, q: number): string {
	const n = p.unit === 'st' ? null : piecesIn(p);
	return n ? `${fmtPieces((q / p.pack) * n)} (${fmtQty(p.unit, q)})` : fmtQty(p.unit, q);
}

/** Aantal verpakkingen op de lijst: "2 × 500 g". Een gewogen stuk is nooit precies zo zwaar: "2 stukken van ± 400 g". */
export function fmtPacks(p: Packed, n: number): string {
	if (!isWeighed(p)) return `${n} × ${fmtQty(p.unit, p.pack)}`;
	const about = `± ${fmtQty(p.unit, Math.round(p.pack / 10) * 10 || p.pack)}`;
	return n === 1 ? `1 stuk, ${about}` : `${piecesText(n)} van ${about}`;
}

/** Hoeveelheid inclusief aantal verpakkingen waar dat helpt: "2 × 500 g" */
export function fmtStock(p: Packed, q: number): string {
	if (q <= 0) return 'Op';
	const packs = q / p.pack;
	if (isWeighed(p)) return fmtQty(p.unit, q);
	if (p.pack > 1 && Math.abs(packs - Math.round(packs)) < 1e-9 && packs >= 1 && !(p.unit === 'st'))
		return `${nf(packs, 0)} × ${fmtQty(p.unit, p.pack)}`;
	const n = p.unit === 'st' ? null : piecesIn(p);
	return n ? fmtPieces(packs * n) : fmtQty(p.unit, q);
}

/** De datum van een moment, volgens de klok van dit apparaat. */
export const localISO = (d: Date) => new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
/** De dag van een tijdstip in de eigen tijdzone: net na middernacht is het hier al morgen, maar in de database nog niet. */
export const dayOf = (at: string) => (at.length > 10 ? localISO(new Date(at)) : at);
export const todayISO = () => localISO(new Date());

export function addDaysISO(iso: string, days: number): string {
	const d = new Date(iso + 'T12:00:00');
	d.setDate(d.getDate() + days);
	return d.toISOString().slice(0, 10);
}

export function daysUntil(iso: string): number {
	return Math.round((new Date(iso + 'T12:00:00').getTime() - new Date(todayISO() + 'T12:00:00').getTime()) / 86400000);
}

/** Eerste letter groot, voor een dag aan het begin van een regel. */
export const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

export function fmtDate(iso: string): string {
	const n = daysUntil(iso);
	if (n === 0) return 'vandaag';
	if (n === 1) return 'morgen';
	if (n === -1) return 'gisteren';
	return new Date(iso + 'T12:00:00').toLocaleDateString('nl-NL', { weekday: n > 0 && n < 7 ? 'short' : undefined, day: 'numeric', month: 'short' });
}

export const fmtEuro = (n: number) => n.toLocaleString('nl-NL', { style: 'currency', currency: 'EUR' });

/** Naam om een product van een ander te onderscheiden: met merk als de namen gelijk zijn. */
export const nameNextTo = (p: Pick<Product, 'name' | 'brand'>, other: Pick<Product, 'name'> | undefined) =>
	other && p.brand && p.name.trim().toLowerCase() === other.name.trim().toLowerCase() ? `${p.name} (${p.brand})` : p.name;
/** Een productnaam midden in een zin: "tomaten", maar "AH Terra" en "rulgehakt (Lidl)" houden hun hoofdletters. */
export const inText = (name: string) => (/^\p{Lu}\p{Ll}/u.test(name) ? name.charAt(0).toLowerCase() + name.slice(1) : name);
/** "vandaag", "gisteren" of "3 dagen geleden". */
export const agoText = (iso: string) => {
	const n = -daysUntil(iso);
	return n <= 0 ? 'vandaag' : n === 1 ? 'gisteren' : `${n} dagen geleden`;
};
/** "gisteren" of "op 3 dec", in een zin over het verleden. */
export const dayText = (at: string) => {
	const d = new Date(at);
	const n = -daysUntil(localISO(d));
	return n === 1 ? 'gisteren' : `op ${d.toLocaleDateString('nl-NL', { day: 'numeric', month: 'short' })}`;
};
