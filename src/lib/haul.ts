/**
 * Waar je de boodschappen haalde die je nu scant. Eén keer kiezen is genoeg voor een hele tas; een uur na de
 * laatste scan vergeet de app het weer, zodat de volgende tas niet ongemerkt bij de verkeerde winkel komt.
 */
const KEY = 'pansist-waar-gehaald';
export const HAUL_MS = 60 * 60 * 1000;

/** De onthouden winkel, of '' als die te oud, onleesbaar of niet meer van jullie is. */
export function readHaul(raw: string | null, now: number, storeIds: string[]): string {
	try {
		const v = JSON.parse(raw ?? 'null') as { id?: unknown; at?: unknown } | null;
		if (typeof v?.id !== 'string' || typeof v.at !== 'number') return '';
		const age = now - v.at;
		return age >= 0 && age < HAUL_MS && storeIds.includes(v.id) ? v.id : '';
	} catch {
		return '';
	}
}

/** Welke winkel een nieuw product krijgt. Een huismerk zegt het zeker; daarna wat je zelf koos; dan pas een gok. */
export const newStore = (o: { brand?: string | null; chosen?: string | null; guess?: string | null }): string | null => o.brand || o.chosen || o.guess || null;

export function loadHaul(storeIds: string[]): string {
	try {
		return readHaul(localStorage.getItem(KEY), Date.now(), storeIds);
	} catch {
		return '';
	}
}
export function saveHaul(id: string) {
	try {
		if (id) localStorage.setItem(KEY, JSON.stringify({ id, at: Date.now() }));
		else localStorage.removeItem(KEY);
	} catch {
		/* geen opslag: dan geldt het alleen voor deze scan */
	}
}

/** Wat het productvenster moet weten van een scan. store: '' als er geen winkel gekozen is. */
export type Scanned = { store: string; /** De voorraad is al bijgewerkt. */ added: boolean; /** De prijs is nog niet bekend uit de code zelf. */ price: boolean };

/** Opnieuw naar de prijs vragen? Niet als je hem de afgelopen week nog bewaarde. */
export const priceDue = (last: string | null, today: string): boolean => !last || Date.parse(today) - Date.parse(last) >= 7 * 86_400_000;

/** '1,29', '€ 1.29' of '2' naar een bedrag, of null als het geen prijs is. */
export function readPrice(text: string): number | null {
	const s = text.replace('€', '').trim().replace(',', '.');
	if (!/^\d{1,3}(\.\d{0,2})?$/.test(s)) return null;
	return Number(s) > 0 ? Number(s) : null;
}
