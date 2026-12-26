import type { Category, Diet } from './types';

/**
 * Indeling van een product uit de labels van Open Food Facts, en anders uit de naam.
 * Labels worden exact vergeleken: "en:plant-based-foods-and-beverages" staat op bijna alles wat
 * plantaardig is en zegt dus niets over drinken. De volgorde telt: de eerste regel die past wint.
 */
const BY_TAG: [Category, string[]][] = [
	['diepvries', ['frozen-foods', 'frozen-desserts', 'ice-creams-and-sorbets']],
	['zuivel', ['dairies', 'milks', 'cheeses', 'yogurts', 'creams', 'butters', 'eggs', 'chicken-eggs', 'dairy-substitutes', 'milk-substitutes', 'plant-based-milk-alternatives', 'plant-based-creams']],
	['conserven', ['canned-foods', 'sauces', 'condiments', 'vegetable-oils', 'vegetable-fats', 'margarines', 'cooking-butter', 'vinegars', 'pickles', 'soups', 'broths', 'bouillon-cubes', 'spreads', 'jams', 'honeys']],
	['vlees', ['meats', 'meats-and-their-products', 'prepared-meats', 'poultries', 'poultry', 'seafood', 'fishes', 'fishes-and-their-products', 'meat-alternatives', 'meat-analogues']],
	['brood', ['breads', 'flatbreads', 'crispbreads', 'viennoiseries']],
	['snoep', ['snacks', 'sweet-snacks', 'salty-snacks', 'confectioneries', 'chocolates', 'biscuits', 'biscuits-and-cakes', 'crisps']],
	['drinken', ['beverages', 'waters', 'juices-and-nectars', 'sodas', 'coffees', 'teas', 'alcoholic-beverages', 'beers', 'wines']],
	['droog', ['pastas', 'rices', 'legumes', 'flours', 'cereal-grains', 'breakfast-cereals', 'mueslis', 'cereals-and-their-products', 'seeds', 'nuts', 'dried-fruits', 'sugars', 'spices', 'baking-ingredients', 'cooking-helpers']],
	['groente', ['fruits', 'vegetables', 'fresh-foods', 'fresh-vegetables', 'fresh-fruits', 'potatoes', 'mushrooms', 'salads', 'fruits-and-vegetables-based-foods']]
];

const BY_NAME: [Category, RegExp][] = [
	['huishouden', /\b(wc[- ]?papier|toiletpapier|keukenrol|afwasmiddel|vaatwas\w*|wasmiddel|wasverzachter|allesreiniger|vuilniszak\w*|shampoo|tandpasta|zeep)\b/],
	['droog', /(kruiden\b|specerij|\bzout\b|\bpeper\b)/],
	['diepvries', /\b(diepvries|bevroren)\b/],
	['conserven', /(olie\b|\bolive oil|azijn\b|mayo(naise)?\b|ketchup|saus\b|mosterd\b|pesto\b|passata|tomatenpuree|sambal|ketjap|bouillon|\bmargarine|\bvloeibaar bak|\bbakken\b|\bjam\b|\bhoning\b|pindakaas|kokosmelk|\bblik\b|\bknaks?\b|knakworst)/],
	['zuivel', /(melk\b|yoghurt|\bkwark|kaas\b|\bboter\b|roomboter|\bslagroom|\bvla\b|\beieren\b|\beitjes\b)/],
	['brood', /(brood(jes)?\b|\btortilla|\bwraps?\b|\bpita|\bbagels?\b|crackers?\b|beschuit)/],
	['vlees', /(gehakt\b|\bkip|\bspek|\bham\b|worst(jes)?\b|\bzalm|\btonijn|\bvis|\bburgers?\b|\btofu\b|\btempeh\b)/],
	['droog', /(pasta\b|spaghetti|macaroni|penne|\brijst|rijst\b|\bcouscous|\bquinoa|\bmeel\b|bloem\b|\bsuiker|havermout|muesli|\blinzen|\bbonen\b|kikkererwten|noedels)/],
	['snoep', /(chips\b|chocola|\bkoek|koekjes|\bsnoep|\bdrop\b|\bnootjes)/],
	['drinken', /(\bsap\b|sap\b|\bcola\b|\bbier\b|\bwijn\b|\bwater\b|koffie|\bthee\b|limonade|frisdrank)/],
	['groente', /(\bappel|\bbana|\btomaten?\b|\bkomkommer|\bpaprika|\bui(en)?\b|\baardappel|\bsla\b|\bwortel|\bbroccoli|\bcourgette|\bknoflook|\bcitroen)/]
];

const plain = (s: string) => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');

export function categoryFromName(name: string): Category | null {
	const n = plain(name);
	return BY_NAME.find(([, re]) => re.test(n))?.[0] ?? null;
}

export function guessCategory(tags: string[], name: string): Category {
	const set = new Set(tags.map((t) => plain(t).replace(/^[a-z]{2}:/, '').replace(/ /g, '-')));
	// Knakworst staat onder vlees, maar komt uit blik of pot.
	if (/\bknaks?\b|knakworst/.test(plain(name))) return 'conserven';
	return BY_TAG.find(([, keys]) => keys.some((k) => set.has(k)))?.[0] ?? categoryFromName(name) ?? 'overig';
}

/** "Biologische melk", "bio-eieren": staat het in de naam? */
export const organicFromName = (name: string) => /\bbio\b|biologisch/i.test(name);
/** Keurmerken bij Open Food Facts, zoals en:organic en en:eu-organic. */
export const organicFromLabels = (tags: string[]) => tags.some((t) => /(^|[:-])(organic|biologisch|bio|eko)(-|$)/.test(t) && !/(^|[:-])(no|non|not)-/.test(t));

export function guessDiet(tags: string[], cat: Category, name = ''): Diet {
	const has = (t: string) => tags.includes(t);
	if (has('en:vegan')) return 'vegan';
	if (has('en:vegetarian')) return 'vega';
	const n = plain(name);
	const substitute = has('en:meat-alternatives') || has('en:meat-analogues') || /\b(tofu|tempeh|vega\w*|vegetar\w*|plantaardig\w*)\b/.test(n);
	if (!substitute) {
		if (tags.some((t) => /^en:(fishes|seafood|fishes-and-their-products)$/.test(t)) || /(\bvis\b|\bvis(filet|stick)|zalm|tonijn|garnalen|haring|makreel|ansjovis)/.test(n)) return 'vis';
		if (has('en:non-vegetarian') || cat === 'vlees' || tags.some((t) => /^en:(meats|meats-and-their-products|prepared-meats|poultries)$/.test(t)) || /(gehakt\b|\bkip(filet|pen)?\b|knakworst|rookworst)/.test(n)) return 'vlees';
	}
	if (has('en:non-vegan') || cat === 'zuivel' || cat === 'vlees' || /\b(mayo(naise)?|honing|ei|eieren)\b/.test(n)) return 'vega';
	return 'vegan';
}
