import { auth } from './auth.svelte';
import { supabase } from './supabase';

export type AiApp = 'claude' | 'chatgpt' | 'anders';
export const AI_APPS: { id: AiApp; name: string }[] = [
	{ id: 'claude', name: 'Claude' },
	{ id: 'chatgpt', name: 'ChatGPT' },
	{ id: 'anders', name: 'Andere app' }
];

/** Vraag met de verwijzing naar Pansist erbij, zodat de AI weet waar hij moet kijken. */
export const withPansist = (q: string) => `Gebruik mijn Pansist-koppeling. ${q.trim()}`;

/** Adres dat de AI-app opent met de vraag klaargezet; null als alleen kopiëren kan. */
export function askUrl(app: AiApp, q: string): string | null {
	const t = encodeURIComponent(q);
	if (app === 'claude') return `https://claude.ai/new?q=${t}`;
	if (app === 'chatgpt') return `https://chatgpt.com/?q=${t}`;
	return null;
}

/** "Vraag je AI": de keuze per persoon staat bij het account, dus ook op een ander apparaat. */
class Ai {
	/** Of er een sleutel is gemaakt; null = nog niet bekend. */
	linked = $state<boolean | null>(null);
	/** Net een vraag gesteld: bij terugkomst de gegevens verversen. */
	asked = false;

	get button(): boolean {
		return auth.session?.user.user_metadata?.ai_button !== false;
	}
	get app(): AiApp {
		const a = auth.session?.user.user_metadata?.ai_app;
		return a === 'chatgpt' || a === 'anders' ? a : 'claude';
	}
	async save(p: { ai_button?: boolean; ai_app?: AiApp }) {
		if (!supabase) return;
		const { data, error } = await supabase.auth.updateUser({ data: p });
		if (error) throw error;
		if (auth.session && data.user) auth.session = { ...auth.session, user: data.user };
	}
	async check() {
		if (!supabase) return;
		const { data, error } = await supabase.from('mcp_keys').select('id').limit(1);
		if (!error) this.linked = (data ?? []).length > 0;
	}
}
export const ai = new Ai();
