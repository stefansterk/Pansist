<script lang="ts">
	import Loading from '#lib/components/Loading.svelte';
	import Nutri from '#lib/components/Nutri.svelte';
	import { page } from '$app/state';
	import { goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { auth, friendlyError } from '#lib/auth.svelte.js';
	import { pantry } from '#lib/pantry.svelte.js';
	import { awayName, kitchen, MEAL_NAMES } from '#lib/kitchen.svelte.js';
	import { shopping } from '#lib/shopping.svelte.js';
	import { isConfigured } from '#lib/supabase.js';
	import { addDaysISO, cap, daysUntil, fmtDate, fmtEuro, inText, todayISO } from '#lib/format.js';
	import { isCourse, type Meal, type MealPlan, type Recipe, type Choices, type Diet, type Leftover } from '#lib/types.js';
	import { toast } from '#lib/toast.svelte.js';
	import { timers } from '#lib/timers.svelte.js';
	import Empty from '#lib/components/Empty.svelte';
	import Sheet from '#lib/components/Sheet.svelte';
	import Confirm from '#lib/components/Confirm.svelte';
	import { hold } from '#lib/hold.js';
	import { likelyCooked } from '#lib/cookMoment.js';
	import { clock } from '#lib/clock.svelte.js';
	import DaySheet from '#lib/components/DaySheet.svelte';
	import AddButton from '#lib/components/AddButton.svelte';
	import Dock from '#lib/components/Dock.svelte';
	import { controls } from '#lib/controls.svelte.js';
	import AiAsk from '#lib/components/AiAsk.svelte';
	import { ai } from '#lib/ai.svelte.js';
	import CooksWeek from '#lib/components/CooksWeek.svelte';
	import DeliveryAlerts from '#lib/components/DeliveryAlerts.svelte';
	import FillWeek from '#lib/components/FillWeek.svelte';
	import Avatar from '#lib/components/Avatar.svelte';
	import RecipeDetail from '#lib/components/RecipeDetail.svelte';
	import Ago from '#lib/components/Ago.svelte';
	import Heart from '#lib/components/Heart.svelte';
	import CartMark from '#lib/components/CartMark.svelte';
	import DishFacts from '#lib/components/DishFacts.svelte';
	import QuickShop from '#lib/components/QuickShop.svelte';
	import StockCheck from '#lib/components/StockCheck.svelte';
	import FillIn from '#lib/components/FillIn.svelte';
	import { fillIn } from '#lib/fillIn.svelte.js';
	import { tick, untrack } from 'svelte';
	import { leftAsks } from '#lib/leftAsk.svelte.js';
	import { leftChoices } from '#lib/leftAsk.js';
	import GearButton from '#lib/components/GearButton.svelte';
	import QuickSettings from '#lib/components/QuickSettings.svelte';

	$effect(() => {
		if (auth.member) {
			pantry.load();
			kitchen.load();
			shopping.load();
		}
	});

	let offset = $state(0);
	let dayOpen = $state(false);
	let dayDate = $state('');
	let preset = $state<string | null>(null);
	let dayMeal = $state<Meal>('diner');
	let dayCook = $state(false);
	let dayStart = $state(false);
	/** Het gerecht waarvoor je 'Start koken' lang indrukte. */
	let doneAsk = $state<MealPlan | null>(null);
	let doneOpen = $state(false);
	let dayPlan = $state<string | null>(null);
	let fillOpen = $state(false);
	let cooksOpen = $state(false);
	let aiOpen = $state(false);
	let checkOpen = $state(false);
	let fillGaps = $state(false);
	let gearOpen = $state(false);
	let shopDate = $state('');
	let shopOpen = $state(false);
	let recipeOpen = $state(false);
	let recipeId = $state('');
	/** De lege dag waarvan de voorstellen openstaan. */
	let pickDay = $state('');
	let sumOpen = $state(false);
	let notesOpen = $state(false);
	let earlierOpen = $state(false);
	let busy = $state('');

	const planRecipe = $derived(page.url.searchParams.get('plan'));
	// Vanaf vandaag, of de kalenderweek van maandag t/m zondag
	const calendar = $derived(kitchen.prefs.week_start === 'maandag');
	const monday = (d: string) => addDaysISO(d, -((new Date(d + 'T12:00:00').getDay() + 6) % 7));
	const start = $derived(addDaysISO(calendar ? monday(todayISO()) : todayISO(), offset * 7));
	const dates = $derived(Array.from({ length: 7 }, (_, i) => addDaysISO(start, i)));
	// De week die in beeld is, maar nooit dagen die al voorbij zijn.
	const aiFrom = $derived(offset > 0 ? start : todayISO());
	const aiPrompts = $derived([
		{ label: 'Vul mijn week', q: `Kijk naar ons huishouden, onze gerechten${kitchen.stockOn ? ', de voorraad' : ''} en wat er al gepland staat. Stel avondeten voor op de lege dagen van ${aiFrom} t/m ${dates[6] >= aiFrom ? dates[6] : addDaysISO(aiFrom, 6)}. Laat me eerst je voorstel zien en zet het pas in Pansist als ik akkoord ben.` },
		...(kitchen.stockOn ? [{ label: 'Wat kan ik koken met wat op moet?', q: 'Kijk in de voorraad wat het eerst over datum gaat en stel een paar gerechten voor waarmee we dat opmaken. Houd rekening met onze allergieën.' }] : []),
		{ label: 'Iets anders voor vandaag', q: `Ik wil vanavond iets anders eten dan gepland. Stel drie gerechten voor${kitchen.stockOn ? ' die passen bij wat we in huis hebben' : ''}, en vraag welke je op vandaag mag zetten.` }
	]);
	const ready = $derived(kitchen.loaded && pantry.loaded);
	const checks = $derived(ready ? kitchen.checkDays(dates) : new Map());
	const weekNs = $derived(ready ? kitchen.weekNutri(dates) : null);
	const plansInView = $derived(dates.map((d) => kitchen.plan(d)).filter((p): p is MealPlan => !!p && !p.skipped));
	const veg = $derived(plansInView.filter((p) => { const r = kitchen.recipe(p.recipe_id); return r && kitchen.isVeg(r, p.choices); }).length);
	// Ook ontbijt, lunch en bakken kosten geld.
	const weekCost = $derived(kitchen.live.filter((p) => dates.includes(p.date)).reduce((s, p) => { const c = p.recipe_id ? kitchen.costPerPortion(p.recipe_id, p.choices, p.bio) : null; return s + (c ? c.cost * kitchen.cookPortions(p) : 0); }, 0));
	const weekSave = $derived(kitchen.live.filter((p) => dates.includes(p.date) && p.recipe_id).reduce((s, p) => s + (kitchen.costPerPortion(p.recipe_id!, p.choices, p.bio)?.save ?? 0) * kitchen.cookPortions(p), 0));
	const extraCost = $derived(kitchen.live.filter((p) => dates.includes(p.date) && p.meal !== 'diner' && !isCourse(p.meal)).reduce((s, p) => s + (priceOf(p)?.now ?? 0), 0));
	const weekBio = $derived(kitchen.live.filter((p) => dates.includes(p.date)).reduce((s, p) => { const b = bioCalc(p); return s + (b?.on ? b.diff : 0); }, 0));
	const cooksDone = $derived(plansInView.filter((p) => p.kind === 'recept' && p.cooks.length).length);
	const cooksAll = $derived(plansInView.filter((p) => p.kind === 'recept').length);
	/** Dagen waarop jullie meestal niet thuis eten, blijven gewoon open. */
	const emptyDays = $derived(dates.filter((d) => d >= todayISO() && !kitchen.plan(d) && !kitchen.usuallyAway(d)).length);
	const expired = $derived(ready ? pantry.products.filter((p) => { const e = pantry.nextExpiry(p.id); return e && daysUntil(e) < 0 && pantry.stockOf(p.id) > 0; }) : []);
	const soon = $derived(ready ? kitchen.useFirst().filter((u) => daysUntil(u.expires) >= 0) : []);
	// Weeknummer (ISO)
	const weekNo = (iso: string) => {
		const t = new Date(iso + 'T00:00:00Z');
		t.setUTCDate(t.getUTCDate() + 4 - (t.getUTCDay() || 7));
		return Math.ceil(((t.getTime() - Date.UTC(t.getUTCFullYear(), 0, 1)) / 86400000 + 1) / 7);
	};

	type Sugg = ReturnType<typeof kitchen.suggestions>[number] & { stock: string[]; cost: { cost: number; complete: boolean } | null; variant: string; diet: Diet | null };
	type Row = { d: string; p: MealPlan | undefined; r: Recipe | undefined; c: { missing: { product_id: string }[]; per: Record<string, string[]> } | undefined };
	const rows = $derived<Row[]>(dates.map((d) => { const p = kitchen.plan(d); return { d, p, r: p?.recipe_id ? kitchen.recipe(p.recipe_id) : undefined, c: checks.get(d) }; }));
	// Vandaag krijgt een eigen kaart; de andere dagen staan als regels in een lijst.
	const now = $derived(rows.findIndex((x) => x.d === todayISO()));
	const earlier = $derived(now > 0 ? rows.slice(0, now) : []);
	const today = $derived(now >= 0 ? rows[now] : undefined);
	const later = $derived(now >= 0 ? rows.slice(now + 1) : rows);
	/** Drie voorstellen voor een lege dag. */
	const suggest = (d: string): Sugg[] =>
		kitchen.suggestions(d).map((x) => ({ ...x, stock: fromStock(x.r, x.choices), cost: kitchen.costPerPortion(x.r.id, x.choices), variant: kitchen.variantOf(x.r.id, x.choices), diet: kitchen.dietOf(x.r, x.choices) }));
	/** Staat het gerecht kort erna alweer gepland? */
	const also = (g: Sugg['gap']) => (g.nextDate && g.next! < kitchen.prefs.no_repeat_days ? ` · ook op ${weekday(g.nextDate)}` : '');
	const why = (x: Sugg) => {
		return x.reasons.length ? x.reasons[0] : x.stock.length ? `uit voorraad: ${x.stock.slice(0, 2).join(', ')}` : '';
	};

	const weekday = (iso: string) => new Date(iso + 'T12:00:00').toLocaleDateString('nl-NL', { weekday: 'short' });
	const weekend = (iso: string) => [0, 6].includes(new Date(iso + 'T12:00:00').getDay());
	const dayNum = (iso: string) => new Date(iso + 'T12:00:00').getDate();
	const names = (ids: string[]) => ids.map((id) => kitchen.member(id)?.name ?? '').filter(Boolean).join(', ');
	const productText = (id: string) => { const p = pantry.product(id); return p ? inText(pantry.nameOf(p)) : ''; };
	const fromStock = (r: Recipe, choices: Choices) => {
		const { needs } = kitchen.needs(r.id, r.servings, choices);
		return needs.filter((n) => pantry.covered(n.product_id, n.qty, n.exact)).map((n) => productText(n.product_id)).filter(Boolean) as string[];
	};

	const priceOf = (p: MealPlan) => {
		const c = p.recipe_id ? kitchen.costPerPortion(p.recipe_id, p.choices, p.bio) : null;
		const n = kitchen.cookPortions(p);
		return c ? { now: c.cost * n, save: c.save * n } : null;
	};
	/** Wie er niet mee-eet, en hoeveel gasten er zijn. */
	const company = (p: MealPlan) => {
		const eat = kitchen.eatersOf(p);
		const not = p.eaters ? kitchen.members.filter((m) => !eat.includes(m.id)).map((m) => m.name) : [];
		return [not.length && eat.length ? `zonder ${not.join(' en ')}` : '', p.guests ? `${p.guests} ${p.guests === 1 ? 'gast' : 'gasten'}` : ''].filter(Boolean).join(' · ');
	};
	/** Wat biologisch voor deze maaltijd scheelt; null als er niets te kiezen valt. */
	const bioCalc = (p: MealPlan) => {
		const x = p.recipe_id ? kitchen.bioAsk(p.recipe_id, p.choices, p.bio) : null;
		if (!x || x.extra === null) return null;
		const diff = x.extra * kitchen.cookPortions(p);
		return Math.abs(diff) < 0.05 ? null : { diff, on: x.on };
	};
	const bioOf = (p: MealPlan) => {
		const b = p.cooked_at || p.skipped || p.date < todayISO() ? null : bioCalc(p);
		if (!b) return null;
		const sum = fmtEuro(Math.abs(b.diff));
		return { on: b.on, text: b.on ? '✓ BIO' : `BIO ${b.diff > 0 ? '+' : '−'}${sum.replace(/\s/g, '')}`, label: b.on ? 'Nu biologisch. Tik voor zonder biologisch' : `Biologisch kopen, ${b.diff > 0 ? 'kost' : 'scheelt'} ${sum}${b.diff > 0 ? ' meer' : ''}` };
	};
	const toggleBio = (p: MealPlan, on: boolean) => act(`b-${p.date}`, () => kitchen.savePlan({ ...p, bio: !on, choices: kitchen.withBio(p.recipe_id!, p.choices, !on) }), on ? 'Zonder biologisch' : 'Biologisch voor dit gerecht');
	const soonDay = (d: string) => d >= todayISO() && d <= addDaysISO(todayISO(), 1);
	/** Wat er voor deze dag nog gehaald moet worden; alleen vandaag en morgen, en zolang er nog iets te koken is. */
	const missingOf = ({ d, p, c }: Row) => (soonDay(d) && !planRecipe && c?.missing.length && ((p?.kind === 'recept' && !p.cooked_at && !p.skipped) || kitchen.extras(d).length || kitchen.courses(d).length) ? c.missing.map((m) => productText(m.product_id)).filter(Boolean) : []);
	/** Zoveel moet er voor dit gerecht nog komen. Vandaag en morgen staat dat al in de regel eronder, met de producten erbij. */
	const toGet = (p: MealPlan): number => (!kitchen.stockOn ? (!planRecipe && shopping.loaded ? (shopping.openPerPlan.get(p.id) ?? 0) : 0) : soonDay(p.date) && !planRecipe ? 0 : (checks.get(p.date)?.per[p.id] ?? []).filter((id: string) => !onTheWay(id, p.date)).length);
	/** Besteld en op tijd bezorgd: dat hoef je niet meer te halen. */
	const onTheWay = (id: string, date: string) => {
		const p = pantry.product(id);
		const same = p ? [...pantry.setOf(p).map((x) => x.id), pantry.buyChoice(p).id] : [id];
		return shopping.loaded && shopping.orders.some((o) => o.date <= date && o.items.some((i) => !!i.product_id && same.includes(i.product_id)));
	};
	const planName = (p: MealPlan, r: Recipe | undefined) => (p.kind === 'recept' ? (r?.name ?? 'Gerecht verwijderd') : p.kind === 'restjes' ? `Restjes${p.note ? `: ${p.note}` : ''}` : p.kind === 'uit' ? awayName(p) : 'Geen avondeten thuis');
	const away = $derived(plansInView.filter((p) => p.kind === 'uit' || p.kind === 'geen').length);

	// ---------- nog niet duidelijk of het gekookt is ----------
	const ask = $derived(ready && offset === 0 ? kitchen.toConfirm[0] : undefined);
	const askName = $derived(ask ? (ask.kind === 'restjes' ? `Restjes${ask.note ? `: ${ask.note}` : ''}` : (kitchen.recipe(ask.recipe_id)?.name ?? 'Gerecht')) : '');
	/** Een lege dag waarop een van de voorstellen dit product opmaakt. */
	const dayFor = (pid: string, until: string): string => {
		const p = pantry.product(pid);
		const same = p ? pantry.setOf(p).map((x) => x.id) : [pid];
		return dates.find((d) => d >= todayISO() && d <= until && !kitchen.plan(d) && kitchen.suggestions(d).some(({ r, choices }) => kitchen.needs(r.id, r.servings, choices).needs.some((n) => same.includes(n.product_id)))) ?? '';
	};
	const list = (names: string[]) => (names.length > 2 ? `${names.slice(0, 2).join(', ')} en nog ${names.length - 2}` : names.join(' en '));
	type Todo = { id: string; text: string; sub?: string; tone?: 'exp' | 'soon'; label: string; run: () => void; no?: () => void };
	/** Wat nu aandacht vraagt, belangrijkste eerst: elk met één knop. */
	const todos = $derived.by<Todo[]>(() => {
		if (offset !== 0 || !ready || planRecipe) return [];
		const out: Todo[] = [];
		if (expired.length) out.push({ id: 'over', text: list(expired.map((p) => p.name)), sub: 'over datum', tone: 'exp', label: 'Nakijken', run: () => goto(resolve('/voorraad')) });
		for (const u of soon.slice(0, 2)) {
			const left = daysUntil(u.expires);
			const d = dayFor(u.product_id, u.expires);
			out.push({ id: `op-${u.product_id}`, text: pantry.product(u.product_id)?.name ?? '', sub: left <= 0 ? 'moet vandaag op' : left === 1 ? 'moet uiterlijk morgen op' : `moet op voor ${fmtDate(addDaysISO(u.expires, 1))}`, tone: 'soon', label: d ? 'Kies gerecht' : 'Bekijk', run: () => (d ? showDay(d) : goto(resolve('/voorraad'))) });
		}
		const row = rows.find((x) => x.d === addDaysISO(todayISO(), 1));
		const get = row ? missingOf(row) : [];
		if (row && get.length) out.push({ id: 'halen', text: `Nog ${row.c!.missing.length} halen voor morgen`, sub: list(get), label: 'Bekijk', run: () => { shopDate = row.d; shopOpen = true; } });
		const doubts = pantry.doubts.filter((x) => !expired.includes(x.p)).length;
		if (doubts) out.push({ id: 'check', text: 'Klopt de voorraad nog?', sub: `${doubts} ${doubts === 1 ? 'product' : 'producten'} om na te kijken`, label: 'Nakijken', run: () => (checkOpen = true) });
		// Alleen als er verder niet veel is, en na een ronde een week niet.
		if (auth.canEdit && kitchen.stockOn && shopping.loaded && out.length + (ask ? 1 : 0) < 3 && fillIn.products > 2 && !fillIn.hidden) out.push({ id: 'vul', text: 'Gegevens aanvullen', sub: `van ${fillIn.products} producten mist iets, zoals een ${kitchen.pricesOn ? 'prijs' : 'winkel'}`, label: 'Begin', run: () => (fillGaps = true), no: () => fillIn.hide() });
		return out;
	});
	/** Ingeklapt staat alleen het belangrijkste er, zodat de week zelf in beeld blijft. */
	const first = $derived(todos[0]?.sub && !todos[0].text.endsWith('?') ? `${todos[0].text}: ${todos[0].sub}` : (todos[0]?.text ?? ''));
	function showDay(d: string) {
		pickDay = d;
		tick().then(() => document.querySelector(`[data-day="${d}"]`)?.scrollIntoView({ block: 'center', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' }));
	}
	function confirmYes(p: MealPlan) {
		if (p.kind === 'restjes') return act('ask', () => kitchen.eatLeftover(p));
		return cookNow(p, 'ask');
	}

	// ---------- gekookt in één tik ----------
	/** Hoe de laatste keer weer terug kan, met de gangen en restjes die erbij hoorden. */
	let lastCook = $state.raw<{ id: string; undo: () => Promise<void> } | null>(null);
	/** Teruggezet om aan te passen. Sluit je het venster zonder iets te doen, dan boeken we het weer af zoals gepland. */
	let adjusting: MealPlan | null = null;
	function cookNow(p: MealPlan, key: string, again = false) {
		// Van een taart of brood blijft bijna altijd over: dan eerst vragen hoeveel.
		if (p.meal === 'bakken') return openDay(p.date, p.meal, true, p.id);
		return act(key, async () => {
			const { count, short, rest, undo } = await kitchen.cookAsPlanned(p);
			if (p.recipe_id) timers.clear(p.recipe_id);
			// Of er echt iets over is, weet je pas na het eten: de vraag blijft staan tot je hem beantwoordt.
			if (kitchen.leftUntil(p) >= todayISO()) leftAsks.put({ id: p.id, date: p.date, left: rest?.id ?? null, done: false });
			lastCook = { id: p.id, undo };
			const word = p.meal === 'diner' || isCourse(p.meal) ? 'Gekookt' : 'Gemaakt';
			// Zonder voorraad valt er niets af te boeken of aan te passen.
			if (!kitchen.stockOn) return toast.show(word, 'ok', 7000, { label: 'Ongedaan', run: () => uncook(p.id) });
			const said = `${again ? 'Weer afgeboekt zoals gepland' : `${word}, ${count} ${count === 1 ? 'product' : 'producten'} afgeboekt`}${short ? `. Van ${short} was er te weinig in je voorraad` : ''}`;
			toast.show(said, 'ok', 9000, { label: 'Aanpassen', run: () => adjust(p.id) }, { label: 'Ongedaan', run: () => uncook(p.id) });
		});
	}
	const putBack = async (id: string) => {
		const p = kitchen.plans.find((x) => x.id === id);
		const a = leftAsks.get(id);
		if (a?.left && kitchen.leftovers.some((l) => l.id === a.left)) await kitchen.removeLeftover(a.left);
		leftAsks.drop(id);
		if (lastCook?.id === id) await lastCook.undo();
		else if (p?.cooked_at) await kitchen.undoCooked(p);
		lastCook = null;
	};
	// ---------- restjes over? ----------
	/** Openstaande vragen: vandaag op de kaart zelf, eerdere dagen bij Nu te doen. */
	const asked = $derived(leftAsks.list.flatMap((a) => { const p = a.done ? undefined : kitchen.plans.find((x) => x.id === a.id); return p?.cooked_at && kitchen.leftUntil(p) >= todayISO() ? [{ a, p, now: kitchen.leftovers.find((l) => l.id === a.left)?.portions ?? 0 }] : []; }));
	const askedOld = $derived(offset === 0 && !planRecipe ? asked.filter((x) => x.p.date < todayISO()) : []);
	const keepRest = ({ a, p }: (typeof asked)[number], n: number) =>
		act(`r-${a.id}`, async () => {
			const old = kitchen.leftovers.find((l) => l.id === a.left);
			let l: Leftover | null = null;
			if (n && old) l = await kitchen.updateLeftover(old.id, { ...old, portions: n });
			else if (n) l = await kitchen.keepLeftover(p, n);
			else if (old) await kitchen.removeLeftover(old.id);
			leftAsks.put({ ...a, left: l?.id ?? null, done: true });
			if (!l) return;
			const rest = l;
			toast.show(`${n} ${n === 1 ? 'portie' : 'porties'} in de koelkast, goed t/m ${fmtDate(rest.until)}`, 'ok', 7000, { label: 'Naar vriezer', run: () => act(`r-${a.id}`, () => kitchen.moveLeftover(rest, 'vriezer'), 'Restjes staan in de vriezer') });
		});
	const uncook = (id: string) => act(`k-${id}`, () => putBack(id), kitchen.stockOn ? 'Teruggezet; je voorraad klopt weer' : 'Teruggezet');
	const adjust = (id: string) =>
		act(`k-${id}`, async () => {
			await putBack(id);
			const p = kitchen.plans.find((x) => x.id === id);
			if (!p) return;
			openDay(p.date, p.meal, true, p.id);
			adjusting = p;
		});
	$effect(() => {
		if (dayOpen || !adjusting) return;
		const was = adjusting;
		adjusting = null;
		const p = untrack(() => kitchen.plans.find((x) => x.id === was.id));
		if (p && !p.cooked_at && !p.skipped && p.date === was.date && p.recipe_id === was.recipe_id) untrack(() => cookNow(p, `k-${p.id}`, true));
	});

	// ---------- slepen ----------
	let drag = $state<{ from: string; name: string; x: number; y: number; over: string; gap: string } | null>(null);
	let scroller: ReturnType<typeof setInterval> | undefined;
	function dragStart(ev: PointerEvent, d: string, name: string) {
		ev.preventDefault();
		const el = ev.currentTarget as HTMLElement;
		el.setPointerCapture(ev.pointerId);
		const n = kitchen.openCourses(d).length;
		drag = { from: d, name: n ? `${name} + ${n} ${n === 1 ? 'gang' : 'gangen'}` : name, x: ev.clientX, y: ev.clientY, over: '', gap: '' };
	}
	function dragMove(ev: PointerEvent) {
		if (!drag) return;
		drag.x = ev.clientX;
		drag.y = ev.clientY;
		const el = document.elementFromPoint(ev.clientX, ev.clientY);
		drag.gap = el?.closest<HTMLElement>('[data-gap]')?.dataset.gap ?? '';
		const over = drag.gap ? '' : (el?.closest<HTMLElement>('[data-day]')?.dataset.day ?? '');
		drag.over = over && over !== drag.from && kitchen.movable(over) ? over : '';
		clearInterval(scroller);
		const step = ev.clientY < 90 ? -9 : ev.clientY > innerHeight - 150 ? 9 : 0;
		if (step) scroller = setInterval(() => window.scrollBy(0, step), 16);
	}
	function dragEnd(cancel = false) {
		clearInterval(scroller);
		const t = drag;
		drag = null;
		if (!t || cancel) return;
		const moves = t.over ? kitchen.swapMoves(t.from, t.over) : t.gap ? kitchen.insertMoves(t.from, t.gap === 'eind' ? null : t.gap, dates) : {};
		if (Object.keys(moves).length) move(moves, t.over ? `Gewisseld: ${weekday(t.from)} en ${weekday(t.over)}` : 'Verplaatst; de dagen ertussen schuiven mee');
	}
	const move = (moves: Record<string, string>, msg: string) =>
		act('move', async () => {
			const back = await kitchen.move(moves);
			const late = kitchen.lateLeftover(Object.values(moves));
			toast.show(late ? `Let op: de restjes op ${weekday(late.date)} zijn dan over datum` : msg, late ? 'warn' : 'ok', 7000, { label: 'Ongedaan', run: () => act('move', () => kitchen.move(back)) });
		});

	function tapDay({ d, p }: Row) {
		if (p || planRecipe || d < todayISO()) openDay(d);
		else pickDay = pickDay === d ? '' : d;
	}
	/** Zonder bereiding valt er niets te volgen in de kookstand; dan is Gekookt de knop, net als ruim na etenstijd. */
	const cookable = (p: MealPlan, r: Recipe) => !!p.cooking_at || !!r.steps?.trim();
	function openDay(d: string, m: Meal = 'diner', cook = false, id: string | null = null, start = false) {
		dayPlan = id;
		dayStart = start;
		// Een lunch of taart uit Gerechten komt bij de lunch of het bakken van die dag.
		dayMeal = planRecipe ? (kitchen.recipe(planRecipe)?.meal_type ?? 'diner') : m;
		dayCook = cook;
		dayDate = d;
		preset = planRecipe;
		dayOpen = true;
	}
	function done() {
		dayOpen = false;
		if (planRecipe) goto(resolve('/week'), { replaceState: true });
	}

	async function act(key: string, fn: () => Promise<unknown>, msg?: string) {
		busy = key;
		try {
			await fn();
			if (msg) toast.show(msg);
		} catch (e) {
			toast.show(friendlyError(e), 'warn');
		} finally {
			busy = '';
		}
	}
	const planLeftover = (d: string, l: { id: string; name: string; portions: number }) =>
		act(`s-${d}`, () => kitchen.savePlan({ date: d, kind: 'restjes', recipe_id: null, leftover_id: l.id, note: l.name, cooks: [], eaters: null, guests: 0 }), `Restjes gepland op ${weekday(d)} ${dayNum(d)}`);
	const planSuggestion = (d: string, { r, choices, variant }: Sugg) =>
		act(`s-${d}`, () => kitchen.savePlan({ date: d, kind: 'recept', recipe_id: r.id, choices: variant ? choices : null, cooks: [], eaters: null, guests: 0 }), `${r.name}${variant ? ` (${variant})` : ''} gepland op ${weekday(d)} ${dayNum(d)}`);

	const title = $derived(calendar ? (offset === 0 ? 'Deze week' : offset === 1 ? 'Volgende week' : offset === -1 ? 'Vorige week' : `Week ${weekNo(dates[0])}`) : offset === 0 ? 'Komende 7 dagen' : offset > 0 ? `Over ${offset * 7} dagen` : `${-offset * 7} dagen terug`);
	const range = $derived(`${weekday(dates[0])} ${dayNum(dates[0])} ${new Date(dates[0] + 'T12:00:00').toLocaleDateString('nl-NL', { month: 'short' })} – ${weekday(dates[6])} ${dayNum(dates[6])} ${new Date(dates[6] + 'T12:00:00').toLocaleDateString('nl-NL', { month: 'short' })}`);
</script>

<svelte:head><title>Week · Pansist</title></svelte:head>

<main class="page stack">
	<div class="head">
		<div>
			<h1>{title}</h1>
			<div class="sub">{range}{auth.households.length > 1 ? ` · ${auth.household?.name}` : ''}</div>
		</div>
		{#if !controls.low}<div class="nav">
			<button onclick={() => offset--} aria-label="Vorige week">‹</button>
			<button onclick={() => offset++} aria-label="Volgende week">›</button>
		</div>{/if}
	</div>
	{#if controls.low && ready}
		<Dock label="Knoppen van dit scherm" away={!!drag}>
			<!-- Vorige staat altijd links van volgende, ook als de rest van de balk omgekeerd is. -->
			<div class="weeks">
				<button class="dk" onclick={() => offset--} aria-label="Vorige week"><svg aria-hidden="true" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M15 5l-7 7 7 7" /></svg></button>
				<button class="dk grow" onclick={() => (offset = 0)} disabled={offset === 0}>{offset === 0 ? title : 'Naar vandaag'}</button>
				<button class="dk" onclick={() => offset++} aria-label="Volgende week"><svg aria-hidden="true" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 5l7 7-7 7" /></svg></button>
			</div>
			{#if ai.button && !planRecipe}<AddButton icon="ai" label="Vraag je AI" onclick={() => (aiOpen = true)} />{/if}
		</Dock>
	{/if}

	{#if planRecipe && kitchen.recipe(planRecipe)}
		<div class="note banner">
			<span>Kies een dag voor <strong>{kitchen.recipe(planRecipe)?.name}</strong></span>
			<button class="btn link" onclick={() => goto(resolve('/week'), { replaceState: true })}>Stop</button>
		</div>
	{/if}

	{#if !isConfigured || !auth.member}
		<Empty title="Nog niets gepland" text="Log in om je week te plannen." />
	{:else if !ready}
		<Loading />
	{:else}
		<div class="sumrow">
		<button class="sum" onclick={() => (sumOpen = !sumOpen)} aria-expanded={sumOpen}>
			<span>{plansInView.length >= 7 ? 'Alles gepland' : `${plansInView.length} van 7 gepland`} · <span class={veg >= kitchen.prefs.veg_target ? 'good' : 'amber'}>{veg >= kitchen.prefs.veg_target ? `${veg}× vega` : `${veg}/${kitchen.prefs.veg_target} vega`}</span></span>
			<span class="tot">{#if weekCost > 0}Totaal <b>± {fmtEuro(weekCost)}</b>{:else}Overzicht{/if}{@render arrow(sumOpen)}</span>
		</button>
		{#if auth.canEdit}<GearButton label="Instellingen voor de week" onclick={() => (gearOpen = true)} />{/if}
		</div>
		{#if sumOpen}
			<div class="card box">
				{#if weekCost - extraCost > 0.005}<div class="line"><span>Avondeten</span><b>± {fmtEuro(weekCost - extraCost)}</b></div>{/if}
				{#if extraCost > 0.005}<div class="line"><span>Lunch, ontbijt en bakken</span><b>± {fmtEuro(extraCost)}</b></div>{/if}
				{#if weekBio >= 0.05}<div class="line"><span>Waarvan extra voor biologisch</span><b class="good">{fmtEuro(weekBio)}</b></div>{/if}
				{#if weekSave >= 0.1}<div class="line"><span>Bespaard met aanbiedingen</span><b class="amber">{fmtEuro(weekSave)}</b></div>{/if}
				<div class="line"><span>Vegetarische dagen, doel {kitchen.prefs.veg_target}</span><b class={veg >= kitchen.prefs.veg_target ? 'good' : 'amber'}>{veg}</b></div>
				{#if weekNs}<div class="line"><span>Gemiddelde Nutri-Score{weekNs.rated < weekNs.planned ? ` (${weekNs.rated} van ${weekNs.planned} gerechten)` : ''}</span><Nutri grade={weekNs.grade} approx={weekNs.rated < weekNs.planned} /></div>{/if}
				{#if away}<div class="line"><span>Niet koken</span><b>{away}×</b></div>{/if}
				<button class="line" onclick={() => (cooksOpen = true)}><span>Wie kookt wanneer?</span><span><b>{cooksDone} van {cooksAll} gekozen</b> <span class="muted" aria-hidden="true">›</span></span></button>
			</div>
		{/if}

		{#if offset === 0 && shopping.loaded && kitchen.listOn}<DeliveryAlerts />{/if}
		{#if (ask || todos.length || askedOld.length) && !planRecipe}
			<section class="card box todo" aria-label="Nu te doen">
				{#each askedOld as x (x.a.id)}{@render rests(x)}{/each}
				{#if ask}
				<div class="ask" role="group" aria-label="Gekookt?">
					<div><strong>{askName}</strong>, {weekday(ask.date)} {dayNum(ask.date)}{ask.meal !== 'diner' ? ` (${MEAL_NAMES[ask.meal].toLowerCase()})` : ''}. {ask.kind === 'restjes' ? 'Zijn deze restjes opgegeten?' : ask.meal === 'diner' ? 'Is dit gekookt?' : 'Is dit gemaakt?'}</div>
					<div class="two">
						<button class="btn small primary" onclick={() => confirmYes(ask)} disabled={busy === 'ask'}>{ask.kind === 'restjes' ? 'Ja, op' : ask.meal === 'diner' ? 'Gekookt' : 'Gemaakt'}</button>
						<button class="btn small" onclick={() => act('ask', () => kitchen.skip(ask), ask.kind === 'restjes' ? 'De restjes blijven bewaard' : kitchen.stockOn ? 'Niet gekookt; je voorraad blijft zoals hij is' : 'Niet gekookt')} disabled={busy === 'ask'}>{ask.kind === 'restjes' ? 'Nee' : ask.meal === 'diner' ? 'Niet gekookt' : 'Niet gemaakt'}</button>
					</div>
				</div>
				{/if}
				{#if todos.length > 1}
					<button class="do more" onclick={() => (notesOpen = !notesOpen)} aria-expanded={notesOpen}>
						<span class="tx"><strong>{ask || askedOld.length ? 'Nog ' : ''}{todos.length} dingen te doen</strong>{#if !notesOpen}<span class={['s', 'one', todos[0].tone]}>{first}</span>{/if}</span>
						{@render arrow(notesOpen)}
					</button>
				{/if}
				{#each todos.length === 1 || notesOpen ? todos : [] as t (t.id)}
					<div class="do">
						<span class="tx"><strong>{t.text}</strong>{#if t.sub}<span class={['s', t.tone]}>{t.sub}</span>{/if}</span>
						{#if t.no}<button class="no" onclick={t.no}>Later</button>{/if}
						<button class="btn small" onclick={t.run} aria-label={`${t.label}: ${t.text}`}>{t.label}</button>
					</div>
				{/each}
			</section>
		{/if}

		{#if offset !== 0}<button class="btn link" onclick={() => (offset = 0)}>Terug naar vandaag</button>{/if}

		{#if earlier.length}
			<div class="openbar"><button class="earlier" onclick={() => (earlierOpen = !earlierOpen)} aria-expanded={earlierOpen}>Eerder deze week {@render arrow(earlierOpen)}</button></div>
			{#if earlierOpen}<div class="list">{#each earlier as row (row.d)}{@render day(row)}{/each}</div>{/if}
		{/if}
		{#if today}
			{@render gap(today.d)}
			{@render todayCard(today)}
		{/if}
		{#if later.some((x) => !x.p && x.d >= todayISO())}
			<div class="openbar"><span>Nog {emptyDays} {emptyDays === 1 ? 'dag' : 'dagen'} open</span>{#if kitchen.recipes.length > 1 && !planRecipe}<button onclick={() => (fillOpen = true)} aria-label="Vul de open dagen in met voorstellen">Vul in</button>{/if}</div>
		{/if}
		{#if later.length}
			<div class="list">
				{#each later as row (row.d)}
					{#if row.d >= todayISO()}{@render gap(row.d)}{/if}
					{@render day(row)}
				{/each}
				{@render gap('eind')}
			</div>
		{/if}
		{#if kitchen.recipes.length === 0}
			<div class="card stack">
				<p style="margin: 0">Je hebt nog geen gerechten. Voeg er een paar toe, dan kun je ze hier inplannen.</p>
				<a class="btn primary" href={resolve('/gerechten')}>Naar Gerechten</a>
			</div>
		{/if}
		{#if !controls.low && ai.button && !planRecipe}<AddButton icon="ai" label="Vraag je AI" away={!!drag} onclick={() => (aiOpen = true)} />{/if}
	{/if}
</main>

<Sheet bind:open={cooksOpen} title="Wie kookt wanneer?">
	<CooksWeek {dates} onClose={() => (cooksOpen = false)} />
</Sheet>

<Sheet bind:open={shopOpen} title="Snel even halen">
	{#key shopDate}<QuickShop date={shopDate} onDone={(msg) => { shopOpen = false; if (msg) toast.show(msg); }} />{/key}
</Sheet>

<Sheet bind:open={checkOpen} title="Voorraad nalopen">
	<StockCheck onClose={() => (checkOpen = false)} />
</Sheet>

<Sheet bind:open={gearOpen} title="Instellingen voor de week">{#if gearOpen}<QuickSettings kind="week" />{/if}</Sheet>

<Sheet bind:open={fillGaps} title="Gegevens aanvullen">
	{#if fillGaps}<FillIn onClose={() => (fillGaps = false)} />{/if}
</Sheet>

<Sheet bind:open={aiOpen} title="Vraag je AI">
	<AiAsk prompts={aiPrompts} placeholder="Of stel zelf een vraag…" onAsked={() => (aiOpen = false)} />
</Sheet>

<Sheet bind:open={recipeOpen} title={kitchen.recipe(recipeId)?.name ?? 'Recept'}>
	{#key recipeId}<RecipeDetail {recipeId} onClose={() => (recipeOpen = false)} />{/key}
</Sheet>

{#snippet arrow(open: boolean)}
	<svg class={['arrow', open && 'up']} aria-hidden="true" width="14" height="14" viewBox="0 0 14 14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 5l4 4 4-4" /></svg>
{/snippet}

{#snippet date(d: string)}<span class="date"><span class="wd">{weekday(d)}</span><span class="dn">{dayNum(d)}</span></span>{/snippet}

{#snippet plus()}<svg class="plus" aria-hidden="true" width="20" height="20" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M10 4v12M4 10h12" /></svg>{/snippet}

{#snippet gap(d: string)}<div class={['gap', !!drag && 'on', drag?.gap === d && 'hot']} data-gap={d}></div>{/snippet}

{#snippet grip(d: string, name: string)}
	<button class="grip" tabindex="-1" aria-hidden="true" onpointerdown={(e) => dragStart(e, d, name)} onpointermove={dragMove} onpointerup={() => dragEnd()} onpointercancel={() => dragEnd(true)}>
		<svg aria-hidden="true" width="14" height="20" viewBox="0 0 14 20" fill="currentColor"><circle cx="4" cy="4" r="1.7" /><circle cx="10" cy="4" r="1.7" /><circle cx="4" cy="10" r="1.7" /><circle cx="10" cy="10" r="1.7" /><circle cx="4" cy="16" r="1.7" /><circle cx="10" cy="16" r="1.7" /></svg>
	</button>
{/snippet}

{#snippet dish(p: MealPlan, r: Recipe | undefined)}{planName(p, r)}{#if r && kitchen.variantOf(r.id, p.choices)}<span class="variant">{' · '}{kitchen.variantOf(r.id, p.choices)}</span>{/if}{#if r?.favorite}<span class="fav">{' '}<Heart on size={15} /><span class="sr-only">favoriet</span></span>{/if}{/snippet}

{#snippet facts(p: MealPlan, r: Recipe | undefined)}
	{const diet = $derived(r ? kitchen.dietOf(r, p.choices) : null)}
	{const more = $derived([company(p), p.extra_portions ? `${p.extra_portions} extra ${p.extra_portions === 1 ? 'portie' : 'porties'}` : '', p.kind === 'restjes' || (p.kind === 'uit' && (p.note === 'Uit eten' || p.note === awayName(p))) ? '' : p.note].filter(Boolean).join(' · '))}
	<DishFacts minutes={r?.prep_minutes} diets={diet ? [diet] : []} />{more ? `${r?.prep_minutes || diet ? ' · ' : ''}${more}` : ''}{#if toGet(p)}{r?.prep_minutes || diet || more ? ' · ' : ''}<CartMark n={toGet(p)} />{/if}
{/snippet}

{#snippet price(p: MealPlan)}
	{const cost = $derived(priceOf(p))}
	{const bio = $derived(planRecipe ? null : bioOf(p))}
	{#if cost || bio}
		<div class="price">
			{#if cost}<span>{fmtEuro(cost.now)}</span>{/if}
			{#if bio}<button class={['bioc', bio.on && 'on']} onclick={() => toggleBio(p, bio.on)} disabled={busy === `b-${p.date}`} aria-pressed={bio.on} aria-label={bio.label}><span>{bio.text}</span></button>{/if}
		</div>
	{/if}
{/snippet}

{#snippet extras(row: Row)}
	{const d = $derived(row.d)}
	{#each [...kitchen.courses(d), ...kitchen.extras(d)] as x (x.id)}
		{const cost = $derived(priceOf(x))}
		{const course = $derived(isCourse(x.meal))}
		<div class={['xrow', course && drag?.from === d && !x.cooked_at && !x.skipped && 'src']}>
			<button class="x" onclick={() => openDay(d, x.meal, false, x.id)}>
				<span class="good">{MEAL_NAMES[x.meal]}</span>
				<span class="grow">{kitchen.recipe(x.recipe_id)?.name ?? 'Gerecht verwijderd'}<span class="muted">{[x.meal === 'bakken' || (course && row.p) ? '' : kitchen.amountOf(x), x.cooked_at ? '✓ gemaakt' : x.skipped ? 'niet gemaakt' : ''].filter(Boolean).map((t) => ` · ${t}`).join('')}{#if toGet(x)}{' · '}<CartMark n={toGet(x)} />{/if}</span></span>
				{#if cost}<b>{fmtEuro(cost.now)}</b>{/if}
			</button>
			{#if d <= todayISO() && !x.cooked_at && !x.skipped && x.recipe_id && !planRecipe && !(course && row.p?.kind === 'recept' && !row.p.cooked_at && !row.p.skipped)}<button class="btn small" onclick={() => cookNow(x, `k-${x.id}`)} disabled={busy === `k-${x.id}`}>Gemaakt</button>{/if}
		</div>
	{/each}
	{#if missingOf(row).length}
		<button class="get" onclick={() => { shopDate = d; shopOpen = true; }}><span><CartMark /> <b class="amber">Nog {row.c!.missing.length} halen</b> · {missingOf(row).join(', ')}</span><span class="muted" aria-hidden="true">›</span></button>
	{/if}
{/snippet}

{#snippet picks(d: string)}
	<div class="picks">
		{#each kitchen.freeLeftovers(d).slice(0, 1) as l (l.id)}
			<button class="sugg" onclick={() => planLeftover(d, l)} disabled={busy === `s-${d}`}>
				<span class="sname"><span>Restjes: {l.name}</span></span>
				<span class="smeta">{l.portions} {l.portions === 1 ? 'portie' : 'porties'} · <span class="amber">{l.location === 'vriezer' ? 'in de vriezer' : `moet op t/m ${fmtDate(l.until)}`}</span></span>
			</button>
		{/each}
		{#each suggest(d) as x (x.r.id)}
			<button class="sugg" onclick={() => planSuggestion(d, x)} disabled={busy === `s-${d}`}>
				<span class="sname"><span>{x.r.name}{x.variant ? ` · ${x.variant}` : ''}</span>{#if x.cost}<span class="sprice">{x.cost.complete ? '' : '± '}{fmtEuro(x.cost.cost * kitchen.portions({ eaters: null, guests: 0 }))}</span>{/if}</span>
				<span class="smeta"><DishFacts minutes={x.r.prep_minutes} diets={x.diet ? [x.diet] : []} />{#if x.gap.ago !== null}{x.r.prep_minutes || x.diet ? ' · ' : ''}<Ago days={x.gap.ago} soon={x.gap.ago < kitchen.prefs.no_repeat_days} />{/if}{also(x.gap)}{why(x) ? `${x.r.prep_minutes || x.diet || x.gap.ago !== null ? ' · ' : ''}${why(x)}` : ''}</span>
			</button>
		{/each}
		<button class="other" onclick={() => openDay(d)}>Iets anders, restjes of uit eten</button>
		<button class="other" onclick={() => openDay(d, 'lunch')}>Lunch, ontbijt of bakken</button>
	</div>
{/snippet}

{#snippet rests(x: (typeof asked)[number])}
	<div class="rests" role="group" aria-label={`Restjes over van ${kitchen.recipe(x.p.recipe_id)?.name ?? 'dit gerecht'}?`}>
		<span>Restjes over{x.p.date < todayISO() || x.p.meal !== 'diner' ? ` van ${kitchen.recipe(x.p.recipe_id)?.name ?? 'dit gerecht'}` : ''}? <span class="muted">In porties</span></span>
		<div class="nums">{#each leftChoices(x.now) as n (n)}<button class={{ on: n > 0 && n === x.now }} aria-pressed={n > 0 && n === x.now} onclick={() => keepRest(x, n)} disabled={busy === `r-${x.a.id}`} aria-label={n ? `${n} ${n === 1 ? 'portie' : 'porties'} over` : 'Niets over'}>{n || 'Nee'}</button>{/each}</div>
	</div>
{/snippet}

{#snippet todayCard(row: Row)}
	{const { d, p, r } = $derived(row)}
	{const done = $derived(!!p && (!!p.cooked_at || !!p.skipped))}
	{const late = $derived(clock.tick >= 0 && likelyCooked(kitchen.prefs.dinner_time, new Date(), p?.cooking_at))}
	<section class={['card', 'today', weekend(d) && 'wknd', p?.cooked_at && 'cooked', drag?.over === d && 'hot']} data-day={d} aria-label="Vandaag">
		{#if p && !planRecipe && kitchen.movable(d)}{@render grip(d, planName(p, r))}{/if}
		<div class="when">Vandaag <span class="muted">{weekday(d)} {dayNum(d)}</span></div>
		{#if p}
			<div class={['head2', drag?.from === d && 'src']}>
				<div class="grow">
					<button class="top big" onclick={() => openDay(d)}>{@render dish(p, r)}</button>
				</div>
				{@render price(p)}
			</div>
			<div class="meta row">
				<span>{@render facts(p, r)}</span>
				{#if !done && (p.kind === 'recept' || p.kind === 'restjes')}<button class="who" onclick={() => (cooksOpen = true)}>{#if p.cooks.length}<span class="avs" aria-hidden="true">{#each p.cooks as id (id)}<Avatar {id} size={20} />{/each}</span>{names(p.cooks)} {p.cooks.length > 1 ? 'koken' : 'kookt'}{:else}<Avatar size={20} /> Wie kookt?{/if}</button>{/if}
				{#if !done && !planRecipe && p.kind === 'recept' && r && cookable(p, r)}{#if late}<button class="link to" onclick={() => openDay(d, 'diner', false, null, true)} disabled={busy === `k-${p.id}`}>{p.cooking_at ? 'Verder koken' : 'Start koken'}</button>{:else}<button class="link to" onclick={() => cookNow(p, `k-${p.id}`)} disabled={busy === `k-${p.id}`}>Al gekookt?</button>{/if}{/if}
			</div>
			{#if p.kind === 'recept' && (priceOf(p)?.save ?? 0) >= 0.1}<div class="meta amber">Aanbieding −{fmtEuro(priceOf(p)!.save)}</div>{/if}
		{:else}
			<button class="top pickrow" onclick={() => tapDay(row)} aria-expanded={planRecipe ? undefined : pickDay === d}><span class="grow">Kies een gerecht</span>{@render plus()}</button>
			{#if pickDay === d && !planRecipe}{@render picks(d)}{/if}
		{/if}
		{@render extras(row)}
		{#if !planRecipe}{#each asked.filter((x) => x.p.date === d) as x (x.a.id)}{@render rests(x)}{/each}{/if}
		{#if p && !planRecipe}
			{#if p.cooked_at}
				<div class="doneline"><span class="good">✓ Gekookt</span><span class="links">{#if p.kind === 'recept' && r && kitchen.stockOn}<button class="link" onclick={() => adjust(p.id)} disabled={busy === `k-${p.id}`}>Aanpassen</button>{/if}<button class="link" onclick={() => uncook(p.id)} disabled={busy === `k-${p.id}`}>Ongedaan</button></span></div>
			{:else if p.skipped}
				<div class="doneline"><span class="muted">Niet gekookt</span></div>
			{:else if p.kind === 'recept' && r}
				<div class="two">
					{#if cookable(p, r) && !late}
						<button class="btn small primary hold" onclick={() => openDay(d, 'diner', false, null, true)} disabled={busy === `k-${p.id}`} {@attach hold(() => { doneAsk = p; doneOpen = true; })}>{p.cooking_at ? 'Verder koken' : 'Start koken'}</button>
					{:else}
						<button class="btn small primary" onclick={() => cookNow(p, `k-${p.id}`)} disabled={busy === `k-${p.id}`}>Gekookt</button>
					{/if}
					<button class="btn small" onclick={() => { recipeId = r.id; recipeOpen = true; }}>Recept</button>
				</div>
			{/if}
		{/if}
	</section>
{/snippet}

{#snippet day(row: Row)}
	{const { d, p, r } = $derived(row)}
	<div class={['day', weekend(d) && 'wknd', d < todayISO() && 'past', !p && 'empty', p?.cooked_at && 'cooked', drag?.over === d && 'hot']} data-day={d}>
		<div class={['main', drag?.from === d && 'src']}>
			<button class="top" onclick={() => tapDay(row)} aria-expanded={!p && !planRecipe && d >= todayISO() ? pickDay === d : undefined}>
				{@render date(d)}
				{#if p}
					<span class="what">
						<span class="name">{@render dish(p, r)}</span>
						<span class="meta row"><span>{@render facts(p, r)}</span>{#if (p.kind === 'recept' || p.kind === 'restjes') && !p.skipped}{#if p.cooks.length}<span class="avs" role="img" aria-label={`${names(p.cooks)} ${p.cooks.length > 1 ? 'koken' : 'kookt'}`}>{#each p.cooks as id (id)}<Avatar {id} size={20} />{/each}</span>{:else if d >= todayISO() && !p.cooked_at}<span class="avs" role="img" aria-label="nog geen kok"><Avatar size={20} /></span>{/if}{/if}</span>
						{#if p.cooked_at}<span class="meta good">✓ Gekookt</span>{:else if p.skipped}<span class="meta">Niet gekookt</span>{:else if p.kind === 'recept' && d >= todayISO() && (priceOf(p)?.save ?? 0) >= 0.1}<span class="meta amber">Aanbieding −{fmtEuro(priceOf(p)!.save)}</span>{/if}
					</span>
				{:else}
					<span class="what plan">{d < todayISO() ? 'Niets gepland' : 'Kies een gerecht'}</span>
					{#if d >= todayISO()}{@render plus()}{/if}
				{/if}
			</button>
			{#if p}{@render price(p)}{#if !planRecipe && kitchen.movable(d)}{@render grip(d, planName(p, r))}{:else}<span class="end"></span>{/if}{/if}
		</div>
		{@render extras(row)}
		{#if !p && pickDay === d && !planRecipe && d >= todayISO()}{@render picks(d)}{/if}
	</div>
{/snippet}

<Sheet bind:open={fillOpen} title="Week vullen">
	<FillWeek {dates} onDone={() => (fillOpen = false)} />
</Sheet>

<Confirm bind:open={doneOpen} title="Al gekookt?" text={`${doneAsk ? kitchen.recipe(doneAsk.recipe_id)?.name ?? 'Dit gerecht' : ''} is klaar.${kitchen.stockOn ? ' De ingrediënten gaan uit je voorraad.' : ''}`} confirmLabel="Gekookt" onConfirm={() => { if (doneAsk) cookNow(doneAsk, `k-${doneAsk.id}`); }} />

{#if drag}<div class="ghost" style={`left: ${drag.x}px; top: ${drag.y}px`}>{drag.name}</div>{/if}

<Sheet bind:open={dayOpen} title={dayDate ? dayMeal !== 'diner' ? `${MEAL_NAMES[dayMeal]} · ${new Date(dayDate + 'T12:00:00').toLocaleDateString('nl-NL', { weekday: 'short', day: 'numeric', month: 'short' })}` : cap(new Date(dayDate + 'T12:00:00').toLocaleDateString('nl-NL', { weekday: 'long', day: 'numeric', month: 'long' })) : ''}>
	{#key dayDate + dayMeal + (dayPlan ?? '') + (preset ?? '')}
		<DaySheet date={dayDate} meal={dayMeal} planId={dayPlan} start={dayStart} cook={dayCook} presetRecipe={preset && (kitchen.recipe(preset)?.meal_type ?? 'diner') === dayMeal ? preset : null} onDone={done} onMeal={(m, id) => { dayMeal = m; dayPlan = id ?? null; dayCook = false; dayStart = false; }} />
	{/key}
</Sheet>

<style>
	.good { color: var(--green-ink); font-weight: 600; }
	.amber { color: #8a5300; font-weight: 600; }
	@media (prefers-color-scheme: dark) { .amber { color: var(--yellow); } }
	.muted { color: var(--muted); }
	.grow { flex: 1; min-width: 0; }
	.head { display: flex; justify-content: space-between; align-items: flex-start; gap: 12px; }
	.nav { display: flex; gap: 8px; }
	:global(.left) .head { flex-direction: row-reverse; }
	:global(.left) .head > div:first-child { flex: 1; }
	.weeks { flex: 1; min-width: 0; display: flex; gap: 8px; }
	.nav button { width: 44px; height: 44px; border-radius: 50%; border: 1px solid var(--line); background: var(--card); color: var(--ink); font-size: 22px; cursor: pointer; }
	.banner { display: flex; justify-content: space-between; align-items: center; gap: 10px; }

	.sum { width: 100%; min-height: 44px; margin: -8px 0 -6px; padding: 0; display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; column-gap: 12px; border: none; background: none; color: var(--muted); font-size: 14px; text-align: left; cursor: pointer; }
	.tot { display: inline-flex; align-items: center; gap: 6px; color: var(--ink); }
	.tot b { font-size: 16px; }
	.arrow { flex-shrink: 0; color: var(--muted); }
	.arrow.up { transform: rotate(180deg); }
	.box { padding: 0 16px; }
	.line { width: 100%; min-height: 46px; padding: 6px 0; display: flex; align-items: center; justify-content: space-between; gap: 10px; border: none; background: none; color: var(--ink); font-size: 15px; line-height: 1.35; text-align: left; text-decoration: none; }
	button.line { cursor: pointer; }
	.box > * + * { border-top: 1px solid var(--line); }
	.bd { font-size: 12px; font-weight: 700; padding: 3px 8px; border-radius: 6px; flex-shrink: 0; }
	.bd.exp { background: var(--danger-soft); color: var(--danger); }
	.bd.soon { background: #fdf0d2; color: #8a5300; }
	@media (prefers-color-scheme: dark) { .bd.soon { background: #3d3214; color: var(--yellow); } }
	.do { min-height: 56px; padding: 8px 0; display: flex; align-items: center; gap: 10px; font-size: 15px; line-height: 1.35; }
	.do .tx { flex: 1; min-width: 0; overflow-wrap: anywhere; }
	.do strong { font-weight: 600; }
	.do .s { display: block; font-size: 14px; color: var(--muted); }
	.do .s.exp { color: var(--danger); }
	.do .s.soon { color: var(--amber); }
	.do .btn { flex-shrink: 0; }
	.more { width: 100%; border: 0 solid var(--line); background: none; color: var(--ink); text-align: left; cursor: pointer; }
	.ask + .more, .rests + .more { border-top-width: 1px; }
	.do .one { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
	.no { min-height: 44px; padding: 0 4px; border: none; background: none; font: inherit; font-size: 14px; color: var(--muted); cursor: pointer; }
	.ask { display: flex; flex-direction: column; gap: 10px; padding: 12px 0; font-size: 15px; line-height: 1.4; }
	.two { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; }
	.small { min-height: 44px; padding: 0 12px; font-size: 15px; }

	.today { position: relative; display: flex; flex-direction: column; gap: 2px; padding: 12px 16px 14px; }
	.today > .two { margin-top: 6px; }
	.hold { user-select: none; -webkit-user-select: none; -webkit-touch-callout: none; touch-action: manipulation; }
	.today .grip { position: absolute; top: 2px; right: 2px; width: 44px; height: 44px; }
	.today .plus { margin-right: -2px; }
	.when { font-size: 13px; font-weight: 600; color: var(--green); padding-right: 40px; }
	.when .muted { margin-left: 4px; font-weight: 400; }
	.head2 { margin-bottom: 2px; display: flex; gap: 10px; }
	.big { font-size: 20px; font-weight: 700; line-height: 1.25; }
	.top.big { padding: 2px 0 4px; }
	.today .price { padding: 8px 0 0; justify-content: flex-start; }
	.today .price > span { font-size: 17px; font-weight: 700; }
	.who { display: inline-flex; align-items: center; gap: 7px; min-height: 36px; padding: 0; border: none; background: none; color: var(--muted); font-size: 14px; cursor: pointer; }
	.doneline { min-height: 44px; margin: 6px 0 -8px; padding-top: 4px; display: flex; align-items: center; justify-content: space-between; gap: 12px; border-top: 1px solid var(--line); font-size: 15px; }
	.rests { padding: 10px 0; display: grid; gap: 8px; border-top: 1px solid var(--line); font-size: 15px; }
	.nums { display: grid; grid-auto-flow: column; grid-auto-columns: 1fr; gap: 6px; }
	.nums button { min-height: 44px; padding: 0; border: 1px solid var(--line); border-radius: 12px; background: var(--bg); color: var(--ink); font: inherit; font-weight: 600; cursor: pointer; }
	.nums button.on { background: var(--green); border-color: var(--green); color: #fff; }
	@media (prefers-color-scheme: dark) { .nums button.on { color: #0d1f16; } }
	.links { display: flex; gap: 14px; }
	.sumrow { display: flex; align-items: center; gap: 4px; margin: -8px 0 -6px; }
	.sumrow .sum { flex: 1; min-width: 0; margin: 0; }
	.link { min-height: 44px; padding: 0; border: none; background: none; color: var(--green); font-size: 14px; font-weight: 600; cursor: pointer; }
	.to { min-height: 36px; margin-left: auto; }

	.openbar { min-height: 44px; margin: -4px 0 -10px; padding: 0 2px; display: flex; align-items: center; justify-content: space-between; gap: 12px; font-size: 15px; font-weight: 600; }
	.openbar button { min-width: 64px; min-height: 44px; padding: 0; border: none; background: none; color: var(--green); font-weight: 600; text-align: right; cursor: pointer; }

	.openbar .earlier { display: inline-flex; align-items: center; gap: 6px; color: var(--muted); }

	.list :focus-visible { outline-offset: -3px; }
	.list { background: var(--card); border: 1px solid var(--line); border-radius: var(--radius); overflow: hidden; }
	.day { position: relative; }
	.day + .day, .day + .gap + .day { border-top: 1px solid var(--line); }
	/* Zaterdag en zondag krijgen een zachte tint, zodat je de week sneller leest. */
	.wknd { background: color-mix(in srgb, var(--yellow) 11%, var(--card)); }
	.wknd .wd, .wknd .when .muted { color: #7a5a12; font-weight: 600; }
	@media (prefers-color-scheme: dark) { .wknd { background: color-mix(in srgb, var(--yellow) 8%, var(--card)); } .wknd .wd, .wknd .when .muted { color: var(--yellow); } }
	.past .main { opacity: 0.72; }
	.main { display: flex; }
	.top { border: none; background: none; color: var(--ink); text-align: left; cursor: pointer; }
	.main .top { flex: 1; min-width: 0; min-height: 58px; padding: 8px 8px 8px 16px; display: flex; align-items: center; gap: 10px; }
	.date { width: 50px; flex-shrink: 0; font-size: 14px; }
	.wd { display: inline-block; width: 28px; color: var(--muted); }
	.dn { font-weight: 600; }
	.what { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 2px; }
	.plan { font-size: 15px; color: var(--muted); }
	.plus { flex-shrink: 0; margin-right: 6px; color: var(--green); }
	.name { font-size: 16px; font-weight: 600; line-height: 1.3; }
	/* Een lang woord krijgt een afbreekstreepje op een lettergreep; korte woorden blijven heel. */
	.name, .big { overflow-wrap: break-word; hyphens: auto; hyphenate-limit-chars: 14 5 5; }
	@media (max-width: 359px) { .main .top { padding-left: 12px; gap: 6px; } }
	.variant { font-weight: 500; color: var(--muted); }
	.fav { color: var(--green); }
	.avs { display: inline-flex; flex-shrink: 0; }
	.avs :global(.av + .av) { margin-left: -6px; }
	.meta { font-size: 13px; line-height: 1.4; }
	.row { display: flex; flex-wrap: wrap; align-items: center; column-gap: 8px; }
	.meta:not(.good, .amber) { color: var(--muted); }
	.today .meta { font-size: 14px; }
	.price { flex-shrink: 0; display: flex; flex-direction: column; align-items: flex-end; justify-content: center; padding: 8px 0; }
	.price > span { font-size: 15px; font-weight: 600; white-space: nowrap; }
	.bioc { min-height: 44px; margin: -5px 0 -9px; padding: 0; border: none; background: none; cursor: pointer; }
	.bioc span { display: inline-flex; align-items: center; height: 26px; padding: 0 8px; border: 1px solid var(--line); border-radius: 8px; background: var(--card); color: var(--ink); font-size: 12px; font-weight: 600; white-space: nowrap; }
	.bioc.on span { border-color: var(--green); background: var(--green-soft); color: var(--green-ink); }
	.end { width: 16px; flex-shrink: 0; }
	.grip { width: 40px; flex-shrink: 0; display: grid; place-items: center; padding: 0; border: none; background: none; color: var(--muted); cursor: grab; touch-action: none; }

	.xrow { display: flex; align-items: center; gap: 8px; }
	.x { flex: 1; min-width: 0; min-height: 44px; padding: 4px 0; display: flex; align-items: center; gap: 8px; border: none; background: none; color: var(--ink); font-size: 14px; text-align: left; cursor: pointer; }
	.get { width: 100%; min-height: 44px; padding: 4px 0; display: flex; align-items: center; justify-content: space-between; gap: 12px; border: none; background: none; color: var(--ink); font-size: 14px; line-height: 1.35; text-align: left; cursor: pointer; }
	.today .xrow, .today .get { border-top: 1px solid var(--line); }
	.today .xrow { margin-top: 6px; padding-top: 6px; }
	.day .xrow, .day .get { margin-top: -4px; padding: 0 16px 4px 76px; }
	.day .get { width: 100%; }

	/* De keuzes onder een open dag zijn losse knoppen over de volle breedte. */
	.picks { display: flex; flex-direction: column; gap: 8px; padding: 2px 16px 14px; }
	.today .picks { margin: 8px 0 -4px; padding: 0; }
	.picks > * { width: 100%; padding: 9px 12px; border: 1px solid var(--pick-line); border-radius: 12px; background: var(--pick); color: var(--ink); text-align: left; cursor: pointer; }
	.picks > *:active { background: var(--green-soft); border-color: var(--green); }
	.picks { --pick: var(--bg); --pick-line: color-mix(in srgb, var(--ink) 14%, transparent); }
	.wknd .picks { --pick: var(--card); }
	.sugg { min-height: 56px; display: flex; flex-direction: column; justify-content: center; gap: 1px; }
	.sname { width: 100%; display: flex; justify-content: space-between; gap: 12px; font-size: 15px; font-weight: 600; line-height: 1.35; }
	.sprice { white-space: nowrap; }
	.smeta { font-size: 13px; line-height: 1.4; color: var(--muted); }
	.picks .other { min-height: 44px; background: none; color: var(--green); font-size: 14px; font-weight: 600; }
	.pickrow { width: 100%; min-height: 44px; margin-bottom: -8px; padding: 0; display: flex; align-items: center; gap: 10px; color: var(--muted); font-size: 15px; }

	.src { opacity: 0.45; }
	.hot { box-shadow: inset 0 0 0 3px var(--green); }
	.gap { height: 0; position: relative; }
	.stack > .gap { margin-top: -12px; }
	.gap.on::before { content: ''; position: absolute; inset: -13px 0; z-index: 3; }
	.gap.hot::after { content: ''; position: absolute; left: 0; right: 0; top: -2px; height: 4px; background: var(--green); z-index: 2; }
	.list > .gap:first-child::after { top: 0; }
	.list > .gap:last-child::after { top: auto; bottom: 0; }
	.ghost { position: fixed; z-index: 50; pointer-events: none; transform: translate(-85%, -120%); max-width: 240px; background: var(--green); color: #fff; font-weight: 700; padding: 10px 14px; border-radius: 12px; box-shadow: 0 6px 20px rgb(0 0 0 / 0.3); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
	@media (prefers-color-scheme: dark) { .ghost { color: #0d1f16; } }
</style>
