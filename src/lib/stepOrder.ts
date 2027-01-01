import { knownWords, type CookTime } from './cookTimes.ts';
import { plainStep, readMark } from './stepMarks.ts';
import type { Timer } from './timers';

/**
 * Welke stap op welke wacht. Staat het erbij ("↳ na 4"), dan geldt dat. Anders kijkt de app zelf:
 * - gaat de stap over iets uit een eerdere stap, dan wacht hij daarop: eieren pellen na eieren koken;
 * - komt er iets bij ("voeg toe", "bak mee"), dan ook op wat er al opstond;
 * - begint er iets nieuws ("Kook de rijst", "Intussen ..."), dan kan dat meteen;
 * - opdienen wacht op alles;
 * - en bij twijfel gewoon op de stap ervoor: te vroeg "kan nu" zeggen is erger dan de gewone volgorde.
 */
export type Needs = { needs: number[]; /** Zelf opgeschreven, niet herkend. */ own: boolean };

const MEANWHILE = /\b(intussen|ondertussen|tegelijk(ertijd)?|in de tussentijd|alvast)\b/i;
/** Hiermee begint iets nieuws dat los van de rest kan. */
const BEGINS = /^\W*(?:voor de [\p{L}-]+[,:]?\s+)?(?:kook|bak|breng|snijd?|hak|schil|pel|was|rasp|pers|verwarm|zet|rooster|gril|stoom|braad|marineer|week|maak|klop|kneed|prik|halveer|kruid|bereid|blancheer|fruit|smelt|spoel|ontdooi|stamp|pureer|laat)\b/iu;
/** Hierbij hoort het bij wat er al op het vuur staat. */
const JOINS = /\b(toe|erbij|mee|erdoor|hieraan|hierbij|erin|eroverheen|terug|voeg|blus|daarna|vervolgens|dezelfde (?:pan|koekenpan|wok)|meebakken|meekoken|toevoegen)\b/i;
/** "Bak 30 minuten" zonder erbij wat: dan gaat alles wat klaarstaat erin. */
const WHOLE_DISH = /^\W*(bak|rooster|gril|stoof|gratineer|schuif|zet)\b(?!.*\b(ondertussen|intussen)\b)/i;
const SERVES = /\b(serveer|serveren|verdeel .*\b(?:borden|kommen|schalen|wraps)|op (?:tafel|borden|een bord|het bord)|dien .*\bop|opdienen|garneer|schep .*\b(?:borden|kommen)|eet smakelijk)\b/is;

export function stepNeeds(lines: string[], ingredients: string[] = []): Needs[] {
	const text = lines.map(plainStep);
	const about = text.map((s) => knownWords(s, ingredients));
	const side = text.map((s) => MEANWHILE.test(s));
	const out: Needs[] = [];
	/** Hangt stap n, via andere stappen, al af van stap van? */
	const reaches = (n: number, van: number, seen = new Set<number>()): boolean => {
		if (n === van) return true;
		if (seen.has(n)) return false;
		seen.add(n);
		return !!out[n]?.needs.some((x) => reaches(x, van, seen));
	};
	const marks = lines.map(readMark);
	text.forEach((s, n) => {
		const mark = marks[n];
		if (mark) {
			out[n] = { needs: mark.filter((x) => x !== n && x < lines.length && x >= 0), own: true };
			return;
		}
		const need = new Set<number>();
		if (n) {
			// De gewone lijn: de laatste stap die niet "intussen" gebeurde.
			let prev = n - 1;
			while (prev > 0 && side[prev]) prev--;
			// "Het tweede bakje" komt na het eerste.
			const second = s.match(/\btweede ([\p{L}-]+)/iu)?.[1];
			if (second) { const j = text.slice(0, n).findLastIndex((x) => x.toLowerCase().includes(`eerste ${second.toLowerCase()}`)); if (j >= 0) need.add(j); }
			for (const w of about[n]) for (let j = n - 1; j >= 0; j--) if (about[j].has(w)) { need.add(j); break; }
			if (n === lines.length - 1 && SERVES.test(s)) for (let j = 0; j < n; j++) need.add(j);
			else if (JOINS.test(s) && !side[n]) need.add(prev);
			else if (!need.size && !side[n] && !(about[n].size && BEGINS.test(s))) {
				need.add(prev);
				if (!about[n].size && WHOLE_DISH.test(s)) for (let j = 0; j < n; j++) if (!side[j]) need.add(j);
			}
		}
		out[n] = { needs: [...need], own: false };
	});
	// Een rondje (3 na 5, en 5 na 3) kan nooit beginnen: de verwijzing die het rondje sluit, telt niet.
	out.forEach((o, n) => { const all = o.needs; o.needs = []; for (const x of all) { o.needs.push(x); if (reaches(x, n)) o.needs.pop(); } });
	// Wat al via een andere stap moet wachten, hoeft er niet nog eens bij: "na 8" zegt genoeg als 8 zelf op 6 wacht.
	return out.map((o, n) => ({ own: o.own, needs: o.needs.filter((x) => !o.needs.some((y) => y !== x && reaches(y, x))).filter((x) => x !== n).sort((a, b) => a - b) }));
}

export type Progress = { done: number[]; /** Timers die klaar gemeld zijn. */ ran: string[] };
export type Wait = { step: number; /** De timer die nog loopt, als dat de reden is. */ timer: Timer | null };

/** Waar stap n nu nog op wacht. Een stap telt als gedaan als hij is afgevinkt of zijn tijd om is, en er niets meer van loopt. */
export function waitsFor(n: number, order: Needs[], times: CookTime[], list: Timer[], idOf: (t: CookTime) => string, p: Progress, now: number): Wait[] {
	return (order[n]?.needs ?? []).flatMap((step): Wait[] => {
		const own = times.filter((t) => t.step === step).map(idOf);
		const mine = list.filter((t) => own.includes(t.id));
		const over = (t: Timer) => t.end !== null && t.end <= now;
		const going = mine.filter((t) => !over(t)).sort((a, b) => (b.end ?? Infinity) - (a.end ?? Infinity))[0];
		if (going) return [{ step, timer: going }];
		if (p.done.includes(step)) return [];
		const ended = own.length > 0 && own.every((id) => p.ran.includes(id) || mine.some((t) => t.id === id));
		return ended ? [] : [{ step, timer: null }];
	});
}
