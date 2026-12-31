import type { PostgrestError } from '@supabase/supabase-js';

/** Zoveel regels geeft Supabase hooguit per verzoek, zonder te melden dat er meer zijn. */
export const PAGE = 1000;

type Page<T> = PromiseLike<{ data: T[] | null; error: PostgrestError | null }>;
/** Een vraag die al kiest, filtert en sorteert. Vraag altijd ook het id op. */
type Query<T> = { order(column: 'id'): { range(from: number, to: number): Page<T> } };

/**
 * Haalt alle regels op, per duizend. Mislukt één pagina, dan is het hele antwoord een fout: een halve lijst lijkt anders volledig,
 * en dan vallen er stil ingrediënten (en dus allergiewaarschuwingen) weg.
 * ask maakt de vraag steeds opnieuw; het id komt er als laatste sortering bij, zodat de volgorde altijd vastligt.
 */
export async function allRows<T extends { id: string }>(ask: () => Query<T>): Promise<{ data: T[]; error: null } | { data: null; error: PostgrestError | Error }> {
	for (let n = 0; n < 5; n++) {
		const data: T[] = [];
		for (;;) {
			// Elke volgende pagina begint met de laatste regel van de vorige. Klopt die niet, dan is er intussen iets bij of af gekomen.
			const from = Math.max(0, data.length - 1);
			const { data: rows, error } = await ask().order('id').range(from, from + PAGE - 1);
			if (error) return { data: null, error };
			const page = rows ?? [];
			if (data.length && page[0]?.id !== data[data.length - 1].id) break;
			data.push(...(data.length ? page.slice(1) : page));
			if (page.length < PAGE) return { data, error: null };
		}
	}
	return { data: null, error: new Error('De gegevens veranderden steeds tijdens het ophalen. Probeer het opnieuw.') };
}
