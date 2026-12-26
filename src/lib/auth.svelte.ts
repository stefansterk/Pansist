import type { Session } from '@supabase/supabase-js';
import { supabase } from './supabase';

export type Member = { id: string; household_id: string; name: string; role: 'beheerder' | 'lid' };
export type Household = { id: string; name: string };

const KNOWN = 'pansist:lid';
function readKnown(uid: string): { member: Member; household: Household } | null {
	try {
		const k = JSON.parse(localStorage.getItem(KNOWN) ?? 'null');
		return k?.uid === uid ? k : null;
	} catch {
		return null;
	}
}

class Auth {
	ready = $state(false);
	session = $state<Session | null>(null);
	member = $state<Member | null>(null);
	household = $state<Household | null>(null);

	get email() {
		return this.session?.user.email ?? '';
	}

	async init() {
		if (!supabase) {
			this.ready = true;
			return;
		}
		const { data } = await supabase.auth.getSession();
		this.session = data.session;
		await this.loadMembership();
		this.ready = true;
		supabase.auth.onAuthStateChange((_event, session) => {
			const same = !!session && session.user.id === this.session?.user.id && !!this.member;
			this.session = session;
			// Los van deze melding: Supabase kan anders op zichzelf blijven wachten.
			if (!same) setTimeout(() => this.loadMembership(), 0);
		});
	}

	async loadMembership() {
		if (!supabase || !this.session) {
			this.member = null;
			this.household = null;
			return;
		}
		const uid = this.session.user.id;
		const { data, error } = await supabase
			.from('members')
			.select('id, household_id, name, role, households(id, name)')
			.eq('user_id', this.session.user.id)
			.maybeSingle();
		if (error) {
			// Geen internet of een storing: verder met wat we al wisten, zodat de lijst ook offline werkt.
			if (this.member) return;
			const known = readKnown(uid);
			this.member = known?.member ?? null;
			this.household = known?.household ?? null;
			return;
		}
		if (data) {
			const { households, ...m } = data as Member & { households: Household | Household[] };
			this.member = m;
			this.household = Array.isArray(households) ? households[0] : households;
			try {
				localStorage.setItem(KNOWN, JSON.stringify({ uid, member: this.member, household: this.household }));
			} catch {
				/* niets */
			}
		} else {
			this.member = null;
			this.household = null;
		}
	}

	/** Stuurt een 6-cijferige code. Nieuwe accounts alleen via een uitnodiging of aanmaaklink. */
	async sendCode(email: string, allowNewAccount = false) {
		if (!supabase) throw new Error('Nog geen database gekoppeld.');
		const { error } = await supabase.auth.signInWithOtp({
			email,
			// Valt de mail toch als link uit, dan komt die terug op deze pagina en logt je daar in.
			options: { shouldCreateUser: allowNewAccount, emailRedirectTo: location.href.split('#')[0] }
		});
		if (error) throw error;
	}

	async verifyCode(email: string, token: string) {
		if (!supabase) throw new Error('Nog geen database gekoppeld.');
		const { error } = await supabase.auth.verifyOtp({ email, token, type: 'email' });
		if (error) throw error;
		await this.loadMembership();
	}

	async signOut() {
		await supabase?.auth.signOut();
		this.session = null;
		this.member = null;
		this.household = null;
	}
}

export const auth = new Auth();

/** Zet Supabase-foutmeldingen om naar begrijpelijk Nederlands. */
/** Tekst uit een fout. Supabase geeft databasefouten als gewoon object terug, niet als Error. */
export function errorText(e: unknown): string {
	if (typeof e === 'string') return e;
	const m = (e as { message?: unknown } | null)?.message;
	return typeof m === 'string' && m ? m : 'Er ging iets mis. Probeer het opnieuw.';
}

export function friendlyError(e: unknown): string {
	const msg = errorText(e);
	if (/jwt expired|session.*(missing|not found)/i.test(msg)) return 'Je bent uitgelogd. Sluit de app, open hem opnieuw en log weer in.';
	if (/signups not allowed|user not found/i.test(msg))
		return 'Dit e-mailadres is nog niet uitgenodigd. Vraag iemand uit je huishouden om een uitnodiging.';
	if (/(token|otp|code|link).*(expired|invalid)|(expired|invalid).*(token|otp|code|link)/i.test(msg)) return 'De code klopt niet of is verlopen. Vraag een nieuwe code aan.';
	if (/rate limit|too many/i.test(msg)) return 'Even geduld: je hebt te vaak een code gevraagd. Probeer het over een minuut opnieuw.';
	if (/fetch|network/i.test(msg)) return 'Geen verbinding. Controleer je internet en probeer het opnieuw.';
	return msg;
}
