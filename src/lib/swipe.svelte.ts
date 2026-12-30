import { outcome, blocked, EDGE } from './swipe.ts';

/** Waar een veeg naartoe gaat; de tabbalk kleurt dan alvast mee. */
export const heading = $state<{ to: string }>({ to: '' });

type Side = { href: string; pane: () => HTMLElement };
/**
 * Met een veeg naar links of rechts naar de pagina ernaast. Beide pagina's zitten vast aan je vinger; laat je te vroeg los,
 * dan veert het terug. around: wat ernaast ligt, of null als hier niet geveegd kan worden.
 */
export function watchSwipe(around: () => { prev: Side | null; next: Side | null } | null, go: (href: string) => Promise<unknown>): () => void {
	const calm = matchMedia('(prefers-reduced-motion: reduce)');
	const root = document.documentElement;
	let x = 0, y = 0, at = 0, dx = 0, frame = 0;
	let speed = 0, lastX = 0, lastAt = 0;
	let sides: ReturnType<typeof around> = null;
	let side = false;
	let busy = false;
	let layer: { el: HTMLElement; dir: -1 | 1 } | null = null;
	let parts: HTMLElement[] = [];

	const place = (px: number) => {
		for (const p of parts) p.style.transform = `translate3d(${px}px, 0, 0)`;
		if (layer) layer.el.style.transform = `translate3d(${px + layer.dir * innerWidth}px, 0, 0)`;
	};
	/** De juiste buur erbij; wissel je halverwege van richting, dan wisselt hij mee. */
	const show = (dir: -1 | 1) => {
		if (layer?.dir === dir) return;
		layer?.el.remove();
		const s = dir === 1 ? sides?.next : sides?.prev;
		layer = s ? { el: s.pane(), dir } : null;
		if (layer) document.body.append(layer.el);
	};
	const draw = () => {
		frame = 0;
		if (!sides || calm.matches) return;
		show(dx < 0 ? 1 : -1);
		// Niets ernaast: een klein stukje meegeven.
		place(layer ? dx : dx / 5);
	};
	const clear = () => {
		cancelAnimationFrame(frame);
		frame = 0;
		for (const p of parts) p.style.transform = '';
		parts = [];
		layer?.el.remove();
		layer = null;
		root.classList.remove('veegt');
	};
	/** Van waar je losliet naar het eind, in het tempo van je vinger. */
	const glide = (from: number, to: number) => {
		if (calm.matches || from === to) return Promise.resolve();
		const ms = Math.round(Math.min(300, Math.max(150, Math.abs(to - from) / Math.max(Math.abs(speed), 1))));
		const easing = 'cubic-bezier(0.22, 0.8, 0.3, 1)';
		const run = (el: HTMLElement, add: number) => el.animate([{ transform: `translate3d(${from + add}px, 0, 0)` }, { transform: `translate3d(${to + add}px, 0, 0)` }], { duration: ms, easing, fill: 'forwards' });
		const all = parts.map((p) => run(p, 0));
		if (layer) all.push(run(layer.el, layer.dir * innerWidth));
		return Promise.all(all.map((a) => a.finished.catch(() => {}))).then(() => { place(to); all.forEach((a) => a.cancel()); });
	};

	const move = (e: TouchEvent) => {
		if (!sides) return;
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
			root.classList.add('veegt');
			parts = [...document.querySelectorAll<HTMLElement>('main > *')];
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
		const from = layer ? dx : dx / 5;
		sides = null;
		side = false;
		if (!was) return;
		busy = true;
		cancelAnimationFrame(frame);
		await glide(from, 0);
		clear();
		busy = false;
	};
	const start = (e: TouchEvent) => {
		if (busy || sides || e.touches.length !== 1) return;
		const t = e.touches[0];
		if (t.clientX < EDGE || t.clientX > innerWidth - EDGE) return;
		const a = around();
		if (!a || blocked(e.target as Element)) return;
		[x, y, at, dx, sides, side] = [t.clientX, t.clientY, e.timeStamp, 0, a, false];
		[speed, lastX, lastAt] = [0, t.clientX, e.timeStamp];
		// Alleen tijdens een aanraking meekijken: dan blijft gewoon scrollen soepel.
		window.addEventListener('touchmove', move, { passive: false });
	};
	const end = async (e: TouchEvent) => {
		if (!sides) return;
		// Op het laatst teruggeveegd: dan wil je toch blijven.
		const back = Math.abs(speed) > 0.3 && Math.sign(speed) !== Math.sign(dx);
		const to = side && !back ? outcome(dx, e.timeStamp - at, !!sides.prev, !!sides.next) : 0;
		if (!to) return void stop();
		const href = (to === 1 ? sides.next : sides.prev)!.href;
		if (frame) { cancelAnimationFrame(frame); draw(); }
		sides = null;
		side = false;
		busy = true;
		window.removeEventListener('touchmove', move);
		heading.to = href;
		try {
			await glide(dx, -to * innerWidth);
			// De kopie ligt nu precies op zijn plek; eronder komt de echte pagina.
			await go(href);
			await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
		} finally {
			clear();
			heading.to = '';
			busy = false;
		}
	};
	window.addEventListener('touchstart', start, { passive: true });
	window.addEventListener('touchend', end);
	window.addEventListener('touchcancel', stop);
	return () => {
		window.removeEventListener('touchmove', move);
		clear();
		window.removeEventListener('touchstart', start);
		window.removeEventListener('touchend', end);
		window.removeEventListener('touchcancel', stop);
	};
}
