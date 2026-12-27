/**
 * Op de telefoon schuift het toetsenbord over de app heen: vensters onderin verdwijnen er dan achter.
 * Dit houdt bij hoeveel er nog zichtbaar is, zodat vensters erboven kunnen gaan staan.
 *   --kb    ruimte onderin die het toetsenbord inneemt
 *   --seen  hoogte die nog zichtbaar is
 */
export type Room = { open: boolean; /** Verborgen strook onderaan. */ kb: number; /** Zichtbare hoogte. */ seen: number };

export function roomOf(full: number, v: { height: number; offsetTop: number; scale: number }): Room {
	// Kleiner dan dit is het de adresbalk; bij inzoomen klopt de hoogte ook niet.
	const open = v.scale < 1.05 && full - v.height > 120;
	return { open, kb: open ? Math.max(0, Math.round(full - v.height - v.offsetTop)) : 0, seen: Math.round(v.height) };
}

export function watchKeyboard(): () => void {
	const v = window.visualViewport;
	if (!v) return () => {};
	const root = document.documentElement;
	let was = '';
	const update = () => {
		const r = roomOf(window.innerHeight, v);
		const key = `${r.open}|${r.kb}|${r.open && r.seen}`;
		if (key === was) return;
		was = key;
		root.classList.toggle('typing', r.open);
		if (r.open) {
			root.style.setProperty('--kb', `${r.kb}px`);
			root.style.setProperty('--seen', `${r.seen}px`);
			// Het venster is net verschoven: het veld waarin je typt moet in beeld blijven.
			requestAnimationFrame(() => {
				const el = document.activeElement;
				if (el instanceof HTMLElement && el.matches('input, textarea') && el.closest('dialog')) el.scrollIntoView({ block: 'nearest' });
			});
		} else {
			root.style.removeProperty('--kb');
			root.style.removeProperty('--seen');
		}
	};
	v.addEventListener('resize', update);
	v.addEventListener('scroll', update);
	update();
	return () => {
		v.removeEventListener('resize', update);
		v.removeEventListener('scroll', update);
	};
}
