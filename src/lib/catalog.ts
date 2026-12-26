import { supabase } from './supabase';
import { codeKey, isPublicCode } from './barcode';
import type { Category, Product, Unit } from './types';

/** Producten die Open Food Facts niet kent, van andere Pansist-huishoudens. Er is niet te zien van wie. */
export type Shared = { name: string; brand: string | null; unit: Unit; pack: number; category: Category; organic: boolean; /** Leeg, of de winkel waar het nummer van is. */ shop: string; households: number };

export async function catalogLookup(code: string): Promise<Shared | null> {
	if (!supabase) return null;
	const { data, error } = await supabase.rpc('catalog_lookup', { p_code: codeKey(code) });
	const r = error ? null : (data as Shared[])[0];
	return r ? { ...r, pack: Number(r.pack) } : null;
}

/** Delen met andere huishoudens. Alleen als het huishouden dat heeft aangezet; de database controleert dat ook. */
export async function catalogShare(p: Product): Promise<boolean> {
	if (!supabase || !p.barcode) return false;
	const { error } = await supabase.rpc('catalog_share', { p_product: p.id });
	return !error;
}

/** Hetzelfde als in de database: "AH", "Albert Heijn" → "albertheijn". */
export const shopKey = (name: string) => {
	const k = name.toLowerCase().replace(/[^a-z0-9]/g, '');
	return k === 'ah' ? 'albertheijn' : k;
};
/** Een product dat Open Food Facts niet heeft of niet kan hebben. */
export const worthSharing = (p: Pick<Product, 'barcode' | 'off_code'>, unknown: boolean) => !!p.barcode && !p.off_code && (unknown || !isPublicCode(p.barcode));
