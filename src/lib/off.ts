import type { Category, Diet, Unit } from './types';
import { isGrade, type Grade } from './nutri';

/** Een product zoals Open Food Facts het kent, omgezet naar onze velden. */
export type OffProduct = {
	code: string;
	name: string;
	brand: string | null;
	unit: Unit;
	pack: number;
	/** Aantal stuks erin, als de verpakkingstekst dat noemt ("8 x 46 g"). */
	pieces: number | null;
	image: string | null;
	category: Category;
	diet: Diet;
	/** Winkels en merken volgens Open Food Facts (vrij ingevuld, dus vaak onvolledig). */
	stores: string[];
	brands: string[];
	nutriscore: Grade | 'onbekend';
};

const FIELDS = 'code,stores,product_name,product_name_nl,brands,quantity,product_quantity,product_quantity_unit,image_small_url,image_front_small_url,categories_tags,labels_tags,ingredients_analysis_tags,nutriscore_grade';

type Raw = Record<string, unknown>;

function guessCategory(tags: string[]): Category {
	const t = tags.join(' ');
	const has = (...w: string[]) => w.some((x) => t.includes(x));
	if (has('frozen')) return 'diepvries';
	if (has('fruits', 'vegetables', 'fresh-')) return 'groente';
	if (has('breads', 'bread')) return 'brood';
	if (has('meats', 'fishes', 'seafood', 'poultry')) return 'vlees';
	if (has('dairies', 'milks', 'cheeses', 'yogurts', 'eggs', 'butters')) return 'zuivel';
	if (has('beverages', 'waters', 'juices', 'coffees', 'teas')) return 'drinken';
	if (has('snacks', 'sweets', 'chocolates', 'biscuits', 'confectioneries')) return 'snoep';
	if (has('sauces', 'canned', 'condiments', 'spreads')) return 'conserven';
	if (has('cereals', 'pastas', 'rices', 'legumes', 'flours', 'oils')) return 'droog';
	return 'overig';
}

function guessDiet(tags: string[], cat: Category): Diet {
	if (tags.includes('en:vegan')) return 'vegan';
	if (tags.includes('en:vegetarian')) return 'vega';
	if (tags.includes('en:non-vegetarian') || cat === 'vlees') return tags.some((t) => /fish|seafood/.test(t)) ? 'vis' : 'vlees';
	if (cat === 'zuivel') return 'vega';
	return 'vegan';
}

function parseQuantity(r: Raw): { unit: Unit; pack: number } {
	const q = Number(r.product_quantity);
	const u = String(r.product_quantity_unit ?? '').toLowerCase();
	if (q > 0 && (u === 'g' || u === 'ml')) return { unit: u, pack: Math.round(q) };
	const text = String(r.quantity ?? '').toLowerCase().replace(',', '.');
	const m = text.match(/([\d.]+)\s*(kg|g|l|cl|ml|st|stuks?)\b/);
	if (m) {
		// "8 x 46 g": de inhoud is alles samen.
		const multi = text.match(/(\d{1,3})\s*[x×*]\s*[\d.]+\s*(?:kg|g|l|cl|ml)\b/);
		const n = parseFloat(m[1]) * (multi ? Number(multi[1]) : 1);
		if (m[2] === 'kg') return { unit: 'g', pack: Math.round(n * 1000) };
		if (m[2] === 'g') return { unit: 'g', pack: Math.round(n) };
		if (m[2] === 'l') return { unit: 'ml', pack: Math.round(n * 1000) };
		if (m[2] === 'cl') return { unit: 'ml', pack: Math.round(n * 10) };
		if (m[2] === 'ml') return { unit: 'ml', pack: Math.round(n) };
		return { unit: 'st', pack: Math.max(1, Math.round(n)) };
	}
	return { unit: 'st', pack: 1 };
}

/** "8 x 46 g", "6 wraps" of "375 g (8 stuks)" → aantal stuks. Alleen als het er echt staat. */
export function parsePieces(quantity: string): number | null {
	const m = quantity.toLowerCase().match(/(?<![\d.,])(\d{1,3})\s*(?:x|×|\*|stuks?\b|st\b|wraps?\b|tortillas?\b|pcs\b|pieces?\b|plakken\b|sneetjes\b)/);
	const n = m ? Number(m[1]) : 0;
	return n >= 2 && n <= 500 ? n : null;
}

function normalize(r: Raw): OffProduct | null {
	const name = String(r.product_name_nl || r.product_name || '').trim();
	if (!name || !r.code) return null;
	const brandsRaw = r.brands;
	const brands = (Array.isArray(brandsRaw) ? brandsRaw : String(brandsRaw ?? '').split(','))
		.map((b) => String(b).replace(/^[a-z]{2}:/, '').trim())
		.filter(Boolean);
	// "albert-heijn" (zo slaat Open Food Facts sommige merken op) → "Albert Heijn"
	const pretty = (b: string) => (/^[a-z0-9-]+$/.test(b) ? b.split('-').map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join(' ') : b);
	const brand = brands[0] ? pretty(brands[0]) : null;
	const storesRaw = r.stores;
	const stores = (Array.isArray(storesRaw) ? storesRaw : String(storesRaw ?? '').split(',')).map((x) => String(x).trim()).filter(Boolean);
	const tags = [...((r.categories_tags as string[]) ?? []), ...((r.labels_tags as string[]) ?? []), ...((r.ingredients_analysis_tags as string[]) ?? [])];
	const category = guessCategory(tags);
	const image = String(r.image_front_small_url || r.image_small_url || '') || null;
	return { code: String(r.code), name: name.slice(0, 80), brand: brand?.slice(0, 60) ?? null, ...packOf(r), image: image?.startsWith('https://') ? image : null, category, diet: guessDiet(tags, category), stores, brands, nutriscore: isGrade(r.nutriscore_grade) ? r.nutriscore_grade : 'onbekend' };
}

function packOf(r: Raw) {
	const q = parseQuantity(r);
	return { ...q, pieces: q.unit === 'st' ? null : parsePieces(String(r.quantity ?? '')) };
}

export async function searchOff(q: string, signal?: AbortSignal, pageSize = 20): Promise<OffProduct[]> {
	const url = `https://search.openfoodfacts.org/search?q=${encodeURIComponent(q)}&langs=nl&page_size=${pageSize}&fields=${FIELDS}`;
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
	diepvries: 'en:frozen-foods',
	drinken: 'en:beverages',
	snoep: 'en:snacks'
};

/** Huishoudartikelen horen niet in Open Food Facts (dat is alleen voor voedsel). */
export const canContribute = (p: { barcode?: string | null; category?: Category }) => !!p.barcode && p.category !== 'huishouden';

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
	return ALIASES[s] ?? [s];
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
