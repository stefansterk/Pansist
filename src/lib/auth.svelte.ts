import { isAuthRetryableFetchError, type Session } from '@supabase/supabase-js';
import { household, keptSession, supabase } from './supabase';

export type Member = { id: string; household_id: string; name: string; role: 'beheerder' | 'lid' | 'lijst' };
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
	/** Alle huishoudens waar je bij hoort. */
	households = $state<Household[]>([]);

	get email() {
		return this.session?.user.email ?? '';
	}

	async init() {
		if (!supabase) {
			this.ready = true;
			return;
		}
		// Eerder ingelogd op deze telefoon: meteen openen met wat we al wisten, en op de achtergrond nakijken of het nog klopt.
		const kept = /access_token|[?&]code=/.test(location.hash + location.search) ? null : keptSession();
		const known = kept && readKnown(kept.user.id);
		if (kept && known && (!household.id || household.id === known.household.id)) {
			this.session = kept;
			household.id = known.household.id;
			this.member = known.member;
			this.household = known.household;
			this.households = [known.household];
			this.ready = true;
		}
		const { data, error } = await supabase.auth.getSession();
		// Geen bereik terwijl de inlog vernieuwd moet worden: ingelogd blijven, de app probeert het zelf opnieuw.
		if (data.session || !(this.session && isAuthRetryableFetchError(error))) {
			if (!data.session && this.member) this.onSwitch();
			this.session = data.session;
			await this.loadMembership();
		}
		this.ready = true;
		supabase.auth.onAuthStateChange((event, session) => {
			if (event === 'INITIAL_SESSION' && !session && this.session) return;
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
		const { data, error } = await supabase.rpc('my_households');
		if (error) {
			// Geen internet of een storing: verder met wat we al wisten, zodat de lijst ook offline werkt.
			if (this.member) return;
			const known = readKnown(uid);
			this.member = known?.member ?? null;
			this.household = known?.household ?? null;
			this.households = known ? [known.household] : [];
			return;
		}
		const list = data as { id: string; name: string; role: Member['role']; member_id: string; member_name: string }[];
		this.households = list.map((h) => ({ id: h.id, name: h.name }));
		const h = list.find((x) => x.id === household.id) ?? list[0];
		if (!h) {
			if (this.member) this.onSwitch();
			household.id = '';
			this.member = null;
			this.household = null;
			return;
		}
		if (this.member && this.member.household_id !== h.id) this.onSwitch();
		household.id = h.id;
		// Alleen als er iets anders is: anders rekenen alle schermen zich voor niets opnieuw uit.
		const m = this.member;
		if (!m || m.id !== h.member_id || m.name !== h.member_name || m.role !== h.role) this.member = { id: h.member_id, household_id: h.id, name: h.member_name, role: h.role };
		if (this.household?.id !== h.id || this.household.name !== h.name) this.household = { id: h.id, name: h.name };
		try {
			localStorage.setItem(KNOWN, JSON.stringify({ uid, member: this.member, household: this.household }));
		} catch {
			/* niets */
		}
	}

	/** Wordt aangeroepen vóór het wisselen, zodat er niets van het vorige huishouden blijft staan. */
	onSwitch: () => void = () => {};

	/** Naar een ander eigen huishouden. */
	async switchTo(id: string) {
		if (id === household.id) return;
		this.onSwitch();
		this.member = null;
		household.id = id;
		await this.loadMembership();
	}

	/** Alles in het huishouden wijzigen, of alleen boodschappen doen? */
	get canEdit() {
		return this.member?.role !== 'lijst';
	}

	/** Stuurt een 6-cijferige code. Nieuwe accounts alleen via een uitnodiging of aanmaaklink. */
	async sendCode(email: string, allowNewAccount = false, captchaToken = '') {
		if (!supabase) throw new Error('Nog geen database gekoppeld.');
		const { error } = await supabase.auth.signInWithOtp({
			email,
			// Valt de mail toch als link uit, dan komt die terug op deze pagina en logt je daar in.
			options: { shouldCreateUser: allowNewAccount, emailRedirectTo: location.href.split('#')[0], ...(captchaToken ? { captchaToken } : {}) }
		});
		if (error) throw error;
	}

	async verifyCode(email: string, token: string) {
		if (!supabase) throw new Error('Nog geen database gekoppeld.');
		const { error } = await supabase.auth.verifyOtp({ email, token, type: 'email' });
		if (error) throw error;
		await this.loadMembership();
	}

	/** Met vingerafdruk of gezicht. Geeft false als iemand het venster zelf sluit. */
	async passkey(captchaToken = ''): Promise<boolean> {
		if (!supabase) throw new Error('Nog geen database gekoppeld.');
		const { error } = await supabase.auth.signInWithPasskey(captchaToken ? { options: { captchaToken } } : undefined);
		if (error) {
			if (/NotAllowed|Abort|not allowed|timed out/i.test(`${error.name} ${error.message}`)) return false;
			throw error;
		}
		const { data } = await supabase.auth.getSession();
		this.session = data.session;
		await this.loadMembership();
		return true;
	}

	async signOut() {
		// Alleen dit apparaat; andere apparaten uitloggen kan apart bij Huishouden en account.
		await supabase?.auth.signOut({ scope: 'local' });
		this.session = null;
		this.member = null;
		this.household = null;
		this.households = [];
		household.id = '';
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
	if (/captcha/i.test(msg)) return 'De controle tegen robots lukte niet. Herlaad de pagina en probeer het opnieuw.';
	if (/webauthn|passkey/i.test(msg)) return 'Inloggen met vingerafdruk of gezicht lukte niet. Gebruik een code per mail.';
	if (/rate limit|too many/i.test(msg)) return 'Even geduld: je hebt te vaak een code gevraagd. Probeer het over een minuut opnieuw.';
	if (/only_list/.test(msg)) return 'Jij kunt hier alleen de boodschappenlijst gebruiken. Vraag de beheerder als je meer nodig hebt.';
	if (/store_other_household/.test(msg)) return 'Deze winkel bestaat niet meer.';
	if (/product_other_household/.test(msg)) return 'Dit product bestaat niet meer.';
	if (/not_a_member/.test(msg)) return 'Je hoort niet (meer) bij dit huishouden. Sluit de app en open hem opnieuw.';
	if (/fetch|network/i.test(msg)) return 'Geen verbinding. Controleer je internet en probeer het opnieuw.';
	return msg;
}
