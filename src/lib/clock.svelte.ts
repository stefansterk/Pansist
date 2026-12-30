/** Tikt elke minuut, zodat wat we onthouden (zoals de boodschappenlijst) meegaat met een nieuwe dag of een bestelmoment. */
class Clock {
	tick = $state(0);
	start(): () => void {
		const go = () => { if (document.visibilityState === 'visible') this.tick++; };
		const timer = setInterval(go, 60_000);
		document.addEventListener('visibilitychange', go);
		return () => {
			clearInterval(timer);
			document.removeEventListener('visibilitychange', go);
		};
	}
}
export const clock = new Clock();
