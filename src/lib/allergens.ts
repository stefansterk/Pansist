/** De allergenen die Pansist per product bijhoudt. */
export type Allergen = 'gluten' | 'lactose' | 'noten' | 'pinda' | 'ei' | 'soja' | 'vis' | 'schaaldieren' | 'sesam' | 'selderij' | 'mosterd';
export const ALLERGENS: { id: Allergen; name: string }[] = [
	{ id: 'gluten', name: 'gluten' },
	{ id: 'lactose', name: 'melk en lactose' },
	{ id: 'noten', name: 'noten' },
	{ id: 'pinda', name: 'pinda' },
	{ id: 'ei', name: 'ei' },
	{ id: 'soja', name: 'soja' },
	{ id: 'vis', name: 'vis' },
	{ id: 'schaaldieren', name: 'schaaldieren' },
	{ id: 'sesam', name: 'sesam' },
	{ id: 'selderij', name: 'selderij' },
	{ id: 'mosterd', name: 'mosterd' }
];

const OFF: Record<string, Allergen> = {
	'en:gluten': 'gluten', 'en:milk': 'lactose', 'en:nuts': 'noten', 'en:peanuts': 'pinda', 'en:eggs': 'ei', 'en:soybeans': 'soja',
	'en:fish': 'vis', 'en:crustaceans': 'schaaldieren', 'en:molluscs': 'schaaldieren', 'en:sesame-seeds': 'sesam', 'en:celery': 'selderij', 'en:mustard': 'mosterd'
};
/** Tags van Open Food Facts naar onze allergenen, plus wat er genoemd wordt maar Pansist niet bijhoudt. */
export function splitOffTags(tags: string[]): { has: Allergen[]; other: string[] } {
	const more: Record<string, string> = { 'en:sulphur-dioxide-and-sulphites': 'sulfiet', 'en:lupin': 'lupine' };
	return { has: [...new Set(tags.map((t) => OFF[t]).filter(Boolean))], other: [...new Set(tags.filter((t) => t && !OFF[t] && t !== 'en:none').map((t) => more[t] ?? t.replace(/^[a-z]{2}:/, '').replace(/-/g, ' ')))] };
}
/** Allergenen volgens Open Food Facts; null als er niets is ingevuld (dat is iets anders dan "bevat niets"). */
export function allergensFromOff(tags: string[]): Allergen[] | null {
	const out = [...new Set(tags.map((t) => OFF[t]).filter(Boolean))];
	return out.length ? out : null;
}

const WORDS: [Allergen, RegExp][] = [
	['gluten', /gluten|tarwe|coeliakie/],
	['lactose', /lactose|melk|zuivel/],
	['pinda', /pinda/],
	['noten', /\bnoot|\bnoten|notenallergie/],
	['ei', /^ei$|eieren|kippenei/],
	['soja', /soja/],
	['vis', /^vis|visallergie/],
	['schaaldieren', /schaal|schelp|garna/],
	['sesam', /sesam/],
	['selderij', /selderij/],
	['mosterd', /mosterd/]
];
/** Welk allergeen hoort bij een ingevulde allergie, zoals "melk" of "glutenvrij"? */
export function allergenOf(word: string): Allergen | null {
	const w = word.trim().toLowerCase();
	return WORDS.find(([, re]) => re.test(w))?.[0] ?? null;
}
/** Wat meetelt bij een allergie: wat erin zit, en sporen als het huishouden dat wil. */
export const counted = (p: { allergens?: string[] | null; traces?: string[] | null } | undefined, traces: boolean): string[] | null =>
	!p ? null : traces && p.traces?.length ? [...new Set([...(p.allergens ?? []), ...p.traces])] : (p.allergens ?? null);
/** De ingevulde allergieën die volgens de productgegevens in een product zitten. */
export const allergyHits = (allergies: string[], has: string[] | null | undefined): string[] =>
	has?.length ? allergies.filter((a) => { const k = allergenOf(a); return !!k && has.includes(k); }) : [];
