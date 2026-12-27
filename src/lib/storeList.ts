import type { Store } from './types';

export type StoreSuggestion = { name: string; kind: Store['kind']; color: string | null; color2?: string; delivers?: Store['delivers'] };

/**
 * Supermarkten in Nederland, nagelopen in december 2026. Kleuren komen uit de logo's; zonder zekere kleur blijft
 * het bolletje grijs en kiest het huishouden zelf. Niet opgenomen: Boni (laatste winkel dicht op 23 december 2026,
 * verder als Nettorama), Deen, Jan Linders en Marqt (overgenomen) en MCD (nog 2 winkels, wordt Boon's Markt).
 */
export const STORE_GROUPS: { title: string; stores: StoreSuggestion[] }[] = [
	{
		title: 'Landelijk',
		stores: [
			{ name: 'Albert Heijn', kind: 'winkel', color: '#00ADE6' },
			{ name: 'Jumbo', kind: 'winkel', color: '#EEB717', color2: '#000000' },
			{ name: 'Lidl', kind: 'winkel', color: '#0050AA', color2: '#FFF000' },
			{ name: 'Aldi', kind: 'winkel', color: '#00005F', color2: '#00B4DC' },
			{ name: 'Plus', kind: 'winkel', color: '#7AB51D' },
			{ name: 'SPAR', kind: 'winkel', color: '#007F3F', color2: '#E30613' }
		]
	},
	{
		title: 'In delen van het land',
		stores: [
			{ name: 'Dirk', kind: 'winkel', color: '#E30613' },
			{ name: 'Nettorama', kind: 'winkel', color: '#FFE800', color2: '#E4002B' },
			{ name: 'Vomar', kind: 'winkel', color: '#EE3135' },
			{ name: 'DekaMarkt', kind: 'winkel', color: '#E2231A' },
			{ name: 'Hoogvliet', kind: 'winkel', color: '#00AEEF', color2: '#E4141C' },
			{ name: 'Poiesz', kind: 'winkel', color: '#2F9E46', color2: '#F7A12B' },
			{ name: "Boon's Markt", kind: 'winkel', color: '#D31245' },
			{ name: "Boon's Dagmarkt", kind: 'winkel', color: '#D31245' },
			{ name: 'Coop', kind: 'winkel', color: null },
			{ name: 'Dagwinkel', kind: 'winkel', color: null }
		]
	},
	{
		title: 'Biologisch en Aziatisch',
		stores: [
			{ name: 'Ekoplaza', kind: 'winkel', color: '#6B2077', color2: '#00843D' },
			{ name: 'Odin', kind: 'winkel', color: '#4A4A49' },
			{ name: 'Amazing Oriental', kind: 'winkel', color: '#E0504F' }
		]
	},
	{
		title: 'Alleen online',
		stores: [
			{ name: 'Picnic', kind: 'bezorg', color: '#E1171E' },
			{ name: 'Crisp', kind: 'bezorg', color: '#003D43', color2: '#2E8B6A' },
			{ name: 'Pieter Pot', kind: 'bezorg', color: '#2D5B3C', delivers: ['droog', 'kruiden', 'conserven', 'sauzen', 'beleg'] },
			{ name: 'Butlon', kind: 'bezorg', color: '#009FE3' },
			// Flink brengt binnen het uur: er is geen bezorgdag om op te plannen, dus het werkt als een gewone winkel.
			{ name: 'Flink', kind: 'winkel', color: '#E31C79', color2: '#FFB3D9' }
		]
	}
];
