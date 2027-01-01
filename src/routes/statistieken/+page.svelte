<script lang="ts">
	import BackLink from '#lib/components/BackLink.svelte';
	import { controls } from '#lib/controls.svelte.js';
	import { resolve } from '$app/paths';
	import { auth } from '#lib/auth.svelte.js';
	import { pantry } from '#lib/pantry.svelte.js';
	import { kitchen } from '#lib/kitchen.svelte.js';
	import { supabase } from '#lib/supabase.js';
	import { allRows } from '#lib/allRows.js';
	import { addDaysISO, dayOf, fmtEuro, todayISO, fmtQty } from '#lib/format.js';

	import { bestOffer, packsFor } from '#lib/offers.js';
	import { drift, tracksOf } from '#lib/priceHistory.js';
	import { isCourse, type MealPlan } from '#lib/types.js';
	import type { Trip } from '#lib/shopping.svelte.js';

	$effect(() => {
		if (auth.member) {
			pantry.load();
			kitchen.load();
		}
	});

	let days = $state(30);
	let spent = $state<{ total: number; n: number; perStore: Map<string | null, number> } | null>(null);
	let offCount = $state(0);
	/** Niet alles kwam binnen: dan liever geen cijfers dan verkeerde. */
	let failed = $state(false);
	// Voordeel door aanbiedingen: wat het gewoon had gekost min de aanbiedingsprijs die toen gold.
	let bought = $state<{ product_id: string | null; qty: number | null; store_id: string | null; checked_at: string; price_paid: number | null }[]>([]);
	const saved = $derived(
		bought.reduce((sum, i) => {
			const p = pantry.product(i.product_id ?? '');
			if (!p || !i.qty || !i.store_id) return sum;
			const day = dayOf(i.checked_at);
			// Zonder begindatum geldt hij vanaf het invoeren.
			const offer = bestOffer(pantry.prices.filter((x) => x.product_id === p.id && x.store_id === i.store_id && (x.offer_from || dayOf(x.recorded_at) <= day)), day, packsFor(i.qty, p.pack));
			const reg = offer ? pantry.regularOf(offer) : null;
			return reg && offer && reg.price > offer.price ? sum + ((reg.price - offer.price) * i.qty) / p.pack : sum;
		}, 0)
	);
	// De app houdt zelf alleen de laatste 30 dagen bij; voor een langere periode halen we de planning op.
	let history = $state<MealPlan[]>([]);
	let trips = $state<Trip[]>([]);
	let waste = $state<{ name: string; unit: string | null; qty: number | null }[]>([]);

	$effect(() => {
		if (!supabase || !auth.member) return;
		const since = new Date(Date.now() - days * 86400000).toISOString();
		const asked = days;
		failed = false;
		Promise.all([
			allRows<MealPlan>(() => supabase!.from('meal_plans').select('*').gte('date', addDaysISO(todayISO(), -asked)).lte('date', todayISO()).order('date')),
			allRows<Trip>(() => supabase!.from('shopping_trips').select('*').gte('started_at', since).not('finished_at', 'is', null)),
			allRows<(typeof waste)[number] & { id: string }>(() => supabase!.from('waste_log').select('id, name, unit, qty').gte('created_at', since)),
			allRows<(typeof bought)[number] & { id: string; price_paid: number | null }>(() => supabase!.from('shopping_items').select('id, product_id, qty, store_id, checked_at, price_paid').neq('source', 'thuis').gte('checked_at', since))
		]).then(([h, t, w, b]) => {
			if (asked !== days) return; // intussen een andere periode gekozen
			if (h.error || t.error || w.error || b.error) return void (failed = true);
			history = h.data;
			trips = t.data.filter((x) => x.items > 0);
			waste = w.data;
			bought = b.data.filter((i) => i.checked_at );
			const rows = bought.flatMap((r) => (r.price_paid != null && isFinite(Number(r.price_paid)) ? [{ store_id: r.store_id, paid: Number(r.price_paid) }] : []));
			const perStore = new Map<string | null, number>();
			for (const r of rows) perStore.set(r.store_id, (perStore.get(r.store_id) ?? 0) + r.paid);
			spent = { total: rows.reduce((s, r) => s + r.paid, 0), n: rows.length, perStore };
		});
		supabase.from('off_contributions').select('id', { count: 'exact', head: true }).eq('status', 'toegevoegd').then(({ count }) => (offCount = count ?? 0));
	});

	const from = $derived(addDaysISO(todayISO(), -days));
	const past = $derived(history.filter((p) => p.date >= from && p.date <= todayISO() && p.meal === 'diner' && !p.skipped));
	// Wat eten kost: het avondeten met de gangen erbij.
	const eaten = $derived(history.filter((p) => p.date >= from && p.date <= todayISO() && (p.meal === 'diner' || isCourse(p.meal)) && !p.skipped));
	const foodCost = $derived(eaten.reduce((s, p) => { const c = p.recipe_id ? kitchen.costPerPortion(p.recipe_id, p.choices, p.bio) : null; return s + (c ? c.cost * kitchen.cookPortions(p) : 0); }, 0));
	const home = $derived(past.filter((p) => p.kind === 'recept' || p.kind === 'restjes'));
	const veg = $derived(past.filter((p) => { const r = kitchen.recipe(p.recipe_id); return r && kitchen.isVeg(r, p.choices); }).length);
	const out = $derived(past.filter((p) => p.kind === 'uit').length);
	const cooks = $derived([...kitchen.members].map((m) => ({ m, n: past.filter((p) => p.cooks.includes(m.id)).length })).sort((a, b) => b.n - a.n));
	const top = $derived.by(() => {
		const c = new Map<string, number>();
		for (const p of past) if (p.recipe_id) c.set(p.recipe_id, (c.get(p.recipe_id) ?? 0) + 1);
		return [...c.entries()].sort((a, b) => b[1] - a[1]).slice(0, 5).map(([id, n]) => ({ r: kitchen.recipe(id), n }));
	});
	const minutes = $derived(past.filter((p) => p.cooked_at && p.recipe_id).map((p) => kitchen.recipe(p.recipe_id)?.prep_minutes ?? 0).filter(Boolean));
	const avgMin = $derived(minutes.length ? Math.round(minutes.reduce((a, b) => a + b, 0) / minutes.length) : null);
	const together = $derived(past.filter((p) => p.cooks.length > 1).length);
	const shoppers = $derived([...kitchen.members].map((m) => ({ m, n: trips.filter((t) => t.shoppers.includes(m.id)).length })).sort((a, b) => b.n - a.n));
	const maxShop = $derived(Math.max(1, ...shoppers.map((c) => c.n)));
	const tripTotal = $derived(trips.reduce((s, t) => s + Number(t.total ?? 0), 0));
	// Een regel met een negatieve hoeveelheid haalt een eerdere weer weg (ongedaan gemaakt).
	const times = (l: typeof waste) => l.reduce((n, w) => n + (Number(w.qty ?? 1) < 0 ? -1 : 1), 0);
	const tossedLeft = $derived(times(waste.filter((w) => w.unit === 'portie')));
	const tossed = $derived(Math.max(0, times(waste.filter((w) => w.unit !== 'portie'))));
	const changes = $derived(pantry.changesSince(from));
	/** Wat jullie altijd in huis hebben, of in deze periode vaker dan één keer kochten. */
	const regulars = $derived.by(() => {
		const on = new Map<string, Set<string>>();
		for (const i of bought) if (i.product_id) on.set(i.product_id, (on.get(i.product_id) ?? new Set()).add(dayOf(i.checked_at)));
		return pantry.products.filter((p) => p.min_qty > 0 || (on.get(p.id)?.size ?? 0) > 1);
	});
	/** Van elk één verpakking, bij de vaste winkel en anders waar het laatst een prijs werd ingevuld. */
	const basket = $derived(
		regulars.flatMap((p) => {
			const all = tracksOf(pantry.historyOf(p.id)).filter((t) => t.organic === (pantry.wantsBio(p.id) && pantry.hasBioPrice(p.id)));
			const list = all.flatMap((t) => { const d = drift(t.points, from, days); return d ? [{ p, ...d, home: t.store_id === p.store_id, last: t.points.at(-1)!.day }] : []; });
			return list.sort((a, b) => Number(b.home) - Number(a.home) || b.last.localeCompare(a.last)).slice(0, 1);
		})
	);
	const was = $derived(basket.reduce((s, x) => s + x.was, 0));
	const now = $derived(basket.reduce((s, x) => s + x.now, 0));
	const pct = $derived(was ? Math.round(((now - was) / was) * 1000) / 10 : 0);
	const movers = $derived(basket.filter((x) => Math.abs(x.now - x.was) >= 0.01).sort((a, b) => Math.abs(b.now - b.was) - Math.abs(a.now - a.was)).slice(0, 3));
	const maxCook = $derived(Math.max(1, ...cooks.map((c) => c.n)));
</script>

<svelte:head><title>Statistieken · Pansist</title></svelte:head>

<main class="page stack">
	{#snippet period()}
		<div class="chips" role="group" aria-label="Periode">
			{#each [7, 30, 90, 365] as d (d)}<button class={{ on: days === d }} onclick={() => (days = d)}>{d === 365 ? 'Jaar' : `${d} dagen`}</button>{/each}
		</div>
	{/snippet}
	<BackLink href={resolve('/meer')} label="Meer" children={controls.low ? period : undefined} />
	<h1>Statistieken</h1>
	{#if !controls.low}{@render period()}{/if}
	{#if failed}
		<div class="error" role="alert">De cijfers konden niet worden opgehaald. Controleer je verbinding en open deze pagina opnieuw.</div>
	{:else}
	<div class="tiles">
		<div class="tile"><span class="big">{home.length}</span><span class="lbl">keer thuis gegeten</span></div>
		<div class="tile"><span class="big">{veg}</span><span class="lbl">vega-dagen</span></div>
		<div class="tile"><span class="big">{out}</span><span class="lbl">uit eten of besteld</span></div>
		{#if kitchen.pricesOn}<div class="tile"><span class="big">{spent ? fmtEuro(spent.total) : '…'}</span><span class="lbl">uitgegeven{spent && spent.n ? ` (${spent.n} items met prijs)` : ''}</span></div>{/if}
	</div>

	{#if cooks.length > 1}
		<section class="card stack">
			<h2>Wie kookte</h2>
			{#each cooks as { m, n } (m.id)}
				<div class="bar"><span class="nm">{m.name}</span><span class="track"><span class="fill" style="width: {(n / maxCook) * 100}%; background: {kitchen.colorOf(m.id)}"></span></span><span class="n">{n}</span></div>
			{/each}
		</section>
	{/if}

	{#if trips.length}
		<section class="card stack">
			<h2>Winkelrondes</h2>
			{#if shoppers.length > 1}
				{#each shoppers as { m, n } (m.id)}
					<div class="bar"><span class="nm">{m.name}</span><span class="track"><span class="fill" style="width: {(n / maxShop) * 100}%; background: {kitchen.colorOf(m.id)}"></span></span><span class="n">{n}</span></div>
				{/each}
			{/if}
			<div class="row"><span>Rondes</span><strong>{trips.length}{trips.some((t) => t.shoppers.length > 1) ? ` · ${trips.filter((t) => t.shoppers.length > 1).length}× samen` : ''}</strong></div>
			{#if saved >= 0.05 && kitchen.pricesOn}<div class="row"><span>Voordeel door aanbiedingen</span><strong>{fmtEuro(saved)}</strong></div>{/if}
			{#if tripTotal > 0 && kitchen.pricesOn}<div class="row"><span>Geschat per ronde</span><strong>{fmtEuro(tripTotal / trips.length)}</strong></div>{/if}
		</section>
	{/if}

	{#if avgMin || together || waste.length || foodCost > 0}
		<section class="card stack">
			<h2>Koken en weggooien</h2>
			{#if foodCost > 0}<div class="row"><span>Avondeten per week, geschat</span><strong>{fmtEuro((foodCost / days) * 7)}</strong></div>{/if}
			{#if avgMin}<div class="row"><span>Gemiddelde kooktijd</span><strong>{avgMin} min</strong></div>{/if}
			{#if together}<div class="row"><span>Samen gekookt</span><strong>{together}×</strong></div>{/if}
			{#if kitchen.stockOn}<div class="row"><span>Producten weggegooid</span><strong>{tossed}×</strong></div>{/if}
			<div class="row"><span>Restjes weggegooid</span><strong>{tossedLeft}×</strong></div>
		</section>
	{/if}

	{#if pantry.wasted.length && kitchen.stockOn}
		<section class="card stack">
			<h2>Vaak weggegooid</h2>
			{#each pantry.wasted.slice(0, 5) as x (x.p.id)}
				<div class="tossed">
					<div class="row"><span>{x.p.name}</span><strong>{x.h.times}×{x.cost ? `, ± ${fmtEuro(x.cost)}` : ''}</strong></div>
					<p class="sub" style="margin: 0">Samen {fmtQty(x.p.unit, x.h.qty)}. {kitchen.wasteTip(x.p)}</p>
				</div>
			{/each}
			<p class="sub" style="margin: 0">Over de afgelopen 3 maanden.</p>
		</section>
	{/if}

	{#if top.length}
		<section class="card stack">
			<h2>Meest gegeten</h2>
			<ol class="top">{#each top as t, i (i)}<li><span>{t.r?.name ?? 'Verwijderd gerecht'}</span><span class="sub" style="margin: 0">{t.n}×</span></li>{/each}</ol>
		</section>
	{/if}

	{#if regulars.length > 2 && pantry.prices.length && kitchen.pricesOn}
		<section class="card stack">
			<h2>Vaste boodschappen</h2>
			{#if basket.length > 2}
				<div><span class="big">{Math.abs(pct) < 0.1 ? 'Gelijk gebleven' : `${Math.abs(pct).toLocaleString('nl-NL')}% ${pct > 0 ? 'duurder' : 'goedkoper'}`}</span></div>
				<p class="sub" style="margin: 0">{fmtEuro(was)} werd {fmtEuro(now)}, voor één verpakking van {basket.length} producten en zonder aanbiedingen.{#if basket.length < regulars.length}{' '}Van {regulars.length - basket.length === 1 ? 'één ander vast product' : `${regulars.length - basket.length} andere vaste producten`} is er geen prijs van toen én van nu.{/if}</p>
				{#each movers as x (x.p.id)}
					<div class="row"><span>{x.p.name}</span><span class="chg"><s>{fmtEuro(x.was)}</s> <strong class={{ up: x.now > x.was }}>{fmtEuro(x.now)}</strong></span></div>
				{/each}
			{:else}
				<p class="sub" style="margin: 0">Hier zie je straks of ze samen duurder of goedkoper werden. Daarvoor zijn van minstens 3 vaste producten een prijs van {days === 365 ? 'een jaar' : `${days} dagen`} geleden en een nieuwe nodig; nu zijn dat er {basket.length}. Een prijs die gelijk bleef invullen helpt ook.</p>
			{/if}
		</section>
	{/if}

	{#if changes.length}
		<section class="card stack">
			<h2>Prijzen die veranderden</h2>
			{#each changes.slice(0, 8) as x (`${x.p.id}|${x.store?.id}|${x.organic}`)}
				<div class="row"><span>{x.p.name}{x.organic ? ' (bio)' : ''}{#if x.store}<span class="at">{x.store.name}</span>{/if}</span><span class="chg"><s>{fmtEuro(x.c.from)}</s> <strong class={{ up: x.c.diff > 0 }}>{fmtEuro(x.c.to)}</strong></span></div>
			{/each}
		</section>
	{/if}

	{#if spent && spent.perStore.size && kitchen.pricesOn}
		<section class="card stack">
			<h2>Uitgaven per winkel</h2>
			{#each [...spent.perStore.entries()].sort((a, b) => b[1] - a[1]) as [sid, v] (sid ?? 'geen')}
				<div class="row"><span>{pantry.store(sid)?.name ?? 'Onbekend'}</span><strong>{fmtEuro(v)}</strong></div>
			{/each}
			<p class="sub" style="margin: 0">Vul na het afvinken de prijs in om je uitgaven bij te houden.</p>
		</section>
	{/if}

	{/if}

	{#if kitchen.stockOn}<section class="card stack">
		<h2>Voorraad</h2>
		<div class="row"><span>Producten</span><strong>{pantry.products.length}</strong></div>
		<div class="row"><span>In huis</span><strong>{pantry.products.filter((p) => pantry.stockOf(p.id) > 0).length}</strong></div>
		<div class="row"><span>Bijna op of op</span><strong>{pantry.products.filter((p) => ['op', 'bijna'].includes(pantry.statusOf(p))).length}</strong></div>
		<div class="row"><span>Gedeeld met Open Food Facts</span><strong>{offCount}</strong></div>
	</section>{/if}
</main>

<style>
	.chips { display: flex; gap: 8px; overflow-x: auto; }
	.chips button { flex-shrink: 0; min-height: 36px; padding: 0 14px; border-radius: 999px; border: 1px solid var(--line); background: var(--card); color: var(--ink); font-size: 14px; cursor: pointer; }
	.chips button.on { background: var(--green); border-color: var(--green); color: #fff; font-weight: 600; }
	.tiles { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; }
	.tile { background: var(--card); border: 1px solid var(--line); border-radius: var(--radius); padding: 14px; display: flex; flex-direction: column; gap: 4px; }
	.big { font-size: 26px; font-weight: 700; letter-spacing: -0.02em; }
	.lbl { font-size: 13px; color: var(--muted); }
	.bar { display: grid; grid-template-columns: 90px 1fr 28px; gap: 10px; align-items: center; }
	.nm { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
	.track { height: 10px; background: var(--green-soft); border-radius: 5px; overflow: hidden; }
	.fill { display: block; height: 100%; background: var(--green); border-radius: 5px; }
	.n { text-align: right; font-weight: 600; }
	.top { margin: 0; padding-left: 20px; display: flex; flex-direction: column; gap: 6px; }
	.top li > span:first-child { margin-right: 8px; }
	.top li { display: list-item; }
	.top li span.sub { float: right; }
	.row { display: flex; justify-content: space-between; border-top: 1px solid var(--line); padding-top: 8px; }
	.at { display: block; font-size: 13px; color: var(--muted); }
	.chg { white-space: nowrap; }
	.chg s { color: var(--muted); font-size: 14px; }
	.chg .up { color: var(--amber); }
</style>
