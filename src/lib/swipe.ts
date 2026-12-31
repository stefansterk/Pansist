/**
 * Wanneer telt een veeg? Niet vanaf de rand (daar gaat de telefoon zelf terug), niet in een venster en niet op iets dat zelf
 * schuift. Het bewegen zelf staat in swipe.svelte.ts.
 */
export const EDGE = 24;
/** Zo ver vegen telt altijd; een snelle veeg hoeft maar half zo ver. */
const FAR = 80;

/** 1 = de volgende pagina, -1 = de vorige, 0 = blijven. */
export function outcome(dx: number, ms: number, hasPrev: boolean, hasNext: boolean): -1 | 0 | 1 {
	const enough = Math.abs(dx) >= FAR || (Math.abs(dx) >= FAR / 2 && Math.abs(dx) / Math.max(ms, 1) > 0.45);
	if (!enough) return 0;
	return dx < 0 ? (hasNext ? 1 : 0) : hasPrev ? -1 : 0;
}

export const blocked = (el: Element | null): boolean => !!document.querySelector('dialog[open]') || ownMove(el);
/** Doet dit onderdeel zelf iets met een veeg, zoals een invoerveld of een rij die schuift? */
export function ownMove(el: Element | null): boolean {
	for (let e = el; e && e !== document.body; e = e.parentElement) {
		if (e.matches('input, textarea, select, .grip, nav, [data-geen-veeg]')) return true;
		if (e.scrollWidth > e.clientWidth + 2 && /auto|scroll/.test(getComputedStyle(e).overflowX)) return true;
	}
	return false;
}
