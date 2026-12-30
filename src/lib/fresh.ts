/**
 * De app opent uit het geheugen van de telefoon, dus meteen. Staat er een nieuwe versie klaar, dan stapt hij over op een moment
 * dat je er niets van merkt: vlak na het openen, bij terugkomen in de app, of bij de volgende pagina.
 */
let waiting = false;
export const newVersion = () => waiting;

export function watchVersion(mine: string, shell: string): () => void {
	const sw = navigator.serviceWorker as ServiceWorkerContainer | undefined;
	if (!sw?.controller) return () => {}; // eerste keer: er is nog geen oude versie
	let touched = false;
	const began = Date.now();
	const touch = () => (touched = true);
	const idle = () => !document.querySelector('dialog[open]') && !document.activeElement?.matches('input, textarea, select');
	const ready = async () => {
		// Is wat nu open staat al de nieuwe versie, dan hoeft er niets.
		// De oude staat er dan soms nog even naast, dus kijken in de laatst gemaakte.
		const last = (await caches.keys()).filter((k) => /^pansist-\d+$/.test(k)).pop();
		const page = last ? await (await (await caches.open(last)).match(shell))?.text().catch(() => '') : '';
		if (page?.includes(mine)) return;
		waiting = true;
		if (!touched && Date.now() - began < 15_000 && idle()) location.reload();
	};
	const back = () => { if (waiting && document.visibilityState === 'visible' && idle()) location.reload(); };
	sw.addEventListener('controllerchange', ready);
	document.addEventListener('visibilitychange', back);
	window.addEventListener('pointerdown', touch, { capture: true });
	window.addEventListener('keydown', touch, { capture: true });
	return () => {
		sw.removeEventListener('controllerchange', ready);
		document.removeEventListener('visibilitychange', back);
		window.removeEventListener('pointerdown', touch, { capture: true });
		window.removeEventListener('keydown', touch, { capture: true });
	};
}
