/**
 * Waar je de knoppen wilt hebben. Geldt per telefoon: de een houdt hem links vast, de ander rechts.
 *   low   zoeken, filteren, winkel kiezen, terug en sluiten staan onderin, binnen bereik van je duim
 *   left  de knoppen die je het meest gebruikt staan aan de linkerkant
 */
const KEY = 'pansist-bediening';
export type Place = 'onder' | 'boven';
export type Hand = 'rechts' | 'links';

export function readControls(raw: string | null): { place: Place; hand: Hand } {
	let v: { place?: unknown; hand?: unknown } | null = null;
	try {
		v = JSON.parse(raw ?? 'null');
	} catch {
		/* onleesbaar: dan de standaard */
	}
	return { place: v?.place === 'boven' ? 'boven' : 'onder', hand: v?.hand === 'links' ? 'links' : 'rechts' };
}

class Controls {
	place = $state<Place>('onder');
	hand = $state<Hand>('rechts');
	/** Hoeveel balken er nu onderin staan; de rest van de app houdt daar ruimte voor vrij. */
	docks = $state(0);

	constructor() {
		if (typeof localStorage === 'undefined') return;
		let raw: string | null = null;
		try {
			raw = localStorage.getItem(KEY);
		} catch {
			/* opslag uitgeschakeld */
		}
		({ place: this.place, hand: this.hand } = readControls(raw));
	}
	get low() {
		return this.place === 'onder';
	}
	get left() {
		return this.hand === 'links';
	}
	set(v: { place?: Place; hand?: Hand }) {
		if (v.place) this.place = v.place;
		if (v.hand) this.hand = v.hand;
		try {
			localStorage.setItem(KEY, JSON.stringify({ place: this.place, hand: this.hand }));
		} catch {
			/* geldt dan tot je de app sluit */
		}
	}
}
export const controls = new Controls();
