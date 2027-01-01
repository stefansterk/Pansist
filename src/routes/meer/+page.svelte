<script lang="ts">
	import { isCourse } from '#lib/types.js';
	import { resolve } from '$app/paths';
	import { auth } from '#lib/auth.svelte.js';
	import { pantry } from '#lib/pantry.svelte.js';
	import { kitchen } from '#lib/kitchen.svelte.js';
	import { controls } from '#lib/controls.svelte.js';
	import { aiChanges } from '#lib/aiChanges.svelte.js';
	import { isConfigured } from '#lib/supabase.js';
	import { addDaysISO, fmtDate, fmtEuro, localISO, todayISO } from '#lib/format.js';
	import { MODES } from '#lib/useMode.js';
	import Logo from '#lib/components/Logo.svelte';
	import { isAppAdmin } from '#lib/admin.js';

	$effect(() => {
		if (auth.member) {
			pantry.load();
			kitchen.load();
			if (auth.canEdit) aiChanges.load();
		}
	});

	const from = $derived(addDaysISO(todayISO(), -30));
	const past = $derived(kitchen.plans.filter((p) => p.date >= from && p.date <= todayISO() && p.meal === 'diner' && !p.skipped));
	const home = $derived(past.filter((p) => p.kind === 'recept' || p.kind === 'restjes').length);
	const veg = $derived(past.filter((p) => { const r = kitchen.recipe(p.recipe_id); return r && kitchen.isVeg(r, p.choices); }).length);
	const weekCost = $derived.by(() => {
		let sum = 0;
		let n = 0;
		for (const p of kitchen.live) {
			if (!p.recipe_id || p.date < from || p.date > todayISO() || (p.meal !== 'diner' && !isCourse(p.meal))) continue;
			const c = kitchen.costPerPortion(p.recipe_id, p.choices, p.bio);
			if (c) { sum += c.cost * kitchen.cookPortions(p); n++; }
		}
		return n ? (sum / 30) * 7 : null;
	});

	type Item = { href: string; icon: string; title: string; sub: string };
	const deals = $derived.by(() => {
		const soon = pantry.offers.filter((o) => o.coming).length;
		const now = pantry.offers.length - soon;
		return [now ? `${now} ${now === 1 ? 'loopt' : 'lopen'} nu` : soon ? '' : 'Geen lopende aanbiedingen', soon ? `${soon} ${soon === 1 ? 'komt' : 'komen'} eraan` : ''].filter(Boolean).join(', ');
	});
	const groups = $derived<{ title: string; items: Item[] }[]>([
		{
			title: 'Huishouden',
			items: [
				{ href: '/meer/huishouden', icon: 'M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM2 21a7 7 0 0 1 14 0M16 3.5a4 4 0 0 1 0 7.5M22 21a7 7 0 0 0-4-6.3', title: 'Huishouden en account', sub: `${auth.household?.name ?? 'Jouw huishouden'} · ${kitchen.members.length} ${kitchen.members.length === 1 ? 'lid' : 'leden'}` },
				{ href: '/meer/gebruik', icon: 'M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z', title: 'Wat gebruiken jullie?', sub: MODES.find((m) => m.id === kitchen.mode)!.name },
				{ href: '/meer/planning', icon: 'M4 7h16M4 7v12a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1V7M4 7V6a1 1 0 0 1 1-1h14a1 1 0 0 1 1 1v1M8 3v4M16 3v4', title: 'Koken, planning en allergieën', sub: `${kitchen.prefs.veg_target} vega-dagen${kitchen.prefs.allergies.length ? ` · allergie: ${kitchen.prefs.allergies.join(', ')}` : ` · niet herhalen binnen ${kitchen.prefs.no_repeat_days} dagen`}` },
				{ href: '/meer/agenda', icon: 'M12 8v4l3 2M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18z', title: 'Avondeten in je agenda', sub: 'Google, Apple of Outlook' },
				{ href: '/meer/ai', icon: 'M12 3l1.8 4.7L18.5 9.5l-4.7 1.8L12 16l-1.8-4.7L5.5 9.5l4.7-1.8zM19 15l.8 2.2L22 18l-2.2.8L19 21l-.8-2.2L16 18l2.2-.8z', title: 'Eigen AI koppelen', sub: 'Claude, ChatGPT en andere via MCP' },
				{ href: '/meer/bediening', icon: 'M8 3h8a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2zM9 17h6', title: 'Plek van de knoppen', sub: `${controls.low ? 'Onderaan' : 'Bovenaan'}, ${controls.left ? 'links' : 'rechts'}` },
				...(aiChanges.list.length ? [{ href: '/meer/ai/wijzigingen', icon: 'M3 12a9 9 0 1 0 3-6.7M3 4v5h5M12 8v4l3 2', title: 'Veranderd door je AI', sub: `Laatste ${fmtDate(localISO(new Date(aiChanges.list[0].created_at)))}. Bekijken en ongedaan maken` }] : [])
			]
		},
		{
			title: kitchen.listOn ? 'Boodschappen' : 'Gegevens',
			items: [
				...(kitchen.stockOn ? [] : [{ href: '/voorraad', icon: 'M4 4h16v16H4zM4 12h16M10 8h4M10 16h4', title: 'Restjes en producten', sub: `${kitchen.leftovers.length} ${kitchen.leftovers.length === 1 ? 'restje' : 'restjes'} · ${pantry.products.length} ${pantry.products.length === 1 ? 'product' : 'producten'}` }]),
				...(kitchen.listOn ? [{ href: '/meer/winkels', icon: 'M3 9l1.5-5h15L21 9M3 9v11h18V9M3 9h18M9 20v-6h6v6', title: 'Winkels en bezorging', sub: `${pantry.stores.length} ${pantry.stores.length === 1 ? 'winkel' : 'winkels'}${pantry.stores.some((s) => s.kind === 'bezorg') ? ' · met bezorging' : ''}` }] : []),
				...(kitchen.pricesOn ? [{ href: '/meer/aanbiedingen', icon: 'M20 12l-8 8-9-9V4h7l10 8zM7.5 7.5h.01', title: 'Aanbiedingen', sub: deals }] : []),
				{ href: '/statistieken', icon: 'M4 20V10M10 20V4M16 20v-7M22 20H2', title: 'Statistieken', sub: kitchen.listOn ? `Gekookt, vega, winkelrondes${kitchen.pricesOn ? ', uitgaven' : ''}` : 'Gekookt, vega, wie kookte' }
			]
		}
	]);
</script>

<svelte:head><title>Meer · Pansist</title></svelte:head>

<main class="page stack">
	<Logo height={34} />
	<div>
		<h1>Meer</h1>
		<div class="sub">{auth.household?.name ?? 'Voorbeeldhuishouden'}{isConfigured && auth.member ? ` · ${kitchen.members.length} ${kitchen.members.length === 1 ? 'lid' : 'leden'}` : ''}</div>
	</div>

	{#if auth.member && !auth.canEdit}
		<div class="card"><p style="margin: 0">Je doet mee met de boodschappen van {auth.household?.name}. Je kunt de lijst zien, aanvullen en afvinken.</p></div>
		<ul class="card menu">
			<li><a href={resolve('/meer/huishouden')}><span class="tx"><span class="t">Account en huishouden</span><span class="s">{auth.email}</span></span><span class="chev" aria-hidden="true">›</span></a></li>
			<li><a href={resolve('/meer/bediening')}><span class="tx"><span class="t">Plek van de knoppen</span><span class="s">{controls.low ? 'Onderaan' : 'Bovenaan'}, {controls.left ? 'links' : 'rechts'}</span></span><span class="chev" aria-hidden="true">›</span></a></li>
		</ul>
	{:else if auth.member}
		<a class="card summary" href={resolve('/statistieken')}>
			<div class="shead"><strong>Afgelopen 30 dagen</strong><span class="more">Statistieken ›</span></div>
			<div class="nums">
				<div><span class="big">{home}×</span><span class="lbl">zelf gekookt</span></div>
				{#if kitchen.pricesOn}<div><span class="big">{weekCost !== null ? fmtEuro(weekCost) : '–'}</span><span class="lbl">per week eten</span></div>{/if}
				<div><span class="big">{veg}/{past.length}</span><span class="lbl">vega-dagen</span></div>
			</div>
		</a>

		{#each groups as g (g.title)}
			<section>
				<h2 class="group">{g.title}</h2>
				<ul class="card menu">
					{#each g.items as it (it.href)}
						<li>
							<a href={resolve(it.href as '/meer')}>
								<span class="ic" aria-hidden="true"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d={it.icon} /></svg></span>
								<span class="tx"><span class="t">{it.title}</span><span class="s">{it.sub}</span></span>
								<span class="chev" aria-hidden="true">›</span>
							</a>
						</li>
					{/each}
				</ul>
			</section>
		{/each}

		{#if isAppAdmin(auth.email)}
			<section>
				<h2 class="group">Beheer</h2>
				<ul class="card menu">
					<li><a href={resolve('/beheer')}><span class="ic" aria-hidden="true"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 2l8 4v6c0 5-3.5 8.5-8 10-4.5-1.5-8-5-8-10V6z" /></svg></span><span class="tx"><span class="t">App-beheer</span><span class="s">Gebruik, statistieken, aanmaaklinks</span></span><span class="chev" aria-hidden="true">›</span></a></li>
				</ul>
			</section>
		{/if}
	{:else}
		<div class="card stack">
			<p style="margin: 0">Log in om je huishouden te beheren.</p>
			<a class="btn primary" href={resolve('/login')}>Naar inloggen</a>
		</div>
	{/if}

	<p class="sub" style="text-align: center"><a href={resolve('/privacy')}>Privacyverklaring</a> · Pansist versie {__APP_VERSION__}</p>
</main>

<style>
	.summary { text-decoration: none; color: var(--ink); display: flex; flex-direction: column; gap: 10px; }
	.shead { display: flex; justify-content: space-between; align-items: baseline; }
	.more { color: var(--green); font-size: 14px; font-weight: 600; }
	.nums { display: grid; grid-template-columns: repeat(3, 1fr); gap: 8px; }
	.nums div { display: flex; flex-direction: column; }
	.big { font-size: 22px; font-weight: 700; letter-spacing: -0.02em; }
	.lbl { font-size: 13px; color: var(--muted); }
	.group { font-size: 12px; font-weight: 700; letter-spacing: 0.06em; text-transform: uppercase; color: var(--muted); margin: 8px 0 8px; }
	.menu { list-style: none; margin: 0; padding: 0; overflow: hidden; }
	.menu li + li { border-top: 1px solid var(--line); }
	.menu a { display: flex; align-items: center; gap: 12px; padding: 12px 14px; color: var(--ink); text-decoration: none; min-height: 60px; }
	.ic { width: 36px; height: 36px; border-radius: 10px; background: var(--green-soft); color: var(--green-ink); display: grid; place-items: center; flex-shrink: 0; }
	.tx { flex: 1; min-width: 0; display: flex; flex-direction: column; }
	.t { font-weight: 600; }
	.s { font-size: 13px; color: var(--muted); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
	.chev { color: var(--muted); font-size: 20px; }
</style>
