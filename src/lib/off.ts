import { isPublicCode } from './barcode';
import { narrowQueries, noLang, tagsOf, type Naming } from './offQuery';
import { isFood, type Category, type Diet, type Unit, type Nutrition } from './types';
import { guessCategory, guessDiet, organicFromLabels, organicFromName } from './categorize';
import { isGrade, type Grade } from './nutri';
import { wholeFromTags } from './variety';
import { allergensFromOff, splitOffTags, type Allergen } from './allergens';

/** Een product zoals Open Food Facts het kent, omgezet naar onze velden. */
export type OffProduct = {
	code: string;
	name: string;
	brand: string | null;
	unit: Unit;
	pack: number;
	/** De inhoud staat er echt bij; anders is pack een gok. */
	packKnown: boolean;
	/** Aantal stuks erin, als de verpakkingstekst dat noemt ("8 x 46 g"). */
	pieces: number | null;
	image: string | null;
	category: Category;
	diet: Diet;
	/** Winkels en merken volgens Open Food Facts (vrij ingevuld, dus vaak onvolledig). */
	stores: string[];
	brands: string[];
	nutriscore: Grade | 'onbekend';
	organic: boolean;
	/** Volkoren volgens Open Food Facts. */
	whole: boolean;
	allergens: Allergen[] | null;
	traces: Allergen[] | null;
	nutrition: Nutrition;
	/** Wat Open Food Facts zeker weet (keurmerk of ingrediënten), voor de filters. */
	marks: Mark[];
};

export type Mark = 'bio' | 'vega' | 'vegan' | 'glutenvrij' | 'lactosevrij' | 'nutri';
export const MARKS: { id: Mark; name: string }[] = [
	{ id: 'bio', name: 'Biologisch' },
	{ id: 'vega', name: 'Vegetarisch' },
	{ id: 'vegan', name: 'Plantaardig' },
	{ id: 'glutenvrij', name: 'Glutenvrij' },
	{ id: 'lactosevrij', name: 'Lactosevrij' },
	{ id: 'nutri', name: 'Nutri-Score A of B' }
];
function marksOf(r: Raw, category: Category, name: string, organic: boolean): Mark[] {
	const labels = tagsOf(r, 'labels').map((t) => t.toLowerCase());
	const analysis = tagsOf(r, 'ingredients_analysis');
	const n = name.toLowerCase();
	const no = (t: string) => analysis.includes(`en:non-${t}`);
	const out: Mark[] = [];
	const vegan = !no('vegan') && (labels.includes('en:vegan') || analysis.includes('en:vegan') || /\bvegan\b|plantaardig/.test(n) || category === 'groente');
	if (organic) out.push('bio');
	if (vegan || (!no('vegetarian') && (labels.includes('en:vegetarian') || analysis.includes('en:vegetarian') || /vegetarisch/.test(n)))) out.push('vega');
	if (vegan) out.push('vegan');
	if (labels.some((t) => /^en:(no-gluten|gluten-free)$/.test(t)) || /glutenvrij/.test(n)) out.push('glutenvrij');
	if (labels.some((t) => /^en:(no-lactose|lactose-free)$/.test(t)) || /lactosevrij/.test(n)) out.push('lactosevrij');
	if (r.nutriscore_grade === 'a' || r.nutriscore_grade === 'b') out.push('nutri');
	return out;
}

const FIELDS = 'code,stores,product_name,product_name_nl,brands,quantity,product_quantity,product_quantity_unit,image_small_url,image_front_small_url,categories_tags,labels_tags,ingredients_analysis_tags,allergens_tags,traces_tags,nutriments,nutriscore_grade';
/** De zoekdienst kent deze velden sinds versie 2 zonder _tags; wat hij niet kent, laat hij weg. */
const SEARCH_FIELDS = `${FIELDS},categories,labels,allergens,traces,ingredients_analysis`;

type Raw = Record<string, unknown>;

function parseQuantity(r: Raw): { unit: Unit; pack: number; packKnown: boolean } {
	const q = Number(r.product_quantity);
	const u = String(r.product_quantity_unit ?? '').toLowerCase();
	if (q > 0 && (u === 'g' || u === 'ml')) return { unit: u, pack: Math.round(q), packKnown: true };
	const text = String(r.quantity ?? '').toLowerCase().replace(',', '.');
	const m = text.match(/([\d.]+)\s*(kg|g|l|cl|ml|st|stuks?)\b/);
	if (m) {
		// "8 x 46 g": de inhoud is alles samen.
		const multi = text.match(/(\d{1,3})\s*[x×*]\s*[\d.]+\s*(?:kg|g|l|cl|ml)\b/);
		const n = parseFloat(m[1]) * (multi ? Number(multi[1]) : 1);
		if (m[2] === 'kg') return { unit: 'g', pack: Math.round(n * 1000), packKnown: n > 0 };
		if (m[2] === 'g') return { unit: 'g', pack: Math.max(1, Math.round(n)), packKnown: n > 0 };
		if (m[2] === 'l') return { unit: 'ml', pack: Math.round(n * 1000), packKnown: n > 0 };
		if (m[2] === 'cl') return { unit: 'ml', pack: Math.round(n * 10), packKnown: n > 0 };
		if (m[2] === 'ml') return { unit: 'ml', pack: Math.max(1, Math.round(n)), packKnown: n > 0 };
		return { unit: 'st', pack: Math.max(1, Math.round(n)), packKnown: n > 0 };
	}
	return { unit: 'st', pack: 1, packKnown: false };
}

/** "8 x 46 g", "6 wraps" of "375 g (8 stuks)" → aantal stuks. Alleen als het er echt staat. */
export function parsePieces(quantity: string): number | null {
	const m = quantity.toLowerCase().match(/(?<![\d.,])(\d{1,3})\s*(?:x|×|\*|stuks?\b|st\b|wraps?\b|tortillas?\b|pcs\b|pieces?\b|plakken\b|sneetjes\b)/);
	const n = m ? Number(m[1]) : 0;
	return n >= 2 && n <= 500 ? n : null;
}

/** Vezels en zout per 100 g of ml; alleen geloofwaardige getallen. */
function nutritionOf(r: Raw): Nutrition {
	const n = (r.nutriments ?? {}) as Record<string, unknown>;
	const get = (k: string) => { const v = n[k]; const x = typeof v === 'number' || (typeof v === 'string' && v.trim()) ? Number(v) : NaN; return x >= 0 && x <= 100 ? Math.round(x * 100) / 100 : undefined; };
	const fiber = get('fiber_100g');
	const salt = get('salt_100g');
	return fiber === undefined && salt === undefined ? {} : { ...(fiber !== undefined ? { fiber } : {}), ...(salt !== undefined ? { salt } : {}), by: 'off' };
}

function normalize(r: Raw): OffProduct | null {
	const name = String(r.product_name_nl || r.product_name || '').replace(/\s+/g, ' ').trim();
	if (!name || !r.code) return null;
	const brandsRaw = r.brands;
	const brands = (Array.isArray(brandsRaw) ? brandsRaw : String(brandsRaw ?? '').split(','))
		.map((b) => noLang(String(b)))
		.filter(Boolean);
	// "albert-heijn" (zo slaat Open Food Facts sommige merken op) → "Albert Heijn"
	const pretty = (b: string) => (/^[a-z0-9-]+$/.test(b) ? b.split('-').map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join(' ') : b);
	const brand = brands[0] ? pretty(brands[0]) : null;
	const storesRaw = r.stores;
	const stores = (Array.isArray(storesRaw) ? storesRaw : String(storesRaw ?? '').split(',')).map((x) => noLang(String(x).trim())).filter(Boolean);
	const labels = tagsOf(r, 'labels');
	const tags = [...tagsOf(r, 'categories'), ...labels, ...tagsOf(r, 'ingredients_analysis')];
	const category = guessCategory(tags, name);
	const image = String(r.image_front_small_url || r.image_small_url || '') || null;
	const organic = organicFromLabels(labels) || organicFromName(name);
	return { code: String(r.code), name: name.slice(0, 80), brand: brand?.slice(0, 60) ?? null, ...packOf(r), image: image?.startsWith('https://') ? image : null, category, diet: guessDiet(tags, category, name), stores, brands, nutriscore: isGrade(r.nutriscore_grade) ? r.nutriscore_grade : 'onbekend', organic, whole: wholeFromTags(tags), allergens: allergensFromOff(tagsOf(r, 'allergens')), traces: allergensFromOff(tagsOf(r, 'traces')), nutrition: nutritionOf(r), marks: marksOf(r, category, name, organic) };
}

function packOf(r: Raw) {
	const q = parseQuantity(r);
	return { ...q, pieces: q.unit === 'st' ? null : parsePieces(String(r.quantity ?? '')) };
}

/** Welke veldnamen de zoekdienst begrijpt; bekend zodra een gerichte zoekopdracht iets opleverde. */
let naming: Naming | null = null;

/** Gerichte zoekopdrachten. Lukt het niet met de nieuwe veldnamen, dan met de oude; lukt niets, dan is het leeg. */
async function searchNarrow(q: string, marks: Mark[], store: string | null, signal?: AbortSignal): Promise<OffProduct[]> {
	for (const n of naming ? [naming] : (['nieuw', 'oud'] as const)) {
		const all = await Promise.allSettled(narrowQueries(q, marks, store, n).map((x) => searchOff(x, signal, 60)));
		const hits = all.flatMap((x) => (x.status === 'fulfilled' ? x.value : []));
		if (!hits.length) continue;
		// Zonder kenmerken zijn beide namen gelijk en zegt een resultaat er niets over.
		if (marks.some((m) => m !== 'nutri')) naming = n;
		return hits;
	}
	return [];
}

/**
 * Zoeken met filters: gericht (alleen producten met het keurmerk of van de winkel) en één keer ruim, want niet elk
 * product heeft dat ingevuld. Lukt het gerichte deel niet, dan blijft het ruime over.
 */
export async function searchOffWith(q: string, marks: Mark[], signal?: AbortSignal, store: string | null = null): Promise<OffProduct[]> {
	if (!marks.length && !store) return searchOff(q, signal, 50);
	const [narrow, wide] = await Promise.allSettled([searchNarrow(q, marks, store && searchName(store), signal), searchOff(q, signal, 100)]);
	if (signal?.aborted) throw new DOMException('Afgebroken', 'AbortError');
	if (wide.status === 'rejected' && (narrow.status === 'rejected' || !narrow.value.length)) throw wide.reason;
	const seen = new Set<string>();
	return [...(narrow.status === 'fulfilled' ? narrow.value : []), ...(wide.status === 'fulfilled' ? wide.value : [])]
		.filter((o) => marks.every((m) => o.marks.includes(m)) && !seen.has(o.code) && !!seen.add(o.code));
}

export async function searchOff(q: string, signal?: AbortSignal, pageSize = 20): Promise<OffProduct[]> {
	const url = `https://search.openfoodfacts.org/search?q=${encodeURIComponent(q)}&langs=nl&page_size=${pageSize}&fields=${SEARCH_FIELDS}`;
	const res = await fetch(url, { signal });
	if (!res.ok) throw new Error('Open Food Facts is even niet bereikbaar.');
	const data = (await res.json()) as { hits?: Raw[] };
	return (data.hits ?? []).map(normalize).filter((x): x is OffProduct => x !== null);
}

export async function lookupBarcode(code: string, signal?: AbortSignal): Promise<OffProduct | null> {
	const res = await fetch(`https://world.openfoodfacts.org/api/v2/product/${encodeURIComponent(code)}.json?fields=${FIELDS}`, { signal });
	if (res.status === 404) return null;
	if (!res.ok) throw new Error('Open Food Facts is even niet bereikbaar.');
	const data = (await res.json()) as { status?: number; product?: Raw };
	if (data.status !== 1 || !data.product) return null;
	return normalize({ ...data.product, code });
}

const OFF_CATEGORY: Partial<Record<Category, string>> = {
	groente: 'en:fruits-and-vegetables-based-foods',
	brood: 'en:breads',
	vlees: 'en:meats',
	zuivel: 'en:dairies',
	droog: 'en:cereals-and-potatoes',
	conserven: 'en:canned-foods',
	sauzen: 'en:sauces',
	diepvries: 'en:frozen-foods',
	drinken: 'en:beverages',
	snoep: 'en:snacks'
};

/** Huishoudartikelen horen niet in Open Food Facts (dat is alleen voor voedsel), en codes van een winkel zelf ook niet. */
export const canContribute = (p: { barcode?: string | null; category?: Category }) => isPublicCode(p.barcode) && isFood(p.category);

/** Een onbekend product delen met Open Food Facts, via de functie van Pansist. */
export async function contributeToOff(
	supabase: import('@supabase/supabase-js').SupabaseClient,
	p: { barcode: string; name: string; brand: string | null; unit: Unit; pack: number; category: Category; store?: string | null }
): Promise<'added' | 'exists' | 'not_configured' | 'failed'> {
	const quantity = p.unit === 'st' ? (p.pack > 1 ? `${p.pack} stuks` : '') : `${p.pack} ${p.unit}`;
	const { data, error } = await supabase.functions.invoke('off-bijdragen', {
		body: { code: p.barcode, name: p.name, brand: p.brand, quantity, category: OFF_CATEGORY[p.category] ?? '', store: p.store ?? '' }
	});
	if (error) {
		try {
			const code = (await (error as { context?: Response }).context?.json())?.error;
			if (code === 'not_configured') return 'not_configured';
		} catch {
			/* geen JSON */
		}
		return 'failed';
	}
	return data?.result === 'exists' ? 'exists' : 'added';
}

// ---------- winkels herkennen ----------

const slug = (s: string) => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

/** Extra namen waaronder een winkel in Open Food Facts voorkomt (winkel of huismerk). */
const ALIASES: Record<string, string[]> = {
	'albert-heijn': ['ah', 'albert-heijn', 'ah-terra', 'ah-excellent', 'ah-biologisch', 'ah-basic'],
	jumbo: ['jumbo'],
	lidl: ['lidl'],
	aldi: ['aldi'],
	plus: ['plus'],
	dirk: ['dirk', 'dirk-van-den-broek', '1-de-beste'],
	picnic: ['picnic'],
	'pieter-pot': ['pieter-pot'],
	coop: ['coop'],
	vomar: ['vomar'],
	hoogvliet: ['hoogvliet'],
	spar: ['spar'],
	ekoplaza: ['ekoplaza']
};

function aliasesFor(storeName: string): string[] {
	const s = slug(storeName);
	return ALIASES[s === 'ah' ? 'albert-heijn' : s] ?? [s];
}

/** De naam waaronder de winkel het vaakst voorkomt: "AH" zoeken we als "albert heijn". */
function searchName(storeName: string): string {
	const s = slug(storeName);
	return (s === 'ah' ? 'albert-heijn' : s).replace(/-/g, ' ');
}

/** Verkoopt deze winkel het product volgens Open Food Facts (winkelveld, of het huismerk)? */
export function offSoldAt(o: Pick<OffProduct, 'stores' | 'brands'>, storeName: string): boolean {
	const names = aliasesFor(storeName);
	const values = [...o.stores, ...o.brands].map(slug);
	return values.some((v) => names.some((n) => v === n || v.startsWith(n + '-')));
}

/** De eerste eigen winkel die bij het product past. */
export function matchStore<T extends { id: string; name: string }>(o: Pick<OffProduct, 'stores' | 'brands'>, stores: T[]): T | null {
	return stores.find((s) => offSoldAt(o, s.name)) ?? null;
}

/** Foto verkleinen (max. 1600 px, JPEG) en uploaden naar een zelf toegevoegd product. */
export async function uploadOffPhoto(
	supabase: import('@supabase/supabase-js').SupabaseClient,
	code: string,
	field: 'front' | 'ingredients' | 'nutrition',
	file: File
): Promise<void> {
	const bitmap = await createImageBitmap(file);
	const scale = Math.min(1, 1600 / Math.max(bitmap.width, bitmap.height));
	const canvas = document.createElement('canvas');
	canvas.width = Math.round(bitmap.width * scale);
	canvas.height = Math.round(bitmap.height * scale);
	canvas.getContext('2d')!.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
	bitmap.close();
	if (Math.min(canvas.width, canvas.height) < 160) throw new Error('De foto is te klein.');
	const blob: Blob = await new Promise((res, rej) => canvas.toBlob((b) => (b ? res(b) : rej(new Error('Foto verwerken lukte niet.'))), 'image/jpeg', 0.85));
	const form = new FormData();
	form.set('code', code);
	form.set('field', field);
	form.set('image', new File([blob], `${field}.jpg`, { type: 'image/jpeg' }));
	const { error } = await supabase.functions.invoke('off-foto', { body: form });
	if (error) throw new Error('Uploaden lukte niet.');
}

export type OffAllergens = { has: Allergen[]; traces: Allergen[]; other: string[]; ingredients: string };

/** Allergenen opzoeken voor producten met een barcode; per 24 producten één verzoek. Wat ontbreekt, is niet gevonden. */
export async function lookupAllergens(codes: string[], signal?: AbortSignal): Promise<Record<string, OffAllergens>> {
	const list = [...new Set(codes)].filter((c) => /^\d{6,14}$/.test(c));
	const bare = (c: string) => c.replace(/^0+/, '');
	const out: Record<string, OffAllergens> = {};
	for (let i = 0; i < list.length; i += 24) {
		const part = list.slice(i, i + 24);
		const res = await fetch(`https://world.openfoodfacts.org/api/v2/search?code=${part.join(',')}&fields=code,allergens_tags,traces_tags,ingredients_text_nl,ingredients_text&page_size=${part.length}`, { signal });
		if (!res.ok) throw new Error('Open Food Facts is even niet bereikbaar.');
		const data = (await res.json()) as { products?: Raw[] };
		for (const r of data.products ?? []) {
			// Open Food Facts vult barcodes soms aan met nullen.
			const code = part.find((c) => bare(c) === bare(String(r.code)));
			if (!code) continue;
			const { has, other } = splitOffTags((r.allergens_tags as string[]) ?? []);
			const traces = splitOffTags((r.traces_tags as string[]) ?? []).has.filter((x) => !has.includes(x));
			out[code] = { has, traces, other, ingredients: String(r.ingredients_text_nl || r.ingredients_text || '').replace(/_/g, '').replace(/\s+/g, ' ').trim().slice(0, 1500) };
		}
	}
	return out;
}

/** Vezels, zout en sporen opzoeken (max. 24 per keer). Wat niet gevonden is, krijgt lege gegevens zodat we niet blijven vragen. */
export async function lookupFacts(codes: string[], signal?: AbortSignal): Promise<Record<string, { nutrition: Nutrition; traces: Allergen[] }>> {
	const list = [...new Set(codes)].slice(0, 24);
	if (!list.length) return {};
	const bare = (c: string) => c.replace(/^0+/, '');
	const res = await fetch(`https://world.openfoodfacts.org/api/v2/search?code=${list.join(',')}&fields=code,nutriments,traces_tags&page_size=${list.length}`, { signal });
	if (!res.ok) throw new Error('Open Food Facts gaf geen antwoord');
	const data = (await res.json()) as { products?: Raw[] };
	const out: Record<string, { nutrition: Nutrition; traces: Allergen[] }> = {};
	for (const c of list) out[c] = { nutrition: {}, traces: [] };
	for (const r of data.products ?? []) {
		const code = list.find((c) => bare(c) === bare(String(r.code)));
		if (code) out[code] = { nutrition: nutritionOf(r), traces: splitOffTags((r.traces_tags as string[]) ?? []).has };
	}
	return out;
}

/** Nutri-Scores opzoeken voor producten met een barcode (max. 24 per keer, één verzoek). */
export async function lookupNutriScores(codes: string[], signal?: AbortSignal): Promise<Record<string, Grade | 'onbekend'>> {
	const list = [...new Set(codes)].filter((c) => /^\d{6,14}$/.test(c)).slice(0, 24);
	if (!list.length) return {};
	const res = await fetch(`https://world.openfoodfacts.org/api/v2/search?code=${list.join(',')}&fields=code,nutriscore_grade&page_size=${list.length}`, { signal });
	if (!res.ok) throw new Error('Open Food Facts gaf geen antwoord');
	const data = (await res.json()) as { products?: { code: string; nutriscore_grade?: string }[] };
	const out: Record<string, Grade | 'onbekend'> = {};
	for (const c of list) out[c] = 'onbekend';
	for (const p of data.products ?? []) if (p.code in out && isGrade(p.nutriscore_grade)) out[p.code] = p.nutriscore_grade;
	return out;
}
