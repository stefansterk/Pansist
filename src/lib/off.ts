import type { Category, Diet, Unit } from './types';

/** Een product zoals Open Food Facts het kent, omgezet naar onze velden. */
export type OffProduct = {
	code: string;
	name: string;
	brand: string | null;
	unit: Unit;
	pack: number;
	image: string | null;
	category: Category;
	diet: Diet;
};

const FIELDS = 'code,product_name,product_name_nl,brands,quantity,product_quantity,product_quantity_unit,image_small_url,image_front_small_url,categories_tags,labels_tags,ingredients_analysis_tags';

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
	const m = String(r.quantity ?? '').toLowerCase().replace(',', '.').match(/([\d.]+)\s*(kg|g|l|cl|ml|st|stuks?)\b/);
	if (m) {
		const n = parseFloat(m[1]);
		if (m[2] === 'kg') return { unit: 'g', pack: Math.round(n * 1000) };
		if (m[2] === 'g') return { unit: 'g', pack: Math.round(n) };
		if (m[2] === 'l') return { unit: 'ml', pack: Math.round(n * 1000) };
		if (m[2] === 'cl') return { unit: 'ml', pack: Math.round(n * 10) };
		if (m[2] === 'ml') return { unit: 'ml', pack: Math.round(n) };
		return { unit: 'st', pack: Math.max(1, Math.round(n)) };
	}
	return { unit: 'st', pack: 1 };
}

function normalize(r: Raw): OffProduct | null {
	const name = String(r.product_name_nl || r.product_name || '').trim();
	if (!name || !r.code) return null;
	const brandsRaw = r.brands;
	const brand = (Array.isArray(brandsRaw) ? brandsRaw : String(brandsRaw ?? '').split(','))
		.map((b) => String(b).replace(/^[a-z]{2}:/, '').trim())
		.filter(Boolean)[0] ?? null;
	const tags = [...((r.categories_tags as string[]) ?? []), ...((r.labels_tags as string[]) ?? []), ...((r.ingredients_analysis_tags as string[]) ?? [])];
	const category = guessCategory(tags);
	const image = String(r.image_front_small_url || r.image_small_url || '') || null;
	return { code: String(r.code), name: name.slice(0, 80), brand: brand?.slice(0, 60) ?? null, ...parseQuantity(r), image: image?.startsWith('https://') ? image : null, category, diet: guessDiet(tags, category) };
}

export async function searchOff(q: string, signal?: AbortSignal): Promise<OffProduct[]> {
	const url = `https://search.openfoodfacts.org/search?q=${encodeURIComponent(q)}&langs=nl&page_size=20&fields=${FIELDS}`;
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
	p: { barcode: string; name: string; brand: string | null; unit: Unit; pack: number; category: Category }
): Promise<'added' | 'exists' | 'not_configured' | 'failed'> {
	const quantity = p.unit === 'st' ? (p.pack > 1 ? `${p.pack} stuks` : '') : `${p.pack} ${p.unit}`;
	const { data, error } = await supabase.functions.invoke('off-bijdragen', {
		body: { code: p.barcode, name: p.name, brand: p.brand, quantity, category: OFF_CATEGORY[p.category] ?? '' }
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
