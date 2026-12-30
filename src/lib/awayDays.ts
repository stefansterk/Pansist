/** Weekritme: op welke dagen er meestal niet thuis gegeten wordt. */
export type PastDinner = { date: string; kind: string; skipped?: boolean | null };
export type Away = { away: number; of: number };

/** Zoveel weken terug kijken we: lang genoeg voor een patroon, kort genoeg om een nieuw ritme op te merken. */
export const RHYTHM_DAYS = 70;
const weekday = (iso: string) => new Date(iso + 'T12:00:00').getDay();

/**
 * Per weekdag (0 = zondag) hoe vaak er "uit eten" of "geen avondeten" stond, alleen als dat een gewoonte is: minstens drie
 * keer, en vaker wel dan niet. Dagen waar niets bij stond tellen niet mee: die zeggen niet of er gekookt is.
 */
export function awayDays(rows: PastDinner[]): Map<number, Away> {
	const all = new Map<number, Away>();
	const seen = new Set<string>();
	for (const r of rows) {
		if (r.skipped || seen.has(r.date)) continue;
		seen.add(r.date);
		const x = all.get(weekday(r.date)) ?? { away: 0, of: 0 };
		x.of++;
		if (r.kind === 'uit' || r.kind === 'geen') x.away++;
		all.set(weekday(r.date), x);
	}
	return new Map([...all].filter(([, x]) => x.away >= 3 && x.away / x.of >= 0.6));
}
export const awayOn = (days: Map<number, Away>, iso: string): Away | null => days.get(weekday(iso)) ?? null;
