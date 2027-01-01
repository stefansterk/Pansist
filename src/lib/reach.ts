/** Hoe lang een actie op antwoord wacht, in milliseconden. Direct na een tik kort, want dan kijk je ernaar; in de wachtrij langer. */
export const limits = { direct: 8000, queue: 20_000 };

/** Geen antwoord: geen bereik, te traag, of een storing bij de server. Later opnieuw proberen heeft zin. */
export class NoReach extends Error {}

type Answer = { data: unknown; error: { message: string; code?: string } | null; status: number };

/** Nog niet ingelogd, te druk, een storing, of een functie die de database (nog) niet kent: dat ligt niet aan wat er gevraagd werd. */
const later = ({ error, status }: Answer) => status === 0 || status === 401 || status === 404 || status === 408 || status === 429 || status >= 500 || /^(40|53|57)/.test(error?.code ?? '');

/**
 * Doet een verzoek met een tijdslimiet. Een telefoon denkt soms dat hij internet heeft terwijl er niets doorkomt, en dan blijft een
 * verzoek eindeloos hangen. Na de limiet is niet zeker of de database het verwerkt heeft: herhaal het alleen als dat veilig kan.
 */
export async function reach(ask: (signal: AbortSignal) => PromiseLike<Answer>, ms: number): Promise<unknown> {
	const stop = new AbortController();
	let timer: ReturnType<typeof setTimeout> | undefined;
	const limit = new Promise<never>((_, no) => {
		timer = setTimeout(() => {
			no(new NoReach('Failed to fetch: geen antwoord binnen de tijdslimiet'));
			stop.abort();
		}, ms);
	});
	try {
		// Ook het vernieuwen van de inlog valt zo onder de limiet; dat gebeurt nog voor het eigenlijke verzoek.
		const got = await Promise.race([Promise.resolve(ask(stop.signal)), limit]);
		if (got.error) throw later(got) ? new NoReach(got.error.message) : got.error;
		return got.data;
	} finally {
		clearTimeout(timer);
	}
}
