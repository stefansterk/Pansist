/** De winkelronde waar je mee bezig bent, alleen op dit apparaat: dan opent de app meteen op die lijst. */
const KEY = 'pansist:ronde';
/** Net als in de lijst: een ronde die nooit is afgerond, telt na 12 uur niet meer. */
const MAX = 12 * 3600_000;

export function readRound(raw: string | null, now = Date.now()): string | null {
	try {
		const v = JSON.parse(raw ?? 'null') as { store?: unknown; at?: unknown } | null;
		if (typeof v?.store !== 'string' || typeof v.at !== 'string') return null;
		const age = now - Date.parse(v.at);
		return age >= -60_000 && age < MAX ? v.store : null;
	} catch {
		return null;
	}
}
export function roundStore(): string | null {
	try {
		return readRound(localStorage.getItem(KEY));
	} catch {
		return null;
	}
}
export function keepRound(t: { store_id: string | null; started_at: string } | null) {
	try {
		if (t?.store_id) localStorage.setItem(KEY, JSON.stringify({ store: t.store_id, at: t.started_at }));
		else localStorage.removeItem(KEY);
	} catch {
		/* privé-venster: dan opent de app gewoon op Week */
	}
}
/** Waar de app opent: een snelkoppeling gaat voor, dan een lopende ronde, anders de week. */
export function startAt(doe: string | null, store: string | null): string {
	if (doe === 'toevoegen') return '/lijst?doe=toevoegen';
	if (doe === 'scan') return '/voorraad?doe=scan';
	if (store) return `/lijst?winkel=${encodeURIComponent(store)}`;
	return doe === 'lijst' ? '/lijst' : '/week';
}
