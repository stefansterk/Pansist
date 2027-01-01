import { asks, type Ask } from './fillIn.ts';
import { addDaysISO, todayISO } from './format';
import { kitchen } from './kitchen.svelte';
import { pantry } from './pantry.svelte';
import { shopping } from './shopping.svelte';

const KEY = 'pansist:aanvullen';
const read = (): Record<string, string> => { try { return JSON.parse(localStorage.getItem(KEY) ?? '{}'); } catch { return {}; } };
/** Beantwoord of overgeslagen, met tot wanneer we het niet meer vragen. Alleen op dit apparaat. */
let said = $state<Record<string, string>>(read());
const until = (key: string, days: number) => {
	const today = todayISO();
	said = { ...Object.fromEntries(Object.entries(said).filter(([, d]) => d >= today)), [key]: addDaysISO(today, days) };
	try {
		localStorage.setItem(KEY, JSON.stringify(said));
	} catch {
		/* privé-venster: dan vraagt de app het later nog eens */
	}
};
const quiet = (key: string) => (said[key] ?? '') >= todayISO();

const use = $derived.by(() => {
	const n = new Map<string, number>();
	const plus = (id: string | null | undefined, x: number) => id && n.set(id, (n.get(id) ?? 0) + x);
	const live = new Set(kitchen.live.map((p) => p.recipe_id));
	const seen = new Set<string>();
	for (const i of kitchen.ingredients) {
		if (!i.product_id || seen.has(`${i.recipe_id}|${i.product_id}`)) continue;
		seen.add(`${i.recipe_id}|${i.product_id}`);
		plus(i.product_id, live.has(i.recipe_id) ? 5 : 2);
	}
	for (const l of shopping.lines) plus(l.product_id, 4);
	for (const p of pantry.products) if (pantry.stockOf(p.id) > 0) plus(p.id, 1);
	return n;
});
const list = $derived(asks(pantry.products, { use: (id) => use.get(id) ?? 0, priced: (id) => !kitchen.pricesOn || pantry.priced(id), often: (id) => (use.get(id) ?? 0) >= 4 && pantry.stockOf(id) > 0, said: (a) => quiet(`${a.id}:${a.kind}`) }));

export const fillIn = {
	get asks() { return list; },
	/** Zoveel producten zijn nog niet compleet. */
	get products() { return new Set(list.map((a) => a.id)).size; },
	done: (a: Ask, days: number) => until(`${a.id}:${a.kind}`, days),
	get hidden() { return quiet('kaart'); },
	hide: () => until('kaart', 7)
};
