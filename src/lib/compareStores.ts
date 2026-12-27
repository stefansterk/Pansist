/** Wat kost de hele lijst als je alles bij één winkel haalt? */
export type CompareRow = { key: string; /** Winkel waar het nu op de lijst staat. */ store: string | null; /** Bekende kosten per winkel, voor de hoeveelheid op de lijst. */ at: Record<string, number> };
export type StoreTotal = { id: string; sum: number; /** Van zoveel producten kennen we de prijs hier. */ known: number; /** Genoeg prijzen om iets te zeggen. */ enough: boolean };
export type Saving = { key: string; to: string; save: number };
export type Comparison = { /** Producten waarvan ergens een prijs bekend is. */ rows: number; /** Zoals de lijst nu verdeeld is. */ now: number; stores: StoreTotal[]; savings: Saving[] };

const EPS = 0.005;

/**
 * Kennen we een prijs bij een winkel niet, dan rekenen we daar met wat het nu kost. Zo komt het verschil
 * tussen winkels alleen uit prijzen die we echt kennen, en lijkt een winkel nooit goedkoop omdat er prijzen missen.
 * Onder de helft van de prijzen zegt een totaal te weinig.
 */
export function compareStores(all: CompareRow[], stores: string[]): Comparison {
	const rows = all.map((r) => ({ ...r, list: Object.values(r.at) })).filter((r) => r.list.length);
	const now = (r: (typeof rows)[number]) => (r.store !== null ? r.at[r.store] : undefined) ?? Math.min(...r.list);
	const totals = stores
		.map((id) => {
			const known = rows.filter((r) => r.at[id] !== undefined).length;
			return { id, known, sum: rows.reduce((s, r) => s + (r.at[id] ?? now(r)), 0), enough: known > 0 && known * 2 >= rows.length };
		})
		.sort((a, b) => Number(b.enough) - Number(a.enough) || (a.enough ? a.sum - b.sum : b.known - a.known));
	const savings = rows
		.flatMap((r) => {
			const here = r.store !== null ? r.at[r.store] : undefined;
			if (here === undefined) return [];
			const best = stores.filter((s) => r.at[s] !== undefined).sort((a, b) => r.at[a] - r.at[b])[0];
			const save = best ? here - r.at[best] : 0;
			return save >= 0.05 - EPS ? [{ key: r.key, to: best, save }] : [];
		})
		.sort((a, b) => b.save - a.save);
	return { rows: rows.length, now: rows.reduce((s, r) => s + now(r), 0), stores: totals, savings };
}
