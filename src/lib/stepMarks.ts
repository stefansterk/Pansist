/**
 * Waar een stap op wacht, opgeschreven aan het eind van de regel: "↳ na 4", "↳ na 4 en 8", of "↳ meteen" als hij nergens op wacht.
 * De nummers zijn de regels van de bereiding, zoals ze op het scherm genummerd staan.
 */
const MARK = /\s*↳\s*(?:(?<free>meteen)|(?:pas\s+)?na\s+(?:stap(?:pen)?\s+)?(?<list>\d+(?:\s*(?:,|&|\ben\b)\s*(?:stap\s+)?\d+)*))(?!\d)/giu;

/** De stappen van een bereiding, zonder lege regels. */
export const stepLines = (text: string | null | undefined): string[] => (text ?? '').split('\n').map((s) => s.trim()).filter(Boolean);
/** De stap zoals je hem leest, zonder het teken. */
export const plainStep = (line: string) => line.replace(MARK, '').trim();
/** De nummers achter het teken, vanaf 0. Leeg is "meteen"; null als er niets bij staat. */
export function readMark(line: string): number[] | null {
	const g = line.matchAll(MARK).next().value?.groups;
	if (!g) return null;
	return g.free ? [] : [...new Set([...g.list.matchAll(/\d+/g)].map((m) => Number(m[0]) - 1))].sort((a, b) => a - b);
}
/** "4", "4 en 8", "4, 5 en 8". */
export const sayNumbers = (at: number[]) => at.map((n) => n + 1).join(', ').replace(/, (\d+)$/, ' en $1');
/** Zet het teken erachter, of haalt het weg bij null. De rest van de regel blijft zoals hij is. */
export function writeMark(line: string, needs: number[] | null): string {
	const bare = line.replace(MARK, '').trimEnd();
	return needs === null ? bare : `${bare} ↳ ${needs.length ? `na ${sayNumbers(needs)}` : 'meteen'}`;
}
/** Een stap in een paar woorden: "Kook de eieren" uit "Intussen: kook de eieren. ⏱ 8 min". */
export function shortStep(line: string, most = 34): string {
	const s = plainStep(line).replace(/⏱.*$/s, '').replace(/^(intussen|ondertussen)\b[\s:,]*/i, '').trim();
	const first = (s.match(/^.*?(?=[.!?;:](?:\s|$)|, )/s)?.[0] ?? s).replace(/[.!?;:,]+$/, '') || s;
	const cut = first.length <= most ? first : first.slice(0, most + 1).replace(/\s+\S*$/, '').replace(/(\s+(in|op|met|de|het|een|en|van|aan|tot|voor|onder|over|bij|uit|\d+( ?(g|kg|ml|l|el|tl|min|graden))?))+$/i, '');
	return cut.charAt(0).toUpperCase() + cut.slice(1);
}
