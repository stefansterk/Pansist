import { allergyHits } from './allergens.ts';
import { categoryFromName } from './categorize.ts';

/** Wat we van een zoekresultaat nodig hebben om het op volgorde te zetten. */
type Hit = { code: string; name: string; brand: string | null; category: string; unit: string; pack: number; packKnown: boolean; image: string | null; allergens: string[] | null; traces: string[] | null; marks: string[] };

const plain = (s: string) => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
/** Huismerken staan vaak voor de naam: "AH Halfvolle melk" is gewoon halfvolle melk. */
const bare = (name: string, brand: string | null) => {
	const n = plain(name);
	for (const b of [plain(brand ?? ''), 'albert heijn', 'ah', 'jumbo', 'lidl', 'aldi', 'plus', 'dirk', 'picnic']) if (b && n.startsWith(b + ' ')) return n.slice(b.length + 1);
	return n;
};

/** Hoe goed past de naam bij wat er getypt is? Een gewoon product gaat voor iets waar het woord toevallig in zit. */
export function nameScore(query: string, name: string, brand: string | null): number {
	const q = plain(query).split(' ').filter(Boolean);
	const n = bare(name, brand);
	const words = n.split(' ');
	const text = q.join(' ');
	const miss = q.filter((w) => !n.includes(w) && !plain(brand ?? '').includes(w)).length;
	if (miss) return -10 * miss;
	const extra = Math.min(16, 2 * Math.max(0, words.length - q.length));
	if (n === text) return 60;
	// In het Nederlands staat waar het om gaat achteraan: volle melk is melk, melk chocopasta niet.
	if (n.endsWith(' ' + text)) return 40 - extra;
	if (n.startsWith(text + ' ')) return 34 - extra;
	return (q.every((w) => words.includes(w) || plain(brand ?? '').includes(w)) ? 34 : 12) - extra;
}

/** Soorten die in de winkel dicht bij elkaar liggen; daar zegt een andere soort weinig. */
const NEAR: Record<string, string[]> = { zuivel: ['drinken'], drinken: ['zuivel'], groente: ['conserven'], conserven: ['droog', 'groente', 'sauzen'], droog: ['conserven', 'kruiden'], kruiden: ['droog', 'sauzen'], sauzen: ['conserven', 'beleg', 'kruiden'], beleg: ['sauzen', 'snoep'] };
/**
 * Is dit een ander soort product dan waar iemand naar zoekt? Wie "melk" typt, wil melk en geen chocoladereep die "Melk" heet.
 * ver = ander schap, een beetje = kan nog kloppen.
 */
export function kindMatch(query: string, o: Pick<Hit, 'category' | 'unit'>): 'past' | 'beetje' | 'ver' | null {
	const want = categoryFromName(query);
	if (!want || o.category === 'overig') return null;
	// Melk, sap en olie zijn vloeibaar: staat er gram op de verpakking, dan is het iets anders.
	if (/(melk|sap|water|cola|bier|wijn|limonade)$/.test(plain(query)) && o.unit === 'g') return 'ver';
	if (o.category === want) return 'past';
	if (o.category === 'diepvries' || NEAR[want]?.includes(o.category)) return 'beetje';
	return 'ver';
}
const KIND = { past: 12, beetje: 0, ver: -35 };

export type AllergyNote = { level: 'bevat' | 'sporen' | 'onbekend'; text: string };
/**
 * Wat er bij een resultaat staat voor de allergieën van het huishouden. Nooit "veilig": staat er niets, dan is er
 * wel iets ingevuld maar niet deze allergie. Kijken op het etiket blijft nodig.
 */
export function allergyNote(o: Pick<Hit, 'name' | 'allergens' | 'traces' | 'marks'>, allergies: string[]): AllergyNote | null {
	if (!allergies.length) return null;
	const n = ` ${plain(o.name)} `;
	const inName = allergies.filter((a) => { const w = plain(a); return w.length > 2 && n.includes(w) && !n.includes(`${w}vrij`) && !n.includes(`zonder ${w}`); });
	let has = [...new Set([...allergyHits(allergies, o.allergens), ...inName])];
	const free = o.marks.includes('lactosevrij') && has.some((a) => /lactose/i.test(a));
	if (free) has = has.filter((a) => !/lactose/i.test(a));
	if (has.length) return { level: 'bevat', text: `bevat ${has.join(', ')}${free ? ', wel lactosevrij' : ''}` };
	if (free) return { level: 'sporen', text: 'bevat melk, wel lactosevrij' };
	const traces = allergyHits(allergies, o.traces);
	if (traces.length) return { level: 'sporen', text: `kan sporen bevatten van ${traces.join(', ')}` };
	return o.allergens === null ? { level: 'onbekend', text: 'allergenen niet ingevuld' } : null;
}

/** Beste resultaten eerst: passende naam, eigen winkel, volledige gegevens. Wat jullie niet mogen, staat onder de rest die past. */
export function rankResults<T extends Hit>(list: T[], query: string, ownStore: (o: T) => boolean, allergies: string[] = []): T[] {
	// Eerst wat past, dan wat past maar niet mag, en pas daarna wat er weinig mee te maken heeft.
	const tier = (o: T) => (nameScore(query, o.name, o.brand) < 0 ? 2 : 0) + (allergyNote(o, allergies)?.level === 'bevat' ? 1 : 0);
	const scored = list.map((o, i) => ({
		o,
		s: nameScore(query, o.name, o.brand) + KIND[kindMatch(query, o) ?? 'beetje'] + (ownStore(o) ? 25 : 0) + (o.packKnown ? 10 : 0) + (o.image ? 6 : 0) - 1000 * tier(o) - Math.min(15, i * 0.3)
	}));
	scored.sort((a, b) => b.s - a.s);
	// Hetzelfde product staat er soms een paar keer in, met een andere barcode of zonder foto. De beste blijft over,
	// behalve als een van de dubbele een allergie noemt: dan die, zodat de waarschuwing nooit wegvalt.
	const key = (o: T) => `${bare(o.name, o.brand)}|${plain(o.brand ?? '')}|${o.packKnown ? `${o.pack}${o.unit}` : '?'}`;
	const keep = new Map<string, T>();
	for (const { o } of scored) {
		const k = key(o);
		const was = keep.get(k);
		if (!was || (allergyNote(was, allergies)?.level !== 'bevat' && allergyNote(o, allergies)?.level === 'bevat')) keep.set(k, o);
	}
	return scored.map((x) => x.o).filter((o) => keep.get(key(o)) === o);
}
