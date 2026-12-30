/** AH Terra, het plantaardige merk van Albert Heijn. Als merk staat er "AH Terra", "Albert Heijn Terra" of alleen "Terra". */
const TERRA = /^((ah|albert heijn)\s+)?terra\b/i;
export const isTerra = (p: { name: string; brand: string | null }): boolean => /^((ah|albert heijn)\s+)?terra$/i.test(p.brand?.trim() ?? '') || TERRA.test(p.name.trim());
