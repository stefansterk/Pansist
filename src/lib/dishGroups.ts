/** Groepen voor gerechten. Een gerecht kan bij meer groepen horen, zoals een salade van de barbecue. */
export type DishGroup = 'soep' | 'salade' | 'oven' | 'stamppot' | 'pan' | 'bbq';

export const DISH_GROUPS: { id: DishGroup; name: string }[] = [
	{ id: 'soep', name: 'Soep' },
	{ id: 'salade', name: 'Salade' },
	{ id: 'oven', name: 'Ovengerecht' },
	{ id: 'stamppot', name: 'Stamppot' },
	{ id: 'pan', name: 'Wok of pan' },
	{ id: 'bbq', name: 'Barbecue' }
];

const BY_NAME: [DishGroup, RegExp][] = [
	['soep', /soep(?!stengel)|\bramen\b|\bpho\b|bisque|\bgazpacho/],
	['salade', /salade|\bslaatje|poke ?bowl|\btabouleh?\b/],
	['oven', /(^|[^b])oven|lasagne|gratin|gegratineer|quiche|pizza|plaattaart|hartige taart|cannelloni|parmigiana|moussaka|enchilada|traybake/],
	['stamppot', /stamppot|hutspot|stoemp|hete bliksem|\bstamp\b/],
	['pan', /\bwok|roerbak|\bnasi\b|\bbami\b|curry\b|risotto|paella|omelet|pannenkoek|shakshuka|tjap ?tjoy|\bone ?pot|eenpans|koekenpan/],
	['bbq', /barbecue|\bbbq\b|\bgrill|gegrild|spies(jes|en)?\b/]
];

/** Groepen op basis van de naam: "Bloemkoolsoep uit de oven" hoort bij soep en oven. */
export function groupsFromName(name: string): DishGroup[] {
	const n = name.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
	return BY_NAME.filter(([, re]) => re.test(n)).map(([g]) => g);
}

/** Zelf gekozen gaat voor; ook "geen" is een keuze. */
export const groupsOf = (r: { name: string; groups?: DishGroup[] | null }): DishGroup[] => r.groups ?? groupsFromName(r.name);
export const groupName = (g: DishGroup) => DISH_GROUPS.find((x) => x.id === g)?.name ?? g;
