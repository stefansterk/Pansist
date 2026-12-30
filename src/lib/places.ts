import type { TabHref } from './tabs.ts';

/** Waar je gebleven was op de hoofdpagina's, zolang de app open is. Zo kom je na een uitstapje op dezelfde plek terug. */
type Places = { scroll: Partial<Record<TabHref, number>>; store: string; stock: string; type: string; group: string | null; diet: string };
const fresh = (): Places => ({ scroll: {}, store: 'alle', stock: 'alles', type: 'alle', group: null, diet: 'alle' });
export const places = fresh();
export const forgetPlaces = () => void Object.assign(places, fresh());
