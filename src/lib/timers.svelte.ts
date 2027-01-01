import type { CookTime } from './cookTimes';
import { todayISO } from './format';
import { add, doneOf, follow, goalFor, overdue, pause, plan, planned, beginOf, readTimers, start, stop, tidy, type New, type Timer } from './timers';
import { ring, unlock, warn } from './sound';

const KEY = 'pansist-timers';
/** Zo lang kun je iets terugdraaien. */
const UNDO = 8000;
/** Zo vaak gaat het geluid opnieuw, tot je tikt. */
const AGAIN = 30_000;
type Marks = { day: string; got: string[]; done: number[]; /** Timers die klaar gemeld zijn. */ ran?: string[] };

/** De timers en het afvinken tijdens het koken. Alles blijft op deze telefoon en staat er nog na het sluiten van de app. */
class Timers {
	list = $state.raw<Timer[]>([]);
	now = $state(Date.now());
	/** Van welke timer de schuif en de knoppen openstaan. */
	open = $state<string | null>(null);
	/** Hoeveel vensters nu zelf de balk tonen. */
	sheets = $state(0);
	undo = $state.raw<{ text: string; list: Timer[]; marks: Record<string, Marks>; until: number } | null>(null);
	marks = $state.raw<Record<string, Marks>>({});
	/** Gezien: daar gaat het geluid niet meer voor. */
	private quiet: string[] = [];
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
		let v: { list?: unknown; marks?: unknown; quiet?: unknown } | null = null;
		try {
			v = JSON.parse(localStorage.getItem(KEY) ?? 'null');
		} catch {
			/* geen opslag of onleesbaar: dan beginnen we leeg */
		}
		this.now = Date.now();
		this.list = tidy(readTimers(v?.list), this.now);
		this.quiet = Array.isArray(v?.quiet) ? v.quiet.filter((x) => typeof x === 'string') : [];
		const marks: Record<string, Marks> = {};
		// Wat je gisteren afvinkte, telt vandaag niet meer.
		for (const [rid, m] of Object.entries((v?.marks ?? {}) as Record<string, Partial<Marks> | null>))
			if (m?.day === todayISO() && Array.isArray(m.got) && Array.isArray(m.done)) marks[rid] = { day: m.day, got: m.got, done: m.done, ran: Array.isArray(m.ran) ? m.ran.filter((x) => typeof x === 'string') : [] };
		this.marks = marks;
		this.beatOn();
	}
	private save() {
		try {
			if (this.list.length || Object.keys(this.marks).length) localStorage.setItem(KEY, JSON.stringify({ list: this.list, marks: this.marks, quiet: this.quiet }));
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
		const loud = list.filter((t) => overdue(t, this.now) && !this.quiet.includes(t.id));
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
		this.undo = text ? { text, list: this.list, marks: this.marks, until: Date.now() + UNDO } : null;
		this.list = list;
		this.marks = marks;
		this.now = Date.now();
		this.quiet = this.quiet.filter((id) => list.some((t) => t.id === id && overdue(t, this.now)));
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
		if (!t || !overdue(t, Date.now()) || this.quiet.includes(id)) return;
		this.quiet = [...this.quiet, id];
		this.save();
	}
	/** Erbij of eraf, in seconden. */
	shift(id: string, seconds: number) {
		const t = this.get(id);
		if (!t || !seconds) return;
		this.quiet = this.quiet.filter((x) => x !== id);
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
		this.marks = { ...this.marks, [rid]: { ...m, day: todayISO(), got: m.got.includes(id) ? m.got.filter((x) => x !== id) : [...m.got, id] } };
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
	/** Gekookt, of toch niet: alles van dit recept weg. */
	clear(rid: string) {
		let list = this.list;
		for (const t of this.list.filter((x) => x.rid === rid)) list = list.filter((x) => x.id !== t.id);
		const left = new Set(list.map((t) => t.id));
		const now = Date.now();
		// Een timer van iets anders die hierop wachtte, houdt zijn eigen tijdstip.
		list = list.map((t) => (t.goal && !left.has(t.goal) ? { ...t, fixed: doneOf(this.list, this.get(t.goal)!, now), goal: null } : t.after && !left.has(t.after) ? { ...t, fixed: doneOf(this.list, t, now), after: null } : t));
		const marks = { ...this.marks };
		delete marks[rid];
		this.set(list, '', marks);
	}
	reset() {
		this.open = null;
		this.set([], '', {});
	}
}
export const timers = new Timers();
