import { outcome, blocked, EDGE } from './swipe.ts';

/** Waar we naartoe gaan; de tabbalk kleurt dan alvast mee. */
export const heading = $state<{ to: string }>({ to: '' });
/** Vanaf de tabbalk met dezelfde beweging naar een andere pagina. Geeft false als dat hier niet kan. */
export const slide: { to: (href: string) => boolean } = { to: () => false };

export type Side = { href: string; /** De laag met die pagina erop. */ pane: () => HTMLElement };
/** De pagina die je verlaat schuift een stuk langzamer mee en wordt iets donkerder: zo komt de nieuwe eroverheen. */
const UNDER = 0.3;

/**
 * Met een veeg of een tik naar een andere hoofdpagina. De nieuwe pagina zit vast aan je vinger; laat je te vroeg los, dan
 * gaat hij terug. around: alle hoofdpagina's op volgorde en waar je nu bent, of null als het hier niet kan.
 */
export function watchSwipe(around: () => { at: number; sides: Side[] } | null, go: (href: string) => Promise<unknown>): () => void {
	const calm = matchMedia('(prefers-reduced-motion: reduce)');
	let x = 0, y = 0, at = 0, dx = 0, frame = 0;
	let speed = 0, lastX = 0, lastAt = 0;
	let here: ReturnType<typeof around> = null;
	let side = false;
	let busy = false;
	let wanted = '';
	let layer: { el: HTMLElement; dir: -1 | 1; shade: HTMLElement } | null = null;
	let parts: HTMLElement[] = [];
	let mark: HTMLElement | null = null;
	let from = 0;

	const lift = () => {
		parts = [...document.querySelectorAll<HTMLElement>('main > *')].filter((e) => !e.closest('.naast'));
		mark = document.querySelector<HTMLElement>('nav .mark');
	};
	/** Hoe alles staat als de nieuwe pagina px is opgeschoven; steps = zoveel tabs verder. */
	const pose = (px: number, steps = 1) => ({
		part: `translate3d(${layer ? px * UNDER : px}px, 0, 0)`,
		layer: `translate3d(${px + (layer?.dir ?? 0) * innerWidth}px, 0, 0)`,
		shade: String(Math.min(1, Math.abs(px) / innerWidth)),
		mark: `translate3d(${(from - (px / innerWidth) * steps) * 100}%, 0, 0)`
	});
	const place = (px: number, steps = 1) => {
		const p = pose(px, steps);
		for (const e of parts) e.style.transform = p.part;
		if (mark) mark.style.transform = p.mark;
		if (!layer) return;
		layer.el.style.transform = p.layer;
		layer.shade.style.opacity = p.shade;
	};
	/** De laag terug naar zijn rustplek naast het scherm, klaar voor de volgende keer. */
	const drop = () => {
		if (!layer) return;
		layer.el.classList.remove('mee');
		layer.el.style.transform = '';
		if (layer.el.classList.contains('los')) layer.el.remove();
		layer.shade.remove();
		layer = null;
	};
	const take = (s: Side | undefined, dir: -1 | 1) => {
		drop();
		if (!s) return;
		const shade = document.createElement('div');
		shade.className = 'schaduw';
		const el = s.pane();
		layer = { el, dir, shade };
		// Staat de laag al klaar, dan niet verplaatsen: dat zou alles opnieuw laten tekenen.
		if (el.isConnected) el.before(shade);
		else document.body.append(shade, el);
		el.classList.add('mee');
	};
	const draw = () => {
		frame = 0;
		if (!here || calm.matches) return;
		const dir = dx < 0 ? 1 : -1;
		if (layer?.dir !== dir) take(here.sides[here.at + dir], dir);
		// Niets ernaast: een klein stukje meegeven.
		place(layer ? dx : dx / 5);
	};
	const clear = () => {
		cancelAnimationFrame(frame);
		frame = 0;
		for (const p of parts) p.style.transform = '';
		if (mark) mark.style.transform = '';
		parts = [];
		mark = null;
		drop();
	};
	/** Van a naar b glijden, standaard in het tempo van je vinger. */
	const glide = async (a: number, b: number, steps = 1, ms = Math.round(Math.min(300, Math.max(150, Math.abs(b - a) / Math.max(Math.abs(speed), 1))))) => {
		if (calm.matches || a === b) return;
		const [p, q] = [pose(a, steps), pose(b, steps)];
		const run = (el: HTMLElement, one: Keyframe, two: Keyframe) => el.animate([one, two], { duration: ms, easing: 'cubic-bezier(0.22, 0.8, 0.3, 1)', fill: 'forwards' });
		const all = parts.map((e) => run(e, { transform: p.part }, { transform: q.part }));
		if (mark) all.push(run(mark, { transform: p.mark }, { transform: q.mark }));
		if (layer) all.push(run(layer.el, { transform: p.layer }, { transform: q.layer }), run(layer.shade, { opacity: p.shade }, { opacity: q.shade }));
		await Promise.all(all.map((e) => e.finished.catch(() => {})));
		place(b, steps);
		all.forEach((e) => e.cancel());
	};
	/** De beweging afmaken en daaronder de echte pagina neerzetten. */
	const arrive = async (href: string, a: number, dir: -1 | 1, steps = 1, ms?: number) => {
		busy = true;
		heading.to = href;
		try {
			await glide(a, -dir * innerWidth, steps, ms);
			await go(href);
			await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
		} finally {
			clear();
			heading.to = '';
			busy = false;
		}
		// Intussen al op een volgende tab getikt.
		const next = wanted;
		wanted = '';
		if (next && next !== href) slide.to(next);
	};

	slide.to = (href) => {
		if (busy) {
			wanted = href;
			return true;
		}
		const a = around();
		const i = a ? a.sides.findIndex((s) => s.href === href) : -1;
		if (!a || i < 0 || i === a.at || document.querySelector('dialog[open]')) return false;
		if (calm.matches) return void go(href), true;
		const dir = i > a.at ? 1 : -1;
		window.removeEventListener('touchmove', move);
		here = null;
		side = false;
		from = a.at;
		lift();
		take(a.sides[i], dir);
		// Nog geen kopie, vlak na het openen: dan is gewoon openen het snelst.
		if (layer!.el.classList.contains('los')) {
			clear();
			return false;
		}
		place(0);
		void arrive(href, 0, dir, Math.abs(i - a.at), 240);
		return true;
	};

	const move = (e: TouchEvent) => {
		if (!here) return;
		if (e.touches.length > 1) return void stop();
		const t = e.touches[0];
		dx = t.clientX - x;
		const dy = t.clientY - y;
		if (!side) {
			if (Math.abs(dx) < 10 && Math.abs(dy) < 10) return;
			if (Math.abs(dx) < Math.abs(dy) * 1.5) return void stop();
			side = true;
			// Vanaf hier meebewegen, zonder sprongetje van de eerste tien punten.
			x += Math.sign(dx) * 10;
			dx = t.clientX - x;
			from = here.at;
			lift();
		}
		const dt = e.timeStamp - lastAt;
		if (dt > 0) speed = 0.6 * ((t.clientX - lastX) / dt) + 0.4 * speed;
		[lastX, lastAt] = [t.clientX, e.timeStamp];
		if (e.cancelable) e.preventDefault();
		frame ||= requestAnimationFrame(draw);
	};
	const stop = async () => {
		window.removeEventListener('touchmove', move);
		const was = side;
		const a = layer ? dx : dx / 5;
		here = null;
		side = false;
		if (!was) return;
		busy = true;
		cancelAnimationFrame(frame);
		await glide(a, 0);
		clear();
		busy = false;
	};
	const start = (e: TouchEvent) => {
		if (busy || here || e.touches.length !== 1) return;
		const t = e.touches[0];
		if (t.clientX < EDGE || t.clientX > innerWidth - EDGE) return;
		const a = around();
		if (!a || blocked(e.target as Element)) return;
		[x, y, at, dx, here, side] = [t.clientX, t.clientY, e.timeStamp, 0, a, false];
		[speed, lastX, lastAt] = [0, t.clientX, e.timeStamp];
		// Alleen tijdens een aanraking meekijken: dan blijft gewoon scrollen soepel.
		window.addEventListener('touchmove', move, { passive: false });
	};
	const end = async (e: TouchEvent) => {
		if (!here) return;
		// Op het laatst teruggeveegd: dan wil je toch blijven.
		const back = Math.abs(speed) > 0.3 && Math.sign(speed) !== Math.sign(dx);
		const to = side && !back ? outcome(dx, e.timeStamp - at, here.at > 0, here.at < here.sides.length - 1) : 0;
		if (!to) return void stop();
		const { href } = here.sides[here.at + to];
		if (frame) { cancelAnimationFrame(frame); draw(); }
		here = null;
		side = false;
		window.removeEventListener('touchmove', move);
		await arrive(href, dx, to);
	};
	window.addEventListener('touchstart', start, { passive: true });
	window.addEventListener('touchend', end);
	window.addEventListener('touchcancel', stop);
	return () => {
		window.removeEventListener('touchmove', move);
		clear();
		slide.to = () => false;
		window.removeEventListener('touchstart', start);
		window.removeEventListener('touchend', end);
		window.removeEventListener('touchcancel', stop);
	};
}
