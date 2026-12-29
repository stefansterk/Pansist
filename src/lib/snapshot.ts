/** Laatste bekende gegevens per huishouden in de browser, zodat de app ook zonder internet iets laat zien. */
const key = (name: string, hh: string) => `pansist:${name}:${hh}`;

/** Geeft de server na zoveel ms nog geen antwoord, dan toont de app alvast de laatst bekende gegevens. */
export const SLOW_MS = 1200;

export function saveSnapshot(name: string, hh: string, data: unknown) {
	try {
		localStorage.setItem(key(name, hh), JSON.stringify({ at: Date.now(), data }));
	} catch {
		/* opslag vol of uitgeschakeld */
	}
}

export function readSnapshot<T>(name: string, hh: string): { at: number; data: T } | null {
	try {
		const raw = localStorage.getItem(key(name, hh));
		return raw ? JSON.parse(raw) : null;
	} catch {
		return null;
	}
}

export function clearSnapshots() {
	try {
		Object.keys(localStorage).filter((k) => k.startsWith('pansist:')).forEach((k) => localStorage.removeItem(k));
	} catch {
		/* niets */
	}
}
