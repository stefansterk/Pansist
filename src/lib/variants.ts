import { rawIngredientQty } from './ingredients.ts';

/**
 * Hoe de alternatieven van één keuze heten. Meestal de naam van het ingrediënt (kip, tofu). Heten er twee hetzelfde,
 * dan zegt het gekoppelde product meer: rulgehakt van AH of van Lidl. Elk label is uniek, want hiermee bewaren we de keuze.
 */
export function optionLabels(options: { name: string; qty: number | null; unit: string | null; product?: string }[]): string[] {
	const low = (s: string) => s.trim().toLowerCase();
	const twice = (list: string[], i: number) => list.some((x, n) => n !== i && low(x) === low(list[i]));
	const names = options.map((o) => o.name);
	const byProduct = options.map((o, i) => (twice(names, i) && o.product) || o.name);
	const byQty = byProduct.map((l, i) => (twice(byProduct, i) && options[i].qty !== null ? `${l} (${rawIngredientQty(options[i].qty, options[i].unit)})` : l));
	return byQty.map((l, i) => (twice(byQty, i) ? `${l} ${byQty.slice(0, i + 1).filter((x) => low(x) === low(l)).length}` : l));
}

/** De naam die alle alternatieven delen, voor de vraag erboven; leeg als ze verschillen. */
export const sharedName = (options: { name: string }[]) => (options.every((o) => o.name.trim().toLowerCase() === options[0].name.trim().toLowerCase()) ? options[0].name.trim() : '');

/** "Ketjap manis, biologisch" wordt "Ketjap manis": dat het bio is, staat er als label naast. "Biologische eieren" blijft staan. */
export const bareName = (name: string, bio: boolean): string => {
	const n = name.replace(/\s+/g, ' ').trim();
	return bio ? n.replace(/[,\s-]+(biologisch|bio)(?=\s*(\(|$))/i, '').trim() || n : n;
};

export type Look = { name: string; bio: boolean; whole: boolean; store: string | null; /** Merk of inhoud, alleen als de rest gelijk is. */ extra: string };
/**
 * Alternatieven mogen gerust hetzelfde heten: BIO, volkoren en de winkel houden ze uit elkaar. De winkel staat er alleen bij
 * als die verschilt. Zijn ze dan nog gelijk, dan het merk, en anders de inhoud van de verpakking.
 */
export function looks(options: { name: string; bio: boolean; whole: boolean; store: string | null; brand: string | null; pack: string }[]): Look[] {
	const stores = new Set(options.map((o) => o.store)).size > 1;
	const key = (o: (typeof options)[number]) => [bareName(o.name, o.bio).toLowerCase(), o.bio, o.whole, o.store].join('|');
	return options.map((o) => {
		const same = options.filter((x) => key(x) === key(o));
		const brand = (o.brand ?? '').trim();
		const extra = same.length < 2 ? '' : brand && same.filter((x) => (x.brand ?? '').trim().toLowerCase() === brand.toLowerCase()).length === 1 ? brand : o.pack;
		return { name: bareName(o.name, o.bio), bio: o.bio, whole: o.whole, store: stores ? o.store : null, extra };
	});
}
