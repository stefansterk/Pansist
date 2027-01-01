/** Laatste bekende gegevens per huishouden in de browser, zodat de app ook zonder internet iets laat zien. */
const key = (name: string, hh: string) => `pansist:${name}:${hh}`;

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

/** Zoveel acties wachten er op deze telefoon nog op internet, over alle huishoudens. Zie pending in shopping. */
export function waitingCount(): number {
	try {
		return Object.keys(localStorage).filter((k) => k.startsWith('pansist:pending:')).reduce((n, k) => n + JSON.parse(localStorage.getItem(k) ?? '[]').length, 0);
	} catch {
		return 0;
	}
}

/** Let op: wist ook wat er nog wacht op internet (zie waitingCount). */
export function clearSnapshots() {
	try {
		Object.keys(localStorage).filter((k) => k.startsWith('pansist:')).forEach((k) => localStorage.removeItem(k));
	} catch {
		/* niets */
	}
}
