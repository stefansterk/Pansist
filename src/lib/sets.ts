/** Producten die hetzelfde zijn van een ander merk of een andere winkel, zoals rulgehakt van AH en van Lidl. */
const plain = (s: string) => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
/** Zegt niets over welk product het is. Halfvol, wit en volkoren wel: die staan hier dus niet. */
const EXTRA = new Set('bio biologisch biologische organic plantaardig plantaardige vegan vega vegetarisch vegetarische veggie ah lidl jumbo plus aldi dirk terra verse vers de het een original classic'.split(' '));
const words = (name: string) => plain(name.replace(/\([^)]*\)/g, ' ')).split(/[^a-z0-9%]+/).filter((w) => w && !/^\d+%?$/.test(w));

/** Of twee namen hetzelfde product noemen, los van merk, winkel, bio en dieet. */
export function sameThing(a: { name: string; brand: string | null }, b: { name: string; brand: string | null }): boolean {
	const core = (p: typeof a) => {
		const brand = new Set(words(p.brand ?? ''));
		return [...new Set(words(p.name).filter((w) => !EXTRA.has(w) && !brand.has(w)))].sort().join(' ');
	};
	const x = core(a);
	return !!x && x === core(b);
}

/** De woorden die alle namen delen, in de schrijfwijze van de kortste; leeg als het verschillende dingen zijn. */
export function sharedWords(names: string[]): string {
	const all = names.map((n) => new Set(words(n)));
	const shared = shortest(names)[0].replace(/\([^)]*\)/g, ' ').split(/[\s,]+/).filter((w) => { const k = words(w); return k.length > 0 && k.every((x) => all.every((s) => s.has(x))); });
	// Alleen "biologisch" gemeen hebben is geen naam.
	if (!shared.some((w) => words(w).some((x) => !EXTRA.has(x)))) return '';
	const text = shared.join(' ');
	return text.charAt(0).toUpperCase() + text.slice(1);
}
const shortest = (names: string[]) => [...names].sort((a, b) => a.length - b.length || a.localeCompare(b, 'nl'));

/** Naam voor de groep: "Plantaardig rulgehakt", of als de namen niets delen "Mayonaise / Plant based mayo". */
export function setName(names: string[]): string {
	const list = [...new Set(shortest(names))];
	return sharedWords(names) || (list.length > 2 ? `${list[0]} en ${list.length - 1} andere` : list.join(' / '));
}
