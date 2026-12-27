/** Wat een huishouden steeds opnieuw koopt, en wanneer dat weer aan de beurt is. */
export type Rhythm = { /** Dagen tussen twee keer kopen, meestal. */ every: number; /** Dagen sinds de laatste keer. */ ago: number; /** Aantal keer gekocht. */ times: number; due: boolean };

const dayNo = (iso: string) => Math.round(Date.parse(iso.slice(0, 10) + 'T00:00:00Z') / 86400000);
const median = (l: number[]) => {
	const s = [...l].sort((a, b) => a - b);
	const m = s.length >> 1;
	return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};

/**
 * Pas vanaf drie keer kopen, en alleen als de tussenpozen op elkaar lijken. Twee dagen achter elkaar telt als één keer.
 * Is het al veel langer geleden dan normaal, dan kopen ze het niet meer en vragen we er niet naar.
 */
export function rhythmOf(dates: string[], today: string): Rhythm | null {
	const days: number[] = [];
	for (const d of dates.map(dayNo).sort((a, b) => a - b)) if (!days.length || d - days[days.length - 1] > 1) days.push(d);
	if (days.length < 3) return null;
	const gaps = days.slice(1).map((d, i) => d - days[i]).slice(-6);
	const every = Math.round(median(gaps));
	if (every < 2 || every > 60) return null;
	const steady = gaps.filter((g) => Math.abs(g - every) <= Math.max(2, every * 0.4)).length;
	if (steady / gaps.length < 0.6) return null;
	const ago = dayNo(today) - days[days.length - 1];
	return { every, ago, times: days.length, due: ago >= every - (every >= 7 ? 1 : 0) && ago <= every * 2.5 + 3 };
}
