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
