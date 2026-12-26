<script lang="ts">
	import Nutri from '#lib/components/Nutri.svelte';
	import { page } from '$app/state';
	import { goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { auth, friendlyError } from '#lib/auth.svelte.js';
	import { pantry } from '#lib/pantry.svelte.js';
	import { kitchen, MEAL_NAMES } from '#lib/kitchen.svelte.js';
	import { shopping } from '#lib/shopping.svelte.js';
	import { isConfigured } from '#lib/supabase.js';
	import { addDaysISO, daysUntil, fmtDate, fmtEuro, todayISO } from '#lib/format.js';
	import { dietName, type Meal, type MealPlan, type Recipe, type Choices, type Diet } from '#lib/types.js';
	import { toast } from '#lib/toast.svelte.js';
	import Empty from '#lib/components/Empty.svelte';
	import Sheet from '#lib/components/Sheet.svelte';
	import DaySheet from '#lib/components/DaySheet.svelte';
	import AddButton from '#lib/components/AddButton.svelte';
	import AiAsk from '#lib/components/AiAsk.svelte';
	import { ai } from '#lib/ai.svelte.js';
	import CooksWeek from '#lib/components/CooksWeek.svelte';
	import DeliveryAlerts from '#lib/components/DeliveryAlerts.svelte';
	import FillWeek from '#lib/components/FillWeek.svelte';
	import Avatar from '#lib/components/Avatar.svelte';
	import QuickShop from '#lib/components/QuickShop.svelte';
	import StockCheck from '#lib/components/StockCheck.svelte';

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
	let dayPlan = $state<string | null>(null);
	let fillOpen = $state(false);
	let cooksOpen = $state(false);
	let aiOpen = $state(false);
	let checkOpen = $state(false);
	let shopDate = $state('');
	let shopOpen = $state(false);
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
		{ label: 'Vul mijn week', q: `Kijk naar ons huishouden, onze gerechten, de voorraad en wat er al gepland staat. Stel avondeten voor op de lege dagen van ${aiFrom} t/m ${dates[6] >= aiFrom ? dates[6] : addDaysISO(aiFrom, 6)}. Laat me eerst je voorstel zien en zet het pas in Pansist als ik akkoord ben.` },
		{ label: 'Wat kan ik koken met wat op moet?', q: 'Kijk in de voorraad wat het eerst over datum gaat en stel een paar gerechten voor waarmee we dat opmaken. Houd rekening met onze allergieën.' },
		{ label: 'Iets anders voor vandaag', q: 'Ik wil vanavond iets anders eten dan gepland. Stel drie gerechten voor die passen bij wat we in huis hebben, en vraag welke je op vandaag mag zetten.' }
	]);
	const ready = $derived(kitchen.loaded && pantry.loaded);
	const checks = $derived(ready ? kitchen.checkDays(dates) : new Map());
	const weekNs = $derived(ready ? kitchen.weekNutri(dates) : null);
	const plansInView = $derived(dates.map((d) => kitchen.plan(d)).filter((p): p is MealPlan => !!p && !p.skipped));
	const veg = $derived(plansInView.filter((p) => { const r = kitchen.recipe(p.recipe_id); return r && kitchen.isVeg(r, p.choices); }).length);
	// Ook ontbijt, lunch en bakken kosten geld.
	const weekCost = $derived(kitchen.live.filter((p) => dates.includes(p.date)).reduce((s, p) => { const c = p.recipe_id ? kitchen.costPerPortion(p.recipe_id, p.choices, p.bio) : null; return s + (c ? c.cost * kitchen.cookPortions(p) : 0); }, 0));
	const weekSave = $derived(kitchen.live.filter((p) => dates.includes(p.date) && p.recipe_id).reduce((s, p) => s + (kitchen.costPerPortion(p.recipe_id!, p.choices, p.bio)?.save ?? 0) * kitchen.cookPortions(p), 0));
	const emptyDays = $derived(dates.filter((d) => d >= todayISO() && !kitchen.plan(d)).length);
	const expired = $derived(ready ? pantry.products.filter((p) => { const e = pantry.nextExpiry(p.id); return e && daysUntil(e) < 0 && pantry.stockOf(p.id) > 0; }) : []);
	const soon = $derived(ready ? kitchen.useFirst().filter((u) => daysUntil(u.expires) >= 0) : []);
	const listCount = $derived(ready && shopping.loaded ? shopping.lines.filter((l) => !l.later).length : 0);

	// Weeknummer (ISO)
	const weekNo = (iso: string) => {
		const d = new Date(iso + 'T12:00:00');
		const t = new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()));
		const day = t.getUTCDay() || 7;
		t.setUTCDate(t.getUTCDate() + 4 - day);
		const y = new Date(Date.UTC(t.getUTCFullYear(), 0, 1));
		return Math.ceil(((t.getTime() - y.getTime()) / 86400000 + 1) / 7);
	};
	const thisWeek = weekNo(todayISO());

	type Sugg = ReturnType<typeof kitchen.suggestions>[number] & { stock: string[]; cost: { cost: number; complete: boolean } | null; variant: string; diet: Diet | null };
	type Row = { d: string; head: string | null; p: MealPlan | undefined; r: Recipe | undefined; sugg: Sugg[]; c: { missing: { product_id: string }[] } | undefined };
	/** Twee voorstellen per dag, liefst gerechten die nog niet bij een andere dag staan. */
	function fresh<T extends { r: { id: string } }>(list: T[], shown: Set<string>): T[] {
		const news = list.slice(0, 6).filter((x) => !shown.has(x.r.id));
		const pick = (news.length ? news : list).slice(0, 2);
		for (const x of pick) shown.add(x.r.id);
		return pick;
	}
	const rows = $derived.by<Row[]>(() => {
		const out: Row[] = [];
		const shown = new Set<string>();
		const used: { date: string; recipe_id: string; choices?: Choices | null }[] = [];
		let lastWeek = -1;
		for (const d of dates) {
			const w = weekNo(d);
			const head = w !== lastWeek ? (w === thisWeek ? `Week ${w}` : w === thisWeek + 1 || (thisWeek >= 52 && w === 1) ? `Volgende week · week ${w}` : `Week ${w}`) : null;
			lastWeek = w;
			const p = kitchen.plan(d);
			const sugg = !p && d >= todayISO() && ready ? fresh(kitchen.suggestions(d, used, 12).filter((x) => x.score > -10 && !used.some((u) => u.recipe_id === x.r.id)), shown).map((x) => ({ ...x, stock: fromStock(x.r, x.choices), cost: kitchen.costPerPortion(x.r.id, x.choices), variant: kitchen.variantOf(x.r.id, x.choices), diet: kitchen.dietOf(x.r, x.choices) })) : [];
			if (p?.recipe_id) used.push({ date: d, recipe_id: p.recipe_id, choices: p.choices });
			out.push({ d, head, p, r: p?.recipe_id ? kitchen.recipe(p.recipe_id) : undefined, sugg, c: checks.get(d) });
		}
		return out;
	});

	const weekday = (iso: string) => new Date(iso + 'T12:00:00').toLocaleDateString('nl-NL', { weekday: 'short' });
	const dayNum = (iso: string) => new Date(iso + 'T12:00:00').getDate();
	const names = (ids: string[]) => ids.map((id) => kitchen.member(id)?.name ?? '').filter(Boolean).join(', ');
	const fromStock = (r: Recipe, choices: Choices) => {
		const { needs } = kitchen.needs(r.id, r.servings, choices);
		return needs.filter((n) => pantry.covered(n.product_id, n.qty)).map((n) => pantry.product(n.product_id)?.name.toLowerCase()).filter(Boolean) as string[];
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
	const bioOf = (p: MealPlan) => {
		const x = p.recipe_id ? kitchen.bioExtra(p.recipe_id, p.choices) : null;
		if (x === null || p.cooked_at || p.skipped || p.date < todayISO()) return null;
		const diff = Math.abs(x) * kitchen.cookPortions(p);
		if (diff < 0.05) return null;
		const now = kitchen.costPerPortion(p.recipe_id!, p.choices, p.bio)?.cost ?? 0;
		const on = p.bio ?? Math.abs(now - (kitchen.costPerPortion(p.recipe_id!, p.choices, true)?.cost ?? 0)) < 0.005;
		return { on, label: `${(x > 0) !== on ? '+' : '−'}${fmtEuro(diff)}` };
	};
	const toggleBio = (p: MealPlan, on: boolean) => act(`b-${p.date}`, () => kitchen.savePlan({ ...p, bio: !on }), on ? 'Zonder biologisch' : 'Biologisch voor dit gerecht');
	const soonDay = (d: string) => d >= todayISO() && d <= addDaysISO(todayISO(), 1);
	const away = $derived(plansInView.filter((p) => p.kind === 'uit' || p.kind === 'geen').length);

	// ---------- nog niet duidelijk of het gekookt is ----------
	const ask = $derived(ready && offset === 0 ? kitchen.toConfirm[0] : undefined);
	const askName = $derived(ask ? (ask.kind === 'restjes' ? `Restjes${ask.note ? `: ${ask.note}` : ''}` : (kitchen.recipe(ask.recipe_id)?.name ?? 'Gerecht')) : '');
	function confirmYes(p: MealPlan) {
		if (p.kind === 'restjes') return act('ask', () => kitchen.eatLeftover(p));
		openDay(p.date, p.meal, true, p.id);
	}

	// ---------- slepen ----------
	let drag = $state<{ from: string; name: string; x: number; y: number; over: string; gap: string } | null>(null);
	let scroller: ReturnType<typeof setInterval> | undefined;
	function dragStart(ev: PointerEvent, d: string, name: string) {
		ev.preventDefault();
		const el = ev.currentTarget as HTMLElement;
		el.setPointerCapture(ev.pointerId);
		drag = { from: d, name, x: ev.clientX, y: ev.clientY, over: '', gap: '' };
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
	const iCook = (p: MealPlan) => auth.member && act(`c-${p.date}`, () => kitchen.savePlan({ ...p, cooks: p.cooks.includes(auth.member!.id) ? p.cooks.filter((c) => c !== auth.member!.id) : [...p.cooks, auth.member!.id] }));

	const title = $derived(calendar ? (offset === 0 ? 'Deze week' : offset === 1 ? 'Volgende week' : offset === -1 ? 'Vorige week' : `Week ${weekNo(dates[0])}`) : offset === 0 ? 'Komende 7 dagen' : offset > 0 ? `Over ${offset * 7} dagen` : `${-offset * 7} dagen terug`);
	const range = $derived(`${weekday(dates[0])} ${dayNum(dates[0])} ${new Date(dates[0] + 'T12:00:00').toLocaleDateString('nl-NL', { month: 'short' })} – ${weekday(dates[6])} ${dayNum(dates[6])} ${new Date(dates[6] + 'T12:00:00').toLocaleDateString('nl-NL', { month: 'short' })}`);
</script>

<svelte:head><title>Week · Pansist</title></svelte:head>

<main class="page stack">
	<div class="head">
		<div>
			<h1>{title}</h1>
			<div class="sub">{range} · {auth.household?.name ?? 'Jouw huishouden'}</div>
		</div>
		<div class="nav">
			<button onclick={() => offset--} aria-label="Vorige week">‹</button>
			<button onclick={() => offset++} aria-label="Volgende week">›</button>
		</div>
	</div>

	{#if planRecipe && kitchen.recipe(planRecipe)}
		<div class="note banner">
			<span>Kies een dag voor <strong>{kitchen.recipe(planRecipe)?.name}</strong></span>
			<button class="btn link" onclick={() => goto(resolve('/week'), { replaceState: true })}>Stop</button>
		</div>
	{/if}

	{#if !isConfigured || !auth.member}
		<Empty title="Nog niets gepland" text="Log in om je week te plannen." />
	{:else if !ready}
		<p class="sub">Laden…</p>
	{:else}
		<div class="chips">
			<button class="chip who" onclick={() => (cooksOpen = true)} aria-label="Koks verdelen">
				<span class="avs" aria-hidden="true">{#each kitchen.members.slice(0, 3) as m (m.id)}<Avatar id={m.id} size={20} />{/each}</span>
				{plansInView.filter((p) => p.cooks.length).length}/{plansInView.filter((p) => p.kind === 'recept').length} kok gekozen
			</button>
			<span class="chip ok">{plansInView.length} gepland</span>
			<span class={['chip', veg >= kitchen.prefs.veg_target ? 'ok' : 'warn']}>{veg}/{kitchen.prefs.veg_target} vega</span>
			{#if away}<span class="chip">{away}× niet koken</span>{/if}
			{#if weekCost > 0}<span class="chip">± {fmtEuro(weekCost)}</span>{/if}
			{#if weekSave >= 0.1}<span class="chip ok">−{fmtEuro(weekSave)} aanbieding</span>{/if}
			{#if weekNs}<span class="chip" title={`Gemiddelde van ${weekNs.rated} van de ${weekNs.planned} gerechten met een Nutri-Score`}><Nutri grade={weekNs.grade} approx={weekNs.rated < weekNs.planned} /> gemiddeld</span>{/if}
		</div>

		{#if expired.length || soon.length}
			<a class="alert" href={resolve('/voorraad')}>
				{#if expired.length}<span class="bd exp">{expired.length} over datum</span>{/if}
				{#if soon.length}<span class="bd soon">{soon.length} bijna</span>{/if}
				<span class="txt">{[...expired.map((p) => p.name.toLowerCase()), ...soon.map((u) => `${pantry.product(u.product_id)?.name.toLowerCase()} (${fmtDate(u.expires)})`)].join(', ')}</span>
				<span aria-hidden="true">›</span>
			</a>
		{/if}

		{#if offset === 0 && shopping.loaded}<DeliveryAlerts />{/if}
		{#if offset === 0 && pantry.doubts.length}
			<button class="quick" onclick={() => (checkOpen = true)}><span><strong>Snelle voorraadcheck</strong> · {pantry.doubts.length} {pantry.doubts.length === 1 ? 'product' : 'producten'}</span><span aria-hidden="true">›</span></button>
		{/if}
		{#if ask}
			<div class="card ask" role="group" aria-label="Gekookt?">
				<div><strong>{askName}</strong> <span class="sub">· {weekday(ask.date)} {dayNum(ask.date)}{ask.meal !== 'diner' ? ` · ${MEAL_NAMES[ask.meal].toLowerCase()}` : ''}</span><br />{ask.kind === 'restjes' ? 'Zijn deze restjes opgegeten?' : ask.meal === 'diner' ? 'Is dit gekookt? Dan klopt je voorraad weer.' : 'Is dit gemaakt? Dan klopt je voorraad weer.'}</div>
				<div class="two">
					<button class="btn" onclick={() => act('ask', () => kitchen.skip(ask), ask.kind === 'restjes' ? 'De restjes blijven bewaard' : 'Niet gekookt; je voorraad blijft zoals hij is')} disabled={busy === 'ask'}>{ask.kind === 'restjes' ? 'Nee' : ask.meal === 'diner' ? 'Niet gekookt' : 'Niet gemaakt'}</button>
					<button class="btn primary" onclick={() => confirmYes(ask)} disabled={busy === 'ask'}>{ask.kind === 'restjes' ? 'Ja, op' : ask.meal === 'diner' ? 'Gekookt' : 'Gemaakt'}</button>
				</div>
			</div>
		{/if}

		{#if offset !== 0}<button class="btn link" onclick={() => (offset = 0)}>Terug naar vandaag</button>{/if}

		{#each rows as { d, head, p, r, sugg, c } (d)}
			{#if head}<h2 class="wkhead">{head}</h2>{/if}
			{#if d >= todayISO()}<div class={['gap', !!drag && 'on', drag?.gap === d && 'hot']} data-gap={d}></div>{/if}
			{@render day(d, p, r, sugg, c)}
		{/each}
		<div class={['gap', !!drag && 'on', drag?.gap === 'eind' && 'hot']} data-gap="eind"></div>

		<div class="bottom">
			<button class="btn" onclick={() => (fillOpen = true)} disabled={emptyDays === 0 || kitchen.recipes.length < 2}>Week vullen</button>
			<a class="btn primary" href={resolve('/lijst')}>Boodschappenlijst{listCount ? ` · ${listCount}` : ''}</a>
		</div>
		<p class="sub help">Sleep met de stippen een gerecht naar een andere dag om te wisselen, of tussen twee dagen om in te voegen. Tik op een dag om een gerecht, wie kookt of wie mee-eet te kiezen. Voorstellen houden rekening met je voorraad, wat over datum gaat, favorieten en hoe lang geleden je iets at. De boodschappenlijst werkt zichzelf bij voor de komende {kitchen.prefs.horizon_days === 1 ? 'dag' : `${kitchen.prefs.horizon_days} dagen`}.</p>
		{#if weekCost > 0}<p class="sub help"><b>bio +€ 1,20</b>: met biologisch kost het zoveel meer. <b>bio −€ 1,20</b>: het is al biologisch, zonder is het zoveel goedkoper.</p>{/if}
		{#if kitchen.recipes.length === 0}
			<div class="card stack">
				<p style="margin: 0">Je hebt nog geen gerechten. Voeg er een paar toe, dan kun je ze hier inplannen.</p>
				<a class="btn primary" href={resolve('/gerechten')}>Naar Gerechten</a>
			</div>
		{/if}
		{#if ai.button && !planRecipe}<AddButton icon="ai" label="Vraag je AI" onclick={() => (aiOpen = true)} />{/if}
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

<Sheet bind:open={aiOpen} title="Vraag je AI">
	<AiAsk prompts={aiPrompts} placeholder="Of stel zelf een vraag…" onAsked={() => (aiOpen = false)} />
</Sheet>

{#snippet day(d: string, p: MealPlan | undefined, r: Recipe | undefined, sugg: Sugg[], c: Row['c'])}
	<div class={['day', d === todayISO() && 'today', d < todayISO() && 'past', !p && 'empty', p?.cooked_at && 'cooked', drag?.from === d && 'src', drag?.over === d && 'hot']} data-day={d}>
		{#if p && !planRecipe && kitchen.movable(d)}
			<button class="grip" tabindex="-1" aria-hidden="true" onpointerdown={(e) => dragStart(e, d, r?.name ?? 'Deze dag')} onpointermove={dragMove} onpointerup={() => dragEnd()} onpointercancel={() => dragEnd(true)}>
				<svg aria-hidden="true" width="14" height="20" viewBox="0 0 14 20" fill="currentColor"><circle cx="4" cy="4" r="1.7" /><circle cx="10" cy="4" r="1.7" /><circle cx="4" cy="10" r="1.7" /><circle cx="10" cy="10" r="1.7" /><circle cx="4" cy="16" r="1.7" /><circle cx="10" cy="16" r="1.7" /></svg>
			</button>
		{/if}
		<button class="top" onclick={() => openDay(d)} aria-label={`${new Date(d + 'T12:00:00').toLocaleDateString('nl-NL', { weekday: 'long', day: 'numeric', month: 'long' })} openen`}>
			<span class="date">
				<span class="wd">{d === todayISO() ? 'vandaag' : weekday(d)}</span>
				<span class="dn">{dayNum(d)}</span>
			</span>
			<span class="what">
				{#if !p}
					<span class="plan">Nog niets gepland</span>
				{:else if p.kind === 'recept'}
					<span class="name">{r?.name ?? 'Gerecht verwijderd'}{#if r && kitchen.variantOf(r.id, p.choices)}<span class="variant">{' · '}{kitchen.variantOf(r.id, p.choices)}</span>{/if}{#if r?.favorite}<span class="star" aria-label="favoriet"> ★</span>{/if}</span>
					<span class="meta">
						{#if r?.prep_minutes}<span>⏱ {r.prep_minutes} min</span>{/if}
						<span>{kitchen.portions(p)} pers.{p.extra_portions ? ` + ${p.extra_portions} extra` : ''}{company(p) ? ` · ${company(p)}` : ''}</span>
						{#if r && kitchen.dietOf(r, p.choices)}<span class={['diet', kitchen.dietOf(r, p.choices)]}>{dietName(kitchen.dietOf(r, p.choices))}</span>{/if}
						{#if priceOf(p)}<span>{fmtEuro(priceOf(p)!.now)}{p.bio ? ' bio' : ''}</span>{#if priceOf(p)!.save >= 0.1}<span class="deal">aanbieding −{fmtEuro(priceOf(p)!.save)}</span>{/if}{/if}
					</span>
					{#if p.cooked_at}
						<span class="tag ok">✓ Gekookt</span>
					{:else if p.skipped}
						<span class="tag">Niet gekookt</span>
					{:else if p.cooking_at && d === todayISO()}
						<span class="tag ok">Bezig met koken</span>
					{:else if c && c.missing.length && !soonDay(d)}
						<span class="tag warn">🛒 Nog {c.missing.length} halen: {c.missing.map((m: { product_id: string }) => pantry.product(m.product_id)?.name.toLowerCase()).filter(Boolean).join(', ')}</span>
					{:else if c && !c.missing.length && r && kitchen.ingredientsOf(r.id).some((i) => i.product_id)}
						<span class="tag ok">Alles in huis</span>
					{/if}
				{:else}
					<span class="name">{p.kind === 'restjes' ? `Restjes${p.note ? `: ${p.note}` : ''}` : p.kind === 'uit' ? 'Uit eten of bestellen' : 'Geen avondeten thuis'}</span>
					{#if p.kind !== 'geen'}<span class="meta"><span>{kitchen.portions(p)} pers.</span>{#if p.kind === 'restjes'}<span>± 10 min opwarmen</span><span>geen boodschappen</span>{/if}</span>{/if}
				{/if}
				{#if p?.note && p.kind !== 'restjes'}<span class="meta">{p.note}</span>{/if}
			</span>
		</button>

		{#if p && p.kind === 'recept' && !planRecipe && !p.cooked_at && !p.skipped && ((c?.missing.length && soonDay(d)) || bioOf(p))}
			<div class="helpers">
				{#if c?.missing.length && soonDay(d)}<button class="get" onclick={() => { shopDate = d; shopOpen = true; }}><span><strong>Nog {c.missing.length} halen</strong> · {c.missing.map((m) => pantry.product(m.product_id)?.name.toLowerCase()).filter(Boolean).join(', ')}</span><span aria-hidden="true">›</span></button>{/if}
				{#if bioOf(p)}<button class={['bioc', bioOf(p)!.on && 'on']} onclick={() => toggleBio(p, bioOf(p)!.on)} disabled={busy === `b-${d}`} aria-pressed={bioOf(p)!.on} aria-label={`Biologisch, ${bioOf(p)!.on ? 'zonder is het' : 'met is het'} ${bioOf(p)!.label}`}><b>bio</b> {bioOf(p)!.label}</button>{/if}
			</div>
		{/if}
		{#if p && (p.kind === 'recept' || p.kind === 'restjes') && !p.cooked_at && !p.skipped}
			<div class="cookrow">
				{#if p.cooks.length}
					<button class="who" onclick={() => (cooksOpen = true)}><span class="avs" aria-hidden="true">{#each p.cooks as id (id)}<Avatar {id} size={24} />{/each}</span>{names(p.cooks)} {p.cooks.length > 1 ? 'koken' : 'kookt'}</button>
				{:else}
					<button class="who" onclick={() => (cooksOpen = true)}><Avatar size={24} /> Wie kookt?</button>
				{/if}
				<span class="acts">
					{#if auth.member && !p.cooking_at}<button class={['btn', 'small', p.cooks.includes(auth.member.id) && 'on']} onclick={() => iCook(p)} disabled={busy === `c-${d}`}>{p.cooks.includes(auth.member.id) ? 'Ik kook ✓' : 'Ik ga koken'}</button>{/if}
					{#if p.cooking_at && d === todayISO()}<button class="btn small" onclick={() => openDay(d, 'diner', false, null, true)}>Verder koken</button>{/if}
					{#if d <= todayISO() && p.kind === 'recept' && r}<button class="btn small primary" onclick={() => openDay(d, 'diner', true)}>Gekookt</button>{/if}
				</span>
			</div>
		{/if}

		{#if kitchen.extras(d).length}
			<div class="extras">
				{#each kitchen.extras(d) as x (x.id)}
					<div class="xrow">
						<button class="x" onclick={() => openDay(d, x.meal, false, x.id)}>
							<span class="xk">{MEAL_NAMES[x.meal]}</span>
							<span class="xn">{kitchen.recipe(x.recipe_id)?.name ?? 'Gerecht verwijderd'}</span>
							<span class="meta">{[kitchen.recipe(x.recipe_id)?.prep_minutes ? `⏱ ${kitchen.recipe(x.recipe_id)!.prep_minutes} min` : '', kitchen.amountOf(x), priceOf(x) ? fmtEuro(priceOf(x)!.now) : '', x.cooked_at ? '✓ gemaakt' : x.skipped ? 'niet gemaakt' : ''].filter(Boolean).join(' · ')}</span>
						</button>
						{#if d <= todayISO() && !x.cooked_at && !x.skipped && x.recipe_id && !planRecipe}<button class="btn small primary" onclick={() => openDay(d, x.meal, true, x.id)}>Gemaakt</button>{/if}
					</div>
				{/each}
				{#if c?.missing.length && soonDay(d) && !(p?.kind === 'recept' && !p.cooked_at && !p.skipped)}<button class="get" onclick={() => { shopDate = d; shopOpen = true; }}><span><strong>Nog {c.missing.length} halen</strong> · {c.missing.map((m) => pantry.product(m.product_id)?.name.toLowerCase()).filter(Boolean).join(', ')}</span><span aria-hidden="true">›</span></button>{/if}
			</div>
		{/if}

		{#if !p && d >= todayISO() && (sugg.length || kitchen.freeLeftovers(d).length)}
			<div class="suggs">
				{#each kitchen.freeLeftovers(d).slice(0, 1) as l (l.id)}
					<button class="sugg rest" onclick={() => planLeftover(d, l)} disabled={busy === `s-${d}`}>
						<span class="sname">Restjes: {l.name}</span>
						<span class="smeta">{l.portions} {l.portions === 1 ? 'portie' : 'porties'} · {l.location === 'vriezer' ? 'in de vriezer' : `moet op t/m ${fmtDate(l.until)}`}</span>
					</button>
				{/each}
				{#each sugg as x (x.r.id)}
					<button class="sugg" onclick={() => planSuggestion(d, x)} disabled={busy === `s-${d}`}>
						<span class="sname">{x.r.name}{x.variant ? ` · ${x.variant}` : ''}{#if x.diet}<span class={['badge', x.diet]}>{dietName(x.diet)}</span>{/if}</span>
						<span class="smeta">{[x.r.prep_minutes ? `⏱ ${x.r.prep_minutes} min` : '', x.stock.length ? `uit voorraad: ${x.stock.slice(0, 2).join(', ')}${x.stock.length > 2 ? ` +${x.stock.length - 2}` : ''}` : '', ...x.reasons.filter((rs) => rs !== 'alles in huis')].filter(Boolean).join(' · ')}</span>
						{#if x.cost}<span class="sprice">{x.cost.complete ? '' : '± '}{fmtEuro(x.cost.cost * kitchen.portions({ eaters: null, guests: 0 }))}</span>{/if}
					</button>
				{/each}
				<button class="other" onclick={() => openDay(d)}>Iets anders kiezen…</button>
			</div>
		{/if}
		{#if d >= todayISO() && !planRecipe}<button class="addx" onclick={() => openDay(d, 'lunch')}>+ Lunch, ontbijt of bakken</button>{/if}
	</div>
{/snippet}

<Sheet bind:open={fillOpen} title="Week vullen">
	<FillWeek {dates} onDone={() => (fillOpen = false)} />
</Sheet>

{#if drag}<div class="ghost" style={`left: ${drag.x}px; top: ${drag.y}px`}>{drag.name}</div>{/if}

<Sheet bind:open={dayOpen} title={dayDate ? (dayMeal !== 'diner' ? `${MEAL_NAMES[dayMeal]} · ` : '') + new Date(dayDate + 'T12:00:00').toLocaleDateString('nl-NL', { weekday: 'long', day: 'numeric', month: 'long' }) : ''}>
	{#key dayDate + dayMeal + (dayPlan ?? '') + (preset ?? '')}
		<DaySheet date={dayDate} meal={dayMeal} planId={dayPlan} start={dayStart} cook={dayCook} presetRecipe={preset && (kitchen.recipe(preset)?.meal_type ?? 'diner') === dayMeal ? preset : null} onDone={done} onMeal={(m, id) => { dayMeal = m; dayPlan = id ?? null; dayCook = false; dayStart = false; }} />
	{/key}
</Sheet>

<style>
	.quick { display: flex; justify-content: space-between; align-items: center; gap: 10px; min-height: 48px; padding: 0 14px; border: none; border-radius: 14px; background: var(--green-soft); color: var(--green-ink); font: inherit; font-size: 15px; text-align: left; cursor: pointer; }
	.helpers { display: flex; flex-wrap: wrap; gap: 8px; padding: 0 14px 12px 72px; }
	.get { flex: 1 1 200px; display: flex; justify-content: space-between; align-items: center; gap: 8px; min-height: 44px; padding: 6px 12px; border: none; border-radius: 12px; background: #fdf0d2; color: #6b4100; font: inherit; font-size: 14px; line-height: 1.35; text-align: left; cursor: pointer; }
	.bioc { min-height: 44px; padding: 0 12px; border: 1px solid var(--line); border-radius: 12px; background: var(--card); color: var(--ink); font: inherit; font-size: 14px; white-space: nowrap; cursor: pointer; }
	.bioc b { color: #2f5c12; background: #e3f1d8; border-radius: 8px; padding: 2px 7px; margin-right: 2px; }
	.bioc.on { border-color: var(--green); background: var(--green-soft); color: var(--green-ink); }
	@media (prefers-color-scheme: dark) { .get { background: #3d3214; color: var(--yellow); } }
	.head { display: flex; justify-content: space-between; align-items: flex-start; gap: 12px; }
	.nav { display: flex; gap: 8px; }
	.nav button { width: 44px; height: 44px; border-radius: 50%; border: 1px solid var(--line); background: var(--card); color: var(--ink); font-size: 22px; cursor: pointer; }
	.banner { display: flex; justify-content: space-between; align-items: center; gap: 10px; }
	.chips { display: flex; gap: 8px; overflow-x: auto; scrollbar-width: none; margin-top: -4px; }
	.chip { flex-shrink: 0; display: inline-flex; align-items: center; gap: 6px; min-height: 34px; padding: 0 12px; border-radius: 999px; background: var(--card); border: 1px solid var(--line); font-size: 13px; font-weight: 600; }
	.chip.ok { background: var(--green-soft); border-color: transparent; color: var(--green-ink); }
	.chip.warn { background: #fdebd9; border-color: transparent; color: #8a5300; }
	@media (prefers-color-scheme: dark) { .chip.warn { background: #3d3214; color: var(--yellow); } }
	.avs { display: inline-flex; }
	.avs :global(.av + .av) { margin-left: -6px; }
	.alert { display: flex; gap: 8px; align-items: center; padding: 10px 12px; border-radius: 12px; background: var(--card); border: 1px solid #ebc9a8; color: var(--ink); text-decoration: none; font-size: 14px; }
	.alert .txt { flex: 1; color: var(--muted); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
	.bd { font-size: 11px; font-weight: 700; padding: 3px 8px; border-radius: 6px; flex-shrink: 0; }
	.bd.exp { background: var(--danger-soft); color: var(--danger); }
	.bd.soon { background: #fdf0d2; color: #8a5300; }
	.wkhead { font-size: 12px; font-weight: 700; letter-spacing: 0.06em; text-transform: uppercase; color: var(--muted); margin: 8px 0 -2px; }
	.day { border-radius: var(--radius); border: 1px solid var(--line); background: var(--card); overflow: hidden; }
	.day.empty { background: transparent; border-style: dashed; }
	.day.today { background: color-mix(in srgb, var(--yellow) 10%, var(--card)); border-color: color-mix(in srgb, var(--yellow) 45%, var(--line)); }
	.day.today.empty { background: color-mix(in srgb, var(--yellow) 8%, transparent); }
	.day.past:not(.today) { opacity: 0.72; }
	.top { width: 100%; display: flex; gap: 14px; align-items: flex-start; text-align: left; padding: 14px; border: none; background: none; color: var(--ink); cursor: pointer; }
	.date { width: 44px; flex-shrink: 0; display: flex; flex-direction: column; align-items: center; line-height: 1.1; }
	.wd { font-size: 12px; color: var(--muted); }
	.today .wd { color: var(--green); font-weight: 700; }
	.dn { font-size: 22px; font-weight: 700; }
	.what { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 5px; }
	.plan { color: var(--muted); padding-top: 2px; }
	.name { font-weight: 700; font-size: 17px; }
	.star { color: #e08a3c; }
	.meta { display: flex; gap: 10px; flex-wrap: wrap; font-size: 13px; color: var(--muted); align-items: center; }
	.diet { font-weight: 600; }
	.diet.vegan, .diet.vega { color: var(--green); }
	.tag { align-self: flex-start; font-size: 13px; font-weight: 600; }
	.tag.ok { color: var(--green-ink); }
	.tag.warn { color: #b06a00; }
	@media (prefers-color-scheme: dark) { .tag.warn { color: var(--yellow); } }
	.cookrow { display: flex; justify-content: space-between; align-items: center; gap: 8px; padding: 0 14px 14px 72px; flex-wrap: wrap; }
	.who { display: inline-flex; gap: 8px; align-items: center; font-size: 14px; color: var(--muted); }
	.who { border: none; background: none; cursor: pointer; padding: 0; min-height: 40px; }
	.acts { display: flex; gap: 8px; }
	.small { min-height: 38px; padding: 0 14px; font-size: 14px; }
	.btn.on { border-color: var(--green); color: var(--green-ink); background: var(--green-soft); }
	.ask { display: flex; flex-direction: column; gap: 12px; border-color: color-mix(in srgb, var(--green) 40%, var(--line)); }
	.two { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; }
	.day { position: relative; }
	.grip { position: absolute; top: 6px; right: 4px; z-index: 1; width: 40px; height: 44px; display: grid; place-items: center; border: none; background: none; color: var(--muted); opacity: 0.6; cursor: grab; touch-action: none; }
	.day:has(.grip) .top { padding-right: 44px; }
	.day.src { opacity: 0.45; }
	.day.hot { outline: 3px solid var(--green); outline-offset: 1px; }
	.gap { height: 0; margin-top: -12px; position: relative; }
	.gap.on::before { content: ''; position: absolute; inset: -9px 0 -21px; z-index: 3; }
	.gap.hot::after { content: ''; position: absolute; left: 4px; right: 4px; top: 4px; height: 4px; border-radius: 2px; background: var(--green); }
	.ghost { position: fixed; z-index: 50; pointer-events: none; transform: translate(-85%, -120%); max-width: 240px; background: var(--green); color: #fff; font-weight: 700; padding: 10px 14px; border-radius: 12px; box-shadow: 0 6px 20px rgb(0 0 0 / 0.3); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
	@media (prefers-color-scheme: dark) { .ghost { color: #0d1f16; } }
	.extras { display: flex; flex-direction: column; gap: 6px; padding: 0 14px 14px 72px; }
	.extras .get { flex: none; }
	.xrow { display: flex; align-items: center; gap: 8px; border: 1px solid var(--line); background: var(--bg); border-radius: 12px; padding: 4px 8px 4px 0; }
	.x { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 1px; text-align: left; border: none; background: none; color: var(--ink); min-height: 44px; padding: 6px 12px; cursor: pointer; font: inherit; }
	.xk { font-size: 12px; font-weight: 600; color: var(--green-ink); }
	.xn { font-size: 15px; font-weight: 600; }
	.addx { align-self: flex-start; margin: 0 14px 10px 72px; min-height: 44px; border: none; background: none; color: var(--green); font: inherit; font-size: 14px; font-weight: 600; padding: 0 2px; cursor: pointer; }
	.deal { font-weight: 700; color: #b06a00; }
	@media (prefers-color-scheme: dark) { .deal { color: var(--yellow); } }
	.variant { font-weight: 500; color: var(--muted); }
	.suggs { display: flex; flex-direction: column; gap: 8px; padding: 0 12px 12px 72px; }
	.sugg { text-align: left; display: flex; flex-direction: column; gap: 4px; padding: 10px 12px; border-radius: 12px; border: 1px solid var(--line); background: var(--card); color: var(--ink); cursor: pointer; }
	.sname { font-weight: 600; display: flex; gap: 8px; align-items: center; flex-wrap: wrap; }
	.badge { font-size: 11px; font-weight: 600; padding: 2px 7px; border-radius: 6px; background: var(--bg); color: var(--muted); }
	.badge.vegan, .badge.vega { background: var(--green-soft); color: var(--green-ink); }
	.smeta { font-size: 13px; color: var(--muted); line-height: 1.4; }
	.sprice { font-weight: 700; font-size: 14px; }
	.sugg.rest { background: var(--green-soft); border-color: color-mix(in srgb, var(--green) 35%, transparent); }
	.other { align-self: flex-start; border: none; background: none; color: var(--green); font-weight: 600; font-size: 14px; padding: 4px 2px; cursor: pointer; }
	.bottom { display: grid; grid-template-columns: 1fr 1.4fr; gap: 10px; margin-top: 4px; }
	.help { margin: 0; line-height: 1.5; }
	@media (max-width: 380px) { .cookrow, .suggs, .helpers { padding-left: 14px; } }
</style>
