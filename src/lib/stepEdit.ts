import { plainStep, readMark, stepLines, writeMark } from './stepMarks.ts';

type Line = { id: number; raw: string };
/**
 * De bereiding tijdens het bewerken. In het tekstvak staat alleen wat je leest; waar een stap op wacht, onthouden we per stap.
 * Zo klopt dat ook nog als je er een stap tussen zet, weghaalt of verplaatst. Plak je een geknipte stap ergens anders terug,
 * dan hoort hij er weer bij. Bij het opslaan komt "↳ na 4" er met de juiste nummers achter.
 */
export class StepEdit {
	/** Wat er in het tekstvak staat. */
	view: string;
	private lines: Line[] = [];
	/** Per stap de ids waar hij op wacht; leeg is "kan meteen". Staat een stap er niet in, dan kijkt de app zelf. */
	private links = new Map<number, number[]>();
	/** Weggehaalde stappen, op hun tekst. */
	private gone = new Map<string, number>();
	private next = 0;

	constructor(text: string) {
		this.view = text;
		this.lines = stepLines(text).map((raw) => ({ id: this.next++, raw }));
		this.absorb();
	}

	/** De tekst is veranderd door te typen, knippen of plakken. */
	type(view: string) {
		const old = this.lines;
		const raws = stepLines(view);
		this.view = view;
		let a = 0;
		while (a < old.length && a < raws.length && old[a].raw === raws[a]) a++;
		let z = 0;
		while (z < old.length - a && z < raws.length - a && old[old.length - 1 - z].raw === raws[raws.length - 1 - z]) z++;
		const was = old.slice(a, old.length - z);
		const now = raws.slice(a, raws.length - z);
		if (!was.length && !now.length) return;
		const left = [...was];
		const made: (Line | null)[] = now.map((raw) => {
			const i = left.findIndex((l) => l.raw === raw || l.raw === plainStep(raw));
			if (i >= 0) return { id: left.splice(i, 1)[0].id, raw };
			const back = this.gone.get(plainStep(raw));
			return back !== undefined && !old.some((o) => o.id === back) ? { id: back, raw } : null;
		});
		const open = made.flatMap((l, i) => (l ? [] : [i]));
		open.forEach((i, k) => {
			// Evenveel regels: dezelfde stappen, met andere tekst. Een regel in tweeën geknipt: wie erop wachtte, wacht op het laatste stuk.
			const from = left.length === open.length ? left[k] : left.length === 1 && k === open.length - 1 && left[0].raw.endsWith(now[i]) ? left[0] : undefined;
			made[i] = { id: from?.id ?? this.next++, raw: now[i] };
		});
		const lines = [...old.slice(0, a), ...(made as Line[]), ...old.slice(old.length - z)];
		// Twee regels samengevoegd: wie op een van beide wachtte, wacht op het geheel.
		if (now.length === 1 && was.length > 1 && was.every((l) => now[0].includes(l.raw))) {
			const ids = was.map((l) => l.id);
			for (const [id, to] of this.links) this.links.set(id, [...new Set(to.map((x) => (ids.includes(x) ? lines[a].id : x)))].filter((x) => x !== id));
		}
		for (const l of was) if (!lines.some((x) => x.id === l.id)) this.gone.set(l.raw, l.id);
		this.lines = lines;
	}
	/** Staat er "↳ na 4" in de tekst, zoals in een recept van je eigen AI, dan onthouden we dat en verdwijnt het teken uit beeld. */
	absorb(): string {
		const marks = this.lines.map((l) => readMark(l.raw));
		const ok = marks.map((at) => !!at && at.every((n) => !!this.lines[n]));
		if (!ok.includes(true)) return this.view;
		this.lines.forEach((l, i) => { if (ok[i]) this.links.set(l.id, marks[i]!.map((n) => this.lines[n].id)); });
		this.lines = this.lines.map((l, i) => (ok[i] ? { ...l, raw: plainStep(l.raw) } : l));
		let n = -1;
		this.view = this.view.split('\n').map((row) => (row.trim() && ok[++n] ? plainStep(row) : row)).join('\n');
		return this.view;
	}
	/** Kiezen waar een stap op wacht; null is: de app kijkt zelf. */
	wait(at: number, needs: number[] | null) {
		const l = this.lines[at];
		if (!l) return;
		if (needs) this.links.set(l.id, needs.map((n) => this.lines[n].id));
		else this.links.delete(l.id);
	}
	/** Een stap omhoog (-1) of omlaag (1). */
	move(at: number, by: -1 | 1): string {
		const to = at + by;
		if (!this.lines[at] || !this.lines[to]) return this.view;
		const lines = [...this.lines];
		[lines[at], lines[to]] = [lines[to], lines[at]];
		this.lines = lines;
		this.view = lines.map((x) => x.raw).join('\n');
		return this.view;
	}
	/** De tekst zoals hij bewaard wordt, met de nummers van nu. */
	full(): string {
		let n = -1;
		return this.view
			.split('\n')
			.map((row) => {
				if (!row.trim()) return row;
				const ids = this.links.get(this.lines[++n].id);
				if (!ids) return row;
				const at = ids.map((id) => this.lines.findIndex((x) => x.id === id)).filter((x) => x >= 0).sort((x, y) => x - y);
				// Is de stap waar hij op wachtte weg, dan kijkt de app weer zelf.
				return ids.length && !at.length ? row : writeMark(row, at);
			})
			.join('\n');
	}
}
