import { SPLIT_FROM, type Category, type Diet } from './types.ts';

/**
 * Indeling van een product uit de labels van Open Food Facts, en anders uit de naam.
 * Labels worden exact vergeleken: "en:plant-based-foods-and-beverages" staat op bijna alles wat
 * plantaardig is en zegt dus niets over drinken. De volgorde telt: de eerste regel die past wint.
 */
const BY_TAG: [Category, string[]][] = [
	['diepvries', ['frozen-foods', 'frozen-desserts', 'ice-creams-and-sorbets']],
	['zuivel', ['dairies', 'milks', 'cheeses', 'yogurts', 'creams', 'butters', 'eggs', 'chicken-eggs', 'dairy-substitutes', 'milk-substitutes', 'plant-based-milk-alternatives', 'plant-based-creams']],
	['kruiden', ['broths', 'bouillon-cubes', 'spices', 'salts', 'sugars', 'flours', 'baking-ingredients', 'cooking-helpers', 'baking-powders', 'yeasts']],
	['conserven', ['canned-foods', 'pickles', 'soups', 'olives']],
	['sauzen', ['sauces', 'condiments', 'vegetable-oils', 'vegetable-fats', 'margarines', 'cooking-butter', 'vinegars', 'salad-dressings']],
	['beleg', ['spreads', 'jams', 'honeys', 'sweet-spreads', 'peanut-butters', 'nut-butters']],
	['vlees', ['meats', 'meats-and-their-products', 'prepared-meats', 'poultries', 'poultry', 'seafood', 'fishes', 'fishes-and-their-products', 'meat-alternatives', 'meat-analogues']],
	['brood', ['breads', 'flatbreads', 'crispbreads', 'viennoiseries']],
	['snoep', ['snacks', 'sweet-snacks', 'salty-snacks', 'confectioneries', 'chocolates', 'biscuits', 'biscuits-and-cakes', 'crisps']],
	['drinken', ['beverages', 'waters', 'juices-and-nectars', 'sodas', 'coffees', 'teas', 'alcoholic-beverages', 'beers', 'wines']],
	['droog', ['pastas', 'rices', 'legumes', 'cereal-grains', 'breakfast-cereals', 'mueslis', 'cereals-and-their-products', 'seeds', 'nuts', 'dried-fruits']],
	['groente', ['fruits', 'vegetables', 'fresh-foods', 'fresh-vegetables', 'fresh-fruits', 'potatoes', 'mushrooms', 'salads', 'fruits-and-vegetables-based-foods']]
];

/** Hier zegt de naam meer dan de labels: knakworst staat onder vlees maar komt uit blik, hagelslag staat onder snoep. */
const SURE: [Category, RegExp][] = [
	['conserven', /\bknaks?\b|knakworst|\bpassata\b|\b(tonijn|makreel|sardines?|ansjovis|haring) in\b/],
	['beleg', /hagelslag|vruchtenhagel|chocolade ?vlokken|chocopasta|chocoladepasta|hazelnootpasta/]
];
const BY_NAME: [Category, RegExp][] = [
	...SURE,
	['huishouden', /\b(wc[- ]?papier|toiletpapier|wc[- ]?(blok|eend|reiniger)\w*|keukenrol\w*|keukenpapier|bakpapier|(aluminium|vershoud)folie|afwas\w*|vaatwas\w*|wasmiddel|wascapsules?|wasverzachter|allesreiniger|schoonmaak\w*|groene zeep|bleek(middel)?|vuilniszak\w*|afvalzak\w*|batterij\w*|spons(jes)?|vaatdoek\w*|houtskool|briketten|aanmaakblok\w*|kattenbak\w*|(katten|honden)(voer|brokken|snacks))\b/],
	['verzorging', /(shampoo|conditioner|tandpasta|tandenborstel|mondwater|zeep\b|\bdeo\b|deodorant|douche(gel|schuim|creme|olie)|bodylotion|(hand|dag|nacht|gezichts|bodie?y?)creme\b|zonnebrand|scheer(schuim|gel|mes)|\bluiers?\b|billendoekjes|maandverband|tampons?\b|inlegkruisjes|wattenstaafjes|wattenschijfjes|pleisters?\b|lippenbalsem)/],
	['snoep', /(chips\b|zoutjes|zoute stokjes|\bdrop(jes)?\b|popcorn|kauwgom)/],
	['groente', /\bverse? (basilicum|peterselie|munt|koriander|bieslook|dille|rozemarijn|tijm|tuinkruiden|kruiden)\b/],
	['diepvries', /(\bdiepvries|\bbevroren\b|roomijs|schepijs|\bijsjes?\b|vissticks?)/],
	['kruiden', /(kruiden\b|specerij|zout\b|\bpeper(korrels)?\b|(paprika|knoflook|uien|kerrie|chili|gember|cacao|bak)poeder|\bkerrie\b|komijn|kaneel|oregano|\btijm\b|rozemarijn|\bbasilicum|peterselie|laurier|kurkuma|nootmuskaat|bouillon|\bgist\b|vanille(suiker|extract)|(?<!zonne)bloem\b|(?<!amandel )meel\b|suiker\b|maizena|baksoda|\bbakmix|pannenkoekmix|custard|gelatine)/],
	['sauzen', /(olie\b|\boil\b|azijn\b|mayo(naise)?\b|ketchup|saus(je)?\b|dressing\b|vinaigrette|mosterd\b|pesto\b|sambal|ketjap|sriracha|\btahin|\bmargarine|\bvloeibaar bak|\bbakken\b|bak en braad|frituurvet)/],
	['beleg', /(pindakaas|notenpasta|\bjam\b|\bhoning\b|spread\b|\bstroop\b|appelstroop|hummus|humus)/],
	['conserven', /(tomatenpuree|gepelde tomat|tomatenblokjes|kokosmelk|\bblik(je|jes)?\b|soep\b|augurk|olijven|zilveruit?jes|kappertjes|appelmoes|(witte|bruine|kidney|zwarte) ?bonen|doperwt|\bmais(korrels)?\b|zuurkool)/],
	['zuivel', /(melk\b|yoghurt|\bkwark|\bskyr|kaas\b|mozzarella|\bfeta\b|parmezaan|parmigiano|cheddar|\bbrie\b|camembert|mascarpone|ricotta|huttenkase|\bboter\b|roomboter|kruidenboter|kruidencreme|creme fraiche|(kook|slag|zure ?)room\b|\broom\b|\bslagroom|\bvla\b|\beieren\b|\bei\b|\beitjes\b)/],
	['brood', /(brood(jes)?\b|\btortilla(?!chips)|\bwraps?\b|\bpita|\bnaan\b|\bciabatta|croissant|\bbagels?\b|crackers?\b|beschuit|knackebrod|rijstwafel|pannenkoek)/],
	['vlees', /(gehakt\b|\bkip|\bkalkoen|\bspek|\bham\b|bacon|salami|chorizo|biefstuk|\brund|\bvarken|shoarma|schnitzel|filet ameri?cain|worst(jes)?\b|\bzalm|\btonijn|\bvis|garnalen|makreel|haring|kibbeling|\bburgers?\b|\btofu\b|\btempeh?\b|falafel|vleesvervanger)/],
	['droog', /(pasta\b|spaghetti|macaroni|penne|fusilli|tagliatelle|lasagne|ravioli|tortellini|gnocchi|\brijst|rijst\b|\bcouscous|\bbulgur|\bquinoa|\bmie\b|havermout|muesli|cruesli|granola|cornflakes|\blinzen|(?<!koffie |espresso )\bbonen\b|kikkererwten|noedels)/],
	['snoep', /(chocola|koek(en|jes)?\b|\bsnoep|\bnootjes|\bnoten\b|speculaas|pepernoten|stroopwafel|\bwafels?\b|repen\b)/],
	['drinken', /(sap\b|\bcola\b|\bbier(tje|tjes)?\b|\bwijn\b|prosecco|(bron|mineraal)water|\bwater\b|koffie|espresso|\bthee\b|thee\b|limonade|siroop|frisdrank|smoothie|\bice tea\b)/],
	['groente', /(appel(s|en|tjes)?\b|\bbana|\btomaten?\b|tomaatjes|tomato(es)?\b|\bkomkommer|\bpaprika|\bui(en|tjes)?\b|\bsjalot|\bprei\b|\bsla\b|(ijsberg|veld|kool)sla\b|\bsalade|\bwortel|\bbroccoli|bloemkool|spruitjes|(boeren|rode|witte|spits|savooie) ?kool\b|\bspinazie|\bandijvie|\brucola|\bcourgette|\baubergine|\bpompoen|\bknoflook|\bgember|\bcitroen|\blimoen|\bmandarijn|\bavocado|\bmango|\bdruiven|\bperen\b|\bpeer\b|aardbei|frambozen|bessen|\bkiwi|\bmeloen|\bananas|champignon|paddenstoel|sperziebonen|snijbonen|\bboontjes|\bbiet(en|jes)?\b|\bradijs|\bvenkel|asperges?|\bpaksoi|\btauge)/]
];

const plain = (s: string) => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');

export function categoryFromName(name: string): Category | null {
	const full = plain(name);
	const hit = (n: string, list: typeof BY_NAME) => list.find(([, re]) => re.test(n))?.[0] ?? null;
	// "Cola zonder suiker", "yoghurt met honing", "witte bonen in tomatensaus": waar het om gaat staat ervoor.
	const main = full.replace(/\s\b(zonder|minder|geen|met|in|voor)\b.*$/, '').trim();
	return hit(full, SURE) ?? hit(main, BY_NAME) ?? hit(full, BY_NAME);
}

export function guessCategory(tags: string[], name: string): Category {
	const set = new Set(tags.map((t) => plain(t).replace(/^[a-z]{2}:/, '').replace(/ /g, '-')));
	return SURE.find(([, re]) => re.test(plain(name)))?.[0] ?? BY_TAG.find(([, keys]) => keys.some((k) => set.has(k)))?.[0] ?? categoryFromName(name) ?? 'overig';
}

/**
 * Past een bestaand product beter bij een andere soort? Alleen als het bij Overig staat, of bij de soort waar de
 * betere van is afgesplitst; een eigen keuze die ergens anders op slaat laten we met rust.
 */
export function betterKind(p: { name: string; category: Category }): Category | null {
	const g = categoryFromName(p.name);
	if (!g || g === p.category) return null;
	return p.category === 'overig' || SPLIT_FROM[g] === p.category ? g : null;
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
	const substitute = has('en:meat-alternatives') || has('en:meat-analogues') || /\b(tofu|tempeh|vega\w*|veggie|vegetar\w*|plantaardig\w*)\b/.test(n);
	if (!substitute) {
		if (tags.some((t) => /^en:(fishes|seafood|fishes-and-their-products)$/.test(t)) || /(\bvis\b|\bvis(filet|stick)|zalm|tonijn|garnalen|haring|makreel|ansjovis)/.test(n)) return 'vis';
		if (has('en:non-vegetarian') || cat === 'vlees' || tags.some((t) => /^en:(meats|meats-and-their-products|prepared-meats|poultries)$/.test(t)) || /(gehakt\b|\bkip(filet|pen)?\b|knakworst|rookworst)/.test(n)) return 'vlees';
	}
	// Een naam met "vegetarisch" belooft geen plantaardig product: er kan ei of melk in zitten.
	const onlyVega = /\b(vega|veggie|vegetar\w*)\b/.test(n) && !/\b(vegan\w*|plantaardig\w*)\b/.test(n);
	if (onlyVega || has('en:non-vegan') || cat === 'zuivel' || cat === 'vlees' || /\b(mayo(naise)?|honing|ei|eieren)\b/.test(n)) return 'vega';
	return 'vegan';
}
