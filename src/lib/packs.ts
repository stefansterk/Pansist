import { isWeighed, piecesText } from './weighed.ts';
import type { Batch, Product } from './types';

/** Deel van de voorraad met één houdbaarheidsdatum: een open pak, of een of meer volle pakken. */
export type Part = { batch: string; qty: number; open: boolean; packs: number; expires_on: string | null };

type Packed = Pick<Product, 'unit' | 'pack'> & { barcode?: string | null };

/** Losse grammen of milliliters: er zijn geen pakken om te tellen. */
export const isLoose = (p: Packed) => p.pack === 1 && p.unit !== 'st';

/** Volle pakken en het open restant in een hoeveelheid. */
export function packsIn(p: Packed, qty: number): { full: number; rest: number } {
	const full = Math.floor(qty / p.pack + 0.005);
	const rest = qty - full * p.pack;
	return { full, rest: rest > p.pack * 0.005 ? rest : 0 };
}

/** Voorraad per pak, in de volgorde van de partijen (eerst wat het eerst over datum gaat). */
export function partsOf(p: Packed, batches: Batch[]): Part[] {
	const out: Part[] = [];
	for (const b of batches) {
		if (b.qty <= 1e-9) continue;
		const base = { batch: b.id, expires_on: b.expires_on };
		// Een gewogen stuk is altijd een eigen partij, met zijn eigen gewicht.
		if (isWeighed(p)) {
			out.push({ ...base, qty: b.qty, open: false, packs: 1 });
			continue;
		}
		if (isLoose(p)) {
			out.push({ ...base, qty: b.qty, open: false, packs: 0 });
			continue;
		}
		const { full, rest } = packsIn(p, b.qty);
		if (rest) out.push({ ...base, qty: rest, open: true, packs: 0 });
		if (full) out.push({ ...base, qty: b.qty - rest, open: false, packs: full });
	}
	return out;
}

/** "1 vol pak en 1 open pak"; bij losse stuks alleen iets als er een aangesneden is. */
export function packText(p: Packed, parts: Part[]): string {
	const full = parts.reduce((s, x) => s + x.packs, 0);
	const open = parts.filter((x) => x.open).length;
	if (!parts.length) return 'niet in huis';
	if (isWeighed(p)) return piecesText(full);
	if (isLoose(p)) return 'in huis';
	if (p.pack === 1) return open ? `${full ? `${full} heel, ` : ''}${open} aangesneden` : 'in huis';
	const t: string[] = [];
	if (full) t.push(full === 1 ? '1 vol pak' : `${full} volle pakken`);
	if (open) t.push(open === 1 ? '1 open pak' : `${open} open pakken`);
	return t.join(' en ');
}
