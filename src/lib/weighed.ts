/**
 * Gewogen producten, zoals kaas: het bedrag van het stuk ligt vast, gewicht en kiloprijs horen daarbij.
 * Verander je het een, dan volgt het ander.
 */

/** Het vaste deel van een code voor gewogen producten (zie barcode.ts). Daarmee is een product als gewogen te herkennen. */
export const isWeighedKey = (code: string | null | undefined): boolean => !!code && /^(2[128]\d{4}|23\d{5})$/.test(code);

/**
 * Geven gewicht en kiloprijs samen het bedrag? Met ruimte voor afronding: het etiket rondt af op hele grammen en centen.
 * Anders zou een goed overgenomen etiket zichzelf alsnog een gram of cent verschuiven.
 */
export const fits = (price: number, grams: number, kilo: number): boolean => Math.abs((grams / 1000) * kilo - price) <= 0.0051 + 0.0005 * kilo;

/** De kiloprijs die bij dit gewicht hoort; de bekende blijft staan als die al klopt. */
export const kiloFor = (price: number, grams: number, kilo: number | null): number => (kilo && fits(price, grams, kilo) ? kilo : (price / grams) * 1000);
/** Het gewicht dat bij deze kiloprijs hoort; het ingevulde blijft staan als dat al klopt. */
export const gramsFor = (price: number, kilo: number, grams: number | null): number => (grams && fits(price, grams, kilo) ? grams : Math.max(1, Math.round((price / kilo) * 1000)));

type Kind = { unit: string; barcode?: string | null };
/** Wordt per stuk gewogen, zoals kaas: elk stuk heeft een eigen gewicht en bedrag. */
export const isWeighed = (p: Kind): boolean => p.unit === 'g' && isWeighedKey(p.barcode);
/** "1 stuk" of "3 stukken" */
export const piecesText = (n: number): string => `${n} ${n === 1 ? 'stuk' : 'stukken'}`;
