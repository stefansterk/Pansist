/**
 * Het geluid van de kooktimers. Zelf gemaakte tonen, dus er hoeft niets geladen te worden en het werkt zonder internet.
 * Werkt alleen zolang de app open in beeld is; met een vergrendelde telefoon zet het systeem de app stil.
 */
let ctx: AudioContext | null = null;

/** Aanroepen bij een tik: pas daarna mag een telefoon geluid maken. */
export function unlock() {
	try {
		if (typeof AudioContext === 'undefined') return;
		ctx ??= new AudioContext();
		if (ctx.state !== 'running') void ctx.resume().catch(() => {});
	} catch {
		/* geen geluid, de klok kleurt nog wel */
	}
}
function beep(at: number, hz: number, long: number) {
	if (!ctx || ctx.state !== 'running') return;
	const t = ctx.currentTime + at;
	const o = ctx.createOscillator();
	const g = ctx.createGain();
	o.type = 'triangle';
	o.frequency.value = hz;
	g.gain.setValueAtTime(0.0001, t);
	g.gain.exponentialRampToValueAtTime(0.5, t + 0.015);
	g.gain.exponentialRampToValueAtTime(0.0001, t + long);
	o.connect(g).connect(ctx.destination);
	o.start(t);
	o.stop(t + long + 0.02);
}
const shake = (p: number[]) => { try { navigator.vibrate?.(p); } catch { /* kan hier niet */ } };

/** Tijd is om. */
export function ring() {
	for (const k of [0, 0.7]) [880, 1109, 1319].forEach((hz, i) => beep(k + i * 0.16, hz, 0.3));
	shake([250, 120, 250, 120, 500]);
}
/** Tijd om ergens aan te beginnen: korter en zachter. */
export function warn() {
	beep(0, 660, 0.25);
	beep(0.2, 880, 0.35);
	shake([150, 100, 150]);
}
