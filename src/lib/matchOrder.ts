const plain = (s: string) => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');

/** Filteren en op volgorde: eerst wat ermee begint, dan een woord dat ermee begint, dan de rest. Bij gelijke stand blijft de volgorde staan. */
export function matching<T>(list: T[], query: string, name: (x: T) => string, more: (x: T) => string = () => ''): T[] {
	const q = plain(query.trim());
	if (!q) return list;
	const rank = (x: T) => {
		const n = plain(name(x));
		return n.startsWith(q) ? 0 : n.split(/[^a-z0-9]+/).some((w) => w.startsWith(q)) ? 1 : n.includes(q) ? 2 : 3;
	};
	return list
		.filter((x) => plain(`${name(x)} ${more(x)}`).includes(q))
		.map((x) => ({ x, r: rank(x) }))
		.sort((a, b) => a.r - b.r)
		.map((y) => y.x);
}
