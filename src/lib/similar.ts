import type { Product } from './types';

/**
 * Welke producten lijken op elkaar? Op basis van de naam: "volle melk", "halfvolle melk" en "karnemelk" delen het
 * woord waar het om gaat. Woorden die alleen iets over de soort zeggen (volkoren, vers, groot) tellen niet mee.
 */
type Named = Pick<Product, 'name' | 'brand' | 'category'>;

const plain = (s: string) => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
const VAGUE = new Set(
	('volkoren meergranen halfvolle halfvol volle vol magere mager extra verse vers grote groot kleine klein mini rode rood witte wit gele geel groene groen bruine bruin zwarte zwart ' +
		'bio biologisch biologische naturel gesneden gehakte gehakt fijne fijn grove grof milde mild pittige pittig zoete zoet zoute zout ongezouten gezouten light zero houdbare houdbaar ' +
		'gerookte gerookt gedroogde gedroogd geraspte geraspt gebakken romige romig originele original classic premium huismerk los losse vegan vegetarisch vegetarische plantaardig plantaardige ' +
		'met zonder van voor uit in op aan het een de en of half om per stuk stuks pak pakken blik blikje fles pot zak gram liter').split(' ')
);
const stem = (w: string) => {
	let s = w;
	if (s.length >= 4) s = s.replace(/en$/, '');
	if (s.length > 4) s = s.replace(/s$/, '');
	return s.replace(/([aeou])\1/g, '$1').replace(/([^aeiou])\1$/, '$1').replace(/v$/, 'f').replace(/z$/, 's');
};
export function keywords(p: Pick<Named, 'name' | 'brand'>): string[] {
	const brand = new Set(plain(p.brand ?? '').split(/[^a-z0-9]+/));
	const all = plain(p.name).split(/[^a-z]+/).filter((w) => w.length > 1);
	// Aan het eind van de naam is gehakt het product zelf, niet een bewerking.
	const own = all.filter((w, i) => (!VAGUE.has(w) || (w === 'gehakt' && i === all.length - 1)) && !brand.has(w));
	return [...new Set((own.length ? own : all.slice(-1)).map(stem))];
}
/** Hoofdwoorden waarmee twee verschillende samenstellingen toch op elkaar lijken: olijfolie en zonnebloemolie. */
const HEADS = ['olie', 'brod', 'melk', 'kas', 'rijst', 'saus', 'worst', 'bon', 'not', 'koek', 'sap', 'water', 'mel', 'yoghurt', 'boter', 'filet', 'drink', 'azijn', 'pasta', 'stroop'];
const head = (w: string) => HEADS.find((h) => w.endsWith(h));
/** In een samenstelling staat het hoofdwoord achteraan: karnemelk is melk, maar een rijstwafel is geen rijst. */
const fits = (a: string, b: string) => (a === b ? 1 : (a.length >= 3 && b.endsWith(a)) || (b.length >= 3 && a.endsWith(b)) ? 0.7 : head(a) && head(a) === head(b) ? 0.5 : 0);

/** 0 = lijkt er niet op, hoger = lijkt er meer op. */
export function similarity(a: Named, b: Named): number {
	const x = keywords(a);
	const y = keywords(b);
	if (!x.length || !y.length) return 0;
	const hits = x.reduce((s, w) => s + Math.max(0, ...y.map((v) => fits(w, v))), 0);
	if (!hits) return 0;
	return (2 * hits) / (x.length + y.length) + (a.category === b.category ? 0.5 : 0);
}
