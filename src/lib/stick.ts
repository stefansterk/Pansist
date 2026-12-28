/**
 * Zoekbalk die bovenaan blijft staan tijdens het scrollen (samen met de klasse "stick").
 * Typ je verder terwijl je halverwege bent, dan gaat de lijst terug naar het begin: daar staan de beste resultaten.
 */
export function stick(el: HTMLElement): () => void {
	const toStart = () => {
		const box = el.closest('dialog');
		const before = el.previousElementSibling;
		const top = box ? box.getBoundingClientRect().top : 0;
		const at = box ? box.scrollTop : window.scrollY;
		// De eigen plek van de balk, ook als hij nu vastgeplakt zit.
		const home = before ? at + before.getBoundingClientRect().bottom - top : 0;
		if (at > home) (box ?? window).scrollTo({ top: Math.max(0, home) });
	};
	el.addEventListener('input', toStart);
	return () => el.removeEventListener('input', toStart);
}

/** Een venster (of een ander deel ervan) begint bovenaan, ook als de knop ernaartoe onderaan stond. */
export function toTop(el: HTMLElement) {
	const box = el.closest('dialog');
	box?.scrollTo(0, 0);
	return () => box?.scrollTo(0, 0);
}
