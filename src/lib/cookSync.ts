import type { RealtimeChannel } from '@supabase/supabase-js';
import type { Items } from './cookShare';
import { limits, reach } from './reach';
import { supabase } from './supabase';
import { timers } from './timers.svelte';

/**
 * Houdt het koken gelijk op alle toestellen in huis. Koken wacht hier nooit op: zonder internet blijft alles op dit toestel werken,
 * en gaat het later alsnog mee.
 */
class CookSync {
	private household = '';
	private channel: RealtimeChannel | null = null;
	private soon: ReturnType<typeof setTimeout> | undefined;
	private running = false;
	private again = false;
	/** De database kent dit nog niet: dan werkt koken zoals voorheen, per toestel. */
	private off = false;

	start(hh: string) {
		if (!supabase || this.household === hh) return;
		this.stop();
		this.household = hh;
		timers.onChange = () => this.later();
		void this.flush();
	}
	stop() {
		clearTimeout(this.soon);
		this.soon = undefined;
		this.household = '';
		this.off = false;
		this.channel?.unsubscribe();
		this.channel = null;
		timers.onChange = () => {};
	}
	/** Even bundelen: een tik verandert soms meerdere timers. */
	private later() {
		clearTimeout(this.soon);
		this.soon = setTimeout(() => void this.flush(), 150);
	}
	/** Weer in beeld of weer bereik. Kookt dit toestel niet mee, dan hoeft het niet. */
	wake() {
		if (this.household && timers.busy) void this.flush();
	}
	/** Eigen wijzigingen versturen en de stand van de rest ophalen. */
	async flush(): Promise<void> {
		const hh = this.household;
		if (!supabase || !hh || this.off) return;
		if (this.running) {
			this.again = true;
			return;
		}
		this.running = true;
		this.again = false;
		try {
			const out = timers.outgoing();
			const from = Date.now();
			const data = await reach(async (signal) => {
				const r = await supabase!.rpc('cook_sync', { p_changes: out }).abortSignal(signal);
				if (r.error?.code === 'PGRST202' && this.household === hh) this.off = true;
				return r;
			}, limits.queue);
			if (this.household !== hh) return;
			const got = data as { now: number; rows: Record<string, Items> };
			// Duurde het lang, dan weten we niet wanneer de server keek.
			if (Date.now() - from < 2000) timers.setSkew(got.now - (from + Date.now()) / 2);
			timers.sent(out);
			for (const [rid, items] of Object.entries(got.rows)) timers.receive(rid, items);
			timers.keep(Object.keys(got.rows));
			this.listen(hh);
		} catch {
			/* geen bereik: het staat bewaard en gaat mee bij de volgende poging */
		} finally {
			this.running = false;
			if (this.again) void this.flush();
		}
	}
	/** Een eigen kanaal, pas als de tabel er zeker is: een fout hier mag de rest van de app niet stilleggen. */
	private listen(hh: string) {
		if (this.channel || !supabase) return;
		this.channel = supabase
			.channel(`cook-${hh}`)
			.on('postgres_changes', { event: '*', schema: 'public', table: 'cook_progress', filter: `household_id=eq.${hh}` }, (ev) => {
				const row = ev.new as { recipe_id?: string; items?: Items };
				if (this.household === hh && row.recipe_id && row.items) timers.receive(row.recipe_id, row.items);
			})
			// Ook na het herstellen van de verbinding: ophalen wat er intussen gemist is.
			.subscribe((status) => { if (status === 'SUBSCRIBED') this.wake(); });
	}
}
export const cookSync = new CookSync();
