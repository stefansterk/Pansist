import { createClient, type Session, type SupabaseClient } from '@supabase/supabase-js';
import { PASSKEYS } from './options';

// Beide waarden zijn openbaar (ze komen altijd in de browser terecht); de beveiliging zit in
// Row Level Security. Een .env-bestand of GitHub-variabele kan ze overschrijven, bijvoorbeeld voor
// een testproject. Zet VITE_SUPABASE_URL=off voor de voorbeeldweergave zonder database.
const env = import.meta.env;
const url = env.VITE_SUPABASE_URL === 'off' ? undefined : (env.VITE_SUPABASE_URL as string) || 'https://gnfwlkdvhbjszxgxtzgz.supabase.co';
const key = (env.VITE_SUPABASE_ANON_KEY as string) || 'sb_publishable_EefIj3f3dFBjmR3P8vlHwA_XWbZgy0j';

/** Het huishouden waar de app nu mee werkt. Gaat met elk databaseverzoek mee; de database controleert of je er lid van bent. */
const CHOSEN = 'pansist:huis';
let chosen = (() => {
	try {
		return localStorage.getItem(CHOSEN) ?? '';
	} catch {
		return '';
	}
})();
export const household = {
	get id() {
		return chosen;
	},
	set id(v: string) {
		chosen = v;
		try {
			if (v) localStorage.setItem(CHOSEN, v);
			else localStorage.removeItem(CHOSEN);
		} catch {
			/* privé-venster: dan alleen in het geheugen */
		}
	}
};
// Gaat omhoog als een wijziging vertrekt én als hij klaar is.
let writes = 0;
/** Deze functies werken alleen ingelogd. */
const NEED_LOGIN = /\/rpc\/(my_households|save_recipe|buy_item|check_items|uncheck_item|cook_meals|uncook_meals|add_stock|use_stock|change_batch|split_batch|count_stock|eat_leftover|cook_sync)/;
const READS = /\/rpc\/(my_households|shared_prices|open_invites|my_sessions|catalog_lookup|cook_sync)/;
/** Ophalen wat er nu staat. Is er onderweg iets gewijzigd, dan is het antwoord misschien al oud: dan nog een keer. */
export async function settled<T>(ask: () => Promise<T>): Promise<T> {
	for (let n = 0; ; n++) {
		const before = writes;
		const got = await ask();
		if (writes === before || n >= 3) return got;
	}
}
const withHousehold: typeof fetch = (input, init) => {
	const to = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
	if (!chosen || !to.includes('/rest/v1/')) return fetch(input, init);
	const headers = new Headers(init?.headers ?? (input instanceof Request ? input.headers : undefined));
	// Lukt het vernieuwen van de inlog niet (geen bereik), dan gaat het verzoek zonder inlog weg en lijkt alles leeg. Dat telt als geen verbinding.
	if (headers.get('authorization') === `Bearer ${key}` && (!to.includes('/rpc/') || NEED_LOGIN.test(to))) return Promise.reject(new TypeError('Failed to fetch'));
	headers.set('x-household', chosen);
	const write = (init?.method ?? 'GET') !== 'GET' && !READS.test(to);
	if (!write) return fetch(input, { ...init, headers });
	writes++;
	return fetch(input, { ...init, headers }).finally(() => writes++);
};

/** null zolang er nog geen Supabase-project is gekoppeld. */
export const supabase: SupabaseClient | null =
	url && key
		? createClient(url, key, {
				auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true, ...(PASSKEYS ? { experimental: { passkey: true } } : {}) },
				global: { fetch: withHousehold }
			})
		: null;

export const isConfigured = supabase !== null;
/** De bewaarde inlog, zonder te wachten op vernieuwen. Alleen om meteen iets te kunnen laten zien; de server controleert altijd zelf. */
export function keptSession(): Session | null {
	try {
		const s = JSON.parse(localStorage.getItem(`sb-${new URL(url!).hostname.split('.')[0]}-auth-token`) ?? 'null');
		return s?.access_token && s?.refresh_token && s?.user?.id ? s : null;
	} catch {
		return null;
	}
}
export const functionsUrl = url ? `${url}/functions/v1` : null;
