import type { UseMode } from './types';

/** De hoofdpagina's, in de volgorde van de tabbalk. Vegen gaat naar de pagina ernaast. */
export const TABS = [
	{ href: '/week', label: 'Week', head: 'Komende 7 dagen', icon: 'M4 7h16M4 7v12a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1V7M4 7V6a1 1 0 0 1 1-1h14a1 1 0 0 1 1 1v1M8 3v4M16 3v4' },
	{ href: '/lijst', label: 'Lijst', head: 'Boodschappen', icon: 'M3 5h2l2.5 11h11L21 8H7M10 20h.01M18 20h.01' },
	{ href: '/voorraad', label: 'Voorraad', head: 'Voorraad', icon: 'M4 4h16v16H4zM4 12h16M10 8h4M10 16h4' },
	{ href: '/gerechten', label: 'Gerechten', head: 'Gerechten', icon: 'M5 4h11a3 3 0 0 1 3 3v13H8a3 3 0 0 1-3-3zM5 17a3 3 0 0 1 3-3h11' },
	{ href: '/meer', label: 'Meer', head: 'Meer', icon: 'M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM2 21a7 7 0 0 1 14 0M16 3.5a4 4 0 0 1 0 7.5M22 21a7 7 0 0 0-4-6.3' }
] as const;
export type TabHref = (typeof TABS)[number]['href'];
/** Wie alleen de lijst mag gebruiken, heeft ook alleen die pagina's. Zonder lijst of voorraad vallen die tabs weg. */
export const tabsFor = (canEdit: boolean, mode: UseMode = 'alles') =>
	TABS.filter((t) => (canEdit ? (t.href !== '/lijst' || mode !== 'koken') && (t.href !== '/voorraad' || mode === 'alles') : t.href === '/lijst' || t.href === '/meer'));
