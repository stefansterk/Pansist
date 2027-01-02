/** Zo lang na etenstijd is het eten bijna zeker al gekookt. */
const AFTER_DINNER_MS = 2 * 3600_000;
/** Wie net begonnen is, kookt nog, hoe laat het ook is. */
const COOKING_MS = 2 * 3600_000;

/** Is 'Gekookt' nu logischer dan 'Start koken'? Ruim na etenstijd wel, tenzij er net iemand begonnen is. */
export function likelyCooked(dinnerTime: string, now: Date, cookingAt?: string | null): boolean {
	const [h, m] = dinnerTime.split(':').map(Number);
	const dinner = new Date(now);
	dinner.setHours(h, m, 0, 0);
	if (now.getTime() < dinner.getTime() + AFTER_DINNER_MS) return false;
	return !cookingAt || now.getTime() - Date.parse(cookingAt) >= COOKING_MS;
}
