import { fmtDate } from './format.ts';

/** Aanbieding met begindatum en voorwaarden; ontbrekende velden betekenen: geen voorwaarde. */
type Offer = { is_offer: boolean; price: number; offer_from?: string | null; offer_until: string | null; offer_text?: string | null; offer_min_qty?: number; offer_card?: boolean };

/** Loopt de aanbieding op deze dag? */
export const runsOn = (o: Offer, day: string) => o.is_offer && (!o.offer_from || o.offer_from <= day) && (!o.offer_until || o.offer_until >= day);
/** Hoeveel verpakkingen je moet kopen voor deze prijs. */
export const minPacks = (o: Offer) => o.offer_min_qty ?? 1;
/** Zoveel verpakkingen koop je voor een hoeveelheid; van een half pak neem je er een. */
export const packsFor = (qty: number, pack: number) => (pack > 0 ? Math.ceil(qty / pack - 1e-9) : 1);

/** De beste lopende aanbieding als je dit aantal koopt. De lijst staat op volgorde, nieuwste eerst: een latere invoer vervangt de oudere met dezelfde voorwaarde. */
export function bestOffer<T extends Offer>(list: T[], day: string, packs = 1): T | null {
	const seen = new Set<number>();
	const now = list.filter((o) => runsOn(o, day) && !seen.has(minPacks(o)) && seen.add(minPacks(o)));
	return now.filter((o) => minPacks(o) <= packs).sort((a, b) => a.price - b.price)[0] ?? null;
}

/** "1+1 gratis, t/m 4 jan, met klantenkaart". */
export function offerTerms(o: Offer, day: string): string {
	const n = minPacks(o);
	return [
		o.offer_text || 'aanbieding',
		n > 1 ? `vanaf ${n} stuks` : '',
		o.offer_from && o.offer_from > day ? `vanaf ${fmtDate(o.offer_from)}` : '',
		o.offer_until ? `t/m ${fmtDate(o.offer_until)}` : '',
		o.offer_card ? 'met klantenkaart' : ''
	].filter(Boolean).join(', ');
}
