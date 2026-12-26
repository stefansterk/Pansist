import type { RealtimeChannel } from '@supabase/supabase-js';

/**
 * Wat op een ander apparaat (of via de eigen AI) is verwijderd, ook hier meteen weghalen.
 * Een melding van een verwijderde regel bevat alleen het id. Een filter op huishouden houdt die melding
 * daarom altijd tegen, dus luisteren we hiervoor zonder filter. Een id dat we niet kennen, slaan we over.
 */
export function onDeleted(channel: RealtimeChannel, tables: Record<string, (id: string) => void>): RealtimeChannel {
	for (const [table, remove] of Object.entries(tables)) {
		channel.on('postgres_changes', { event: 'DELETE', schema: 'public', table }, (ev) => {
			const id = (ev.old as { id?: string }).id;
			if (id) remove(id);
		});
	}
	return channel;
}

/** Zonder deze regel; dezelfde lijst als hij er niet in stond, zodat er niets opnieuw getekend wordt. */
export const without = <T extends { id: string }>(list: T[], id: string): T[] => (list.some((x) => x.id === id) ? list.filter((x) => x.id !== id) : list);
