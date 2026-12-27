/** Hoe ver een gerecht van een dag af staat: terug (al gegeten of eerder gepland) en vooruit (later gepland). */
export type Gap = { /** Dagen sinds de vorige keer, null als die er niet is. */ ago: number | null; /** Dagen tot de volgende keer. */ next: number | null; nextDate: string | null };

const dayNo = (iso: string) => Math.round(Date.parse(iso + 'T00:00:00Z') / 86400000);

/** Dezelfde dag telt als 0 dagen vooruit: dan staat het er al. */
export function gapOf(dates: string[], date: string): Gap {
	const d = dayNo(date);
	const before = dates.filter((x) => dayNo(x) < d).sort().pop();
	const after = dates.filter((x) => dayNo(x) >= d).sort()[0];
	return { ago: before ? d - dayNo(before) : null, next: after ? dayNo(after) - d : null, nextDate: after ?? null };
}

/** Afstand tot de dichtstbijzijnde keer, vooruit of terug. */
export const nearest = (g: Gap) => Math.min(g.ago ?? Infinity, g.next ?? Infinity);

type Item = { score: number; gap: Gap; /** Allergie of iets wat het huishouden niet eet: nooit voorstellen. */ blocked: boolean; /** Al voorgesteld voor een andere dag in deze ronde. */ used?: boolean };

/**
 * Voorstellen op volgorde. De grens "niet herhalen binnen" is hard: pas als er niets anders over is,
 * volgen de gerechten die het langst geleden zijn. Dichterbij dan min dagen komt een gerecht nooit terug.
 * Met all komen die er altijd achteraan, voor wie zelf om iets anders vraagt.
 */
export function rank<T extends Item>(list: T[], limit: number, { min = 1, all = false }: { min?: number; all?: boolean } = {}): T[] {
	const open = list.filter((x) => !x.blocked).sort((a, b) => b.score - a.score);
	const free = open.filter((x) => nearest(x.gap) >= limit);
	const tiers = [
		free.filter((x) => !x.used),
		free.filter((x) => x.used),
		open.filter((x) => nearest(x.gap) < limit && nearest(x.gap) >= min).sort((a, b) => nearest(b.gap) - nearest(a.gap) || b.score - a.score)
	];
	return all ? tiers.flat() : (tiers.find((t) => t.length) ?? []);
}
