import type { UseMode } from './types';

/** De drie manieren om Pansist te gebruiken. Geldt voor het hele huishouden. */
export const MODES: { id: UseMode; name: string; text: string }[] = [
	{ id: 'koken', name: 'Alleen koken', text: 'Gerechten, weekmenu en kookstand met timers' },
	{ id: 'boodschappen', name: 'Koken en boodschappen', text: 'Ook een lijst uit je weekmenu. Geen voorraad bijhouden' },
	{ id: 'alles', name: 'Alles, met voorraad', text: 'De lijst rekent met wat je in huis hebt, en je ziet wat op moet' }
];
/** Wat bijna iedereen in de kast heeft staan. Geldt tot het huishouden zelf iets wijzigt. */
export const STAPLES = ['olie', 'olijfolie', 'zonnebloemolie', 'peper', 'zwarte peper', 'zout', 'zeezout'];
export const nameKey = (s: string) => s.trim().toLowerCase();
