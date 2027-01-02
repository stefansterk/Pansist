/**
 * Het rekenwerk van de kooktimers. Alles gaat uit van het tijdstip waarop een timer klaar is, niet van aftellen:
 * zo klopt hij ook als de app dicht is geweest. Tijden in milliseconden, duur in seconden.
 *
 * Een timer staat in een van vier standen:
 * - loopt: end is gezet
 * - gepauzeerd: left is gezet
 * - gepland: goal (samen klaar met die timer) of fixed (samen klaar om dat tijdstip); de tijd gaat pas in als je hem start
 * - wacht: after is gezet; begint vanzelf zodra die timer klaar gemeld is, zoals rusten na het braden
 */
export type Timer = {
	id: string;
	name: string;
	/** Het recept en de stap waar hij bij hoort, of null bij een eigen timer. */
	rid: string | null;
	step: number | null;
	n: number;
	/** Hoeveel tijden die stap heeft: zijn ze allemaal geweest, dan is de stap klaar. */
	of?: number;
	/** De hele duur in seconden, met wat er later bij of af is gegaan. */
	total: number;
	end: number | null;
	left: number | null;
	goal: string | null;
	fixed: number | null;
	after: string | null;
	/** Het geluid is weggetikt voor deze eindtijd. Komt er tijd bij, dan gaat hij straks gewoon weer af. */
	seen?: number;
};
export type New = Pick<Timer, 'id' | 'name' | 'rid' | 'step' | 'n' | 'of' | 'total'>;

const HOUR = 3600_000;
const blank = { end: null, left: null, goal: null, fixed: null, after: null };
/** Meer schakels achter elkaar komt niet voor; zo blijft een kapotte verwijzing in een rondje niet hangen. */
const DEEP = 10;
const find = (list: Timer[], id: string | null) => list.find((t) => t.id === id);

export const active = (t: Timer) => t.end !== null || t.left !== null;
export const planned = (t: Timer) => !active(t) && (t.goal !== null || t.fixed !== null);
export const waiting = (t: Timer) => !active(t) && t.after !== null;
export const overdue = (t: Timer, now: number) => t.end !== null && t.end <= now;

/** Wat er nog op de klok staat; onder nul als de tijd om is. */
export function leftOf(t: Timer, now: number): number {
	return t.end !== null ? t.end - now : (t.left ?? t.total * 1000);
}

/** Wanneer deze timer zelf klaar is. Is de tijd al om, dan telt nu: het eten staat er nog op. */
export function endOf(list: Timer[], t: Timer, now: number, deep = 0): number {
	if (deep > DEEP) return now;
	if (t.end !== null) return Math.max(t.end, now);
	if (t.left !== null) return now + t.left;
	const parent = find(list, t.after);
	if (parent) return endOf(list, parent, now, deep + 1) + t.total * 1000;
	const begin = beginOf(list, t, now, deep + 1);
	return Math.max(begin, now) + t.total * 1000;
}

/** Wanneer het echt op tafel kan: met het rusten erbij. */
export function doneOf(list: Timer[], t: Timer, now: number, deep = 0): number {
	if (deep > DEEP) return now;
	return Math.max(endOf(list, t, now, deep + 1), ...list.filter((x) => x.after === t.id).map((x) => doneOf(list, x, now, deep + 1)));
}

/** Hoeveel er na deze timer nog achteraan komt. */
const tail = (list: Timer[], id: string, seen: string[] = []): number =>
	seen.includes(id) ? 0 : Math.max(0, ...list.filter((x) => x.after === id).map((x) => x.total * 1000 + tail(list, x.id, [...seen, id])));

/** Wanneer een geplande timer moet beginnen om tegelijk klaar te zijn. Kan in het verleden liggen: dan is het nu tijd. */
export function beginOf(list: Timer[], t: Timer, now: number, deep = 0): number {
	const goal = find(list, t.goal);
	const at = goal ? doneOf(list, goal, now, deep + 1) : (t.fixed ?? now + t.total * 1000);
	return at - t.total * 1000 - tail(list, t.id);
}

/** Wanneer alles klaar is, of null als er niets loopt. */
export function allDone(list: Timer[], now: number): number | null {
	return list.length ? Math.max(...list.map((t) => endOf(list, t, now))) : null;
}

/** Wat er loopt op volgorde van starten, daarna wat er nog komt. Zo blijft elke klok op zijn plek. */
export function inOrder(list: Timer[], now: number): Timer[] {
	const at = (t: Timer) => (t.after ? endOf(list, t, now) - t.total * 1000 : beginOf(list, t, now));
	return [...list.filter(active), ...list.filter((t) => !active(t)).sort((a, b) => at(a) - at(b))];
}

/** Starten. Stond hij al gepland, dan gaat hij nu lopen; loopt hij al, dan verandert er niets. */
export function start(list: Timer[], t: New, now: number): Timer[] {
	const had = find(list, t.id);
	if (had && active(had)) return list;
	return [...list.filter((x) => x.id !== t.id), { ...blank, ...(had ?? t), goal: null, fixed: null, after: null, end: now + (had ?? t).total * 1000 }];
}

/** Plannen: tegelijk klaar met de timer goal. */
export function plan(list: Timer[], t: New, goal: string): Timer[] {
	const had = find(list, t.id);
	if ((had && active(had)) || !find(list, goal) || goal === t.id) return list;
	return [...list.filter((x) => x.id !== t.id), { ...blank, ...t, goal }];
}

/** Erachteraan: begint vanzelf als de timer after klaar is. */
export function follow(list: Timer[], t: New, after: string): Timer[] {
	const had = find(list, t.id);
	if ((had && active(had)) || !find(list, after) || after === t.id) return list;
	return [...list.filter((x) => x.id !== t.id), { ...blank, ...t, after }];
}

/** Klaar, of weg. Wat erachteraan kwam begint nu, en wat tegelijk klaar moest zijn houdt zijn tijdstip. */
export function stop(list: Timer[], id: string, now: number): Timer[] {
	const t = find(list, id);
	if (!t) return list;
	const next = list.filter((x) => x.after === id);
	const heir = [...next].sort((a, b) => b.total - a.total)[0];
	// Alleen wat echt liep, zet het rusten in gang. Haal je iets weg dat nog moest beginnen, dan gaat het vervolg mee.
	const ran = active(t);
	const gone = new Set([id, ...(ran ? [] : followers(list, id))]);
	return list
		.filter((x) => !gone.has(x.id))
		.map((x) => {
			if (x.after === id) return { ...x, after: null, end: now + x.total * 1000 };
			if (x.goal !== null && gone.has(x.goal)) return ran && heir ? { ...x, goal: heir.id } : { ...x, goal: null, fixed: doneOf(list, t, now) };
			return x;
		});
}
function followers(list: Timer[], id: string, seen: string[] = []): string[] {
	return list.filter((x) => x.after === id && !seen.includes(x.id)).flatMap((x) => [x.id, ...followers(list, x.id, [...seen, id, x.id])]);
}

/** Tijd erbij of eraf. Is de tijd al om, dan telt erbij vanaf nu. Er gaat nooit meer af dan er nog op staat. */
export function add(list: Timer[], id: string, seconds: number, now: number): Timer[] {
	return list.map((t) => {
		if (t.id !== id) return t;
		if (!active(t)) return { ...t, total: Math.max(60, t.total + seconds) };
		const had = leftOf(t, now);
		const left = had <= 0 ? Math.max(had, seconds * 1000) : Math.max(0, had + seconds * 1000);
		const total = had <= 0 ? (seconds > 0 ? seconds : t.total) : Math.max(1, t.total + Math.round((left - had) / 1000));
		return t.end !== null ? { ...t, total, end: now + left } : { ...t, total, left };
	});
}

/** Pauze en weer verder. Een timer die al om is, kun je niet pauzeren. */
export function pause(list: Timer[], id: string, now: number): Timer[] {
	return list.map((t) => {
		if (t.id !== id || !active(t)) return t;
		if (t.left !== null) return { ...t, left: null, end: now + t.left };
		return t.end! > now ? { ...t, end: null, left: t.end! - now } : t;
	});
}

/** Een uur na afloop is hij vergeten: weg ermee, met wat erachteraan kwam. Geeft dezelfde lijst terug als er niets te doen is. */
export function tidy(list: Timer[], now: number): Timer[] {
	let out = list;
	for (const t of list)
		if (t.end !== null && t.end < now - HOUR) {
			const gone = new Set([t.id, ...followers(out, t.id)]);
			out = out.filter((x) => !gone.has(x.id)).map((x) => (x.goal !== null && gone.has(x.goal) ? { ...x, goal: null, fixed: t.end } : x));
		}
	// Iets plannen waar het tijdstip al een uur voorbij is, heeft ook geen zin meer.
	const old = out.filter((t) => t.fixed !== null && !active(t) && t.fixed < now - HOUR);
	return old.length ? out.filter((t) => !old.includes(t)) : out;
}

/** De timer waar een stap van zoveel seconden tegelijk mee klaar kan zijn: degene die het laatst klaar is. */
export function goalFor(list: Timer[], seconds: number, now: number): Timer | null {
	const best = list.filter(active).sort((a, b) => doneOf(list, b, now) - doneOf(list, a, now))[0];
	return best && doneOf(list, best, now) - now > (seconds + 30) * 1000 ? best : null;
}

const two = (n: number) => String(n).padStart(2, '0');
/** "11:38", over de tijd "−0:34", en vanaf een uur "1:05:12" of kort "1u05". */
export function clock(ms: number, short = false): string {
	const s = Math.ceil(ms / 1000);
	const a = Math.abs(s);
	const sign = s < 0 ? '−' : '';
	if (a < 3600) return `${sign}${Math.floor(a / 60)}:${two(a % 60)}`;
	const h = Math.floor(a / 3600);
	return short ? `${sign}${h}u${two(Math.floor((a % 3600) / 60))}` : `${sign}${h}:${two(Math.floor((a % 3600) / 60))}:${two(a % 60)}`;
}
export const atTime = (ms: number) => new Date(ms).toLocaleTimeString('nl-NL', { hour: '2-digit', minute: '2-digit' });

/** Eén timer uit opslag of van een ander toestel, of null als hij niet klopt. */
export function readTimer(x: unknown): Timer | null {
	const num = (x: unknown) => (typeof x === 'number' && Number.isFinite(x) ? x : null);
	const str = (x: unknown) => (typeof x === 'string' ? x : null);
	if (!x || typeof x !== 'object') return null;
	const t = x as Record<string, unknown>;
	const total = num(t.total);
	if (typeof t.id !== 'string' || typeof t.name !== 'string' || !total || total <= 0) return null;
	return { id: t.id, name: t.name, rid: str(t.rid), step: num(t.step), n: num(t.n) ?? 0, ...(num(t.of) ? { of: num(t.of)! } : {}), total, end: num(t.end), left: num(t.left), goal: str(t.goal), fixed: num(t.fixed), after: str(t.after), ...(num(t.seen) ? { seen: num(t.seen)! } : {}) };
}

/** Leest de bewaarde timers terug. Wat niet klopt valt weg, zodat een oude of kapotte opslag de app niet stuk maakt. */
export function readTimers(v: unknown): Timer[] {
	if (!Array.isArray(v)) return [];
	const list = v.flatMap((x) => readTimer(x) ?? []);
	return list.filter((t) => active(t) || t.fixed !== null || (t.goal !== null && find(list, t.goal)) || (t.after !== null && find(list, t.after)));
}
