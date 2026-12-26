// Onderdelen die pas werken als ze ook in het Supabase-dashboard zijn aangezet.
// Ze staan uit tot de variabele op GitHub is ingevuld (Settings → Secrets and variables → Actions → Variables).
const env = import.meta.env;
/** Inloggen met vingerafdruk of gezicht (passkey). Supabase noemt dit nog bèta. */
export const PASSKEYS = env.VITE_PASSKEYS === '1';
/** Openbare sleutel van Cloudflare Turnstile; leeg = geen robotcontrole bij het aanvragen van een code. */
export const TURNSTILE_KEY = (env.VITE_TURNSTILE_KEY as string) || '';
export const canPasskey = () => PASSKEYS && typeof window !== 'undefined' && 'PublicKeyCredential' in window;
