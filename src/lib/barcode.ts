/**
 * Barcodes die de winkel zelf maakt, zoals op gewogen kaas, vlees en losse groente.
 * In zo'n code zit de prijs (of het gewicht) van dat ene stuk. Alleen het vaste deel hoort bij het product.
 * Indeling voor Nederland volgens GS1; nagerekend met etiketten van Albert Heijn (december 2026).
 *   21, 22  4 cijfers van de winkel, 1 controle, 5 cijfers prijs
 *   23      5 landelijke cijfers,    1 controle, 4 cijfers prijs
 *   28      4 cijfers van de winkel, 1 controle, 5 cijfers gewicht in gram
 */
export type Weighed = {
	kind: 'gewogen';
	/** Het vaste deel; hiermee herkennen we het product de volgende keer. */
	key: string;
	/** Prijs in euro's volgens de code. */
	price: number | null;
	grams: number | null;
	/** Het nummer is van de winkel zelf, dus een andere winkel kan het voor iets anders gebruiken. */
	shop: boolean;
};
export type CodeInfo = Weighed | { kind: 'winkel' | 'gewoon'; key: string };

/** Controlecijfer van EAN en UPC. */
export function validChecksum(code: string): boolean {
	if (!/^\d{8}$|^\d{12,14}$/.test(code)) return false;
	const digits = code.split('').map(Number);
	const check = digits.pop()!;
	const sum = digits.reverse().reduce((s, d, i) => s + d * (i % 2 === 0 ? 3 : 1), 0);
	return (10 - (sum % 10)) % 10 === check;
}

// Extra controlecijfer over de prijs of het gewicht (GS1): elk cijfer krijgt een eigen bewerking.
const two = (d: number) => (((2 * d) % 10) - Math.floor((2 * d) / 10) + 10) % 10;
const three = (d: number) => (3 * d) % 10;
const fivePlus = (d: number) => (((5 * d) % 10) + Math.floor((5 * d) / 10)) % 10;
const fiveMinus = (d: number) => (((5 * d) % 10) - Math.floor((5 * d) / 10) + 10) % 10;
function verifier(value: string): number {
	const d = value.split('').map(Number);
	if (d.length === 4) return ((two(d[0]) + two(d[1]) + three(d[2]) + fiveMinus(d[3])) * 3) % 10;
	const rest = (10 - ((fivePlus(d[0]) + two(d[1]) + fiveMinus(d[2]) + fivePlus(d[3]) + two(d[4])) % 10)) % 10;
	return [0, 1, 2, 3, 4, 5, 6, 7, 8, 9].find((x) => fiveMinus(x) === rest)!;
}

export function readCode(code: string): CodeInfo {
	const prefix = code.slice(0, 2);
	if (code.length === 13 && validChecksum(code) && ['21', '22', '23', '28'].includes(prefix)) {
		const n = prefix === '23' ? 5 : 4;
		const value = code.slice(3 + n, 12);
		// Klopt het extra controlecijfer niet, dan gebruikt deze winkel een eigen indeling en lezen we er niets uit.
		if (verifier(value) === Number(code[2 + n]) && Number(value) > 0) {
			const weight = prefix === '28';
			return { kind: 'gewogen', key: code.slice(0, 2 + n), price: weight ? null : Number(value) / 100, grams: weight ? Number(value) : null, shop: prefix !== '23' };
		}
	}
	return { kind: /^(2\d{12}|02\d{11}|2\d{11})$/.test(code) ? 'winkel' : 'gewoon', key: code };
}

/** Waarmee een product herkend wordt: bij gewogen producten alleen het vaste deel. */
export const codeKey = (code: string) => readCode(code).key;

/** Een code die overal ter wereld bij één product hoort, en dus gedeeld en opgezocht mag worden. */
export const isPublicCode = (code: string | null | undefined): code is string => !!code && /^\d{8,14}$/.test(code) && readCode(code).kind === 'gewoon';

/** De code om een product mee op te zoeken bij Open Food Facts. */
export const lookupCode = (p: { barcode?: string | null; off_code?: string | null }) => (isPublicCode(p.barcode) ? p.barcode : (p.off_code ?? ''));

export type Scan = { code: string; /** Kortingspercentage op de sticker. */ discount: number | null };

/**
 * Wat de camera leest, of null als het geen productcode is.
 * De kortingssticker van Albert Heijn is een langere code: 01 + de gewone code + 91 + het percentage.
 */
export function parseScan(raw: string): Scan | null {
	const text = raw.replace(/^\]C1/, '').replace(/[\x1d()\s]/g, '');
	const m = /^01(\d{14})91(\d{2})$/.exec(text);
	if (m && validChecksum(m[1])) return { code: m[1].startsWith('0') ? m[1].slice(1) : m[1], discount: Number(m[2]) || null };
	return validChecksum(text) ? { code: text, discount: null } : null;
}

/** De beste lezing in beeld: een kortingssticker gaat voor de code eronder. */
export function bestScan(raws: string[]): Scan | null {
	const all = raws.map(parseScan).filter((x): x is Scan => !!x);
	return all.find((x) => x.discount) ?? all[0] ?? null;
}
