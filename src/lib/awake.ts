export const canStayAwake = () => typeof navigator !== 'undefined' && 'wakeLock' in navigator;
/** Houdt het scherm aan zolang het nodig is, ook nadat je even in een andere app was. Geeft terug hoe het weer stopt. */
export function stayAwake(): () => void {
	let lock: WakeLockSentinel | null = null;
	let gone = false;
	const ask = () => {
		if (document.visibilityState !== 'visible' || !canStayAwake()) return;
		navigator.wakeLock.request('screen').then((l) => { if (gone) l.release(); else lock = l; }).catch(() => {});
	};
	ask();
	document.addEventListener('visibilitychange', ask);
	return () => {
		gone = true;
		document.removeEventListener('visibilitychange', ask);
		lock?.release().catch(() => {});
	};
}
