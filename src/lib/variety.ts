/** Basis en eiwit van een gerecht, om te zorgen dat er niet drie keer pasta achter elkaar wordt voorgesteld. */
export type Base = 'pasta' | 'rijst' | 'aardappel' | 'brood' | 'noedels' | 'granen' | 'anders';
export type Protein = 'kip' | 'rund' | 'varken' | 'vis' | 'vega' | 'peul' | 'ei' | 'kaas' | 'anders';

export const BASES: { id: Base; name: string }[] = [
	{ id: 'pasta', name: 'Pasta' },
	{ id: 'rijst', name: 'Rijst' },
	{ id: 'aardappel', name: 'Aardappel' },
	{ id: 'brood', name: 'Brood of wraps' },
	{ id: 'noedels', name: 'Noedels' },
	{ id: 'granen', name: 'Couscous of granen' },
	{ id: 'anders', name: 'Iets anders' }
];
export const PROTEINS: { id: Protein; name: string }[] = [
	{ id: 'kip', name: 'Kip' },
	{ id: 'rund', name: 'Rund of gehakt' },
	{ id: 'varken', name: 'Varken' },
	{ id: 'vis', name: 'Vis' },
	{ id: 'vega', name: 'Tofu of vleesvervanger' },
	{ id: 'peul', name: 'Bonen en linzen' },
	{ id: 'ei', name: 'Ei' },
	{ id: 'kaas', name: 'Kaas' },
	{ id: 'anders', name: 'Iets anders' }
];

const BASE_RE: [Base, RegExp][] = [
	['noedels', /noedel|\bmie\b|mihoen|bami|ramen|udon/],
	['pasta', /pasta(?!saus)|spaghetti|penne|macaroni|lasagne|tagliatelle|fusilli|ravioli|gnocchi|farfalle|linguine|tortellini|orzo/],
	['rijst', /rijst(?!azijn|papier|olie|wafel)|risotto|\bnasi\b|sushi/],
	['aardappel', /aardappel(?!zetmeel)|krieltje|friet|patat|stamppot|rösti|rosti/],
	['brood', /wrap|tortilla|brood(?!kruim)|\bpita|\bnaan|hamburger|burgerbol|pizza|stokbrood|flatbread/],
	['granen', /couscous|bulgur|quinoa|parelgort|\bfarro\b/]
];
const FAKE = /vegetar|\bvega|vegan|plantaardig|vleesvervang/;
const PROT_RE: [Protein, RegExp][] = [
	['vis', /zalm|tonijn|kabeljauw|garna|\bvis(?!saus)|makreel|haring|pangasius|mossel|forel|tilapia|scampi/],
	['kip', /\bkip(?!penbouillon)|kalkoen/],
	['rund', /\brund(?!erbouillon)|gehakt|biefstuk|hachee|sucade|stoofvlees/],
	['varken', /varken|\bham\b|\bspek|worst|bacon|shoarma|chorizo|salami|karbonade|speklap/],
	['vega', /tofu|tempeh?\b|seitan/],
	['peul', /(?<!sperzie|snij|soja)bonen(?!kruid)|linzen|kikkererwt|falafel|hummus|\bbonenmix/],
	['ei', /\bei(eren|eren)?\b|omelet/],
	['kaas', /halloumi|paneer|\bfeta|mozzarella|geitenkaas|kaas/]
];

const GRAIN = /pasta(?!saus)|spaghetti|penne|macaroni|lasagne|tagliatelle|fusilli|rijst(?!azijn|papier|olie)|brood(?!kruim)|wrap|tortilla|\bpita|\bnaan|couscous|noedel|\bmie\b|bulgur|quinoa|pizza(bodem|deeg)/;
/** Meergranen staat er bewust niet bij: dat kan gewoon wit meel met zaden zijn. */
const WHOLE_WORD = /volkoren|zilvervlies|whole[ -]?(grain|wheat)|wholemeal/;
const WHOLE = /volkoren|zilvervlies|whole[ -]?(grain|wheat)|wholemeal|bulgur|quinoa|havermout|havervlok|haverrijst|roggebrood/;
const plainName = (s: string) => s.toLowerCase().normalize('NFC');
/** Soorten waarbij volkoren iets zegt; daar staat het vinkje in het formulier. */
export const GRAIN_KINDS = ['brood', 'droog', 'kruiden', 'diepvries', 'snoep'];

/** Of een naam zelf al zegt dat het volkoren is. Quinoa en havermout tellen alleen als los product, niet in chips of een maaltijd. */
export const wholeFromName = (name: string, category: string) => (['brood', 'droog', 'kruiden'].includes(category) ? WHOLE : WHOLE_WORD).test(plainName(name));
/** Vastgelegd bij het product gaat voor; anders telt de naam. */
export const isWhole = (p: { name: string; category: string; whole_grain?: boolean | null }) => p.whole_grain ?? wholeFromName(p.name, p.category);
/** Volkoren volgens de soorten en keurmerken van Open Food Facts. */
export const wholeFromTags = (tags: string[]) => tags.some((t) => /^en:(whole-?grain|whole-?wheat|wholemeal|brown-rice)/.test(t));

type GrainPart = { /** Naam van het ingrediënt in het gerecht. */ name: string; /** De producten die er echt in gaan; leeg als er niets gekoppeld is. */ products: { name: string; category: string; whole_grain?: boolean | null }[] };
/** Of alle graanproducten van een gerecht volkoren zijn; null als er geen graan in zit. */
export function wholegrain(parts: GrainPart[]): boolean | null {
	const g = parts.filter((x) => GRAIN.test(plainName(`${x.name} ${x.products.map((p) => p.name).join(' ')}`)) || x.products.some((p) => p.whole_grain));
	if (!g.length) return null;
	return g.every((x) => (x.products.length ? x.products.every((p) => isWhole(p) || (p.whole_grain == null && WHOLE.test(plainName(x.name)))) : WHOLE.test(plainName(x.name))));
}

const norm = (s: string) => s.toLowerCase().normalize('NFC');

/** De naam van het gerecht gaat voor; daarna de ingrediënten. */
export function baseOf(name: string, ingredients: string[]): Base | null {
	for (const t of [norm(name), norm(ingredients.join(' | '))]) for (const [b, re] of BASE_RE) if (re.test(t)) return b;
	return null;
}
export function proteinOf(ingredients: string[], name = ''): Protein | null {
	const list = [...ingredients.map(norm), norm(name)].filter(Boolean);
	const found = list.map((t): Protein | null => {
		const hit = PROT_RE.find(([, re]) => re.test(t))?.[0] ?? null;
		return hit && ['kip', 'rund', 'varken', 'vis'].includes(hit) && FAKE.test(t) ? 'vega' : hit;
	});
	// Het belangrijkste eiwit eerst: kaas over de pasta met gehakt telt als gehakt.
	const order: Protein[] = ['vis', 'kip', 'rund', 'varken', 'vega', 'peul', 'ei', 'kaas'];
	return order.find((p) => found.includes(p)) ?? null;
}
