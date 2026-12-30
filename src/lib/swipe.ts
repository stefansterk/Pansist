/**
 * Met een veeg naar links of rechts naar de pagina ernaast. De pagina schuift mee met je vinger; laat je te vroeg los, dan
 * veert hij terug. Niet vanaf de rand (daar gaat de telefoon zelf terug), niet in een venster en niet op iets dat zelf schuift.
 */
const EDGE = 24;
/** Zo ver vegen telt altijd; een snelle veeg hoeft maar half zo ver. */
const FAR = 80;

/** 1 = de volgende pagina, -1 = de vorige, 0 = blijven. */
export function outcome(dx: number, ms: number, hasPrev: boolean, hasNext: boolean): -1 | 0 | 1 {
	const enough = Math.abs(dx) >= FAR || (Math.abs(dx) >= FAR / 2 && Math.abs(dx) / Math.max(ms, 1) > 0.45);
	if (!enough) return 0;
	return dx < 0 ? (hasNext ? 1 : 0) : hasPrev ? -1 : 0;
}

function blocked(el: Element | null): boolean {
	if (document.querySelector('dialog[open]')) return true;
	for (let e = el; e && e !== document.body; e = e.parentElement) {
		if (e.matches('input, textarea, select, .grip, nav, [data-geen-veeg]')) return true;
		if (e.scrollWidth > e.clientWidth + 2 && /auto|scroll/.test(getComputedStyle(e).overflowX)) return true;
	}
	return false;
}

/** around: welke pagina's ernaast liggen, of null als hier niet geveegd kan worden. go: erheen gaan. */
export function watchSwipe(around: () => { prev: boolean; next: boolean } | null, go: (step: -1 | 1) => Promise<unknown>): () => void {
	const calm = matchMedia('(prefers-reduced-motion: reduce)');
	let x = 0, y = 0, at = 0, dx = 0;
	let sides: { prev: boolean; next: boolean } | null = null;
	let side = false;
	let busy = false;
	// Vaste knoppen onderin blijven staan; alleen de inhoud schuift.
	const parts = () => [...document.querySelectorAll<HTMLElement>('main > *')].filter((e) => getComputedStyle(e).position !== 'fixed');
	const clear = () => { document.documentElement.classList.remove('veegt'); for (const e of document.querySelectorAll<HTMLElement>('main > *')) e.style.transform = ''; };

	const move = (e: TouchEvent) => {
		if (!sides) return;
		if (e.touches.length > 1) return stop();
		dx = e.touches[0].clientX - x;
		const dy = e.touches[0].clientY - y;
		if (!side) {
			if (Math.abs(dx) < 10 && Math.abs(dy) < 10) return;
			if (Math.abs(dx) < Math.abs(dy) * 1.5) return stop();
			side = true;
			document.documentElement.classList.add('veegt');
		}
		if (e.cancelable) e.preventDefault();
		const open = dx < 0 ? sides.next : sides.prev;
		if (!calm.matches) for (const p of parts()) p.style.transform = `translateX(${Math.round(open ? dx : dx / 5)}px)`;
	};
	const back = () => {
		if (!calm.matches) for (const p of parts()) { const from = p.style.transform; if (from) p.animate([{ transform: from }, { transform: 'none' }], { duration: 160, easing: 'ease-out' }); }
		clear();
	};
	const stop = () => {
		if (side) back();
		sides = null;
		side = false;
		window.removeEventListener('touchmove', move);
	};
	const start = (e: TouchEvent) => {
		if (busy || sides || e.touches.length !== 1) return;
		const t = e.touches[0];
		if (t.clientX < EDGE || t.clientX > innerWidth - EDGE) return;
		const a = around();
		if (!a || blocked(e.target as Element)) return;
		[x, y, at, dx, sides, side] = [t.clientX, t.clientY, e.timeStamp, 0, a, false];
		// Alleen tijdens een aanraking meekijken: dan blijft gewoon scrollen soepel.
		window.addEventListener('touchmove', move, { passive: false });
	};
	const end = async (e: TouchEvent) => {
		if (!sides) return;
		const to = side ? outcome(dx, e.timeStamp - at, sides.prev, sides.next) : 0;
		if (!to) return stop();
		sides = null;
		side = false;
		window.removeEventListener('touchmove', move);
		busy = true;
		try {
			await go(to);
			clear();
			if (!calm.matches) for (const p of parts()) p.animate([{ transform: `translateX(${to * 40}%)`, opacity: 0.3 }, { transform: 'none', opacity: 1 }], { duration: 170, easing: 'ease-out' });
		} finally {
			clear();
			busy = false;
		}
	};
	window.addEventListener('touchstart', start, { passive: true });
	window.addEventListener('touchend', end);
	window.addEventListener('touchcancel', stop);
	return () => {
		stop();
		window.removeEventListener('touchstart', start);
		window.removeEventListener('touchend', end);
		window.removeEventListener('touchcancel', stop);
	};
}
