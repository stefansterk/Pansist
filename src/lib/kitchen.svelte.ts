import { convert } from './substitutes';
import { average, gradeOf, type Grade } from './nutri';
import type { RealtimeChannel } from '@supabase/supabase-js';
import { supabase, settled } from './supabase';
import { auth } from './auth.svelte';
import { pantry, kitchenPrefs } from './pantry.svelte';
import { inProductUnit } from './ingredients';
import { looks, optionLabels, type Look } from './variants';
import { sharedWords } from './sets';
import { todayISO } from './format';
import { onDeleted, without } from './live';
import { groupBy } from './group';
import { awayDays, awayOn, RHYTHM_DAYS, type Away, type PastDinner } from './awayDays';
import { readSnapshot, saveSnapshot } from './snapshot';
import { allRows } from './allRows';
import { limits, reach, Unsure } from './reach';
import { type Choices, isCourse, strictestDiet, type Diet, type HouseholdMember, type HouseholdSettings, type Ingredient, type Leftover, type MealPlan, type Recipe, type StockNow, type Meal, type Rating, type Product, type UseMode } from './types';
import { nameKey, STAPLES } from './useMode';
import { BASES, PROTEINS, baseOf, proteinOf, isWhole, wholegrain, type Base, type Protein } from './variety';
import { gapOf, nearest, rank, type Gap } from './repeat';
import { fitsRest, restsOf, type Rest, type Use } from './rests';
import { isLoose } from './packs';
import { keeps, openDays, surplus, type Surplus } from './finishUp';
import { addDaysISO, daysUntil, fmtQty } from './format';
import { allergyHits, mentions, counted } from './allergens';

export type Need = { product_id: string; qty: number; /** Zelf gekozen uit een groep: dan precies dit product, geen ander uit de groep. */ exact?: true };
export type DayCheck = { date: string; missing: { product_id: string; short: number }[]; unknown: string[]; /** Wat er per gerecht (id uit de planning) nog ontbreekt. */ per: Record<string, string[]> };

/** Gerechten, ingrediënten, planning en leden van het huishouden, live bijgewerkt. */
/** Volgorde op een dag. */
export const MEALS: Meal[] = ['ontbijt', 'lunch', 'voorgerecht', 'diner', 'bijgerecht', 'toetje', 'bakken', 'overig'];
export const MEAL_NAMES: Record<Meal, string> = { ontbijt: 'Ontbijt', lunch: 'Lunch', diner: 'Avondeten', voorgerecht: 'Voorgerecht', bijgerecht: 'Bijgerecht', toetje: 'Toetje', bakken: 'Bakken', overig: 'Overig' };
/** Alles naast het avondeten; daarvan kunnen er meer op een dag. */
/** Niet thuis koken: gekozen in plaats van gewoon uit eten. Staat in de notitie, en is dan ook de naam van die dag. */
export const AWAY = ['Afhalen of bestellen', 'Bij familie of vrienden'];
export const awayName = (p: { note: string | null }) => (p.note && AWAY.includes(p.note) ? p.note : 'Uit eten');
export const EXTRAS: Meal[] = ['ontbijt', 'lunch', 'bakken', 'overig'];

export const MEMBER_COLORS = ['#2f7d4f', '#a3530f', '#3f6fb5', '#7a4fa3', '#b3261e', '#0f6e56', '#7d5f12', '#54606b'];

/** Een (voorgenomen) gerecht op een dag, met de gekozen variant. */
/** Een van de alternatieven bij een ingrediënt. */
export type Option = Ingredient & { label: string };
/** Een keuze in een gerecht, met de alternatieven. */
type Slot = { id: string; options: Option[]; /** Gekoppelde producten uit één groep: kies je niets, dan kiest de app. */ set: boolean };
type Planned = { date: string; recipe_id: string; choices?: Choices | null };

/** "Bevat pinda, kan sporen bevatten van noten (allergie)" */
export const allergyText = (bad: { allergy: string[]; traces: string[] }) => {
	const sure = bad.allergy.filter((a) => !bad.traces.includes(a));
	const text = [sure.length ? `bevat ${sure.join(', ')}` : '', bad.traces.length ? `kan sporen bevatten van ${bad.traces.join(', ')}` : ''].filter(Boolean).join(', ');
	return `${text.charAt(0).toUpperCase()}${text.slice(1)} (allergie)`;
};

const toIngredient = (x: Ingredient): Ingredient => ({ ...x, qty: x.qty === null ? null : Number(x.qty) });

/** Heeft altijd iedereen in huis: hoeft niet aan een product gekoppeld. */
const MODE_KEY = 'pansist-gebruik';
const readMode = (): UseMode => {
	try {
		const v = localStorage.getItem(MODE_KEY);
		return v === 'koken' || v === 'boodschappen' ? v : 'alles';
	} catch {
		return 'alles';
	}
};
/** Iets dat voor een gerecht gehaald moet worden. of = het gekoppelde product waarvan de maat niet om te rekenen is. */
export type Wish = { key: string; product_id: string | null; of?: string; name: string; qty: number | null; unit: string | null; exact?: boolean };
const NO_LINK = /^(zout|peper|water|zout en peper)$/i;

class Kitchen {
	loaded = $state(false);
	error = $state('');
	/** Alle gerechten, ook verwijderde: die horen nog bij de eetgeschiedenis. */
	private allRecipes = $state<Recipe[]>([]);
	/** De gerechten om uit te kiezen. */
	recipes = $derived(this.allRecipes.filter((r) => !r.archived_at));
	archived = $derived(this.allRecipes.filter((r) => r.archived_at));
	ingredients = $state<Ingredient[]>([]);
	plans = $state<MealPlan[]>([]);
	/** Iedereen, ook wie alleen de lijst gebruikt (die eet en kookt niet mee). */
	people = $state<HouseholdMember[]>([]);
	/** Sterren per persoon; het gemiddelde staat bij het gerecht zelf. */
	ratings = $state<Rating[]>([]);
	members = $derived(this.people.filter((m) => m.role !== 'lijst'));
	settings = $state<HouseholdSettings | null>(null);
	/** Zoals het de vorige keer stond, zodat de tabbalk bij het openen niet verspringt. */
	private lastMode = $state<UseMode>(readMode());
	/** Hoe dit huishouden Pansist gebruikt. */
	get mode(): UseMode {
		return this.settings ? (this.settings.use_mode ?? 'alles') : this.lastMode;
	}
	/** Wordt er een voorraad bijgehouden? */
	get stockOn() {
		return this.mode === 'alles';
	}
	/** Prijzen en aanbiedingen in beeld? Zonder lijst zijn ze niet nodig. */
	get pricesOn() {
		return this.listOn && this.settings?.show_prices !== false;
	}
	/** Is er een boodschappenlijst? */
	get listOn() {
		return this.mode !== 'koken';
	}
	leftovers = $state<Leftover[]>([]);
	private channel: RealtimeChannel | null = null;
	private household = '';

	/** De laatst bewaarde stand laten zien; false als die er niet is. */
	private restore(hh: string): boolean {
		const snap = readSnapshot<{ recipes: Recipe[]; ingredients: Ingredient[]; plans: MealPlan[]; members: HouseholdMember[]; settings: HouseholdSettings | null; leftovers?: Leftover[] }>('kitchen', hh);
		if (!snap) return false;
		const { recipes, members, settings, ...rest } = snap.data;
		this.allRecipes = recipes;
		this.people = members;
		Object.assign(this, rest);
		this.applySettings(settings ?? null);
		this.loaded = true;
		return true;
	}

	async load(force = false) {
		const hh = auth.member?.household_id;
		if (!supabase || !hh) return;
		if (!force && this.household === hh && this.loaded) return;
		this.household = hh;
		this.error = '';
		const from = new Date(Date.now() - 30 * 86400000).toISOString().slice(0, 10);
		// Niet wachten op internet: meteen de laatste stand laten zien, en daarna bijwerken.
		if (!this.loaded) this.restore(hh);
		const [r, i, p, m, st, lo, rt] = await settled(() => Promise.all([
			allRows<Recipe>(() => supabase!.from('recipes').select('*').order('name')),
			allRows<Ingredient>(() => supabase!.from('recipe_ingredients').select('*').order('sort')),
			allRows<MealPlan>(() => supabase!.from('meal_plans').select('*').gte('date', from).order('date')),
			supabase!.from('members').select('id, name, role, user_id, auto_pick').eq('household_id', hh).order('created_at'),
			supabase!.from('household_settings').select('*').maybeSingle(),
			allRows<Leftover>(() => supabase!.from('leftovers').select('*').order('until')),
			allRows<Rating>(() => supabase!.from('recipe_ratings').select('id, household_id, recipe_id, member_id, rating'))
		]));
		if (this.household !== hh) return; // intussen gewisseld
		// Ook zonder instellingen niet verder: dan zouden allergieën stil wegvallen.
		const err = r.error ?? i.error ?? p.error ?? m.error ?? st.error ?? lo.error ?? rt.error;
		if (err) {
			if (!this.loaded && !this.restore(hh)) this.error = err.message;
			this.household = '';
			return;
		}
		this.allRecipes = r.data!;
		this.ingredients = i.data!.map(toIngredient);
		this.plans = p.data!;
		this.people = m.data as HouseholdMember[];
		this.applySettings((st.data as HouseholdSettings | null) ?? null);
		this.leftovers = lo.data!;
		this.ratings = rt.data!;
		this.tries.clear();
		this.loaded = true;
		this.snapshot();
		if (!force || !this.channel) this.subscribe(hh);
		this.loadPast().catch(() => {});
	}

	/** Instellingen die ook de voorraad en de lijst gebruiken, altijd samen bijwerken. */
	private applySettings(s: HouseholdSettings | null) {
		this.settings = s;
		kitchenPrefs.bio_mode = s?.bio_mode ?? 'niet';
		kitchenPrefs.allergies = s?.allergies ?? [];
		kitchenPrefs.traces = s?.traces_count ?? false;
		if (s) this.lastMode = s.use_mode ?? 'alles';
		pantry.keeps = this.stockOn;
		pantry.showsPrices = this.pricesOn;
		try {
			if (s) localStorage.setItem(MODE_KEY, this.lastMode);
		} catch {
			/* dan weten we het pas na het laden */
		}
	}

	private subscribe(hh: string) {
		if (!supabase) return;
		this.channel?.unsubscribe();
		const filter = `household_id=eq.${hh}`;
		const apply = <T extends { id: string }>(list: T[], ev: { eventType: string; new: unknown; old: unknown }, norm: (x: T) => T = (x) => x): T[] => {
			if (ev.eventType === 'DELETE') return without(list, (ev.old as T).id);
			const row = norm(ev.new as T);
			const i = list.findIndex((x) => x.id === row.id);
			if (i === -1) return [...list, row];
			const c = [...list];
			c[i] = row;
			return c;
		};
		this.channel = onDeleted(supabase.channel(`kitchen-${hh}`), {
			recipes: (id) => (this.allRecipes = without(this.allRecipes, id)),
			recipe_ingredients: (id) => (this.ingredients = without(this.ingredients, id)),
			meal_plans: (id) => (this.plans = without(this.plans, id)),
			leftovers: (id) => (this.leftovers = without(this.leftovers, id)),
			recipe_ratings: (id) => (this.ratings = without(this.ratings, id))
		})
			.on('postgres_changes', { event: '*', schema: 'public', table: 'recipes', filter }, (ev) => {
				this.allRecipes = apply(this.allRecipes, ev);
				if (ev.eventType === 'UPDATE') this.refetchIngredients((ev.new as Recipe).id);
			})
			.on('postgres_changes', { event: '*', schema: 'public', table: 'recipe_ingredients', filter }, (ev) => {
				this.ingredients = apply(this.ingredients, ev, toIngredient);
				if (ev.eventType !== 'DELETE') this.refetchIngredients((ev.new as Ingredient).recipe_id);
			})
			.on('postgres_changes', { event: '*', schema: 'public', table: 'meal_plans', filter }, (ev) => (this.plans = apply(this.plans, ev)))
			.on('postgres_changes', { event: '*', schema: 'public', table: 'leftovers', filter }, (ev) => (this.leftovers = apply(this.leftovers, ev)))
			.on('postgres_changes', { event: '*', schema: 'public', table: 'household_settings', filter }, (ev) => { if (ev.eventType !== 'DELETE') this.applySettings(ev.new as HouseholdSettings); })
			.on('postgres_changes', { event: '*', schema: 'public', table: 'recipe_ratings', filter }, (ev) => (this.ratings = apply(this.ratings, ev)))
			.subscribe();
	}

	snapshot() {
		if (this.household) saveSnapshot('kitchen', this.household, { recipes: this.allRecipes, ingredients: this.ingredients, plans: this.plans, members: this.people, settings: this.settings, leftovers: this.leftovers });
	}

	/**
	 * Ingrediënten van één gerecht opnieuw ophalen na een wijziging op een ander apparaat of via de eigen AI.
	 * Zo klopt de boodschappenlijst ook als een melding van een verwijderde of nieuwe regel gemist is.
	 */
	private refetching = new Map<string, ReturnType<typeof setTimeout>>();
	private refetchIngredients(rid: string) {
		clearTimeout(this.refetching.get(rid));
		// Even wachten: een wijziging komt als een reeks meldingen binnen, en na de laatste telt.
		this.refetching.set(rid, setTimeout(async () => {
			this.refetching.delete(rid);
			const { data, error } = await supabase!.from('recipe_ingredients').select('*').eq('recipe_id', rid).order('sort');
			if (error || this.refetching.has(rid)) return;
			this.ingredients = [...this.ingredients.filter((i) => i.recipe_id !== rid), ...(data as Ingredient[]).map(toIngredient)];
		}, 500));
	}

	reset() {
		for (const t of this.refetching.values()) clearTimeout(t);
		this.refetching.clear();
		this.channel?.unsubscribe();
		this.channel = null;
		this.loaded = false;
		this.household = '';
		this.leftovers = [];
		this.allRecipes = [];
		this.ingredients = [];
		this.past = [];
		this.plans = [];
		this.people = [];
		this.ratings = [];
		this.lastMode = 'alles';
		try {
			localStorage.removeItem(MODE_KEY);
		} catch {
			/* niets */
		}
		this.applySettings(null);
	}

	// ---------- afgeleid ----------

	recipe(id: string | null) {
		return id ? this.allRecipes.find((r) => r.id === id) : undefined;
	}
	private byRecipe = $derived(groupBy([...this.ingredients].sort((a, b) => a.sort - b.sort), (i) => i.recipe_id));
	ingredientsOf(rid: string) {
		return [...(this.byRecipe.get(rid) ?? [])];
	}
	// ---------- varianten (kip of tofu) ----------

	/** Keuzegroepen van een gerecht met hun opties, in de volgorde van het recept. Het label is de keuze die we bewaren. */
	slotsOf(rid: string): Slot[] {
		return this.allSlots(rid).filter((s) => !s.set);
	}
	/** Alle keuzes, ook tussen gekoppelde producten. Bij die laatste (set) hoef je niets te kiezen: dan neemt de app wat in huis is. */
	choicesOf(rid: string): Slot[] {
		return this.allSlots(rid);
	}
	private isSet(s: Pick<Slot, 'options'>): boolean {
		const first = s.options[0].product_id ? pantry.product(s.options[0].product_id) : undefined;
		const set = first ? pantry.setOf(first) : [];
		// Verschillende dingen die elkaar mogen vervangen, zoals melk en haverdrink, blijven een keuze, tenzij je ze zelf één naam gaf.
		return set.length > 1 && s.options.every((o) => set.some((p) => p.id === o.product_id)) && !!(first!.group_name || sharedWords(set.map((p) => p.name)));
	}
	/** Uit zo'n groep: wat in huis is en het eerst over datum gaat, anders wat er gekocht wordt. */
	fromSet(s: Slot, bio?: boolean | null): Option {
		const at = (o: Option) => pantry.nextExpiry(o.product_id!) ?? '9999';
		const here = s.options.filter((o) => pantry.usableOf(o.product_id!) > 0).sort((a, b) => at(a).localeCompare(at(b)));
		const buy = here[0] ? null : pantry.buyChoice(pantry.product(s.options[0].product_id!)!, bio);
		return here[0] ?? s.options.find((o) => o.product_id === buy?.id) ?? s.options[0];
	}
	// Eén keer per wijziging uitgerekend: bijna elke berekening over een gerecht vraagt ernaar.
	private slotMap = $derived(new Map([...this.byRecipe.keys()].map((rid) => [rid, this.findSlots(rid)])));
	private allSlots(rid: string): Slot[] {
		return this.slotMap.get(rid) ?? [];
	}
	private findSlots(rid: string): Slot[] {
		const out: { id: string; options: Ingredient[] }[] = [];
		for (const i of this.ingredientsOf(rid)) {
			if (!i.choice) continue;
			const s = out.find((x) => x.id === i.choice);
			if (s) s.options.push(i);
			else out.push({ id: i.choice, options: [i] });
		}
		return out
			.filter((s) => s.options.length > 1)
			.map((s) => {
				const labels = optionLabels(s.options.map((o) => ({ ...o, product: o.product_id ? pantry.product(o.product_id)?.name : undefined })));
				const options = s.options.map((o, i) => ({ ...o, label: labels[i] }));
				return { id: s.id, options, set: this.isSet({ options }) };
			});
	}
	/**
	 * Hoe je de alternatieven van een keuze in beeld uit elkaar houdt, in dezelfde volgorde. Altijd met de naam van het product
	 * zelf, niet die van de groep: gekoppelde producten delen hun groepsnaam. Is er echt geen verschil, dan het label van de keuze.
	 */
	looksOf(options: { name: string; product_id: string | null; label?: string }[]): Look[] {
		const low = (x: string) => x.trim().toLowerCase();
		const out = looks(
			options.map((o, i) => {
				const p = o.product_id ? pantry.product(o.product_id) : undefined;
				const twice = options.some((x, n) => n !== i && low(x.name) === low(o.name));
				return { name: twice && p ? p.name : (o.label ?? o.name), bio: !!p && pantry.isBio(p), whole: !!p && isWhole(p), store: p?.store_id ?? null, brand: p?.brand ?? null, pack: p ? fmtQty(p.unit, p.pack) : '' };
			})
		);
		const key = (l: Look) => JSON.stringify({ ...l, name: low(l.name) });
		return out.map((l, i) => (options[i].label && out.some((x, n) => n !== i && key(x) === key(l)) ? { ...l, name: options[i].label! } : l));
	}
	/** Allergieën en dingen die het huishouden niet eet in een naam. */
	private hits(names: string[], ings: Ingredient[] = []) {
		// Ook de naam van het gekoppelde product: "beleg" kan pindakaas zijn.
		const all = [...names, ...ings.map((i) => (i.product_id ? (pantry.product(i.product_id)?.name ?? '') : ''))];
		const hit = (w: string) => all.some((n) => mentions(n, w));
		// Ook wat er bij de gekoppelde producten aan allergenen bekend is.
		const known = ings.flatMap((i) => allergyHits(this.prefs.allergies, counted(i.product_id ? pantry.product(i.product_id) : undefined, this.prefs.traces_count)));
		// Alleen door sporen: apart, zodat de melding niet zegt dat het erin zit.
		const sure = ings.flatMap((i) => allergyHits(this.prefs.allergies, i.product_id ? pantry.product(i.product_id)?.allergens : null));
		return { allergy: this.prefs.allergies.filter((a) => hit(a) || known.includes(a)), traces: this.prefs.allergies.filter((a) => !hit(a) && known.includes(a) && !sure.includes(a)), avoid: this.prefs.avoid.filter(hit) };
	}
	optionHits(i: Ingredient) {
		return this.hits([i.name], [i]);
	}
	/** Volledige keuze: wat gekozen is, en anders de eerste optie zonder allergie. Bij een groep alleen wat je zelf koos. */
	resolve(rid: string, choices?: Choices | null): Choices {
		const out: Choices = {};
		for (const s of this.allSlots(rid)) {
			const c = choices?.[s.id];
			if (s.set) {
				if (s.options.some((o) => o.label === c)) out[s.id] = c!;
				continue;
			}
			// Oudere keuzes, en die van je eigen AI, noemen het ingrediënt.
			const picked = s.options.find((o) => o.label === c) ?? s.options.find((o) => o.name === c);
			const safe = s.options.find((o) => { const h = this.optionHits(o); return !h.allergy.length && !h.avoid.length; });
			out[s.id] = (picked ?? safe ?? s.options[0]).label;
		}
		return out;
	}
	/** De ingrediënten die je echt nodig hebt bij een keuze. */
	ingredientsFor(rid: string, choices?: Choices | null): Ingredient[] {
		const slots = this.allSlots(rid);
		if (!slots.length) return this.ingredientsOf(rid);
		const c = this.resolve(rid, choices);
		const chosen = new Map(slots.map((s) => [s.id, this.optionOf(s, c).id]));
		return this.ingredientsOf(rid).filter((i) => !i.choice || !chosen.has(i.choice) || chosen.get(i.choice) === i.id);
	}
	/** "tofu" of "tofu, rijst"; leeg als het gerecht geen varianten heeft. */
	variantOf(rid: string | null, choices?: Choices | null): string {
		if (!rid) return '';
		const c = this.resolve(rid, choices);
		return this.slotsOf(rid).map((s) => c[s.id]).join(', ');
	}
	/** Beste variant voor een dag: geen allergie, wat op moet of in huis is, het vega-doel, en afwisseling. */
	autoChoices(rid: string, date: string, extra: Planned[] = []): Choices {
		const slots = this.slotsOf(rid);
		const out: Choices = {};
		if (!slots.length) return out;
		const expiring = [...this.useFirst().map((x) => x.product_id), ...pantry.mustUse.map((p) => p.id)];
		const vegWanted = this.vegShort(date, extra);
		const last = this.live.filter((p) => p.recipe_id === rid && p.date < date).sort((a, b) => b.date.localeCompare(a.date))[0];
		const lastPick = last ? this.resolve(rid, last.choices) : {};
		for (const s of slots) {
			const scored = s.options.map((o, i) => {
				const h = this.optionHits(o);
				const p = o.product_id ? pantry.product(o.product_id) : undefined;
				const q = p ? inProductUnit(o.qty, o.unit, p) : null;
				let n = -0.1 * i;
				if (h.allergy.length) n -= 100;
				if (h.avoid.length) n -= 50;
				if (p && [p, ...pantry.subsFor(p)].some((x) => expiring.includes(x.id))) n += 6;
				if (p && q !== null && pantry.covered(p.id, q)) n += 3;
				const d = p?.diet;
				if (vegWanted && (d === 'vegan' || d === 'vega')) n += 4;
				// Net sterker dan afwisselen, zwakker dan wat er in huis is of op moet.
				if (this.prefs.prefer_wholegrain && wholegrain([{ name: `${o.label} ${o.name ?? ''}`, products: p ? [p] : [] }])) n += 2.5;
				if (lastPick[s.id] === o.label) n -= 2;
				return { o, n };
			});
			out[s.id] = scored.sort((a, b) => b.n - a.n)[0].o.label;
		}
		return out;
	}
	/** Avondeten met een gerecht, voor het vega-doel en de afwisseling. */
	private dinners(): Planned[] {
		return this.live.filter((p) => p.recipe_id && p.meal === 'diner').map((p) => ({ date: p.date, recipe_id: p.recipe_id!, choices: p.choices }));
	}
	/** Basis en eiwit: zelf ingesteld, anders afgeleid. Het eiwit volgt de gekozen variant. */
	baseOf(r: Recipe, choices?: Choices | null): Base | null {
		return r.base ?? baseOf(r.name, this.ingredientsFor(r.id, choices).map((i) => i.name));
	}
	proteinOf(r: Recipe, choices?: Choices | null): Protein | null {
		const varies = this.slotsOf(r.id).length > 0;
		return (varies ? null : r.protein) ?? proteinOf(this.ingredientsFor(r.id, choices).map((i) => i.name), varies ? '' : r.name) ?? r.protein ?? null;
	}
	/** Of er in de week van deze dag nog vega-dagen nodig zijn voor het doel. */
	private vegShort(date: string, extra: Planned[] = []) {
		const all: Planned[] = [...this.dinners(), ...extra];
		const start = addDaysISO(date, -((new Date(date + 'T12:00:00').getDay() + 6) % 7));
		const n = all.filter((p) => p.date >= start && p.date < addDaysISO(start, 7) && p.date !== date).filter((p) => { const r = this.recipe(p.recipe_id); return r && this.isVeg(r, p.choices); }).length;
		return n < this.prefs.veg_target;
	}
	/** Of dit gerecht (in een van de varianten) past bij vegetarisch of plantaardig. */
	canBe(r: Recipe, want: 'vega' | 'vegan') {
		return this.dietsOf(r).some((d) => d === 'vegan' || (want === 'vega' && d === 'vega'));
	}
	/** De variant voor een dag die bij het gevraagde dieet past; anders gewoon het beste voorstel. */
	choicesFor(rid: string, date: string, want: 'vega' | 'vegan' | null): Choices {
		const auto = this.autoChoices(rid, date);
		const r = this.recipe(rid);
		const fits = (c: Choices) => { const d = r ? this.dietOf(r, c) : null; return d === 'vegan' || (want === 'vega' && d === 'vega'); };
		if (!want || fits(auto)) return auto;
		let combos: Choices[] = [{}];
		for (const s of this.slotsOf(rid)) combos = combos.flatMap((c) => s.options.filter((o) => !this.optionHits(o).allergy.length).map((o) => ({ ...c, [s.id]: o.label }))).slice(0, 60);
		const same = (c: Choices) => Object.keys(c).filter((k) => c[k] === auto[k]).length;
		return combos.filter(fits).sort((a, b) => same(b) - same(a))[0] ?? auto;
	}
	/** Alle diëten die met dit gerecht mogelijk zijn, de standaardvariant voorop. */
	dietsOf(r: Recipe): Diet[] {
		let combos: Choices[] = [{}];
		for (const s of this.slotsOf(r.id)) combos = combos.flatMap((c) => s.options.map((o) => ({ ...c, [s.id]: o.label }))).slice(0, 36);
		return [...new Set([this.dietOf(r), ...combos.map((c) => this.dietOf(r, c))])].filter((d): d is Diet => !!d);
	}

	/** Dieet van een gerecht: zelf ingesteld, anders afgeleid uit gekoppelde producten en woorden in namen. */
	dietOf(r: Recipe, choices?: Choices | null): Diet | null {
		// Bij varianten hangt het dieet van de keuze af; dan telt de vaste instelling en de naam van het gerecht niet.
		const varies = this.slotsOf(r.id).length > 0;
		if (r.diet && !varies) return r.diet;
		const ings = this.ingredientsFor(r.id, choices);
		// Bij een groep telt wat er echt in gaat: vegetarisch rulgehakt maakt een plantaardig gerecht vegetarisch.
		const ds = ings.flatMap((i) => { const p = i.product_id ? pantry.product(i.product_id) : undefined; return p ? pantry.actual(p, inProductUnit(i.qty, i.unit, p) ?? 0).map((x) => x.diet) : []; });
		const text = [varies ? '' : r.name, ...ings.map((i) => i.name)].join(' ').toLowerCase();
		if (/\b(kip|kippen|gehakt|rund|varken|spek|ham|worst|rookworst|bacon|lam|kalkoen|biefstuk|shoarma|chorizo|salami)/.test(text)) ds.push('vlees');
		else if (/\b(zalm|tonijn|vis|kabeljauw|garnal|mosselen|makreel|pangasius|tilapia|ansjovis)/.test(text)) ds.push('vis');
		if (ds.length === 0) return varies ? r.diet : null;
		return strictestDiet(ds);
	}
	isVeg(r: Recipe, choices?: Choices | null) {
		const d = this.dietOf(r, choices);
		return d === 'vegan' || d === 'vega';
	}
	/** Wat echt telt: zonder wat uiteindelijk niet is gekookt. */
	get live() {
		return this.plans.filter((p) => !p.skipped);
	}
	plan(date: string, meal: MealPlan['meal'] = 'diner') {
		return this.plans.find((p) => p.date === date && p.meal === meal);
	}
	private beside(date: string, courses: boolean): MealPlan[] {
		return this.plans.filter((p) => p.date === date && p.meal !== 'diner' && isCourse(p.meal) === courses).sort((a, b) => MEALS.indexOf(a.meal) - MEALS.indexOf(b.meal) || a.id.localeCompare(b.id));
	}
	/** Ontbijt, lunch, gebak en overig op een dag. */
	extras(date: string): MealPlan[] {
		return this.beside(date, false);
	}
	/** Voorgerecht, bijgerecht en toetje bij het avondeten van een dag. */
	courses(date: string): MealPlan[] {
		return this.beside(date, true);
	}
	/** Nog te maken gangen; die gaan mee als het avondeten verhuist of gekookt is. */
	openCourses(date: string): MealPlan[] {
		return this.courses(date).filter((p) => !p.cooked_at && !p.skipped);
	}
	/** Het avondeten waar een gang bij hoort: dan eten dezelfde mensen mee. Zonder avondeten thuis geldt wat bij de gang zelf staat. */
	dinnerOf(p: { meal?: Meal; date?: string }): MealPlan | undefined {
		if (!p.date || !isCourse(p.meal)) return undefined;
		const d = this.plan(p.date);
		return d && !d.skipped && (d.kind === 'recept' || d.kind === 'restjes') ? d : undefined;
	}
	/** Wat een recept per keer oplevert: "taart", "12 koekjes" of gewoon "keer". */
	unitOf(r: Recipe | undefined): string {
		return r?.yield_label?.trim().replace(/^1\s+/, '') || 'keer';
	}
	/** Hoeveel er van gemaakt wordt: "4 pers." of "2× taart". */
	amountOf(p: MealPlan): string {
		const r = this.recipe(p.recipe_id);
		if (p.meal !== 'bakken' || !r) return `${this.portions(p)} pers.`;
		const n = Math.max(1, Math.round((p.servings ?? r.servings) / (r.servings || 1)));
		return `${n}×${r.yield_label ? ` ${this.unitOf(r)}` : ''}`;
	}
	/** Allergenen volgens de gekoppelde producten, en bij hoeveel ingrediënten dat niet bekend is. */
	allergensOf(rid: string, choices?: Choices | null): { has: string[]; unknown: number } {
		const ings = this.ingredientsFor(rid, choices);
		// Van een groep tellen de allergenen van elk product mee: je weet vooraf niet welke het wordt.
		const list = ings.map((i) => { const p = i.product_id ? pantry.product(i.product_id) : undefined; const all = p ? pantry.setOf(p).map((x) => x.allergens) : [null]; return all.some((x) => !x) ? null : all.flatMap((x) => x ?? []); });
		const seen = ings.flatMap((i) => { const p = i.product_id ? pantry.product(i.product_id) : undefined; return p ? pantry.setOf(p).flatMap((x) => x.allergens ?? []) : []; });
		return { has: [...new Set(seen)], unknown: list.filter((x) => !x).length };
	}
	/** Waar de producten sporen van kunnen bevatten, zonder wat er al echt in zit. */
	tracesOf(rid: string, choices?: Choices | null): string[] {
		const has = this.allergensOf(rid, choices).has;
		return [...new Set(this.ingredientsFor(rid, choices).flatMap((i) => { const p = i.product_id ? pantry.product(i.product_id) : undefined; return p ? pantry.setOf(p).flatMap((x) => x.traces ?? []) : []; }))].filter((t) => !has.includes(t));
	}
	/**
	 * Vezels, zout en groente en fruit per portie, uit de gekoppelde producten.
	 * known/total: bij hoeveel ingrediënten vezels en zout bekend zijn; zo is te zien hoe volledig het is.
	 */
	nutritionOf(rid: string, choices?: Choices | null): { fiber: number; salt: number; veg: number; known: number; total: number } | null {
		const r = this.recipe(rid);
		if (!r) return null;
		const { needs, unknown } = this.needs(rid, 1, choices);
		const out = { fiber: 0, salt: 0, veg: 0, known: 0, total: needs.length + unknown.length };
		for (const n of needs) {
			const p = pantry.product(n.product_id);
			if (!p || p.unit === 'st') continue; // zonder gewicht valt er niets te rekenen
			if (p.category === 'groente') out.veg += n.qty;
			const v = p.nutrition;
			if (v?.fiber === undefined || v?.salt === undefined) continue;
			out.known++;
			out.fiber += (n.qty / 100) * v.fiber;
			out.salt += (n.qty / 100) * v.salt;
		}
		return out.known || out.veg ? out : null;
	}
	member(id: string) {
		return this.people.find((m) => m.id === id);
	}
	/** Vaste kleur per huisgenoot, op volgorde van lid worden. */
	colorOf(id: string) {
		const i = this.people.findIndex((m) => m.id === id);
		return MEMBER_COLORS[Math.max(0, i) % MEMBER_COLORS.length];
	}
	eatersOf(p: Pick<MealPlan, 'eaters'> & { meal?: Meal; date?: string }) {
		return (this.dinnerOf(p) ?? p).eaters ?? this.members.map((m) => m.id);
	}
	portions(p: Pick<MealPlan, 'eaters' | 'guests'> & { servings?: number | null; meal?: Meal; date?: string }) {
		if (p.servings) return p.servings;
		return Math.max(1, this.eatersOf(p).length + ((this.dinnerOf(p) ?? p).guests ?? 0));
	}
	/** Hoeveel porties er gekookt worden: wie mee-eet plus wat je bewust extra maakt. */
	cookPortions(p: Pick<MealPlan, 'eaters' | 'guests' | 'extra_portions'> & { servings?: number | null; meal?: Meal; date?: string }) {
		return this.portions(p) + (p.extra_portions ?? 0);
	}
	/** Benodigde hoeveelheden per product voor een gerecht en aantal porties. */
	needs(rid: string, portions: number, choices?: Choices | null): { needs: Need[]; unknown: string[] } {
		const r = this.recipe(rid);
		if (!r) return { needs: [], unknown: [] };
		const factor = portions / (r.servings || 1);
		const needs: Need[] = [];
		const unknown: string[] = [];
		const mine = this.resolve(rid, choices);
		const chosen = new Set(this.allSlots(rid).filter((s) => s.set && mine[s.id]).map((s) => s.id));
		for (const ing of this.ingredientsFor(rid, choices)) {
			const prod = ing.product_id ? pantry.product(ing.product_id) : undefined;
			const q = prod ? inProductUnit(ing.qty, ing.unit, prod) : null;
			if (prod && q !== null) {
				const ex = needs.find((n) => n.product_id === prod.id);
				const exact = !!ing.choice && chosen.has(ing.choice);
				if (ex) ex.qty += q * factor;
				else needs.push({ product_id: prod.id, qty: q * factor });
				if (exact) needs.find((n) => n.product_id === prod.id)!.exact = true;
			} else if (!NO_LINK.test(ing.name.trim())) unknown.push(ing.name);
		}
		return { needs, unknown };
	}
	/**
	 * Alles wat er voor een gerecht gehaald moet worden, ook wat niet aan een product gekoppeld is. Voor de lijst zonder voorraad.
	 * key herkent hetzelfde ingrediënt: het product, of anders de naam met de eenheid.
	 */
	wishes(rid: string, portions: number, choices?: Choices | null): Wish[] {
		const r = this.recipe(rid);
		if (!r) return [];
		const factor = portions / (r.servings || 1);
		const out: Wish[] = [];
		const mine = this.resolve(rid, choices);
		const chosen = new Set(this.allSlots(rid).filter((s) => s.set && mine[s.id]).map((s) => s.id));
		for (const ing of this.ingredientsFor(rid, choices)) {
			const name = ing.name.trim();
			const prod = ing.product_id ? pantry.product(ing.product_id) : undefined;
			const q = prod ? inProductUnit(ing.qty, ing.unit, prod) : null;
			const linked = prod && q !== null;
			if (!linked && (!name || NO_LINK.test(name))) continue;
			const w: Wish = linked
				? { key: prod.id, product_id: prod.id, name, qty: q * factor, unit: prod.unit, exact: (!!ing.choice && chosen.has(ing.choice)) || undefined }
				: { key: `n:${nameKey(name)}|${ing.unit ?? ''}`, product_id: null, of: prod?.id, name, qty: ing.qty === null ? null : ing.qty * factor, unit: ing.unit };
			const same = out.find((x) => x.key === w.key);
			if (!same) out.push(w);
			else {
				same.qty = same.qty === null || w.qty === null ? (same.qty ?? w.qty) : same.qty + w.qty;
				same.exact ||= w.exact;
			}
		}
		return out;
	}
	/** Staat dit altijd in de kast? Dan komt het niet vanzelf op de lijst. */
	get staples(): string[] {
		return this.settings?.staples ?? STAPLES;
	}
	isStaple(w: Pick<Wish, 'name' | 'product_id'>): boolean {
		const p = w.product_id ? pantry.product(w.product_id) : undefined;
		return [w.name, ...(p ? [p.name, pantry.nameOf(p)] : [])].some((n) => this.staples.includes(nameKey(n)));
	}
	async setStaple(names: string[], on: boolean) {
		const keys = names.map(nameKey).filter(Boolean);
		const rest = this.staples.filter((x) => !keys.includes(x));
		await this.saveSettings({ staples: on ? [...rest, ...keys.slice(0, 1)] : rest });
	}
	/** Is dit ingrediënt zelf gekozen uit een groep? Dan telt alleen dat product, geen ander uit de groep. */
	isExact(rid: string, i: Ingredient, choices?: Choices | null): boolean {
		return !!i.choice && !!this.resolve(rid, choices)[i.choice] && this.allSlots(rid).some((s) => s.set && s.id === i.choice);
	}
	/** Behoeften optellen, met wat zelf gekozen is apart van wat ook een ander product uit de groep mag zijn. */
	addNeeds(list: Need[]): Need[] {
		const out: Need[] = [];
		for (const n of list) {
			const same = out.find((x) => x.product_id === n.product_id && !x.exact === !n.exact);
			if (same) same.qty += n.qty;
			else out.push({ ...n });
		}
		return out;
	}
	/** Loopt de komende dagen af en kijkt per dag wat er nog ontbreekt, rekening houdend met eerdere dagen. */
	checkDays(dates: string[]): Map<string, DayCheck> {
		// Zonder voorraad weten we niet wat er in huis is, dus ook niet wat er ontbreekt.
		if (!this.stockOn) return new Map();
		const today = todayISO();
		const left = new Map<string, number>();
		const stock = (pid: string) => (left.has(pid) ? left.get(pid)! : pantry.usableOf(pid));
		const out = new Map<string, DayCheck>();
		const all = this.plans
			.filter((p) => p.kind === 'recept' && p.recipe_id && !p.cooked_at && !p.skipped && p.date >= today)
			.sort((a, b) => a.date.localeCompare(b.date) || MEALS.indexOf(a.meal) - MEALS.indexOf(b.meal));
		for (const p of all) {
			const { needs, unknown } = this.needs(p.recipe_id!, this.cookPortions(p), p.choices);
			const missing: DayCheck['missing'] = [];
			for (const n of needs) {
				const { uses, short } = pantry.allocate(n.product_id, n.qty, stock, n.exact);
				for (const u of uses) left.set(u.product_id, stock(u.product_id) - u.qty);
				if (short > 0) missing.push({ product_id: n.product_id, short });
			}
			if (!dates.includes(p.date)) continue;
			const ex = out.get(p.date);
			out.set(p.date, { date: p.date, missing: [...(ex?.missing ?? []), ...missing.filter((m) => !ex?.missing.some((x) => x.product_id === m.product_id))], unknown: [...(ex?.unknown ?? []), ...unknown], per: { ...ex?.per, [p.id]: missing.map((m) => m.product_id) } });
		}
		return out;
	}
	/** Hoeveel van de gekoppelde ingrediënten nu in huis is, voor de gerechtenlijst. */
	availability(rid: string, choices?: Choices | null) {
		const r = this.recipe(rid);
		if (!r) return { have: 0, total: 0 };
		const { needs } = this.needs(rid, r.servings, choices);
		return { have: needs.filter((n) => pantry.covered(n.product_id, n.qty, n.exact)).length, total: needs.length };
	}
	/** Geschatte kosten per portie op basis van bekende prijzen. */
	costPerPortion(rid: string, choices?: Choices | null, bio?: boolean | null): { cost: number; complete: boolean; save: number; offers: string[] } | null {
		const r = this.recipe(rid);
		if (!r) return null;
		const { needs, unknown } = this.needs(rid, r.servings, choices);
		let cost = 0;
		let known = 0;
		let save = 0;
		const offers: string[] = [];
		for (const n of needs) {
			// Rekenen met wat er op de lijst zou komen: de bio-variant als het huishouden bio wil.
			const p = pantry.product(n.product_id);
			const b = p ? (n.exact ? p : pantry.buyChoice(p, bio)) : undefined;
			// Wat er echt gekocht wordt: het product zelf of de bio-variant, met de hoeveelheid in die eenheid.
			const alt = p && b && b.id !== p.id && pantry.pick(b.id, undefined, bio) ? { id: b.id, qty: convert(n.qty, p, b) ?? 0, pack: b.pack } : null;
			const buy = alt ?? { id: n.product_id, qty: n.qty, pack: p?.pack ?? 1 };
			// Een prijs vanaf 2 stuks telt hier niet mee: of je er genoeg koopt, weten we pas op de lijst.
			const c = pantry.costOf(buy.id, buy.qty, undefined, bio, 1);
			if (c !== null) { cost += c; known++; }
			const pr = pantry.pick(buy.id, undefined, bio);
			const reg = pr?.is_offer ? pantry.regularOf(pr) : null;
			if (pr && reg && reg.price > pr.price) {
				save += ((reg.price - pr.price) * buy.qty) / buy.pack;
				offers.push(pantry.product(buy.id)!.name);
			}
		}
		if (known === 0) return null;
		return { cost: cost / r.servings, complete: known === needs.length && unknown.length === 0, save: save / r.servings, offers };
	}
	/**
	 * Wat er per ingrediënt nog ontbreekt om te kunnen rekenen: 'los' = niet gekoppeld, 'maat' = wel gekoppeld maar de
	 * hoeveelheid is niet om te rekenen (2 stuks van iets dat in grammen telt), 'prijs' = nog geen prijs bekend.
	 */
	gapOf(i: Pick<Ingredient, 'product_id' | 'name' | 'qty' | 'unit'>): 'los' | 'maat' | 'prijs' | null {
		// Zonder voorraad hoeft een ingrediënt geen product te zijn, en zonder lijst is ook een prijs niet nodig.
		if (!this.stockOn && (!this.listOn || !i.product_id)) return null;
		if (NO_LINK.test(i.name.trim())) return null;
		const p = i.product_id ? pantry.product(i.product_id) : undefined;
		if (!p) return 'los';
		if (i.qty !== null && inProductUnit(i.qty, i.unit, p) === null) return 'maat';
		// Dezelfde keuze als bij de kosten: de bio-variant of het product uit de groep dat je zou kopen.
		if (!this.pricesOn) return null;
		return pantry.pick(pantry.buyChoice(p).id) || pantry.pick(p.id) ? null : 'prijs';
	}
	/** Hoeveel ingrediënten nog niet (goed) gekoppeld zijn en hoeveel nog geen prijs hebben. Alternatieven tellen ook mee. */
	gapsOf(rid: string): { empty: boolean; link: number; price: number } {
		const all = this.ingredientsOf(rid);
		const gaps = all.map((i) => this.gapOf(i));
		return { empty: !all.length, link: gaps.filter((g) => g === 'los' || g === 'maat').length, price: gaps.filter((g) => g === 'prijs').length };
	}
	// ---------- biologisch per gerecht ----------

	private bioOption = (o: Option) => { const p = o.product_id ? pantry.product(o.product_id) : undefined; return !!p && pantry.isBio(p); };
	/** Keuzes waarbij je tussen biologisch en gewoon kunt kiezen. */
	private bioSlots(rid: string): Slot[] {
		return this.choicesOf(rid).filter((s) => s.options.some(this.bioOption) && s.options.some((o) => o.product_id && !this.bioOption(o)));
	}
	/** Welke optie nu geldt: zelf gekozen, en bij een groep anders wat de app neemt. */
	optionOf(s: Slot, choices: Choices, bio?: boolean | null): Option {
		return s.options.find((o) => o.label === choices[s.id]) ?? (s.set ? this.fromSet(s, bio) : s.options[0]);
	}
	/** Dezelfde keuzes, maar dan biologisch of juist niet. Een optie die minder goed past (allergie, vlees in plaats van plantaardig) blijft af. */
	withBio(rid: string, choices: Choices | null | undefined, on: boolean): Choices {
		const out = this.resolve(rid, choices);
		for (const s of this.bioSlots(rid)) {
			// Neemt de app bij een groep vanzelf al de goede, dan laten we het daarbij: wat in huis is gaat dan voor.
			if (s.set && this.bioOption(this.fromSet(s, on)) === on) {
				delete out[s.id];
				continue;
			}
			const now = this.optionOf(s, out, on);
			if (this.bioOption(now) === on) continue;
			const p = now.product_id ? pantry.product(now.product_id) : undefined;
			const fits = s.options.filter((o) => o.product_id && this.bioOption(o) === on && !this.optionHits(o).allergy.length && (!p || !pantry.whyNot(p, pantry.product(o.product_id)!)));
			const same = (o: Option) => Number(o.name === now.name);
			const to = [...fits].sort((a, b) => same(b) - same(a))[0];
			if (to) out[s.id] = to.label;
		}
		return out;
	}
	/**
	 * Het vinkje Biologisch van een gerecht: of het nu aan staat, en wat het per portie scheelt (null als niet alle prijzen
	 * bekend zijn). Null als er niets te kiezen valt.
	 */
	bioAsk(rid: string, choices?: Choices | null, bio?: boolean | null): { on: boolean; extra: number | null } | null {
		const r = this.recipe(rid);
		if (!r) return null;
		const c = this.resolve(rid, choices);
		const slots = this.bioSlots(rid);
		const own = new Set(slots.map((s) => s.id));
		// Wat geen keuze heeft in het recept, maar wel een bio-variant of een bio-prijs.
		const rest = this.ingredientsFor(rid, c)
			.filter((i) => !(i.choice && own.has(i.choice)))
			.map((i) => (i.product_id ? pantry.product(i.product_id) : undefined))
			.filter((p): p is Product => !!p && (pantry.hasBioPrice(p.id) || !!pantry.bioVariant(p) || !!p.bio_of));
		if (!slots.length && !rest.length) return null;
		const on = slots.every((s) => this.bioOption(this.optionOf(s, c, bio))) && rest.every((p) => { const b = pantry.buyChoice(p, bio); return b.id !== p.id || p.bio_of ? pantry.isBio(b) : pantry.wantsBio(p.id, bio); });
		const yes = this.costPerPortion(rid, this.withBio(rid, c, true), true);
		const no = this.costPerPortion(rid, this.withBio(rid, c, false), false);
		return { on, extra: yes && no ? yes.cost - no.cost : null };
	}
	/** Of dit gerecht volkoren is; null als er geen graanproduct in zit. */
	isWholegrain(rid: string, choices?: Choices | null) {
		return wholegrain(this.ingredientsFor(rid, choices).map((i) => {
			const p = i.product_id ? pantry.product(i.product_id) : undefined;
			const used = p ? pantry.actual(p, inProductUnit(i.qty, i.unit, p) ?? 0) : [];
			return { name: i.name, products: used.length ? used : p ? [p] : [] };
		}));
	}
	/** Niet volkoren, maar met een andere variant of een gekoppelde vervanger wel. */
	canWholegrain(rid: string): boolean {
		if (this.isWholegrain(rid) !== false) return false;
		let combos: Choices[] = [{}];
		for (const s of this.slotsOf(rid)) combos = combos.flatMap((c) => s.options.map((o) => ({ ...c, [s.id]: o.label }))).slice(0, 36);
		return combos.some((c) => wholegrain(this.ingredientsFor(rid, c).map((i) => {
			const p = i.product_id ? pantry.product(i.product_id) : undefined;
			const best = p && ([p, ...pantry.subsFor(p)].find((x) => isWhole(x)) ?? p);
			return { name: i.name, products: best ? [best] : [] };
		})) === true);
	}
	/** Indicatie van de Nutri-Score van een gerecht: gemiddelde van de gekoppelde producten, gewogen naar hoeveelheid. */
	nutriOf(rid: string, choices?: Choices | null): { grade: Grade; approx: boolean } | null {
		const r = this.recipe(rid);
		if (!r) return null;
		const { needs, unknown } = this.needs(rid, r.servings, choices);
		const items = needs.map((n) => {
			const p = pantry.product(n.product_id);
			return { grade: gradeOf(p), weight: p?.unit === 'st' ? n.qty * 100 : n.qty };
		});
		const avg = average(items);
		if (!avg) return null;
		return { grade: avg.grade, approx: avg.coverage < 0.8 || unknown.length > 0 };
	}

	/** Indicatie voor een reeks dagen: gemiddelde van de geplande gerechten. */
	weekNutri(dates: string[]): { grade: Grade; rated: number; planned: number } | null {
		const ids = dates.map((d) => this.plan(d)).filter((p) => p?.kind === 'recept' && p.recipe_id);
		const items = ids.map((p) => ({ grade: this.nutriOf(p!.recipe_id!, p!.choices)?.grade ?? null, weight: 1 }));
		const avg = average(items);
		return avg ? { grade: avg.grade, rated: items.filter((i) => i.grade).length, planned: ids.length } : null;
	}

	lastCooked(rid: string) {
		return this.live.filter((p) => p.recipe_id === rid && (p.date < todayISO() || !!p.cooked_at)).map((p) => p.date).sort().pop() ?? null;
	}

	// ---------- slim plannen ----------

	get prefs() {
		return { veg_target: 2, no_repeat_days: 10, dinner_time: '18:00', dinner_minutes: 60, quick_weekdays: true, allergies: [] as string[], avoid: [] as string[], bio_mode: 'niet' as 'niet' | 'vers' | 'altijd', week_start: 'vandaag' as 'vandaag' | 'maandag', fridge_days: 3, prefer_wholegrain: false, horizon_days: 7, price_on_check: false, auto_cook: true, traces_count: false, share_products: false, use_mode: 'alles' as UseMode, ...(this.settings ?? {}) };
	}

	/** Allergieën en dingen die het huishouden niet eet die in dit gerecht zitten. */
	conflicts(rid: string, choices?: Choices | null): { allergy: string[]; /** Deel van allergy dat er alleen als spoor in kan zitten. */ traces: string[]; avoid: string[] } {
		const ings = this.ingredientsFor(rid, choices);
		return this.hits([this.recipe(rid)?.name ?? '', ...ings.map((i) => i.name)], ings);
	}

	/** Producten die binnen twee dagen over datum gaan en nog niet in een planning zitten. */
	useFirst(): { product_id: string; expires: string }[] {
		const planned = new Set<string>();
		const today = todayISO();
		for (const p of this.plans) {
			if (p.kind !== 'recept' || !p.recipe_id || p.cooked_at || p.skipped || p.date < today || p.date > addDaysISO(today, 2)) continue;
			for (const n of this.needs(p.recipe_id, this.cookPortions(p), p.choices).needs) {
				planned.add(n.product_id);
				for (const u of pantry.allocate(n.product_id, n.qty, undefined, n.exact).uses) planned.add(u.product_id);
			}
		}
		const out: { product_id: string; expires: string }[] = [];
		for (const prod of pantry.products) {
			const e = pantry.nextExpiry(prod.id);
			if (e && daysUntil(e) <= 2 && daysUntil(e) >= 0 && pantry.stockOf(prod.id) > 0 && !planned.has(prod.id)) out.push({ product_id: prod.id, expires: e });
		}
		return out.sort((a, b) => a.expires.localeCompare(b.expires));
	}

	/** Hoeveel dagen een vers product goed blijft; null voor wat niet vers is of los gewogen wordt. */
	private freshDays(pid: string): number | null {
		const p = pantry.product(pid);
		const d = p && !isLoose(p) && !pantry.isWeighed(p) ? pantry.shelfDays(p) : null;
		return d && d <= 7 ? d : null;
	}
	/** Verse pakken die door de planning opengaan en niet leeg raken. Het avondeten op deze dag zelf telt niet mee: dat wordt nu gekozen. */
	restsAround(date: string, extraPlanned: Planned[] = []): Map<string, Rest> {
		const today = todayISO();
		const uses: Use[] = [];
		const put = (d: string, rid: string, portions: number, choices?: Choices | null) => {
			for (const n of this.needs(rid, portions, choices).needs) if (this.freshDays(n.product_id)) uses.push({ date: d, pid: n.product_id, qty: n.qty });
		};
		for (const p of this.live) {
			if (p.kind !== 'recept' || !p.recipe_id || p.cooked_at || p.date < today || (p.date === date && p.meal === 'diner')) continue;
			put(p.date, p.recipe_id, this.cookPortions(p), p.choices);
		}
		for (const e of extraPlanned) if (e.date !== date) put(e.date, e.recipe_id, this.usualPortions, e.choices);
		return restsOf(uses, (pid) => { const p = pantry.product(pid); return p ? { stock: pantry.usableOf(pid), pack: p.pack, days: this.freshDays(pid) ?? 0 } : null; });
	}
	/** Zoveel porties als er op een gewone dag gekookt worden. */
	get usualPortions() {
		return this.portions({ eaters: null, guests: 0 });
	}

	/** Waarom en hoe sterk een gerecht past op een dag. Hoger = beter. */
	score(r: Recipe, date: string, extraPlanned: Planned[] = [], rests = this.restsAround(date, extraPlanned)) {
		const choices = this.autoChoices(r.id, date, extraPlanned);
		const reasons: string[] = [];
		let s = 0;
		const prefs = this.prefs;
		const allPlans: Planned[] = [...this.dinners(), ...extraPlanned];
		// Hoe lang geleden; de grens "niet herhalen binnen" zelf zit in rank()
		const gap = this.gapFor(r.id, date, extraPlanned);
		if (gap.ago === null) s += 2;
		else if (gap.ago > 21) s += 3;
		if (r.favorite) { s += 4; reasons.push('favoriet'); }
		if (r.rating) s += r.rating - 3;
		const bad = this.conflicts(r.id, choices);
		if (bad.allergy.length) { s -= 100; reasons.unshift(allergyText(bad).toLowerCase()); }
		else if (bad.avoid.length) { s -= 50; reasons.unshift(`bevat ${bad.avoid.join(', ')}`); }
		// Wat er in huis is
		const { needs } = this.needs(r.id, r.servings, choices);
		if (needs.length) {
			const have = needs.filter((n) => pantry.covered(n.product_id, n.qty, n.exact)).length;
			s += (have / needs.length) * 4;
			if (have === needs.length) reasons.push('alles in huis');
		}
		// Eerst opmaken wat over datum gaat
		const expiring = [...this.useFirst().map((x) => x.product_id), ...pantry.mustUse.map((p) => p.id)];
		const uses = needs
			.map((n) => pantry.product(n.product_id))
			.map((p) => p && [p, ...pantry.subsFor(p)].find((x) => expiring.includes(x.id))?.name)
			.filter(Boolean);
		if (uses.length) { s += 6 * uses.length; reasons.unshift(`gebruikt ${uses.join(', ')}`); }
		// In huis, en jullie gooien het vaak weg: fijn als dit gerecht het opmaakt
		const often = uses.length ? undefined : needs.map((n) => pantry.product(n.product_id)).find((p) => p && pantry.stockOf(p.id) > 0 && pantry.wasteOf(p.id));
		if (often) { s += 3; reasons.push(`maakt ${often.name.toLowerCase()} op`); }
		// Een open pak van iets vers: fijn als dat meteen opgaat
		const rest = uses.length ? undefined : needs.map((n) => pantry.product(n.product_id)).find((p) => p && p.pack > 1 && (pantry.shelfDays(p) ?? 99) <= 7 && pantry.openOf(p) && rests.get(p.id)?.rest !== 0);
		if (rest) { s += 3; reasons.push(`past bij je open pak ${rest.name.toLowerCase()}`); }
		// Een vers pak dat voor een ander gerecht opengaat: samen maken ze het op
		const share = this.needs(r.id, this.usualPortions, choices).needs.filter((n) => fitsRest(rests.get(n.product_id), n.qty, date, this.freshDays(n.product_id) ?? 0));
		if (share.length) {
			s += 4 + Math.min(2, share.length - 1);
			const p = pantry.product(share[0].product_id)!;
			const on = rests.get(p.id)!.date!;
			reasons.unshift(`deelt ${p.name.toLowerCase()} met ${on === todayISO() ? 'vandaag' : new Date(on + 'T12:00:00').toLocaleDateString('nl-NL', { weekday: 'long' })}`);
		}
		// Vega-doel voor de week van deze dag
		const d = this.dietOf(r, choices);
		const weekStart = addDaysISO(date, -((new Date(date + 'T12:00:00').getDay() + 6) % 7));
		const weekPlans = allPlans.filter((p) => p.date >= weekStart && p.date < addDaysISO(weekStart, 7));
		const vegCount = weekPlans.filter((p) => { const rr = this.recipe(p.recipe_id); return rr && this.isVeg(rr, p.choices); }).length;
		if (d && (d === 'vegan' || d === 'vega') && vegCount < prefs.veg_target) { s += 4; reasons.push('vega-dag'); }
		// Afwisseling: niet twee dagen achter elkaar dezelfde basis of hetzelfde eiwit
		const day = daysUntil(date);
		const base = this.baseOf(r, choices);
		const prot = this.proteinOf(r, choices);
		// Per dag telt wat het laatst bekend is: een voorstel voor die dag gaat voor.
		const around = allPlans.filter((p) => { const dd = Math.abs(daysUntil(p.date) - day); return dd > 0 && dd <= 2; });
		let clash = '';
		for (const p of around) {
			const o = this.recipe(p.recipe_id);
			if (!o || o.id === r.id) continue;
			const dd = Math.abs(daysUntil(p.date) - day);
			if (base && base !== 'anders' && this.baseOf(o, p.choices) === base) { s -= dd === 1 ? 6 : 3; clash = BASES.find((b) => b.id === base)!.name.toLowerCase(); }
			if (prot && prot !== 'anders' && dd === 1 && this.proteinOf(o, p.choices) === prot) { s -= 3; clash ||= PROTEINS.find((b) => b.id === prot)!.name.toLowerCase(); }
		}
		if (clash) reasons.push(`kort na elkaar ${clash}`);
		else if (around.length && (base || prot)) reasons.push('afwisselend');
		if (prefs.prefer_wholegrain && this.isWholegrain(r.id, choices)) { s += 2; reasons.push('volkoren'); }
		// Aanbiedingen: een klein zetje, zodat het nooit belangrijker wordt dan wat op moet
		const deal = this.costPerPortion(r.id, choices);
		if (deal && deal.save * r.servings >= 0.1) { s += Math.min(3, deal.save * r.servings * 1.5); reasons.push(`aanbieding: ${deal.offers.slice(0, 2).join(', ').toLowerCase()}`); }
		// Doordeweeks liever snel
		const wd = new Date(date + 'T12:00:00').getDay();
		if (prefs.quick_weekdays && wd >= 1 && wd <= 4 && r.prep_minutes) {
			if (r.prep_minutes <= 30) { s += 2; reasons.push('snel klaar'); } else if (r.prep_minutes > 45) s -= 2;
		}
		return { score: s, reasons, choices, gap, blocked: bad.allergy.length + bad.avoid.length > 0 };
	}

	/** Afstand tot de vorige en de volgende keer dat dit gerecht op tafel staat. */
	gapFor(rid: string, date: string, extraPlanned: Planned[] = []): Gap {
		return gapOf([...this.dinners(), ...extraPlanned].filter((p) => p.recipe_id === rid).map((p) => p.date), date);
	}
	/** Korter geleden dan het huishouden wil. */
	tooSoon(g: Gap) {
		return nearest(g) < this.prefs.no_repeat_days;
	}

	/** Voorstellen voor het avondeten, beste eerst. fits: extra eis, bijvoorbeeld alleen plantaardig. */
	suggestions(date: string, extraPlanned: Planned[] = [], { limit = 3, min = 1, all = false, fits = () => true }: { limit?: number; min?: number; all?: boolean; fits?: (r: Recipe) => boolean } = {}) {
		const rests = this.restsAround(date, extraPlanned);
		const list = this.recipes
			.filter((r) => (r.meal_type ?? 'diner') === 'diner' && fits(r))
			.sort((a, b) => a.name.localeCompare(b.name))
			.map((r) => ({ r, ...this.score(r, date, extraPlanned, rests), used: extraPlanned.some((e) => e.recipe_id === r.id) }));
		return rank(list, this.prefs.no_repeat_days, { min, all }).slice(0, limit);
	}

	// ---------- weekritme ----------

	/** Avondeten van de afgelopen weken, voor het weekritme. Los van de rest: lukt dit niet, dan is er gewoon geen ritme. */
	private past = $state.raw<PastDinner[]>([]);
	private async loadPast() {
		const hh = this.household;
		if (!supabase || !hh) return;
		const { data } = await allRows<PastDinner & { id: string }>(() => supabase!.from('meal_plans').select('id, date, kind, skipped').eq('meal', 'diner').gte('date', addDaysISO(todayISO(), -RHYTHM_DAYS)).lt('date', todayISO()));
		if (this.household === hh && data) this.past = data;
	}
	private ritme = $derived(awayDays(this.past));
	/** Eten jullie op deze weekdag meestal niet thuis? Dan hoeveel van de keren. */
	usuallyAway(date: string): Away | null {
		return awayOn(this.ritme, date);
	}

	// ---------- weggooien ----------

	/** Wat helpt tegen het weggooien van dit product: een kleiner pak, minder in huis, of een gerecht dat het opmaakt. */
	wasteTip(p: Product): string {
		const less = pantry.smaller(p);
		if (less) return `Er is ook een kleinere: ${less.name}, ${fmtQty(less.unit, less.pack)}.`;
		if (p.min_qty >= p.pack * 2 - 1e-9) return 'Zet "Altijd in huis" lager, dan koop je er minder tegelijk.';
		const dish = this.recipes
			.filter((r) => { const c = this.conflicts(r.id); return !c.allergy.length && !c.avoid.length; })
			.map((r) => ({ r, qty: this.needs(r.id, this.usualPortions).needs.find((n) => n.product_id === p.id)?.qty ?? 0 }))
			.sort((a, b) => b.qty - a.qty)[0];
		if (dish && dish.qty >= p.pack * 0.2) return `Plan in dezelfde week ${dish.r.name}: dat gebruikt ${fmtQty(p.unit, dish.qty)}.`;
		return p.pack > 1 ? 'Koop een kleinere verpakking, als die er is.' : 'Koop er minder tegelijk.';
	}

	/** Restjes uit de koelkast op lege dagen, voordat ze over datum gaan. */
	fillLeftovers(dates: string[]): { date: string; l: Leftover }[] {
		const out: { date: string; l: Leftover }[] = [];
		for (const l of this.freeLeftovers().filter((x) => x.location === 'koelkast').sort((a, b) => a.until.localeCompare(b.until))) {
			const d = dates.find((x) => x >= todayISO() && x <= l.until && !this.usuallyAway(x) && !this.plan(x) && !out.some((o) => o.date === x));
			if (d) out.push({ date: d, l });
		}
		return out;
	}
	/** Voorstellen voor alle lege dagen, liefst zonder dubbele gerechten. */
	fillWeek(dates: string[]) {
		const extra: Planned[] = [];
		const out: { date: string; recipe_id: string; reasons: string[]; choices: Choices }[] = [];
		// Dagen waarop jullie meestal niet thuis eten komen achteraan: de beste voorstellen zijn voor de andere.
		for (const d of [...dates].sort((a, b) => Number(!!this.usuallyAway(a)) - Number(!!this.usuallyAway(b)))) {
			if (this.plan(d) || d < todayISO()) continue;
			// Minstens drie dagen ertussen, ook als er weinig gerechten zijn.
			const best = this.suggestions(d, extra, { limit: 1, min: 3 })[0];
			if (!best) continue;
			extra.push({ date: d, recipe_id: best.r.id, choices: best.choices });
			out.push({ date: d, recipe_id: best.r.id, reasons: best.reasons, choices: best.choices });
		}
		return out.sort((a, b) => a.date.localeCompare(b.date));
	}

	/** Wie heeft de afgelopen 30 dagen het minst gekookt? */
	cookCounts() {
		const since = addDaysISO(todayISO(), -30);
		const counts = new Map(this.members.map((m) => [m.id, 0]));
		for (const p of this.live) if (p.date >= since && p.date <= todayISO()) for (const c of p.cooks) counts.set(c, (counts.get(c) ?? 0) + 1);
		return counts;
	}
	fairCook(): HouseholdMember | null {
		if (this.members.length < 2) return null;
		const c = this.cookCounts();
		return [...this.helpers].sort((a, b) => (c.get(a.id) ?? 0) - (c.get(b.id) ?? 0))[0] ?? null;
	}

	/** Lege dagen eerlijk verdelen: telkens wie het minst kookt, geteld met wat al gepland staat. */
	/** Wie de app zelf mag aanwijzen; per lid in te stellen bij Huishouden. */
	get helpers() {
		return this.members.filter((m) => m.auto_pick ?? m.user_id !== null);
	}
	fairCooks(dates: string[]): Map<string, string> {
		const c = this.cookCounts();
		const today = todayISO();
		for (const p of this.live) if (p.date > today && p.meal === 'diner') for (const id of p.cooks) c.set(id, (c.get(id) ?? 0) + 1);
		const out = new Map<string, string>();
		let prev = '';
		for (const d of dates) {
			const p = this.plan(d);
			if (!p || p.cooks.length) { prev = p?.cooks[0] ?? ''; continue; }
			// Liefst iemand die zelf mee-eet, en bij gelijke stand niet twee dagen achter elkaar dezelfde.
			const eat = this.helpers.filter((m) => this.eatersOf(p).includes(m.id));
			const pick = [...(eat.length ? eat : this.helpers)].sort((a, b) => (c.get(a.id) ?? 0) - (c.get(b.id) ?? 0) || Number(a.id === prev) - Number(b.id === prev))[0];
			if (!pick) continue;
			c.set(pick.id, (c.get(pick.id) ?? 0) + 1);
			out.set(d, pick.id);
			prev = pick.id;
		}
		return out;
	}

	async saveSettings(s: Partial<HouseholdSettings>) {
		const household_id = this.hh();
		// Alleen wat er verandert: anders zet een telefoon met oude gegevens de rest terug.
		const { data, error } = await supabase!.from('household_settings').upsert({ ...s, household_id }).select().single();
		if (error) throw error;
		this.applySettings(data as HouseholdSettings);
	}

	/** De voorraad aanzetten en leeg beginnen. Wat er nog stond gaat weg. */
	async restartStock() {
		this.hh();
		const { error } = await supabase!.rpc('restart_stock');
		if (error) throw error;
		pantry.batches = [];
		if (this.settings) this.applySettings({ ...this.settings, use_mode: 'alles' });
		await Promise.all([this.load(true), pantry.load(true)]);
	}

	// ---------- wijzigen ----------

	private hh() {
		const h = auth.member?.household_id;
		if (!supabase || !h) throw new Error('Niet ingelogd.');
		return h;
	}

	/** Gerecht met al zijn ingrediënten, in één keer of helemaal niet. newId = het id voor een nieuw gerecht; bij een nieuwe poging hetzelfde, dan komt het er nooit dubbel in. */
	async saveRecipe(r: Partial<Recipe> & { name: string }, ings: Omit<Ingredient, 'id' | 'household_id' | 'recipe_id' | 'sort'>[], newId: string = crypto.randomUUID()) {
		this.hh();
		const { id, ...fields } = r;
		const args = { p_id: id ?? newId, p_recipe: fields, p_ingredients: ings, p_new: !id };
		const data = await reach((signal) => supabase!.rpc('save_recipe', args).abortSignal(signal), limits.queue);
		const { recipe: rec, ingredients } = data as { recipe: Recipe; ingredients: Ingredient[] };
		this.allRecipes = this.allRecipes.some((x) => x.id === rec.id) ? this.allRecipes.map((x) => (x.id === rec.id ? rec : x)) : [...this.allRecipes, rec];
		this.ingredients = [...this.ingredients.filter((i) => i.recipe_id !== rec.id), ...ingredients.map(toIngredient)];
		return rec;
	}

	async toggleFavorite(r: Recipe) {
		this.hh();
		const { error } = await supabase!.from('recipes').update({ favorite: !r.favorite }).eq('id', r.id);
		if (error) throw error;
		this.allRecipes = this.allRecipes.map((x) => (x.id === r.id ? { ...x, favorite: !r.favorite } : x));
	}

	ratingOf(rid: string, member = auth.member?.id): number {
		return this.ratings.find((x) => x.recipe_id === rid && x.member_id === member)?.rating ?? 0;
	}
	/** Jouw sterren; heeft nog niemand persoonlijk sterren gegeven, dan die van het huishouden van vroeger. */
	starsFor(r: Recipe): number {
		return this.ratings.some((x) => x.recipe_id === r.id) ? this.ratingOf(r.id) : Math.round(r.rating ?? 0);
	}
	/** Sterren geven voor jezelf, of voor een lid zonder account. Nog eens op hetzelfde aantal tikken haalt ze weg. */
	async setRating(r: Recipe, n: number, member = auth.member?.id) {
		const household_id = this.hh();
		if (!member) return;
		const old = this.ratings.find((x) => x.recipe_id === r.id && x.member_id === member);
		if (old?.rating === n) {
			const { error } = await supabase!.from('recipe_ratings').delete().eq('id', old.id);
			if (error) throw error;
			this.ratings = without(this.ratings, old.id);
		} else {
			const { data, error } = await supabase!
				.from('recipe_ratings')
				.upsert({ household_id, recipe_id: r.id, member_id: member, rating: n }, { onConflict: 'recipe_id,member_id' })
				.select('id, household_id, recipe_id, member_id, rating')
				.single();
			if (error) throw error;
			this.ratings = [...this.ratings.filter((x) => !(x.recipe_id === r.id && x.member_id === member)), data as Rating];
		}
		const all = this.ratings.filter((x) => x.recipe_id === r.id);
		const rating = all.length ? Math.round((all.reduce((s, x) => s + x.rating, 0) / all.length) * 10) / 10 : null;
		this.allRecipes = this.allRecipes.map((x) => (x.id === r.id ? { ...x, rating } : x));
	}

	/** Dagen vanaf vandaag waarop dit gerecht nog gekookt moet worden. */
	upcomingOf(id: string): MealPlan[] {
		const today = todayISO();
		return this.live.filter((p) => p.recipe_id === id && !p.cooked_at && p.date >= today).sort((a, b) => a.date.localeCompare(b.date));
	}

	/** Verwijderen is bewaren: het gerecht verdwijnt uit de lijsten en de komende planning, de eetgeschiedenis blijft kloppen. */
	async archiveRecipe(id: string) {
		this.hh();
		for (const p of this.upcomingOf(id)) await this.clearPlan(p.id);
		const archived_at = new Date().toISOString();
		const { error } = await supabase!.from('recipes').update({ archived_at }).eq('id', id);
		if (error) throw error;
		this.allRecipes = this.allRecipes.map((x) => (x.id === id ? { ...x, archived_at } : x));
	}

	/** Een verwijderd gerecht terugzetten. */
	async restoreRecipe(id: string) {
		this.hh();
		const { error } = await supabase!.from('recipes').update({ archived_at: null }).eq('id', id);
		if (error) throw error;
		this.allRecipes = this.allRecipes.map((x) => (x.id === id ? { ...x, archived_at: null } : x));
	}

	/** Echt wissen: dagen in de geschiedenis raken hun gerecht kwijt. */
	async deleteRecipe(id: string) {
		this.hh();
		const { error } = await supabase!.from('recipes').delete().eq('id', id);
		if (error) throw error;
		this.allRecipes = this.allRecipes.filter((r) => r.id !== id);
		this.ingredients = this.ingredients.filter((i) => i.recipe_id !== id);
		this.plans = this.plans.map((p) => (p.recipe_id === id ? { ...p, recipe_id: null } : p));
	}

	/**
	 * Bewaart een dag in de planning. Of er gekookt is en wat er toen af ging, loopt via cook en uncook: hier gaat het alleen mee
	 * met cooked. Anders zou een dag die intussen gekookt is weer open komen te staan, en telt koken daarna dubbel.
	 */
	async savePlan(p: Partial<MealPlan> & { date: string }, cooked?: Pick<MealPlan, 'cooked_at' | 'used'>) {
		const household_id = this.hh();
		const { id: given, cooked_at: _, used: __, ...rest } = p;
		const row = { meal: 'diner' as Meal, ...rest, ...cooked, household_id };
		const fields = row;
		const table = () => supabase!.from('meal_plans');
		// Avondeten is er één per dag; van de rest kunnen er meer zijn.
		const id = given ?? (row.meal === 'diner' ? this.plan(p.date)?.id : undefined);
		let res = id ? await table().update(fields).eq('id', id).select().maybeSingle() : null;
		if (!res || (!res.error && !res.data)) res = await table().insert(fields).select().single();
		// Een huisgenoot plande intussen deze avond: dan geldt de laatste keuze.
		if (res.error?.code === '23505') res = await table().update(fields).eq('household_id', household_id).eq('date', p.date).eq('meal', 'diner').select().single();
		if (res.error) throw res.error;
		const mp = res.data as MealPlan;
		this.plans = this.plans.some((x) => x.id === mp.id) ? this.plans.map((x) => (x.id === mp.id ? mp : x)) : [...this.plans.filter((x) => !(mp.meal === 'diner' && x.date === mp.date && x.meal === mp.meal)), mp];
		return mp;
	}

	async clearPlan(id: string) {
		this.hh();
		const { error } = await supabase!.from('meal_plans').delete().eq('id', id);
		if (error) throw error;
		this.plans = this.plans.filter((p) => p.id !== id);
	}

	/** Wat er bij het koken echt van de voorraad af gaat, inclusief vervangers. */
	deduction(needs: Need[]) {
		const left = new Map<string, number>();
		const have = (id: string) => left.get(id) ?? pantry.stockOf(id);
		const take = (n: Need) => {
			const { uses, short } = pantry.allocate(n.product_id, n.qty, have, n.exact);
			for (const u of uses) left.set(u.product_id, have(u.product_id) - u.qty);
			return { product_id: n.product_id, exact: !!n.exact, uses, short: short > 0 };
		};
		// Wat zelf gekozen is gaat voor: daar kan niets anders voor in de plaats komen.
		const own = new Map(needs.filter((n) => n.exact).map((n) => [n, take(n)]));
		return needs.map((n) => own.get(n) ?? take(n));
	}

	/**
	 * Wat er na dit gerecht overblijft en daarna niet meer opgaat voordat het over datum is. now = de maaltijden die nu gemaakt worden.
	 * Wat jullie altijd in huis willen hebben slaan we over: dat gaat ook buiten de gerechten om op.
	 */
	finishUp(use: Need[], now: string[]): (Surplus & { product_id: string; /** Het ingrediënt waarvoor het gebruikt wordt. */ need_id: string })[] {
		const today = todayISO();
		const left = new Map<string, number>();
		const taken = new Map<string, { qty: number; need_id: string }>();
		for (const n of this.deduction(use)) for (const u of n.uses) taken.set(u.product_id, { qty: (taken.get(u.product_id)?.qty ?? 0) + u.qty, need_id: taken.get(u.product_id)?.need_id ?? n.product_id });
		const have = (id: string) => left.get(id) ?? Math.max(0, pantry.usableOf(id) - (taken.get(id)?.qty ?? 0));
		const later = new Map<string, { date: string; qty: number }[]>();
		const plans = this.plans
			.filter((p) => p.kind === 'recept' && p.recipe_id && !p.cooked_at && !p.skipped && p.date >= today && !now.includes(p.id))
			.sort((a, b) => a.date.localeCompare(b.date));
		for (const p of plans)
			for (const n of this.needs(p.recipe_id!, this.cookPortions(p), p.choices).needs)
				for (const u of pantry.allocate(n.product_id, n.qty, have, n.exact).uses) {
					left.set(u.product_id, have(u.product_id) - u.qty);
					later.set(u.product_id, [...(later.get(u.product_id) ?? []), { date: p.date, qty: u.qty }]);
				}
		return [...taken].flatMap(([product_id, t]) => {
			const p = pantry.product(product_id);
			if (!p || p.min_qty > 0 || keeps(p)) return [];
			const s = surplus({ lots: pantry.batchesOf(product_id), pack: p.pack, use: t.qty, open: pantry.isWeighed(p) ? null : openDays(p), later: later.get(product_id) ?? [], today });
			return s ? [{ ...s, product_id, need_id: t.need_id }] : [];
		});
	}

	/**
	 * Gekookt: haalt de ingrediënten van de voorraad af en markeert de maaltijden, allemaal in één keer of helemaal niet.
	 * Wat al gekookt was telt niet nog eens, dus na een fout kun je het gewoon opnieuw proberen.
	 * extra = wat er van een product nog bij ging om het op te maken.
	 */
	async cook(meals: { plan: MealPlan; use: Need[]; extra?: { product_id: string; qty: number }[] }[]): Promise<MealPlan[]> {
		this.hh();
		const needs = meals.flatMap(({ use }, at) => use.map((n) => ({ ...n, at })));
		const rows = (this.stockOn ? this.deduction(needs) : []).map((r, i) => ({ at: needs[i].at, uses: r.uses }));
		const p_meals = meals.map(({ plan, extra = [] }, at) => ({ id: plan.id, uses: this.stockOn ? [...rows.filter((r) => r.at === at).flatMap((r) => r.uses), ...extra] : [] }));
		const p_at = new Date().toISOString();
		return this.take(await reach((signal) => supabase!.rpc('cook_meals', { p_meals, p_at }).abortSignal(signal), limits.queue)).plans;
	}
	/** Toch niet gekookt: de ingrediënten gaan terug in de voorraad, met hun oude houdbaarheidsdatum. */
	async uncook(ids: string[]) {
		this.hh();
		if (!ids.length) return;
		const back = this.plans.filter((p) => ids.includes(p.id)).flatMap((p) => (p.used ?? []).map((u) => u.product_id));
		const { products } = this.take(await reach((signal) => supabase!.rpc('uncook_meals', { p_ids: ids }).abortSignal(signal), limits.queue));
		// Was het al teruggezet en raakte alleen het antwoord kwijt, dan weet de app de nieuwe voorraad nog niet.
		if (back.some((id) => pantry.product(id) && !products.includes(id))) await pantry.load(true);
	}
	/** Neemt over wat de database van de planning en de voorraad heeft gemaakt. */
	private take(data: unknown) {
		const now = data as StockNow & { plans: MealPlan[] };
		this.plans = this.plans.map((p) => now.plans.find((x) => x.id === p.id) ?? p);
		pantry.put(now);
		return now;
	}

	/**
	 * Gekookt zoals het gepland stond, met de gangen van die avond en de extra porties als restjes. Geeft terug hoeveel producten
	 * er afgeboekt zijn, van hoeveel er te weinig was, en hoe alles weer terug kan.
	 */
	async cookAsPlanned(p: MealPlan): Promise<{ count: number; short: number; rest: Leftover | null; undo: () => Promise<void> }> {
		const list = [p, ...(p.meal === 'diner' ? this.openCourses(p.date).filter((c) => c.recipe_id) : [])];
		let done: MealPlan[] = [];
		let rest: Leftover | null = null;
		const undo = async () => {
			await this.uncook(done.map((x) => x.id));
			if (rest && this.leftovers.some((l) => l.id === rest!.id)) await this.removeLeftover(rest.id);
		};
		const all = list.map((x) => ({ plan: x, use: this.needs(x.recipe_id!, this.cookPortions(x), x.choices).needs }));
		const short = this.stockOn ? this.deduction(all.flatMap((a) => a.use)).filter((n) => n.short).length : 0;
		done = await this.cook(all);
		if ((p.extra_portions ?? 0) > 0) rest = await this.keepLeftover(p, p.extra_portions!);
		return { count: new Set(done.flatMap((x) => (x.used ?? []).map((u) => u.product_id))).size, short, rest, undo };
	}
	/** Tot en met welke dag restjes van een maaltijd in de koelkast goed zijn, gerekend vanaf de dag dat hij gekookt is. */
	leftUntil(p: Pick<MealPlan, 'date'>) {
		return addDaysISO(p.date, this.prefs.fridge_days);
	}
	/** Bewaart restjes van een geplande maaltijd in de koelkast; null als ze al over datum zouden zijn. */
	async keepLeftover(p: MealPlan, portions: number): Promise<Leftover | null> {
		const r = this.recipe(p.recipe_id);
		const until = this.leftUntil(p);
		if (!r || until < todayISO()) return null;
		const variant = this.variantOf(r.id, p.choices);
		return this.addLeftover(variant ? `${r.name} (${variant})` : r.name, r.id, portions, 'koelkast', until);
	}

	/** De eerste dagen waarop een gerecht past: een lege avond, bij een gang een avond waarop gekookt wordt, anders gewoon de eerste. */
	daysFor(rid: string, n = 3): string[] {
		const type = this.recipe(rid)?.meal_type ?? 'diner';
		const days = Array.from({ length: 14 }, (_, i) => addDaysISO(todayISO(), i));
		const ok = (d: string) => {
			const p = this.plan(d);
			if (type === 'diner') return !p;
			if (isCourse(type)) return p?.kind === 'recept' && !p.cooked_at && !p.skipped && !this.courses(d).some((c) => c.recipe_id === rid);
			return !this.extras(d).some((x) => x.recipe_id === rid);
		};
		return days.filter(ok).slice(0, n);
	}
	/** Meteen op een dag zetten, met de varianten die daar het best passen. */
	planOn(rid: string, date: string): Promise<MealPlan> {
		const r = this.recipe(rid)!;
		const choices = this.autoChoices(rid, date);
		return this.savePlan({ date, meal: r.meal_type ?? 'diner', kind: 'recept', recipe_id: rid, choices: Object.keys(choices).length ? choices : null, cooks: [], eaters: null, guests: 0, servings: r.meal_type === 'bakken' ? r.servings : null });
	}

	/** Toch niet gekookt: de ingrediënten gaan terug in de voorraad, met hun oude houdbaarheidsdatum. */
	async undoCooked(p: MealPlan) {
		await this.uncook([p.id]);
	}

	/** Gepland van de afgelopen dagen waarvan nog niet duidelijk is of het gekookt is, nieuwste eerst. */
	get toConfirm(): MealPlan[] {
		const today = todayISO();
		return this.plans
			.filter((p) => p.date < today && p.date >= addDaysISO(today, -3) && !p.cooked_at && !p.skipped && ((p.kind === 'recept' && p.recipe_id) || (p.kind === 'restjes' && p.leftover_id)))
			// Eerst het avondeten: daar kruis je de gangen gelijk bij aan.
			.sort((a, b) => b.date.localeCompare(a.date) || Number(b.meal === 'diner') - Number(a.meal === 'diner') || MEALS.indexOf(b.meal) - MEALS.indexOf(a.meal));
	}
	async skip(p: MealPlan) {
		await this.savePlan({ ...p, skipped: true });
	}

	// ---------- verplaatsen ----------

	/** Kan deze dag meeschuiven of wisselen? Gekookt en voorbij ligt vast. */
	movable(date: string) {
		const p = this.plan(date);
		return date >= todayISO() && !p?.cooked_at && !p?.skipped;
	}
	/** Wisselt het avondeten van twee dagen, met de gangen erbij; is de andere dag leeg, dan verhuist het. along = wat er van deze dag meegaat. */
	swapMoves(from: string, to: string, along?: string[]): Record<string, string> {
		const a = this.plan(from);
		const b = this.plan(to);
		const own = a && along ? { [a.id]: to, ...Object.fromEntries(along.map((id) => [id, to])) } : this.withCourses(a ? { [a.id]: to } : {});
		return { ...own, ...this.withCourses(b ? { [b.id]: from } : {}) };
	}
	/** Gangen verhuizen mee met hun avondeten; lunch, ontbijt en bakken blijven staan. */
	private withCourses(moves: Record<string, string>): Record<string, string> {
		const out = { ...moves };
		for (const [id, to] of Object.entries(moves)) for (const c of this.openCourses(this.plans.find((p) => p.id === id)!.date)) out[c.id] = to;
		return out;
	}
	/** Voegt in voor een dag: de dagen ertussen schuiven een plek op. before = null betekent helemaal achteraan. */
	insertMoves(from: string, before: string | null, dates: string[]): Record<string, string> {
		const days = dates.filter((d) => this.movable(d));
		const list = days.map((d) => this.plan(d)?.id ?? null);
		const i = days.indexOf(from);
		let j = before === null ? days.length : days.findIndex((d) => d >= before);
		if (j === -1) j = days.length;
		if (i === -1) return {};
		const [item] = list.splice(i, 1);
		if (j > i) j--;
		list.splice(j, 0, item);
		const out: Record<string, string> = {};
		list.forEach((id, n) => { if (id && this.plans.find((p) => p.id === id)?.date !== days[n]) out[id] = days[n]; });
		return this.withCourses(out);
	}
	/** Voert de verplaatsing in één keer uit. Geeft terug hoe het weer ongedaan kan. */
	async move(moves: Record<string, string>): Promise<Record<string, string>> {
		this.hh();
		const back = Object.fromEntries(Object.keys(moves).map((id) => [id, this.plans.find((p) => p.id === id)!.date]));
		if (!Object.keys(moves).length) return back;
		const { data, error } = await supabase!.rpc('move_meals', { p_moves: moves });
		if (error) throw error;
		const rows = data as MealPlan[];
		this.plans = this.plans.map((p) => rows.find((r) => r.id === p.id) ?? p);
		return back;
	}
	/** Restjes die na een verplaatsing te laat gepland staan. */
	lateLeftover(dates: string[]) {
		return dates.map((d) => this.plan(d)).find((p) => p?.kind === 'restjes' && this.leftovers.some((l) => l.id === p.leftover_id && l.until < p.date));
	}

	// ---------- restjes ----------

	/** Bakjes die misschien al bewaard zijn. */
	private tries = new Unsure();
	get unsure() {
		return this.tries.any;
	}
	/** Restjes die nog niet zijn ingepland, met de dag tot wanneer ze goed zijn. */
	freeLeftovers(onDate?: string) {
		return this.leftovers.filter((l) => (!onDate || l.until >= onDate) && !this.plans.some((p) => p.leftover_id === l.id && !p.cooked_at));
	}

	async addLeftover(name: string, recipe_id: string | null, portions: number, location: Leftover['location'] = 'koelkast', until = addDaysISO(todayISO(), location === 'vriezer' ? 90 : this.prefs.fridge_days)): Promise<Leftover> {
		const household_id = this.hh();
		const row = { household_id, recipe_id, name: name.slice(0, 100), portions, location, until };
		// Was hij er al en raakte alleen het antwoord kwijt, dan blijft het bij dat ene bakje.
		const l = (await this.tries.once(row, (id) => reach((signal) => supabase!.from('leftovers').upsert({ id, ...row }).select().abortSignal(signal).single(), limits.direct))) as Leftover;
		if (!this.leftovers.some((x) => x.id === l.id)) this.leftovers = [...this.leftovers, l].sort((a, b) => a.until.localeCompare(b.until));
		return l;
	}

	async updateLeftover(id: string, fields: Pick<Leftover, 'name' | 'recipe_id' | 'portions' | 'location' | 'until'>): Promise<Leftover> {
		this.hh();
		const { error } = await supabase!.from('leftovers').update(fields).eq('id', id);
		if (error) throw error;
		this.leftovers = this.leftovers.map((x) => (x.id === id ? { ...x, ...fields } : x)).sort((a, b) => a.until.localeCompare(b.until));
		return this.leftovers.find((x) => x.id === id)!;
	}

	async moveLeftover(l: Leftover, location: Leftover['location']) {
		this.hh();
		// Naar de vriezer: 3 maanden goed. Ontdooien: nog 1 dag in de koelkast.
		const until = addDaysISO(todayISO(), location === 'vriezer' ? 90 : 1);
		const { error } = await supabase!.from('leftovers').update({ location, until }).eq('id', l.id);
		if (error) throw error;
		this.leftovers = this.leftovers.map((x) => (x.id === l.id ? { ...x, location, until } : x));
	}

	async removeLeftover(id: string) {
		this.hh();
		const { error } = await supabase!.from('leftovers').delete().eq('id', id);
		if (error) throw error;
		this.leftovers = this.leftovers.filter((x) => x.id !== id);
	}

	/** Restjes weggegooid: telt mee in de statistieken. */
	async tossLeftover(l: Leftover) {
		const household_id = this.hh();
		await this.removeLeftover(l.id);
		await supabase!.from('waste_log').insert({ household_id, product_id: null, name: `Restjes ${l.name}`.slice(0, 100), qty: l.portions, unit: 'portie' });
	}

	/** Restjes gegeten: porties eraf, op = weg. */
	async eatLeftover(p: MealPlan) {
		this.hh();
		const args = { p_plan: p.id, p_portions: this.portions(p), p_at: new Date().toISOString() };
		const { plan, leftovers } = (await reach((signal) => supabase!.rpc('eat_leftover', args).abortSignal(signal), limits.queue)) as { plan: MealPlan; leftovers: Leftover[] };
		this.plans = this.plans.map((x) => (x.id === plan.id ? plan : x));
		this.leftovers = this.leftovers.flatMap((x) => (x.id === p.leftover_id ? leftovers : [x]));
	}

	async importFromUrl(url: string) {
		if (!supabase) throw new Error('Niet ingelogd.');
		const { data, error } = await supabase.functions.invoke('recept-import', { body: { url } });
		if (error) {
			let code = '';
			try {
				code = (await (error as { context?: Response }).context?.json())?.error ?? '';
			} catch {
				/* geen JSON */
			}
			throw new Error(
				code === 'no_recipe'
					? 'Op deze pagina staat geen recept dat Pansist kan lezen. Vul het zelf in.'
					: code === 'bad_url' || code === 'not_found'
						? 'Deze link werkt niet. Controleer het adres.'
						: code === 'unreachable'
							? 'De website gaf geen antwoord of blokkeert het ophalen.'
							: 'Importeren lukte niet. Probeer het later opnieuw.'
			);
		}
		return data as { name: string; servings: number | null; prep_minutes: number | null; ingredients: string[]; steps: string[]; image: string | null; source_url: string };
	}
}

export const kitchen = new Kitchen();
