import type { Base, Protein } from './variety';
import type { DishGroup } from './dishGroups';
import type { Allergen } from './allergens';
export type Unit = 'st' | 'g' | 'ml';
export type Diet = 'vegan' | 'vega' | 'vis' | 'vlees';
export type Category =
	| 'groente' | 'brood' | 'beleg' | 'vlees' | 'zuivel' | 'droog' | 'kruiden' | 'conserven' | 'sauzen'
	| 'diepvries' | 'drinken' | 'snoep' | 'huishouden' | 'verzorging' | 'overig';

export type Store = { id: string; household_id: string; name: string; kind: 'winkel' | 'bezorg'; color: string | null; color2?: string | null; sort: number; delivery_days?: number[]; order_cutoff_hours?: number; min_order?: number | null; /** Afdeling → plek van 0 (vooraan) tot 1; vast = 1 als iemand de volgorde zelf heeft gezet. */ route?: Record<string, number>; bio_discount?: number; chosen_delivery?: string | null; /** Wie de volgende boodschappen bij deze winkel haalt. */ shoppers?: string[]; /** Afdelingen die een bezorgwinkel levert; leeg = alles. */ delivers?: Category[] | null; delivery_plan?: DeliveryPlan | null };
/** Geplande bezorging: welke producten van andere winkels mee mogen, en welke je liever zelf haalt. */
export type DeliveryPlan = { date: string; picks: string[]; skips: string[]; /** Tijdvak, vrij in te vullen. */ slot?: string; /** De bestelling is bij de winkel zelf afgerond. */ placed?: boolean };

export type Product = {
	id: string;
	household_id: string;
	name: string;
	brand: string | null;
	barcode: string | null;
	category: Category;
	unit: Unit;
	pack: number;
	/** Stuks in een verpakking die in g of ml staat, bijv. 8 wraps in 375 g. */
	pieces?: number | null;
	/** Gram per eetlepel, bij een product in g; leeg = 15. */
	spoon_g?: number | null;
	min_qty: number;
	shelf_days: number | null;
	diet: Diet;
	store_id: string | null;
	image_url: string | null;
	off_code: string | null;
	nutriscore: 'a' | 'b' | 'c' | 'd' | 'e' | 'onbekend' | null;
	bio_pref?: 'auto' | 'ja' | 'nee';
	/** Producten met dezelfde group_id mogen elkaar vervangen. */
	group_id?: string | null;
	/** Zelf gekozen naam van die groep; leeg = automatisch. */
	group_name?: string | null;
	/** Plaats binnen de groep: 0 is de voorkeur; leeg = nog niet gesorteerd, komt achteraan. */
	group_order?: number | null;
	/** Biologische variant van dit (gewone) product. */
	bio_of?: string | null;
	/** Dit product is zelf biologisch, ook zonder gewone variant ernaast. */
	organic?: boolean;
	/** Volkoren; null = afleiden uit de naam. */
	whole_grain?: boolean | null;
	/** Wanneer iemand de voorraad voor het laatst heeft nagekeken. */
	checked_at?: string | null;
	/** Moet op: voorstellen zetten gerechten hiermee bovenaan. */
	use_up?: boolean;
	/** Allergenen; null = niet bekend. */
	allergens?: Allergen[] | null;
	/** "Kan sporen bevatten van"; null = niet bekend. */
	traces?: Allergen[] | null;
	/** Per 100 g of ml; null = niet opgezocht, {} = opgezocht en niets gevonden. */
	nutrition?: Nutrition | null;
	/** Hoe vaak dit op was, per winkel. */
	out_counts?: Record<string, number>;
	updated_at: string;
};

export type Batch = { id: string; household_id: string; product_id: string; qty: number; expires_on: string | null; added_at: string };

export const CATEGORIES: { id: Category; name: string; shelf: number | null }[] = [
	{ id: 'groente', name: 'Groente & fruit', shelf: 5 },
	{ id: 'brood', name: 'Brood', shelf: 4 },
	{ id: 'beleg', name: 'Broodbeleg', shelf: null },
	{ id: 'vlees', name: 'Vlees, vis & vega', shelf: 3 },
	{ id: 'zuivel', name: 'Zuivel & eieren', shelf: 7 },
	{ id: 'droog', name: 'Pasta, rijst & droge waren', shelf: null },
	{ id: 'kruiden', name: 'Kruiden & bakken', shelf: null },
	{ id: 'conserven', name: 'Conserven & soep', shelf: null },
	{ id: 'sauzen', name: 'Olie & sauzen', shelf: null },
	{ id: 'diepvries', name: 'Diepvries', shelf: null },
	{ id: 'drinken', name: 'Drinken', shelf: null },
	{ id: 'snoep', name: 'Snoep & snacks', shelf: null },
	{ id: 'huishouden', name: 'Huishouden', shelf: null },
	{ id: 'verzorging', name: 'Verzorging', shelf: null },
	{ id: 'overig', name: 'Overig', shelf: null }
];

export const DIETS: { id: Diet; name: string }[] = [
	{ id: 'vegan', name: 'Plantaardig' },
	{ id: 'vega', name: 'Vegetarisch' },
	{ id: 'vis', name: 'Vis' },
	{ id: 'vlees', name: 'Vlees' }
];

export const UNITS: { id: Unit; name: string; short: string }[] = [
	{ id: 'st', name: 'Stuks', short: 'st' },
	{ id: 'g', name: 'Gram', short: 'g' },
	{ id: 'ml', name: 'Milliliter', short: 'ml' }
];

/** Geen eten: dus zonder allergenen, voedingswaarden of dieet, en niet voor Open Food Facts. */
export const isFood = (c: Category | undefined) => c !== 'huishouden' && c !== 'verzorging';
/** Waar een later toegevoegde soort van is afgesplitst: zo houdt een geleerde looproute zijn plek. */
export const SPLIT_FROM: Partial<Record<Category, Category>> = { beleg: 'conserven', sauzen: 'conserven', kruiden: 'droog', verzorging: 'huishouden' };

export const catName = (c: Category) => CATEGORIES.find((x) => x.id === c)?.name ?? 'Overig';

export type Recipe = {
	id: string;
	household_id: string;
	name: string;
	servings: number;
	prep_minutes: number | null;
	diet: Diet | null;
	steps: string | null;
	source_url: string | null;
	image_url: string | null;
	favorite: boolean;
	rating: number | null;
	meal_type: MealType;
	updated_at: string;
	/** Voor afwisseling; leeg = automatisch bepaald. */
	base?: Base | null;
	protein?: Protein | null;
	/** Soep, ovengerecht enzovoort; null = automatisch uit de naam, leeg = bewust geen. */
	groups?: DishGroup[] | null;
	/** Wat het recept oplevert, zoals 1 taart. */
	yield_label?: string | null;
	/** Verwijderd via de eigen AI: niet in lijsten, wel nog bij de eetgeschiedenis. */
	archived_at?: string | null;
};

export type MealType = 'diner' | Course | 'lunch' | 'ontbijt' | 'bakken' | 'overig';
/** Gangen horen bij het avondeten van die dag en verhuizen mee. */
export type Course = 'voorgerecht' | 'bijgerecht' | 'toetje';
export const COURSES: Course[] = ['voorgerecht', 'bijgerecht', 'toetje'];
export const isCourse = (m: string | null | undefined): m is Course => COURSES.includes(m as Course);
export const MEAL_TYPES: { id: MealType; name: string }[] = [
	{ id: 'diner', name: 'Avondeten' },
	{ id: 'voorgerecht', name: 'Voorgerecht' },
	{ id: 'bijgerecht', name: 'Bijgerecht' },
	{ id: 'toetje', name: 'Toetje' },
	{ id: 'lunch', name: 'Lunch' },
	{ id: 'ontbijt', name: 'Ontbijt' },
	{ id: 'bakken', name: 'Bakken' },
	{ id: 'overig', name: 'Overig' }
];

export type Ingredient = {
	id: string;
	household_id: string;
	recipe_id: string;
	product_id: string | null;
	name: string;
	qty: number | null;
	unit: string | null;
	sort: number;
	/** Keuzegroep: ingrediënten met dezelfde waarde zijn alternatieven (kip of tofu). Leeg = altijd nodig. */
	choice?: string | null;
};

/** Gekozen variant: keuzegroep → naam van het ingrediënt. */
export type Choices = Record<string, string>;

export type Meal = MealType;
/** Wat er bij het koken van de voorraad af ging, om het terug te kunnen zetten. */
export type Used = { product_id: string; qty: number; expires_on: string | null; /** Van een gewogen stuk waarvan nog iets over is: gaat bij terugdraaien terug in dat stuk. */ part?: true };
/** Wat de databasefuncties na een wijziging teruggeven: alle partijen van deze producten, zoals ze nu zijn. */
export type StockNow = { products: string[]; batches: Batch[] };
export type MealKind = 'recept' | 'restjes' | 'uit' | 'geen';
export type MealPlan = {
	id: string;
	household_id: string;
	date: string;
	meal: Meal;
	kind: MealKind;
	recipe_id: string | null;
	note: string | null;
	cooks: string[];
	eaters: string[] | null;
	guests: number;
	cooked_at: string | null;
	leftover_id?: string | null;
	choices?: Choices | null;
	/** Bewust meer koken, voor restjes. */
	extra_portions?: number;
	/** Vast aantal porties (bakken); leeg = eters plus gasten. */
	servings?: number | null;
	/** Stond gepland, maar is niet gekookt of gegeten. */
	skipped?: boolean;
	/** Biologisch voor dit gerecht; leeg = zoals het huishouden heeft ingesteld. */
	bio?: boolean | null;
	used?: Used[] | null;
	/** Bezig met koken sinds. */
	cooking_at?: string | null;
};

export type HouseholdMember = { id: string; name: string; role: 'beheerder' | 'lid' | 'lijst'; /** Leeg bij een lid zonder account. */ user_id?: string | null; /** Mag de app dit lid zelf aanwijzen? */ auto_pick?: boolean };

const DIET_RANK: Diet[] = ['vegan', 'vega', 'vis', 'vlees'];
export const strictestDiet = (ds: Diet[]): Diet => ds.reduce<Diet>((a, d) => (DIET_RANK.indexOf(d) > DIET_RANK.indexOf(a) ? d : a), 'vegan');
export const dietName = (d: Diet | null) => (d ? (DIETS.find((x) => x.id === d)?.name ?? d) : '');

/** Vezels en zout per 100 g of ml. */
export type Nutrition = { fiber?: number; salt?: number; by?: 'off' | 'zelf' };
/** Sterren van één persoon. */
export type Rating = { id: string; household_id: string; recipe_id: string; member_id: string; rating: number };

/** koken = gerechten en weekmenu; boodschappen = ook een lijst uit het weekmenu; alles = met voorraad. */
export type UseMode = 'koken' | 'boodschappen' | 'alles';
export type HouseholdSettings = {
	household_id: string;
	/** Hoe het huishouden Pansist gebruikt. */
	use_mode?: UseMode;
	/** Staat altijd in de kast, dus niet vanzelf op de lijst; null = de standaardlijst. */
	staples?: string[] | null;
	/** Prijzen, kosten en aanbiedingen in beeld. */
	show_prices?: boolean;
	veg_target: number;
	no_repeat_days: number;
	dinner_time: string;
	/** Hoe lang het eten duurt, voor de agenda. */
	dinner_minutes: number;
	quick_weekdays: boolean;
	allergies: string[];
	avoid: string[];
	bio_mode: 'niet' | 'vers' | 'altijd';
	/** Weekoverzicht vanaf vandaag, of van maandag t/m zondag. */
	week_start: 'vandaag' | 'maandag';
	/** Zo lang blijven restjes goed in de koelkast. */
	fridge_days: number;
	prefer_wholegrain: boolean;
	/** Zoveel dagen vooruit rekent de boodschappenlijst. */
	horizon_days: number;
	/** Na het afvinken naar de prijs vragen. */
	price_on_check: boolean;
	/** Week vullen kiest ook eerlijk een kok. */
	/** Tijdelijke winkelkeuze voor de lijst; leeg = zoals altijd. */
	list_plan?: import('./listPlan').ListPlan | null;
	auto_cook: boolean;
	/** Sporen tellen mee als allergie. */
	traces_count: boolean;
	/** Producten die Open Food Facts niet kent delen met andere huishoudens. */
	share_products: boolean;
};

export type Price = {
	id: string;
	household_id: string;
	product_id: string;
	store_id: string | null;
	price: number;
	is_offer: boolean;
	offer_until: string | null;
	/** Eerste dag; leeg = vanaf het invoeren. */
	offer_from?: string | null;
	/** Zoals in de folder, bijvoorbeeld 1+1 gratis. */
	offer_text?: string | null;
	/** Zoveel verpakkingen moet je kopen voor deze prijs. */
	offer_min_qty?: number;
	/** Alleen met klantenkaart of app van de winkel. */
	offer_card?: boolean;
	organic?: boolean;
	recorded_at: string;
	/** Gezien door andere huishoudens die prijzen delen; niet zelf ingevuld. */
	seen?: { on: string; households: number };
};

export type Leftover = {
	id: string;
	household_id: string;
	recipe_id: string | null;
	name: string;
	portions: number;
	location: 'koelkast' | 'vriezer';
	until: string;
	created_at: string;
};
