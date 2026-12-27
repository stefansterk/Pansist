/** Pakken die door de planning opengaan en niet leeg raken, zodat een ander gerecht de rest kan gebruiken. */
export type Use = { date: string; pid: string; qty: number };
export type PackInfo = { stock: number; pack: number; /** Dagen dat het vers blijft. */ days: number };
export type Rest = { /** Wat er overblijft in het laatst geopende pak. */ rest: number; /** De dag waarop dat pak opengaat; null als het al open was. */ date: string | null };

const EPS = 1e-6;
const dayNo = (iso: string) => Math.round(Date.parse(iso + 'T00:00:00Z') / 86400000);

/** Loopt de planning op volgorde af. Tekort wordt aangevuld met hele pakken, net als op de boodschappenlijst. */
export function restsOf(uses: Use[], info: (pid: string) => PackInfo | null): Map<string, Rest> {
	const out = new Map<string, Rest>();
	const left = new Map<string, number>();
	for (const u of [...uses].sort((a, b) => a.date.localeCompare(b.date))) {
		const p = info(u.pid);
		if (!p || !(u.qty > 0)) continue;
		let before = left.get(u.pid) ?? p.stock;
		let opened = false;
		if (before + EPS < u.qty) {
			before += Math.ceil((u.qty - before) / p.pack - EPS) * p.pack;
			opened = true;
		}
		const after = Math.max(0, before - u.qty);
		const full = (n: number) => Math.floor(n / p.pack + EPS);
		opened ||= full(after) < full(before);
		const rest = after - full(after) * p.pack;
		left.set(u.pid, after);
		out.set(u.pid, { rest: rest > p.pack * 0.02 ? rest : 0, date: opened ? u.date : (out.get(u.pid)?.date ?? null) });
	}
	return out;
}

/** Past een gerecht op deze dag bij zo'n rest? Dan hoeft er geen nieuw pak open, en blijft het vers genoeg. */
export const fitsRest = (r: Rest | undefined, qty: number, date: string, days: number) =>
	!!r?.date && r.rest > 0 && qty > 0 && qty <= r.rest * 1.05 && r.date !== date && Math.abs(dayNo(r.date) - dayNo(date)) <= Math.min(4, days - 1);
