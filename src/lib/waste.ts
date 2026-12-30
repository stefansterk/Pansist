/** Leren van weggooien: welke producten gaan steeds deels weg? */
export type Tossed = { product_id: string | null; qty: number | null; unit: string | null };
export type Habit = { times: number; qty: number };

/** Zo ver kijken we terug. */
export const WASTE_DAYS = 90;

/**
 * Pas een gewoonte bij twee keer of meer, en samen minstens een halve verpakking. Een tegenregel (ongedaan gemaakt, met een
 * negatieve hoeveelheid) haalt de vorige weer weg. Regels in een andere eenheid dan nu tellen niet mee.
 */
export function habitOf(rows: Tossed[], p: { id: string; unit: string; pack: number }): Habit | null {
	let times = 0;
	let qty = 0;
	for (const r of rows) {
		if (r.product_id !== p.id || r.unit !== p.unit) continue;
		const q = Number(r.qty ?? 0);
		if (!q) continue;
		times += q < 0 ? -1 : 1;
		qty += q;
	}
	return times >= 2 && qty >= p.pack * 0.5 - 1e-9 ? { times, qty } : null;
}
