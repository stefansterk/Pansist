<script lang="ts">
	import Nutri from '#lib/components/Nutri.svelte';
	import { page } from '$app/state';
	import { goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { auth, friendlyError } from '#lib/auth.svelte.js';
	import { pantry } from '#lib/pantry.svelte.js';
	import { kitchen } from '#lib/kitchen.svelte.js';
	import { shopping } from '#lib/shopping.svelte.js';
	import { isConfigured } from '#lib/supabase.js';
	import { addDaysISO, daysUntil, fmtDate, fmtEuro, todayISO } from '#lib/format.js';
	import { dietName, type MealPlan, type Recipe, type Choices, type Diet } from '#lib/types.js';
	import { toast } from '#lib/toast.svelte.js';
	import Empty from '#lib/components/Empty.svelte';
	import Sheet from '#lib/components/Sheet.svelte';
	import DaySheet from '#lib/components/DaySheet.svelte';
	import AddButton from '#lib/components/AddButton.svelte';
	import AiAsk from '#lib/components/AiAsk.svelte';
	import { ai } from '#lib/ai.svelte.js';
	import FillWeek from '#lib/components/FillWeek.svelte';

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
	let fillOpen = $state(false);
	let aiOpen = $state(false);
	let busy = $state('');

	const planRecipe = $derived(page.url.searchParams.get('plan'));
	const start = $derived(addDaysISO(todayISO(), offset * 7));
	const dates = $derived(Array.from({ length: 7 }, (_, i) => addDaysISO(start, i)));
	// De week die in beeld is, maar nooit dagen die al voorbij zijn.
	const aiFrom = $derived(offset > 0 ? start : todayISO());
	const aiPrompts = $derived([
		{ label: 'Vul mijn week', q: `Kijk naar ons huishouden, onze gerechten, de voorraad en wat er al gepland staat. Stel avondeten voor op de lege dagen van ${aiFrom} t/m ${addDaysISO(aiFrom, 6)}. Laat me eerst je voorstel zien en zet het pas in Pansist als ik akkoord ben.` },
		{ label: 'Wat kan ik koken met wat op moet?', q: 'Kijk in de voorraad wat het eerst over datum gaat en stel een paar gerechten voor waarmee we dat opmaken. Houd rekening met onze allergieën.' },
		{ label: 'Iets anders voor vandaag', q: 'Ik wil vanavond iets anders eten dan gepland. Stel drie gerechten voor die passen bij wat we in huis hebben, en vraag welke je op vandaag mag zetten.' }
	]);
	const ready = $derived(kitchen.loaded && pantry.loaded);
	const checks = $derived(ready ? kitchen.checkDays(dates) : new Map());
	const weekNs = $derived(ready ? kitchen.weekNutri(dates) : null);
	const plansInView = $derived(dates.map((d) => kitchen.plan(d)).filter((p): p is MealPlan => !!p));
	const veg = $derived(plansInView.filter((p) => { const r = kitchen.recipe(p.recipe_id); return r && kitchen.isVeg(r, p.choices); }).length);
	const weekCost = $derived(plansInView.reduce((s, p) => { const c = p.recipe_id ? kitchen.costPerPortion(p.recipe_id, p.choices) : null; return s + (c ? c.cost * kitchen.portions(p) : 0); }, 0));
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
	const rows = $derived.by<Row[]>(() => {
		const out: Row[] = [];
		const used: { date: string; recipe_id: string; choices?: Choices | null }[] = [];
		let lastWeek = -1;
		for (const d of dates) {
			const w = weekNo(d);
			const head = w !== lastWeek ? (w === thisWeek ? `Week ${w}` : w === thisWeek + 1 || (thisWeek >= 52 && w === 1) ? `Volgende week · week ${w}` : `Week ${w}`) : null;
			lastWeek = w;
			const p = kitchen.plan(d);
			const sugg = !p && d >= todayISO() && ready ? kitchen.suggestions(d, used, 4).filter((x) => x.score > -10 && !used.some((u) => u.recipe_id === x.r.id)).slice(0, 2).map((x) => ({ ...x, stock: fromStock(x.r, x.choices), cost: kitchen.costPerPortion(x.r.id, x.choices), variant: kitchen.variantOf(x.r.id, x.choices), diet: kitchen.dietOf(x.r, x.choices) })) : [];
			if (p?.recipe_id) used.push({ date: d, recipe_id: p.recipe_id, choices: p.choices });
			out.push({ d, head, p, r: p?.recipe_id ? kitchen.recipe(p.recipe_id) : undefined, sugg, c: checks.get(d) });
		}
		return out;
	});

	const weekday = (iso: string) => new Date(iso + 'T12:00:00').toLocaleDateString('nl-NL', { weekday: 'short' });
	const dayNum = (iso: string) => new Date(iso + 'T12:00:00').getDate();
	const names = (ids: string[]) => ids.map((id) => kitchen.member(id)?.name ?? '').filter(Boolean).join(', ');
	const initial = (id: string) => (kitchen.member(id)?.name ?? '?').slice(0, 1).toUpperCase();
	const fromStock = (r: Recipe, choices: Choices) => {
		const { needs } = kitchen.needs(r.id, r.servings, choices);
		return needs.filter((n) => pantry.covered(n.product_id, n.qty)).map((n) => pantry.product(n.product_id)?.name.toLowerCase()).filter(Boolean) as string[];
	};

	function openDay(d: string) {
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

	const title = $derived(offset === 0 ? 'Komende 7 dagen' : offset > 0 ? `Over ${offset * 7} dagen` : `${-offset * 7} dagen terug`);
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
			<span class="chip who">
				<span class="avs" aria-hidden="true">{#each kitchen.members.slice(0, 3) as m (m.id)}<span class="av">{m.name.slice(0, 1).toUpperCase()}</span>{/each}</span>
				{plansInView.filter((p) => p.cooks.length).length}/{plansInView.filter((p) => p.kind === 'recept').length} kok gekozen
			</span>
			<span class="chip ok">{plansInView.length} gepland</span>
			<span class={['chip', veg >= kitchen.prefs.veg_target ? 'ok' : 'warn']}>{veg}/{kitchen.prefs.veg_target} vega</span>
			{#if weekCost > 0}<span class="chip">± {fmtEuro(weekCost)}</span>{/if}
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

		{#if offset !== 0}<button class="btn link" onclick={() => (offset = 0)}>Terug naar vandaag</button>{/if}

		{#each rows as { d, head, p, r, sugg, c } (d)}
			{#if head}<h2 class="wkhead">{head}</h2>{/if}
			{@render day(d, p, r, sugg, c)}
		{/each}

		<div class="bottom">
			<button class="btn" onclick={() => (fillOpen = true)} disabled={emptyDays === 0 || kitchen.recipes.length < 2}>Week vullen</button>
			<a class="btn primary" href={resolve('/lijst')}>Boodschappenlijst{listCount ? ` · ${listCount}` : ''}</a>
		</div>
		<p class="sub help">Tik op een dag om een gerecht, wie kookt of wie mee-eet te kiezen. Voorstellen houden rekening met je voorraad, wat over datum gaat, favorieten en hoe lang geleden je iets at. De boodschappenlijst werkt zichzelf bij voor de komende 7 dagen.</p>
		{#if kitchen.recipes.length === 0}
			<div class="card stack">
				<p style="margin: 0">Je hebt nog geen gerechten. Voeg er een paar toe, dan kun je ze hier inplannen.</p>
				<a class="btn primary" href={resolve('/gerechten')}>Naar Gerechten</a>
			</div>
		{/if}
		{#if ai.button && !planRecipe}<AddButton icon="ai" label="Vraag je AI" onclick={() => (aiOpen = true)} />{/if}
	{/if}
</main>

<Sheet bind:open={aiOpen} title="Vraag je AI">
	<AiAsk prompts={aiPrompts} placeholder="Of stel zelf een vraag…" onAsked={() => (aiOpen = false)} />
</Sheet>

{#snippet day(d: string, p: MealPlan | undefined, r: Recipe | undefined, sugg: Sugg[], c: Row['c'])}
	<div class={['day', d === todayISO() && 'today', d < todayISO() && 'past', !p && 'empty', p?.cooked_at && 'cooked']}>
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
						<span>{kitchen.portions(p)} pers.</span>
						{#if r && kitchen.dietOf(r, p.choices)}<span class={['diet', kitchen.dietOf(r, p.choices)]}>{dietName(kitchen.dietOf(r, p.choices))}</span>{/if}
						{#if r && kitchen.costPerPortion(r.id, p.choices)}<span>{fmtEuro(kitchen.costPerPortion(r.id, p.choices)!.cost * kitchen.portions(p))}</span>{/if}
					</span>
					{#if p.cooked_at}
						<span class="tag ok">✓ Gekookt</span>
					{:else if c && c.missing.length}
						<span class="tag warn">🛒 Nog {c.missing.length} halen: {c.missing.map((m: { product_id: string }) => pantry.product(m.product_id)?.name.toLowerCase()).filter(Boolean).join(', ')}</span>
					{:else if c && r && kitchen.ingredientsOf(r.id).some((i) => i.product_id)}
						<span class="tag ok">Alles in huis</span>
					{/if}
				{:else}
					<span class="name">{p.kind === 'restjes' ? `Restjes${p.note ? `: ${p.note}` : ''}` : p.kind === 'uit' ? 'Uit eten of bestellen' : 'Geen avondeten thuis'}</span>
					{#if p.kind !== 'geen'}<span class="meta"><span>{kitchen.portions(p)} pers.</span></span>{/if}
				{/if}
				{#if p?.note && p.kind !== 'restjes'}<span class="meta">{p.note}</span>{/if}
			</span>
		</button>

		{#if p && (p.kind === 'recept' || p.kind === 'restjes') && !p.cooked_at}
			<div class="cookrow">
				{#if p.cooks.length}
					<span class="cooks"><span class="avs" aria-hidden="true">{#each p.cooks as id (id)}<span class="av">{initial(id)}</span>{/each}</span>{names(p.cooks)} kookt</span>
				{:else}
					<button class="who" onclick={() => openDay(d)}><span class="av q" aria-hidden="true">?</span> Wie kookt?</button>
				{/if}
				<span class="acts">
					{#if auth.member}<button class={['btn', 'small', p.cooks.includes(auth.member.id) && 'on']} onclick={() => iCook(p)} disabled={busy === `c-${d}`}>{p.cooks.includes(auth.member.id) ? 'Ik kook ✓' : 'Ik ga koken'}</button>{/if}
					{#if d <= todayISO() && p.kind === 'recept' && r}<button class="btn small primary" onclick={() => openDay(d)}>Gekookt</button>{/if}
				</span>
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
	</div>
{/snippet}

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
	.banner { display: flex; justify-content: space-between; align-items: center; gap: 10px; }
	.chips { display: flex; gap: 8px; overflow-x: auto; scrollbar-width: none; margin-top: -4px; }
	.chip { flex-shrink: 0; display: inline-flex; align-items: center; gap: 6px; min-height: 34px; padding: 0 12px; border-radius: 999px; background: var(--card); border: 1px solid var(--line); font-size: 13px; font-weight: 600; }
	.chip.ok { background: var(--green-soft); border-color: transparent; color: var(--green-ink); }
	.chip.warn { background: #fdebd9; border-color: transparent; color: #8a5300; }
	@media (prefers-color-scheme: dark) { .chip.warn { background: #3d3214; color: var(--yellow); } }
	.avs { display: inline-flex; }
	.av { width: 20px; height: 20px; border-radius: 50%; background: var(--green); color: #fff; font-size: 10px; font-weight: 700; display: grid; place-items: center; border: 2px solid var(--card); margin-left: -5px; }
	.av:first-child { margin-left: 0; }
	.av.q { background: var(--card); color: var(--muted); border: 1px dashed var(--muted); width: 22px; height: 22px; }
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
	.cooks, .who { display: inline-flex; gap: 8px; align-items: center; font-size: 14px; color: var(--muted); }
	.who { border: none; background: none; cursor: pointer; padding: 0; }
	.acts { display: flex; gap: 8px; }
	.small { min-height: 38px; padding: 0 14px; font-size: 14px; }
	.btn.on { border-color: var(--green); color: var(--green-ink); background: var(--green-soft); }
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
	@media (max-width: 380px) { .cookrow, .suggs { padding-left: 14px; } }
</style>
