import { createClient, type SupabaseClient } from '@supabase/supabase-js';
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
const withHousehold: typeof fetch = (input, init) => {
	const to = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
	if (!chosen || !to.includes('/rest/v1/')) return fetch(input, init);
	const headers = new Headers(init?.headers ?? (input instanceof Request ? input.headers : undefined));
	headers.set('x-household', chosen);
	return fetch(input, { ...init, headers });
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
export const functionsUrl = url ? `${url}/functions/v1` : null;
