/** Rijen per sleutel. Zelf gemaakt, want Map.groupBy kennen oudere telefoons niet. */
export function groupBy<T>(list: Iterable<T>, key: (x: T) => string): Map<string, T[]> {
	const out = new Map<string, T[]>();
	for (const x of list) {
		const k = key(x);
		const had = out.get(k);
		if (had) had.push(x);
		else out.set(k, [x]);
	}
	return out;
}
