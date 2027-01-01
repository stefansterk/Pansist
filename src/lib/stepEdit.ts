import { plainStep, readMark, sayNumbers, stepLines, writeMark } from './stepMarks.ts';

type Line = { id: number; raw: string };
/**
 * Houdt bij het bewerken de nummers achter "↳ na 4" kloppend. Elke stap krijgt een vast id; de tekst wordt na elke wijziging
 * alleen aangepast waar een nummer echt verschoof. Plak je een geknipte stap ergens anders terug, dan hoort hij er weer bij.
 */
export class StepEdit {
	text: string;
	private lines: Line[] = [];
	/** Per stap de ids waar hij op wacht. Alleen als alle nummers bestonden; anders blijft staan wat je typte. */
	private links = new Map<number, number[]>();
	/** Weggehaalde stappen, op hun tekst. */
	private gone = new Map<string, number>();
	private next = 0;

	constructor(text: string) {
		this.text = text;
		this.lines = stepLines(text).map((raw) => ({ id: this.next++, raw }));
		for (const l of this.lines) this.link(l);
	}
	get steps(): string[] {
		return this.lines.map((l) => l.raw);
	}
	private link(l: Line) {
		const at = readMark(l.raw);
		if (!at || at.some((n) => !this.lines[n])) this.links.delete(l.id);
		else this.links.set(l.id, at.map((n) => this.lines[n].id));
	}

	/** De tekst is veranderd door te typen, knippen of plakken. Geeft de tekst terug met kloppende nummers. */
	type(text: string): string {
		const old = this.lines;
		const raws = stepLines(text);
		let a = 0;
		while (a < old.length && a < raws.length && old[a].raw === raws[a]) a++;
		let z = 0;
		while (z < old.length - a && z < raws.length - a && old[old.length - 1 - z].raw === raws[raws.length - 1 - z]) z++;
		const was = old.slice(a, old.length - z);
		const now = raws.slice(a, raws.length - z);
		const left = [...was];
		/** Nieuwe of zelf gewijzigde verwijzingen: die lezen we zoals ze er nu staan. */
		const fresh: Line[] = [];
		const made: (Line | null)[] = now.map((raw) => {
			const i = left.findIndex((l) => plainStep(l.raw) === plainStep(raw));
			const back = this.gone.get(plainStep(raw));
			const l = i >= 0 ? { id: left[i].id, raw } : back !== undefined && !old.some((o) => o.id === back) ? { id: back, raw } : null;
			if (i >= 0 && sayNumbers(readMark(left[i].raw) ?? [-2]) !== sayNumbers(readMark(raw) ?? [-2])) fresh.push(l!);
			if (i >= 0) left.splice(i, 1);
			return l;
		});
		const open = made.flatMap((l, i) => (l ? [] : [i]));
		open.forEach((i, k) => {
			// Evenveel regels: dezelfde stappen, met andere tekst. Een regel in tweeën geknipt: wie erop wachtte, wacht op het laatste stuk.
			const from = left.length === open.length ? left[k] : left.length === 1 && k === open.length - 1 && plainStep(left[0].raw).endsWith(plainStep(now[i])) ? left[0] : undefined;
			const l = { id: from?.id ?? this.next++, raw: now[i] };
			if (!from || sayNumbers(readMark(from.raw) ?? [-2]) !== sayNumbers(readMark(l.raw) ?? [-2])) fresh.push(l);
			made[i] = l;
		});
		const lines = [...old.slice(0, a), ...(made as Line[]), ...old.slice(old.length - z)];
		// Twee regels samengevoegd: wie op een van beide wachtte, wacht op het geheel.
		if (now.length === 1 && was.length > 1 && was.every((l) => plainStep(now[0]).includes(plainStep(l.raw)))) {
			const ids = was.map((l) => l.id);
			for (const [id, to] of this.links) this.links.set(id, [...new Set(to.map((x) => (ids.includes(x) ? lines[a].id : x)))].filter((x) => x !== id));
		}
		for (const l of was) if (!lines.some((x) => x.id === l.id)) this.gone.set(plainStep(l.raw), l.id);
		this.lines = lines;
		for (const l of fresh) this.link(l);
		return this.render(text);
	}
	/** Kiezen waar een stap op wacht; null is: de app kijkt zelf. */
	wait(at: number, needs: number[] | null): string {
		const l = this.lines[at];
		if (!l) return this.text;
		if (needs) this.links.set(l.id, needs.map((n) => this.lines[n].id));
		else this.links.delete(l.id);
		const raw = writeMark(l.raw, needs);
		this.lines = this.lines.map((x) => (x === l ? { ...x, raw } : x));
		return this.render(this.lines.map((x) => x.raw).join('\n'));
	}
	/** Een stap omhoog (-1) of omlaag (1). */
	move(at: number, by: -1 | 1): string {
		const to = at + by;
		if (!this.lines[at] || !this.lines[to]) return this.text;
		const lines = [...this.lines];
		[lines[at], lines[to]] = [lines[to], lines[at]];
		this.lines = lines;
		return this.render(lines.map((x) => x.raw).join('\n'));
	}
	/** Alleen regels waarvan het nummer niet meer klopt, worden herschreven; lege regels en spaties blijven. */
	private render(text: string): string {
		let n = -1;
		this.text = text
			.split('\n')
			.map((row) => {
				if (!row.trim()) return row;
				const l = this.lines[++n];
				const ids = this.links.get(l.id);
				if (!ids) return row;
				const at = ids.map((id) => this.lines.findIndex((x) => x.id === id)).filter((x) => x >= 0).sort((x, y) => x - y);
				const has = readMark(row);
				if (has && sayNumbers(has) === sayNumbers(at) && !(ids.length && !at.length)) return row;
				// Is de stap waar hij op wachtte weg, dan kijkt de app weer zelf.
				const next = writeMark(row, ids.length && !at.length ? null : at);
				l.raw = next.trim();
				return next;
			})
			.join('\n');
		return this.text;
	}
}

/** Waar de cursor hoort nadat er in de tekst nummers zijn aangepast: zelfde regel, zelfde plek. */
export function keepCaret(before: string, after: string, caret: number): number {
	const rows = before.slice(0, caret).split('\n');
	const out = after.split('\n');
	return out.slice(0, rows.length - 1).reduce((s, r) => s + r.length + 1, 0) + Math.min(rows.at(-1)!.length, out[rows.length - 1]?.length ?? 0);
}
