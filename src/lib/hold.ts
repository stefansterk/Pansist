/** Zo lang houd je een knop ingedrukt voordat de extra keuze verschijnt. */
export const HOLD_MS = 500;
/** Schuift je vinger verder dan dit, dan was je aan het scrollen. */
const SLACK = 10;
const CAPTURE = { capture: true };

/** Lang indrukken als snelle weg, naast de gewone tik. Geef dezelfde keuze altijd ook een zichtbare knop: dit zie je niet en werkt niet met toetsenbord of schermlezer. */
export function hold(run: () => void) {
	return (el: HTMLElement) => {
		let timer: ReturnType<typeof setTimeout> | undefined;
		let x = 0;
		let y = 0;
		/** Loslaten na lang indrukken telt ook als tik; die mag de knop of het nieuwe venster niet bereiken. */
		const swallow = (e: Event) => { e.preventDefault(); e.stopPropagation(); };
		const free = () => window.removeEventListener('click', swallow, CAPTURE);
		const released = () => {
			window.removeEventListener('pointerup', released, CAPTURE);
			window.removeEventListener('pointercancel', released, CAPTURE);
			setTimeout(free, 60);
		};
		const stop = () => clearTimeout(timer);
		const down = (e: PointerEvent) => {
			stop();
			if (e.button !== 0 || !e.isPrimary || (el as HTMLButtonElement).disabled) return;
			x = e.clientX;
			y = e.clientY;
			timer = setTimeout(() => {
				window.addEventListener('click', swallow, CAPTURE);
				window.addEventListener('pointerup', released, CAPTURE);
				window.addEventListener('pointercancel', released, CAPTURE);
				try { navigator.vibrate?.(30); } catch { /* kan hier niet */ }
				run();
			}, HOLD_MS);
		};
		const move = (e: PointerEvent) => { if (Math.hypot(e.clientX - x, e.clientY - y) > SLACK) stop(); };
		/** Anders opent Android bij lang indrukken zijn eigen menu. */
		const menu = (e: Event) => e.preventDefault();
		const on: [string, EventListener][] = [['pointerdown', down as EventListener], ['pointermove', move as EventListener], ['pointerup', stop], ['pointercancel', stop], ['pointerleave', stop], ['contextmenu', menu]];
		for (const [t, f] of on) el.addEventListener(t, f);
		return () => {
			stop();
			for (const [t, f] of on) el.removeEventListener(t, f);
		};
	};
}
