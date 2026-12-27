/**
 * Zoekopdrachten voor de zoekdienst van Open Food Facts (search-a-licious).
 * Sinds versie 2 (november 2026) heten velden anders: labels_tags is labels, categories_tags is categories enzovoort,
 * en een onbekend veld wordt geweigerd. We proberen de nieuwe namen eerst en vallen terug op de oude.
 */
export type Naming = 'nieuw' | 'oud';
export type MarkId = 'bio' | 'vega' | 'vegan' | 'glutenvrij' | 'lactosevrij' | 'nutri';

const FIELD: Record<Naming, { labels: string; analysis: string }> = {
	nieuw: { labels: 'labels', analysis: 'ingredients_analysis_tags' },
	oud: { labels: 'labels_tags', analysis: 'ingredients_analysis_tags' }
};
export function markQuery(m: MarkId, naming: Naming): string {
	const { labels, analysis } = FIELD[naming];
	return {
		bio: `${labels}:"en:organic"`,
		vega: `(${labels}:"en:vegetarian" OR ${analysis}:"en:vegetarian")`,
		vegan: `(${labels}:"en:vegan" OR ${analysis}:"en:vegan")`,
		glutenvrij: `${labels}:"en:no-gluten"`,
		lactosevrij: `${labels}:"en:no-lactose"`,
		nutri: '(nutriscore_grade:"a" OR nutriscore_grade:"b")'
	}[m];
}

/** Alleen letters en cijfers: leestekens hebben in een zoekopdracht een eigen betekenis. */
export const plainQuery = (q: string) => q.replace(/[^\p{L}\p{N} ]+/gu, ' ').replace(/\s+/g, ' ').trim();

/**
 * De gerichte zoekopdrachten naast de gewone. Bij een winkel twee manieren: op het huismerk en op het winkelveld,
 * want niet elk product heeft allebei ingevuld.
 */
export function narrowQueries(q: string, marks: MarkId[], store: string | null, naming: Naming): string[] {
	const base = [plainQuery(q), ...marks.map((m) => markQuery(m, naming))].join(' ');
	if (!store) return marks.length ? [base] : [];
	const name = plainQuery(store).toLowerCase();
	return [`${base} brands:"${name}"`, `${base} stores:"${name}"`];
}

/** Waarden van een veld, onder de oude of de nieuwe naam. De gewone productpagina geeft onder de nieuwe naam een tekst; die telt niet. */
export function tagsOf(r: Record<string, unknown>, field: string): string[] {
	for (const v of [r[`${field}_tags`], r[field]]) if (Array.isArray(v)) return v.map(String);
	return [];
}
/** "en:albert-heijn" en "xx:jumbo" → zonder het taalvoorvoegsel. */
export const noLang = (s: string) => s.replace(/^[a-z]{2}:/, '').trim();
