<script lang="ts">
	import { page } from '$app/state';
	import { goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { auth } from '#lib/auth.svelte.js';
	import { pantry } from '#lib/pantry.svelte.js';
	import { kitchen } from '#lib/kitchen.svelte.js';
	import { isConfigured } from '#lib/supabase.js';
	import { addDaysISO, todayISO } from '#lib/format.js';
	import { dietName } from '#lib/types.js';
	import Empty from '#lib/components/Empty.svelte';
	import Sheet from '#lib/components/Sheet.svelte';
	import DaySheet from '#lib/components/DaySheet.svelte';
	import FillWeek from '#lib/components/FillWeek.svelte';
	import { fmtDate } from '#lib/format.js';

	$effect(() => {
		if (auth.member) {
			pantry.load();
			kitchen.load();
		}
	});

	let offset = $state(0);
	let dayOpen = $state(false);
	let dayDate = $state('');
	let preset = $state<string | null>(null);
	let fillOpen = $state(false);
	const useFirst = $derived(kitchen.loaded && pantry.loaded ? kitchen.useFirst() : []);

	const planRecipe = $derived(page.url.searchParams.get('plan'));
	const start = $derived(addDaysISO(todayISO(), offset * 7));
	const dates = $derived(Array.from({ length: 7 }, (_, i) => addDaysISO(start, i)));
	const emptyDays = $derived(dates.filter((d) => d >= todayISO() && !kitchen.plan(d)).length);
	const checks = $derived(kitchen.loaded && pantry.loaded ? kitchen.checkDays(dates) : new Map());
	const rows = $derived(dates.map((d) => { const p = kitchen.plan(d); return { d, p, r: p?.recipe_id ? kitchen.recipe(p.recipe_id) : undefined, c: checks.get(d) }; }));
	const planned = $derived(dates.filter((d) => kitchen.plan(d)).length);
	const veg = $derived(dates.filter((d) => { const p = kitchen.plan(d); const r = p?.recipe_id ? kitchen.recipe(p.recipe_id) : undefined; return r && kitchen.isVeg(r); }).length);

	const weekday = (iso: string) => new Date(iso + 'T12:00:00').toLocaleDateString('nl-NL', { weekday: 'short' });
	const dayNum = (iso: string) => new Date(iso + 'T12:00:00').getDate();
	const monthShort = (iso: string) => new Date(iso + 'T12:00:00').toLocaleDateString('nl-NL', { month: 'short' });
	const initials = (ids: string[]) => ids.map((id) => kitchen.member(id)?.name ?? '').filter(Boolean);

	function openDay(d: string) {
		dayDate = d;
		preset = planRecipe;
		dayOpen = true;
	}

	function done() {
		dayOpen = false;
		if (planRecipe) goto(resolve('/week'), { replaceState: true });
	}

	const title = $derived(offset === 0 ? 'Komende 7 dagen' : offset > 0 ? `Over ${offset * 7} dagen` : `${-offset * 7} dagen terug`);
</script>

<svelte:head><title>Week · Pansist</title></svelte:head>

<main class="page stack">
	<div class="head">
		<div>
			<h1>{title}</h1>
			<div class="sub">{auth.household?.name ?? 'Jouw huishouden'}{kitchen.loaded ? ` · ${planned}/7 gepland · ${veg} vega` : ''}</div>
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
	{:else if !kitchen.loaded}
		<p class="sub">Laden…</p>
	{:else}
		{#if offset !== 0}<button class="btn link" onclick={() => (offset = 0)}>Terug naar vandaag</button>{/if}
		{#if useFirst.length}
			<div class="usefirst">
				<strong>Eerst opmaken:</strong>
				{useFirst.map((u) => `${pantry.product(u.product_id)?.name} (${fmtDate(u.expires)})`).join(', ')}
			</div>
		{/if}
		{#if emptyDays > 0 && kitchen.recipes.length >= 2}
			<button class="btn fill" onclick={() => (fillOpen = true)}>✨ Vul {emptyDays === 1 ? 'de lege dag' : `de ${emptyDays} lege dagen`} met voorstellen</button>
		{/if}
		<ol class="days">
			{#each rows as { d, p, r, c } (d)}
				<li>
					<button class={['day', d === todayISO() && 'today', d < todayISO() && 'past', !p && 'empty']} onclick={() => openDay(d)}>
						<span class="date">
							<span class="wd">{d === todayISO() ? 'vandaag' : weekday(d)}</span>
							<span class="dn">{dayNum(d)}</span>
							<span class="mo">{monthShort(d)}</span>
						</span>
						<span class="what">
							{#if !p}
								<span class="plan">+ Avondeten plannen</span>
							{:else if p.kind === 'recept'}
								<span class="name">{r?.name ?? 'Gerecht verwijderd'}</span>
								<span class="meta">
									{#if r && kitchen.dietOf(r)}<span>{dietName(kitchen.dietOf(r))}</span>{/if}
									{#if r?.prep_minutes}<span>{r.prep_minutes} min</span>{/if}
									<span>{kitchen.portions(p)} pers.</span>
									{#if p.cooks.length}<span>🍳 {initials(p.cooks).join(', ')}</span>{/if}
								</span>
								{#if p.cooked_at}
									<span class="tag ok">Gekookt</span>
								{:else if c && c.missing.length}
									<span class="tag warn">Nog nodig: {c.missing.map((m: { product_id: string }) => pantry.product(m.product_id)?.name).filter(Boolean).join(', ')}</span>
								{:else if c && r && kitchen.ingredientsOf(r.id).some((i) => i.product_id)}
									<span class="tag ok">Alles in huis</span>
								{/if}
							{:else}
								<span class="name">{p.kind === 'restjes' ? 'Restjes' : p.kind === 'uit' ? 'Uit eten of bestellen' : 'Geen avondeten thuis'}</span>
								{#if p.kind !== 'geen'}<span class="meta"><span>{kitchen.portions(p)} pers.</span>{#if p.cooks.length}<span>🍳 {initials(p.cooks).join(', ')}</span>{/if}</span>{/if}
							{/if}
							{#if p?.note}<span class="meta">{p.note}</span>{/if}
						</span>
					</button>
				</li>
			{/each}
		</ol>
		{#if kitchen.recipes.length === 0}
			<div class="card stack">
				<p style="margin: 0">Je hebt nog geen gerechten. Voeg er een paar toe, dan kun je ze hier inplannen.</p>
				<a class="btn primary" href={resolve('/gerechten')}>Naar Gerechten</a>
			</div>
		{/if}
	{/if}
</main>

<Sheet bind:open={fillOpen} title="Week vullen">
	<FillWeek {dates} onDone={() => (fillOpen = false)} />
</Sheet>

<Sheet bind:open={dayOpen} title={dayDate ? new Date(dayDate + 'T12:00:00').toLocaleDateString('nl-NL', { weekday: 'long', day: 'numeric', month: 'long' }) : ''}>
	{#key dayDate + (preset ?? '')}
		<DaySheet date={dayDate} presetRecipe={preset} onDone={done} />
	{/key}
</Sheet>

<style>
	.head { display: flex; justify-content: space-between; align-items: flex-start; gap: 12px; }
	.nav { display: flex; gap: 8px; }
	.nav button { width: 44px; height: 44px; border-radius: 50%; border: 1px solid var(--line); background: var(--card); color: var(--ink); font-size: 22px; cursor: pointer; }
	.usefirst { background: #fdf0d2; color: #8a5300; border-radius: 12px; padding: 12px 14px; font-size: 14px; line-height: 1.45; }
	@media (prefers-color-scheme: dark) { .usefirst { background: #3d3214; color: var(--yellow); } }
	.fill { border-style: dashed; border-color: var(--green); color: var(--green-ink); }
	.banner { display: flex; justify-content: space-between; align-items: center; gap: 10px; }
	.days { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 10px; }
	.day { width: 100%; display: flex; gap: 14px; align-items: stretch; text-align: left; padding: 12px 14px; border-radius: var(--radius); border: 1px solid var(--line); background: var(--card); color: var(--ink); cursor: pointer; }
	.day.empty { background: transparent; border-style: dashed; }
	.day.today { border-color: var(--green); box-shadow: inset 3px 0 0 var(--green); }
	.day.past { opacity: 0.7; }
	.date { width: 46px; flex-shrink: 0; display: flex; flex-direction: column; align-items: center; line-height: 1.1; }
	.wd { font-size: 12px; color: var(--muted); text-transform: lowercase; }
	.today .wd { color: var(--green); font-weight: 700; }
	.dn { font-size: 24px; font-weight: 700; }
	.mo { font-size: 11px; color: var(--muted); }
	.what { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 4px; justify-content: center; }
	.plan { color: var(--muted); }
	.name { font-weight: 600; }
	.meta { display: flex; gap: 10px; flex-wrap: wrap; font-size: 13px; color: var(--muted); }
	.tag { align-self: flex-start; font-size: 12px; font-weight: 600; padding: 3px 8px; border-radius: 999px; }
	.tag.ok { background: var(--green-soft); color: var(--green-ink); }
	.tag.warn { background: #fdf0d2; color: #8a5300; }
	@media (prefers-color-scheme: dark) { .tag.warn { background: #3d3214; color: var(--yellow); } }
</style>
