/** De vraag "Restjes over?" na Gekookt in één tik. left = de restjes die er al voor klaarstaan. */
export type LeftAsk = { id: string; date: string; left: string | null; done: boolean };

/** Alleen wat klopt, en alleen van de laatste dagen: daarna vragen we het niet meer. */
export function readAsks(raw: string | null, from: string): LeftAsk[] {
	try {
		const v = JSON.parse(raw ?? '[]') as unknown;
		if (!Array.isArray(v)) return [];
		return v.filter((x): x is LeftAsk => typeof x?.id === 'string' && typeof x.date === 'string' && x.date >= from && (x.left === null || typeof x.left === 'string') && typeof x.done === 'boolean');
	} catch {
		return [];
	}
}
/** De keuzes: nee, en één tot vier porties. Wat er al staat hoort er altijd bij. */
export const leftChoices = (now: number) => [...new Set([0, 1, 2, 3, 4, now])].sort((a, b) => a - b).slice(0, 6);
