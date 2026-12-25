import type { Session } from '@supabase/supabase-js';
import { supabase } from './supabase';

export type Member = { id: string; household_id: string; name: string; role: 'beheerder' | 'lid' };
export type Household = { id: string; name: string };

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
		supabase.auth.onAuthStateChange(async (_event, session) => {
			this.session = session;
			await this.loadMembership();
		});
	}

	async loadMembership() {
		if (!supabase || !this.session) {
			this.member = null;
			this.household = null;
			return;
		}
		const { data } = await supabase
			.from('members')
			.select('id, household_id, name, role, households(id, name)')
			.eq('user_id', this.session.user.id)
			.maybeSingle();
		if (data) {
			const { households, ...m } = data as Member & { households: Household | Household[] };
			this.member = m;
			this.household = Array.isArray(households) ? households[0] : households;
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
export function friendlyError(e: unknown): string {
	const msg = e instanceof Error ? e.message : String(e);
	if (/signups not allowed|user not found/i.test(msg))
		return 'Dit e-mailadres is nog niet uitgenodigd. Vraag iemand uit je huishouden om een uitnodiging.';
	if (/expired|invalid/i.test(msg)) return 'De code klopt niet of is verlopen. Vraag een nieuwe code aan.';
	if (/rate limit|too many/i.test(msg)) return 'Even geduld: je hebt te vaak een code gevraagd. Probeer het over een minuut opnieuw.';
	if (/fetch|network/i.test(msg)) return 'Geen verbinding. Controleer je internet en probeer het opnieuw.';
	return msg;
}
