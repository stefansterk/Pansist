/** Prijs per kilo, liter of stuk, om verpakkingen van verschillende grootte te vergelijken. Null als dat niets toevoegt. */
export function unitPrice(p: { unit: string; pack: number }, price: number): { value: number; per: 'kilo' | 'liter' | 'stuk' } | null {
	if (!(p.pack > 0) || !(price >= 0)) return null;
	if (p.unit === 'g') return { value: (price / p.pack) * 1000, per: 'kilo' };
	if (p.unit === 'ml') return { value: (price / p.pack) * 1000, per: 'liter' };
	return p.pack > 1 ? { value: price / p.pack, per: 'stuk' } : null;
}
