import { supabase } from './supabase';
import { friendlyError } from './auth.svelte';
import { fmtDate, fmtEuro, fmtQty, todayISO } from './format';
import { offerTerms } from './offers';
import { fmtIngredientQty, shortUnit } from './ingredients';
import { kitchen } from './kitchen.svelte';
import { pantry } from './pantry.svelte';
import { shopping } from './shopping.svelte';
import { MEAL_TYPES, catName, type Category, type Unit } from './types';

type Ing = { naam: string; hoeveelheid: number | null; eenheid: string | null; keuzegroep: string | null };
type RecipeState = { naam: string; soort: string; personen: number; minuten: number | null; stappen: string | null; bron: string | null; ingredienten: Ing[]; koppelingen?: Record<string, string> };
type ProductState = { merk: string | null; store_id: string | null; categorie: Category; eenheid: Unit; verpakking: number; minimum: number; streepjescode: string | null };
type LinkState = { regels: { ingredient: string; was: string | null; wordt: string | null }[] };
type PlanState = { date: string; meal: string; kind: string; gerecht: string | null; note: string | null };
type OfferState = { winkel: string | null; prijs: number; van: string | null; tot: string | null; actie: string | null; minimum: number; klantenkaart: boolean };
const termsOf = (o: OfferState) => offerTerms({ is_offer: true, price: 0, offer_from: o.van, offer_until: o.tot, offer_text: o.actie, offer_min_qty: o.minimum, offer_card: o.klantenkaart }, todayISO());
export type AiChange = {
	id: string;
	member_id: string | null;
	app: string;
	tool: 'gerecht_toevoegen' | 'gerecht_bijwerken' | 'gerecht_verwijderen' | 'week_plannen' | 'boodschap_toevoegen' | 'aanbiedingen_toevoegen' | 'aanbieding_verwijderen' | 'prijzen_opslaan' | 'restjes_toevoegen' | 'product_toevoegen' | 'ingredient_koppelen';
	title: string;
	before: unknown;
	after: unknown;
	created_at: string;
	undone_at: string | null;
	undone_by: string | null;
};
/** Wat je AI achter elkaar deed, bijvoorbeeld een hele week plannen. */
export type AiSession = { id: string; member_id: string | null; app: string; at: string; items: AiChange[] };

const WHAT = { gerecht_toevoegen: 'Gerecht toegevoegd', gerecht_bijwerken: 'Gerecht gewijzigd', gerecht_verwijderen: 'Gerecht verwijderd', week_plannen: 'Gepland', boodschap_toevoegen: 'Op de boodschappenlijst gezet', aanbiedingen_toevoegen: 'Aanbieding toegevoegd', aanbieding_verwijderen: 'Aanbieding verwijderd', prijzen_opslaan: 'Prijs opgeslagen', restjes_toevoegen: 'Restjes bewaard', product_toevoegen: 'Product toegevoegd', ingredient_koppelen: 'Ingrediënten gekoppeld' };
const KIND: Record<string, string> = { restjes: 'Restjes', uit: 'Uit eten', geen: 'Niet koken' };
const meal = (id: string) => MEAL_TYPES.find((t) => t.id === id)?.name ?? id;
const ingText = (i: Ing) => [i.naam, fmtIngredientQty(i.hoeveelheid, i.eenheid)].filter(Boolean).join(' ');

/** Verschil tussen twee ingrediëntenlijsten, regel voor regel op naam. */
function ingredientDiff(a: Ing[], b: Ing[]): string[] {
	const left = [...b];
	const gone: string[] = [];
	const changed: string[] = [];
	for (const x of a) {
		const same = (y: Ing) => y.naam.toLowerCase() === x.naam.toLowerCase();
		let n = left.findIndex((y) => same(y) && y.hoeveelheid === x.hoeveelheid && y.eenheid === x.eenheid && y.keuzegroep === x.keuzegroep);
		if (n < 0) n = left.findIndex(same);
		if (n < 0) {
			gone.push(`Weg: ${ingText(x)}`);
			continue;
		}
		const [y] = left.splice(n, 1);
		if (y.hoeveelheid !== x.hoeveelheid || shortUnit(y.eenheid) !== shortUnit(x.eenheid)) changed.push(`${x.naam}: ${fmtIngredientQty(x.hoeveelheid, x.eenheid) || 'geen hoeveelheid'} → ${fmtIngredientQty(y.hoeveelheid, y.eenheid) || 'geen hoeveelheid'}`);
		else if (y.keuzegroep !== x.keuzegroep) changed.push(`${x.naam}: ${y.keuzegroep ? 'nu een alternatief' : 'geen alternatief meer'}`);
	}
	const out = [...gone, ...left.map((y) => `Erbij: ${ingText(y)}`), ...changed];
	return out.length ? out : ['Volgorde van de ingrediënten'];
}

const linkText = (x: LinkState['regels'][number]) => (x.wordt ? `${x.ingredient} → ${x.wordt}${x.was ? ` (eerst ${x.was})` : ''}` : `${x.ingredient}: losgemaakt van ${x.was}`);

/** In gewone taal wat er veranderde. */
export function describe(c: AiChange): { what: string; title: string; lines: string[]; oldSteps?: string } {
	const base = { what: WHAT[c.tool], title: c.title, lines: [] as string[] };
	if (c.tool === 'gerecht_toevoegen') {
		const n = (c.after as RecipeState).ingredienten.length;
		return { ...base, lines: [`${n} ${n === 1 ? 'ingrediënt' : 'ingrediënten'}`] };
	}
	if (c.tool === 'gerecht_bijwerken') {
		const a = c.before as RecipeState;
		const b = c.after as RecipeState;
		const lines: string[] = [];
		if (a.naam !== b.naam) lines.push(`Naam: ${a.naam} → ${b.naam}`);
		if (a.soort !== b.soort) lines.push(`Soort: ${meal(a.soort)} → ${meal(b.soort)}`);
		if (a.personen !== b.personen) lines.push(`Personen: ${a.personen} → ${b.personen}`);
		if (a.minuten !== b.minuten) lines.push(`Tijd: ${a.minuten ? `${a.minuten} min` : 'leeg'} → ${b.minuten ? `${b.minuten} min` : 'leeg'}`);
		if (a.stappen !== b.stappen) lines.push(b.stappen ? (a.stappen ? 'Bereiding aangepast' : 'Bereiding toegevoegd') : 'Bereiding weggehaald');
		if (a.bron !== b.bron) lines.push(b.bron ? 'Link naar het recept aangepast' : 'Link naar het recept weggehaald');
		if (JSON.stringify(a.ingredienten) !== JSON.stringify(b.ingredienten)) lines.push(...ingredientDiff(a.ingredienten, b.ingredienten));
		// Koppelingen van ingrediënten die er voor en na de wijziging waren.
		const name = (id?: string) => (id ? (pantry.product(id)?.name ?? 'een verwijderd product') : null);
		const kept = (k: string) => [a, b].every((x) => x.ingredienten.some((i) => i.naam.toLowerCase() === k.replace(/#\d+$/, '')));
		for (const k of new Set([...Object.keys(a.koppelingen ?? {}), ...Object.keys(b.koppelingen ?? {})])) {
			const [was, now] = [a.koppelingen?.[k], b.koppelingen?.[k]];
			if (was !== now && kept(k)) lines.push(linkText({ ingredient: b.ingredienten.find((i) => i.naam.toLowerCase() === k.replace(/#\d+$/, ''))!.naam, was: name(was), wordt: name(now) }));
		}
		return { ...base, lines, ...(a.stappen && a.stappen !== b.stappen ? { oldSteps: a.stappen } : {}) };
	}
	if (c.tool === 'week_plannen') {
		const a = c.before as PlanState | null;
		const b = c.after as PlanState;
		const lines = [`${fmtDate(b.date)}${b.meal === 'diner' ? '' : `, ${meal(b.meal).toLowerCase()}`}`];
		if (a) lines.push(`Eerst stond hier: ${a.gerecht ?? KIND[a.kind] ?? 'een dag zonder gerecht'}`);
		if (b.note && c.title !== `Restjes: ${b.note}`) lines.push(`Notitie: ${b.note}`);
		return { ...base, lines };
	}
	if (c.tool === 'boodschap_toevoegen') {
		const b = c.after as { hoeveelheid: number | null; eenheid: string | null };
		const q = fmtIngredientQty(b.hoeveelheid, b.eenheid);
		return { ...base, lines: q ? [q] : [] };
	}
	if (c.tool === 'aanbiedingen_toevoegen' || c.tool === 'aanbieding_verwijderen') {
		const a = c.before as OfferState | null;
		const b = c.after as OfferState | null;
		const o = (b ?? a)!;
		const lines = [`${o.winkel ?? 'Zonder winkel'}, ${fmtEuro(Number(o.prijs))}`, termsOf(o)];
		if (a && b) {
			if (Number(a.prijs) !== Number(b.prijs)) lines.push(`Eerst ${fmtEuro(Number(a.prijs))}`);
			if (termsOf(a) !== termsOf(b)) lines.push(`Eerst: ${termsOf(a)}`);
		}
		return { ...base, what: a && b ? 'Aanbieding gewijzigd' : base.what, lines };
	}
	if (c.tool === 'product_toevoegen') {
		const p = c.after as ProductState;
		const pack = Number(p.verpakking);
		return { ...base, lines: [
			[p.merk, catName(p.categorie), pack > 1 ? fmtQty(p.eenheid, pack) : ''].filter(Boolean).join(' · '),
			pantry.store(p.store_id)?.name ? `Vaste winkel ${pantry.store(p.store_id)!.name}` : '',
			Number(p.minimum) > 0 ? `Minimaal ${fmtQty(p.eenheid, Number(p.minimum))} in huis` : ''
		].filter(Boolean) };
	}
	if (c.tool === 'ingredient_koppelen') return { ...base, lines: (c.after as LinkState).regels.map(linkText) };
	if (c.tool === 'restjes_toevoegen') {
		const b = c.after as { porties: number; plek: string; goed_tot: string };
		return { ...base, lines: [`${b.porties} ${b.porties === 1 ? 'portie' : 'porties'}, ${b.plek}, goed t/m ${fmtDate(b.goed_tot)}`] };
	}
	if (c.tool === 'prijzen_opslaan') {
		const a = c.before as OfferState | null;
		const b = c.after as OfferState;
		return { ...base, what: a ? 'Prijs gewijzigd' : base.what, lines: [`${b.winkel ?? 'Zonder winkel'}, ${fmtEuro(Number(b.prijs))}`, ...(a ? [`Eerst ${fmtEuro(Number(a.prijs))}`] : [])] };
	}
	return base;
}

const GAP = 10 * 60 * 1000;

class AiChanges {
	list = $state<AiChange[]>([]);
	loaded = $state(false);
	error = $state('');
	/** Waarom terugdraaien niet lukte, per wijziging. */
	failed = $state<Record<string, string>>({});

	sessions = $derived.by(() => {
		const out: AiSession[] = [];
		for (const c of this.list) {
			const s = out.at(-1);
			const last = s?.items.at(-1);
			if (s && last && s.member_id === c.member_id && s.app === c.app && Date.parse(last.created_at) - Date.parse(c.created_at) < GAP) s.items.push(c);
			else out.push({ id: c.id, member_id: c.member_id, app: c.app, at: c.created_at, items: [c] });
		}
		return out;
	});

	async load() {
		if (!supabase) return;
		const { data, error } = await supabase.from('ai_changes').select('id, member_id, app, tool, title, before, after, created_at, undone_at, undone_by').order('created_at', { ascending: false }).limit(200);
		this.error = error ? friendlyError(error) : '';
		if (!error) this.list = data as AiChange[];
		this.loaded = true;
	}

	reset() {
		this.list = [];
		this.loaded = false;
		this.error = '';
		this.failed = {};
	}

	/** Terugdraaien, de nieuwste eerst. Wat niet kan blijft staan, met de reden erbij. Geeft het aantal dat lukte. */
	async undo(items: AiChange[]): Promise<number> {
		if (!supabase) return 0;
		const todo = items.filter((c) => !c.undone_at).sort((a, b) => b.created_at.localeCompare(a.created_at));
		const failed = { ...this.failed };
		let done = 0;
		for (const c of todo) {
			const { error } = await supabase.rpc('undo_ai_change', { p_id: c.id });
			if (error) failed[c.id] = friendlyError(error);
			else {
				delete failed[c.id];
				done++;
			}
		}
		this.failed = failed;
		await Promise.all([this.load(), ...(done ? [kitchen.load(true), shopping.load(true), pantry.load(true)] : [])]);
		return done;
	}
}

export const aiChanges = new AiChanges();
