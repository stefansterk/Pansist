import type { CookTime } from './cookTimes';
import { todayISO } from './format';
import { add, doneOf, follow, goalFor, overdue, pause, plan, planned, beginOf, readTimers, start, stop, tidy, type New, type Timer } from './timers';
import { ring, unlock, warn } from './sound';
import { apply, changes, merge, nextAt, type Cooking, type Items, type Marks } from './cookShare';

const KEY = 'pansist-timers';
/** Zo lang kun je iets terugdraaien. */
const UNDO = 8000;
/** Zo vaak gaat het geluid opnieuw, tot je tikt. */
const AGAIN = 30_000;

/**
 * De timers en het afvinken tijdens het koken. Alles staat op deze telefoon en werkt zonder internet, ook na het sluiten van de app.
 * Wat bij een gerecht hoort, loopt gelijk met de andere toestellen in huis (cookSync). Een eigen timer blijft hier.
 */
class Timers {
	list = $state.raw<Timer[]>([]);
	now = $state(Date.now());
	/** Van welke timer de schuif en de knoppen openstaan. */
	open = $state<string | null>(null);
	/** Hoeveel vensters nu zelf de balk tonen. */
	sheets = $state(0);
	undo = $state.raw<{ text: string; list: Timer[]; marks: Record<string, Marks>; until: number } | null>(null);
	marks = $state.raw<Record<string, Marks>>({});
	/** Van deze gerechten staat de kookstand hier open, of stond hij open. Alleen die laten hier timers zien en horen. */
	private joined: string[] = [];
	/** Per gerecht wat we delen, met het tijdstip van elke wijziging. */
	private shared: Record<string, Items> = {};
	/** Wat nog naar de andere toestellen moet. */
	private todo: Record<string, string[]> = {};
	/** Hoeveel de klok van de server voorloopt op die van dit toestel. */
	private skew = 0;
	/** Er is iets te versturen, of op te halen. */
	onChange: () => void = () => {};
	/** Vlak voordat een wijziging van een ander toestel in beeld komt. */
	onRemote: () => void = () => {};
	private called: string[] = [];
	private made = 0;
	private rang = 0;
	private beat: ReturnType<typeof setInterval> | undefined;

	constructor() {
		this.load();
		if (typeof window === 'undefined') return;
		// Staat de app ook in een ander tabblad open, dan lopen ze gelijk.
		window.addEventListener?.('storage', (e) => { if (e.key === KEY) this.load(); });
		// Een telefoon laat pas geluid toe nadat je iets hebt aangeraakt.
		window.addEventListener?.('pointerdown', () => { if (this.list.length) unlock(); }, { passive: true });
	}
	private load() {
		let v: { list?: unknown; marks?: unknown; joined?: unknown; shared?: unknown; todo?: unknown; skew?: unknown } | null = null;
		try {
			v = JSON.parse(localStorage.getItem(KEY) ?? 'null');
		} catch {
			/* geen opslag of onleesbaar: dan beginnen we leeg */
		}
		this.now = Date.now();
		this.list = tidy(readTimers(v?.list), this.now);
		const marks: Record<string, Marks> = {};
		// Wat je gisteren afvinkte, telt vandaag niet meer.
		for (const [rid, m] of Object.entries((v?.marks ?? {}) as Record<string, Partial<Marks> | null>))
			if (m?.day === todayISO() && Array.isArray(m.got) && Array.isArray(m.done)) marks[rid] = { day: m.day, got: m.got, done: m.done, ran: Array.isArray(m.ran) ? m.ran.filter((x) => typeof x === 'string') : [] };
		this.marks = marks;
		this.shared = (v?.shared ?? {}) as Record<string, Items>;
		this.todo = (v?.todo ?? {}) as Record<string, string[]>;
		this.skew = typeof v?.skew === 'number' ? v.skew : 0;
		// Van voor het delen: wat er al stond, hoort bij dit toestel.
		const here = [...new Set([...Object.keys(marks), ...this.list.flatMap((t) => t.rid ?? [])])];
		this.joined = Array.isArray(v?.joined) ? here.filter((x) => (v.joined as unknown[]).includes(x)) : here;
		this.beatOn();
	}
	private save() {
		try {
			if (this.list.length || this.joined.length || [this.marks, this.shared, this.todo].some((x) => Object.keys(x).length)) localStorage.setItem(KEY, JSON.stringify({ list: this.list, marks: this.marks, joined: this.joined, shared: this.shared, todo: this.todo, skew: this.skew }));
			else localStorage.removeItem(KEY);
		} catch {
			/* dan alleen zolang de app open is */
		}
	}
	/** Alleen tikken zolang er iets te tellen is. */
	private beatOn() {
		const need = this.list.length > 0 || !!this.undo;
		if (need && !this.beat) this.beat = setInterval(() => this.tick(), 250);
		else if (!need && this.beat) {
			clearInterval(this.beat);
			this.beat = undefined;
		}
	}
	tick() {
		this.now = Date.now();
		if (this.undo && this.undo.until <= this.now) this.undo = null;
		const list = tidy(this.list, this.now);
		if (list !== this.list) {
			this.list = list;
			this.save();
		}
		if (this.open && !list.some((t) => t.id === this.open)) this.open = null;
		const loud = list.filter((t) => overdue(t, this.now) && t.seen !== t.end);
		const fresh = loud.some((t) => !this.called.includes(t.id));
		if (loud.length && (fresh || this.now - this.rang >= AGAIN)) {
			this.rang = this.now;
			ring();
		}
		// Tijd om te beginnen: één keer een korte toon.
		const due = list.filter((t) => planned(t) && beginOf(list, t, this.now) <= this.now);
		if (due.some((t) => !this.called.includes(t.id))) warn();
		this.called = [...loud, ...due].map((t) => t.id);
		this.beatOn();
	}
	private set(list: Timer[], text = '', marks = this.marks) {
		this.note({ list, marks });
		this.undo = text ? { text, list: this.list, marks: this.marks, until: Date.now() + UNDO } : null;
		this.list = list;
		this.marks = marks;
		this.now = Date.now();
		this.save();
		this.beatOn();
	}
	get(id: string) {
		return this.list.find((t) => t.id === id);
	}

	// ---------- stappen van een recept ----------

	idOf = (rid: string, t: Pick<CookTime, 'step' | 'n'>) => `${rid}|${t.step}|${t.n}`;
	private from = (rid: string, times: CookTime[], t: CookTime): New => ({ id: this.idOf(rid, t), name: t.name, rid, step: t.step, n: t.n, of: times.filter((x) => x.step === t.step).length, total: t.seconds });
	/** Het rusten dat bij deze tijd hoort, en nog niet gedaan is. */
	private rests(rid: string, times: CookTime[], t: CookTime) {
		const at = times.indexOf(t);
		const done = this.marksOf(rid).done;
		return times.filter((x) => x.after === at && !done.includes(x.step) && !this.get(this.idOf(rid, x)));
	}
	private tails(list: Timer[], rid: string, times: CookTime[], t: CookTime): Timer[] {
		let out = list;
		for (const x of this.rests(rid, times, t)) out = this.tails(follow(out, this.from(rid, times, x), this.idOf(rid, t)), rid, times, x);
		return out;
	}
	start(rid: string, times: CookTime[], t: CookTime) {
		unlock();
		const had = this.get(this.idOf(rid, t));
		const list = start(this.list, this.from(rid, times, t), Date.now());
		this.set(had ? list : this.tails(list, rid, times, t));
	}
	/** Met wie deze stap tegelijk klaar kan zijn, met zijn eigen rusten erbij. */
	goal(rid: string, times: CookTime[], t: CookTime): Timer | null {
		const rest = Math.max(0, ...this.rests(rid, times, t).map((x) => x.seconds));
		return goalFor(this.list, t.seconds + rest, this.now);
	}
	plan(rid: string, times: CookTime[], t: CookTime, goal: string) {
		unlock();
		this.set(this.tails(plan(this.list, this.from(rid, times, t), goal), rid, times, t));
	}
	/** Erachteraan: begint vanzelf als die timer klaar gemeld is. */
	follow(rid: string, times: CookTime[], t: CookTime, after: string) {
		unlock();
		this.set(this.tails(follow(this.list, this.from(rid, times, t), after), rid, times, t));
	}

	// ---------- knoppen in de balk ----------

	/** Een eigen timer, los van een recept. */
	own() {
		unlock();
		const id = `eigen|${Date.now()}|${++this.made}`;
		const mine = this.list.filter((t) => t.rid === null).map((t) => Number(t.name.match(/\d+$/)?.[0] ?? 1));
		const name = mine.length ? `Timer ${Math.max(...mine) + 1}` : 'Timer';
		this.set(start(this.list, { id, name, rid: null, step: null, n: 0, total: 300 }, Date.now()));
		this.open = id;
	}
	begin(id: string) {
		unlock();
		const t = this.get(id);
		if (t) this.set(start(this.list, t, Date.now()));
	}
	tap(id: string) {
		unlock();
		const t = this.get(id);
		this.hush(id);
		this.open = this.open === id || !t ? null : id;
	}
	private hush(id: string) {
		const t = this.get(id);
		if (!t || !overdue(t, Date.now()) || t.seen === t.end) return;
		const list = this.list.map((x) => (x.id === id ? { ...x, seen: x.end! } : x));
		this.note({ list, marks: this.marks });
		this.list = list;
		this.save();
	}
	/** Erbij of eraf, in seconden. */
	shift(id: string, seconds: number) {
		const t = this.get(id);
		if (!t || !seconds) return;
		const min = Math.abs(seconds) / 60;
		this.set(add(this.list, id, seconds, Date.now()), `${t.name}: ${min} min ${seconds > 0 ? 'erbij' : 'eraf'}`);
		// Afgetrokken tot nul: je weet al dat hij klaar is.
		this.hush(id);
	}
	pause(id: string) {
		this.set(pause(this.list, id, Date.now()));
	}
	stop(id: string) {
		unlock();
		const t = this.get(id);
		if (!t) return;
		const ran = t.end !== null || t.left !== null;
		this.set(stop(this.list, id, Date.now()), `${t.name} ${ran ? 'klaar' : 'weggehaald'}`, ran ? this.ended(this.marks, t) : this.marks);
		if (this.open === id) this.open = null;
	}
	back() {
		const u = this.undo;
		if (!u) return;
		// De tijd liep intussen door: een timer weet wanneer hij klaar is, dus hij staat meteen weer goed.
		this.set(u.list, '', u.marks);
		// Wat je terughaalt en al om was, had je al gezien.
		for (const t of this.list) this.hush(t.id);
	}

	// ---------- afvinken ----------

	/** Een timer van een stap is klaar gemeld. Was het de laatste tijd van die stap, dan is de stap ook gedaan. */
	private ended(marks: Record<string, Marks>, t: Timer): Record<string, Marks> {
		if (t.rid === null || t.step === null) return marks;
		const m = marks[t.rid] ?? { day: '', got: [], done: [] };
		const ran = [...new Set([...(m.ran ?? []), t.id])];
		const all = ran.filter((x) => x.startsWith(`${t.rid}|${t.step}|`)).length >= (t.of ?? 1);
		return { ...marks, [t.rid]: { ...m, day: todayISO(), ran, done: all && !m.done.includes(t.step) ? [...m.done, t.step] : m.done } };
	}
	marksOf(rid: string): Marks {
		return this.marks[rid] ?? { day: '', got: [], done: [] };
	}
	got(rid: string, id: string) {
		const m = this.marksOf(rid);
		const marks = { ...this.marks, [rid]: { ...m, day: todayISO(), got: m.got.includes(id) ? m.got.filter((x) => x !== id) : [...m.got, id] } };
		this.note({ list: this.list, marks });
		this.marks = marks;
		this.save();
	}
	/**
	 * Een stap afvinken. Een timer die nog loopt, telt gewoon door: je hebt de stap gedaan, maar het eten staat er nog op.
	 * Is zijn tijd al om, dan is hij klaar en begint het rusten daarna. Was hij alleen nog gepland, dan vervalt hij.
	 */
	done(rid: string, step: number) {
		const m = this.marksOf(rid);
		const was = m.done.includes(step);
		// Toch niet gedaan: dan telt ook wat er van die stap al klaar was niet meer.
		let marks: Record<string, Marks> = { ...this.marks, [rid]: { ...m, day: todayISO(), done: was ? m.done.filter((x) => x !== step) : [...m.done, step], ran: (m.ran ?? []).filter((x) => !was || !x.startsWith(`${rid}|${step}|`)) } };
		const mine = this.list.filter((t) => t.rid === rid && t.step === step);
		const now = Date.now();
		const ends = was ? [] : mine.filter((t) => overdue(t, now) || planned(t));
		const list = ends.reduce((l, t) => stop(l, t.id, now), this.list);
		for (const t of ends) if (overdue(t, now)) marks = this.ended(marks, t);
		this.set(list, ends.length ? `Stap afgevinkt, ${ends[0].name} ${ends[0].end !== null || ends[0].left !== null ? 'klaar' : 'weggehaald'}` : '', marks);
	}
	/** Gekookt, of toch niet: alles van dit recept weg, op elk toestel. */
	clear(rid: string) {
		const items = this.shared[rid] ?? {};
		const any = !!this.marks[rid] || this.list.some((t) => t.rid === rid) || Object.keys(items).some((k) => k !== 'x');
		this.joined = this.joined.filter((x) => x !== rid);
		let list = this.list;
		for (const t of this.list.filter((x) => x.rid === rid)) list = list.filter((x) => x.id !== t.id);
		const left = new Set(list.map((t) => t.id));
		const now = Date.now();
		// Een timer van iets anders die hierop wachtte, houdt zijn eigen tijdstip.
		list = list.map((t) => (t.goal && !left.has(t.goal) ? { ...t, fixed: doneOf(this.list, this.get(t.goal)!, now), goal: null } : t.after && !left.has(t.after) ? { ...t, fixed: doneOf(this.list, t, now), after: null } : t));
		const marks = { ...this.marks };
		delete marks[rid];
		this.set(list, '', marks);
		if (!any) return;
		// Eén regel voor alles samen, in plaats van elk vinkje apart weghalen.
		const known = this.shared[rid] ?? {};
		this.shared = { ...this.shared, [rid]: { x: { v: true, at: nextAt(known, 'x', now) } } };
		this.todo = { ...this.todo, [rid]: ['x'] };
		this.joined = this.joined.filter((x) => x !== rid);
		this.save();
		this.onChange();
	}
	reset() {
		// Alleen hier weg: bij uitloggen of een ander huishouden kookt de rest gewoon door.
		this.open = null;
		this.undo = null;
		this.list = [];
		this.marks = {};
		this.joined = [];
		this.shared = {};
		this.todo = {};
		this.save();
		this.beatOn();
	}

	// ---------- samen koken ----------

	private get state() {
		return { list: this.list, marks: this.marks };
	}
	/** Onthouden wat deze handeling verandert, om te delen. Opruimen door de tijd telt niet mee: dat doet elk toestel zelf. */
	private note(to: Cooking) {
		const now = Date.now();
		const all = Object.entries(changes(this.state, to, this.skew, now));
		if (!all.length) return;
		for (const [rid, diff] of all) {
			const items = { ...this.shared[rid] };
			for (const [k, v] of Object.entries(diff)) items[k] = { v, at: nextAt(items, k, now) };
			this.shared = { ...this.shared, [rid]: items };
			this.todo = { ...this.todo, [rid]: [...new Set([...(this.todo[rid] ?? []), ...Object.keys(diff)])] };
			if (!this.joined.includes(rid)) this.joined = [...this.joined, rid];
		}
		this.onChange();
	}
	/** De kookstand gaat hier open: laat zien waar jullie zijn. */
	join(rid: string) {
		if (!this.joined.includes(rid)) {
			this.joined = [...this.joined, rid];
			const items = this.shared[rid] ?? {};
			this.take(rid, items, Object.keys(items));
		}
		this.onChange();
	}
	private take(rid: string, items: Items, keys: string[]) {
		const now = Date.now();
		const on = (c: Cooking) => apply(c, rid, items, keys, todayISO(), this.skew, now);
		const next = on(this.state);
		// Ongedaan maken draait alleen je eigen handeling terug, niet wat een ander intussen deed.
		if (this.undo) this.undo = { ...this.undo, ...on(this.undo) };
		this.now = now;
		this.list = next.list;
		this.marks = next.marks;
		this.save();
		this.beatOn();
	}
	/** De stand van een ander toestel erbij. */
	receive(rid: string, theirs: Items) {
		const { items, changed } = merge(this.shared[rid] ?? {}, theirs);
		if (!changed.length) return;
		this.shared = { ...this.shared, [rid]: items };
		const left = (this.todo[rid] ?? []).filter((k) => !changed.includes(k));
		this.todo = { ...this.todo, [rid]: left };
		if (!left.length) delete this.todo[rid];
		if (!this.joined.includes(rid)) return this.save();
		this.onRemote();
		this.take(rid, items, changed);
	}
	/** Wat er nog verstuurd moet worden. */
	outgoing(): Record<string, Items> {
		return Object.fromEntries(Object.entries(this.todo).map(([rid, keys]) => [rid, Object.fromEntries(keys.flatMap((k) => (this.shared[rid]?.[k] ? [[k, this.shared[rid][k]]] : [])))]));
	}
	/** Aangekomen. Wat intussen weer veranderde, moet nog een keer. */
	sent(out: Record<string, Items>) {
		const todo: Record<string, string[]> = {};
		for (const [rid, keys] of Object.entries(this.todo)) {
			const left = keys.filter((k) => this.shared[rid]?.[k] && this.shared[rid][k].at !== out[rid]?.[k]?.at);
			if (left.length) todo[rid] = left;
		}
		this.todo = todo;
		this.save();
	}
	/** Wat de server niet meer kent, hoeven we ook niet te onthouden. */
	keep(rids: string[]) {
		this.shared = Object.fromEntries(Object.entries(this.shared).filter(([rid]) => rids.includes(rid) || this.todo[rid]));
		this.save();
	}
	/** Een paar seconden verschil is het verkeer heen en weer, geen verkeerde klok. */
	setSkew(ms: number) {
		this.skew = Math.abs(ms) < 3000 ? 0 : Math.round(ms);
	}
	get busy() {
		return this.joined.length > 0 || Object.keys(this.todo).length > 0;
	}
}
export const timers = new Timers();
