import { createClient, type SupabaseClient } from '@supabase/supabase-js';

// Beide waarden zijn openbaar (ze komen altijd in de browser terecht); de beveiliging zit in
// Row Level Security. Een .env-bestand of GitHub-variabele kan ze overschrijven, bijvoorbeeld voor
// een testproject. Zet VITE_SUPABASE_URL=off voor de voorbeeldweergave zonder database.
const env = import.meta.env;
const url = env.VITE_SUPABASE_URL === 'off' ? undefined : (env.VITE_SUPABASE_URL as string) || 'https://gnfwlkdvhbjszxgxtzgz.supabase.co';
const key = (env.VITE_SUPABASE_ANON_KEY as string) || 'sb_publishable_EefIj3f3dFBjmR3P8vlHwA_XWbZgy0j';

/** null zolang er nog geen Supabase-project is gekoppeld. */
export const supabase: SupabaseClient | null =
	url && key
		? createClient(url, key, {
				auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true }
			})
		: null;

export const isConfigured = supabase !== null;
export const functionsUrl = url ? `${url}/functions/v1` : null;
