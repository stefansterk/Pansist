import type { Product, Unit } from './types';

const nf = (n: number, max = 1) => n.toLocaleString('nl-NL', { maximumFractionDigits: max });

/** 1500 g → "1,5 kg", 750 ml → "750 ml", 3 st → "3 st" */
export function fmtQty(unit: Unit, q: number): string {
	if (unit === 'g') return q >= 1000 ? `${nf(q / 1000, 2)} kg` : `${nf(q, 0)} g`;
	if (unit === 'ml') return q >= 1000 ? `${nf(q / 1000, 2)} l` : `${nf(q, 0)} ml`;
	return `${nf(q, 2)} st`;
}

/** Verpakking als tekst: "pak van 500 g", "per stuk", "doos van 10 st" */
export function fmtPack(p: Pick<Product, 'unit' | 'pack'>): string {
	if (p.unit === 'st' && p.pack === 1) return 'per stuk';
	return `per ${fmtQty(p.unit, p.pack)}`;
}

/** Hoeveelheid inclusief aantal verpakkingen waar dat helpt: "2 × 500 g" */
export function fmtStock(p: Pick<Product, 'unit' | 'pack'>, q: number): string {
	if (q <= 0) return 'Op';
	const packs = q / p.pack;
	if (p.pack > 1 && Math.abs(packs - Math.round(packs)) < 1e-9 && packs >= 1 && !(p.unit === 'st'))
		return `${nf(packs, 0)} × ${fmtQty(p.unit, p.pack)}`;
	return fmtQty(p.unit, q);
}

export const todayISO = () => new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 10);

export function addDaysISO(iso: string, days: number): string {
	const d = new Date(iso + 'T12:00:00');
	d.setDate(d.getDate() + days);
	return d.toISOString().slice(0, 10);
}

export function daysUntil(iso: string): number {
	return Math.round((new Date(iso + 'T12:00:00').getTime() - new Date(todayISO() + 'T12:00:00').getTime()) / 86400000);
}

export function fmtDate(iso: string): string {
	const n = daysUntil(iso);
	if (n === 0) return 'vandaag';
	if (n === 1) return 'morgen';
	if (n === -1) return 'gisteren';
	return new Date(iso + 'T12:00:00').toLocaleDateString('nl-NL', { weekday: n > 0 && n < 7 ? 'short' : undefined, day: 'numeric', month: 'short' });
}

export const fmtEuro = (n: number) => n.toLocaleString('nl-NL', { style: 'currency', currency: 'EUR' });
