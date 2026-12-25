export type Unit = 'st' | 'g' | 'ml';
export type Diet = 'vegan' | 'vega' | 'vis' | 'vlees';
export type Category =
	| 'groente' | 'brood' | 'vlees' | 'zuivel' | 'droog' | 'conserven'
	| 'diepvries' | 'drinken' | 'snoep' | 'huishouden' | 'overig';

export type Store = { id: string; household_id: string; name: string; kind: 'winkel' | 'bezorg'; color: string | null; sort: number };

export type Product = {
	id: string;
	household_id: string;
	name: string;
	brand: string | null;
	barcode: string | null;
	category: Category;
	unit: Unit;
	pack: number;
	min_qty: number;
	shelf_days: number | null;
	diet: Diet;
	store_id: string | null;
	image_url: string | null;
	off_code: string | null;
	updated_at: string;
};

export type Batch = { id: string; household_id: string; product_id: string; qty: number; expires_on: string | null; added_at: string };

export const CATEGORIES: { id: Category; name: string; shelf: number | null }[] = [
	{ id: 'groente', name: 'Groente & fruit', shelf: 5 },
	{ id: 'brood', name: 'Brood', shelf: 4 },
	{ id: 'vlees', name: 'Vlees & vis', shelf: 3 },
	{ id: 'zuivel', name: 'Zuivel & eieren', shelf: 7 },
	{ id: 'droog', name: 'Droge waren', shelf: null },
	{ id: 'conserven', name: 'Conserven & sauzen', shelf: null },
	{ id: 'diepvries', name: 'Diepvries', shelf: null },
	{ id: 'drinken', name: 'Drinken', shelf: null },
	{ id: 'snoep', name: 'Snoep & snacks', shelf: null },
	{ id: 'huishouden', name: 'Huishouden', shelf: null },
	{ id: 'overig', name: 'Overig', shelf: null }
];

export const DIETS: { id: Diet; name: string }[] = [
	{ id: 'vegan', name: 'Plantaardig' },
	{ id: 'vega', name: 'Vegetarisch' },
	{ id: 'vis', name: 'Vis' },
	{ id: 'vlees', name: 'Vlees' }
];

export const UNITS: { id: Unit; name: string; short: string }[] = [
	{ id: 'st', name: 'Stuks', short: 'st' },
	{ id: 'g', name: 'Gram', short: 'g' },
	{ id: 'ml', name: 'Milliliter', short: 'ml' }
];

export const catName = (c: Category) => CATEGORIES.find((x) => x.id === c)?.name ?? 'Overig';
