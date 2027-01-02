<script lang="ts">
	import '../app.css';
	import { onMount } from 'svelte';
	import { version } from '$app/env';
	import { beforeNavigate, goto, preloadCode } from '$app/navigation';
	import { page } from '$app/state';
	import { resolve } from '$app/paths';
	import { auth } from '#lib/auth.svelte.js';
	import { isConfigured } from '#lib/supabase.js';
	import TabBar from '#lib/components/TabBar.svelte';
	import { pantry } from '#lib/pantry.svelte.js';
	import { kitchen } from '#lib/kitchen.svelte.js';
	import { shopping } from '#lib/shopping.svelte.js';
	import { ai } from '#lib/ai.svelte.js';
	import { cookSync } from '#lib/cookSync.js';
	import { resetStores } from '#lib/stores.js';
	import Logo from '#lib/components/Logo.svelte';
	import Toast from '#lib/components/Toast.svelte';
	import TimerBar from '#lib/components/TimerBar.svelte';
	import { tabsFor } from '#lib/tabs.js';
	import { watchSwipe } from '#lib/swipe.svelte.js';
	import { forget, outdated, pane, prepare, watchTouch } from '#lib/peek.js';
	import PageArrows from '#lib/components/PageArrows.svelte';
	import { forgetPlaces, places } from '#lib/places.js';
	import { newVersion, watchVersion } from '#lib/fresh.js';
	import { clock } from '#lib/clock.svelte.js';
	import { keepRound } from '#lib/round.js';
	import { controls } from '#lib/controls.svelte.js';
	import { watchKeyboard } from '#lib/keyboard.js';

	let { children } = $props();

	// Pagina's die je zonder huishouden mag zien.
	const open = ['/login', '/start', '/doe-mee', '/privacy'].map((p) => resolve(p as '/login'));
	const isOpen = $derived(open.some((p) => page.url.pathname.startsWith(p)));
	const inApp = $derived(!isOpen);

	// Een nieuwe versie staat klaar: de volgende pagina opent daar meteen in.
	beforeNavigate(({ to, willUnload, cancel }) => {
		if (tabAt >= 0 && !willUnload) {
			// Onthouden waar je was. Zocht je iets, dan hoort de plek bij die zoekopdracht en telt hij niet.
			const searching = [...document.querySelectorAll<HTMLInputElement>('input[type=search]')].some((i) => !i.closest('.naast') && i.value);
			places.scroll[tabs[tabAt].href] = searching ? 0 : window.scrollY;
			outdated(tabs[tabAt].href);
		}
		if (!newVersion() || willUnload || !to?.url) return;
		cancel();
		location.href = to.url.href;
	});

	// Onthouden bij welke winkel je bezig bent: sluit de telefoon de app, dan opent hij weer op die lijst.
	const mine = $derived(shopping.loaded ? shopping.openTrips.find((t) => !!auth.member && t.shoppers.includes(auth.member.id)) : undefined);
	$effect(() => { if (shopping.loaded && auth.member) keepRound(mine ?? null); });

	const tabs = $derived(tabsFor(auth.canEdit, kitchen.mode));
	const tabAt = $derived(tabs.findIndex((t) => page.url.pathname.replace(/\/$/, '') === resolve(t.href)));
	// Zodra de app er staat de andere pagina's klaarzetten, zodat ze bij de eerste tik of veeg meteen openen.
	$effect(() => {
		if (!auth.ready || !auth.member) return;
		const list = tabs.map((t) => resolve(t.href));
		const timer = setTimeout(() => list.forEach((t) => preloadCode(t as Parameters<typeof preloadCode>[0]).catch(() => {})), 600);
		return () => clearTimeout(timer);
	});

	// De pagina's ernaast klaarzetten voor het vegen, en verversen als er iets verandert.
	const data = $derived([pantry.products, pantry.batches, pantry.prices, pantry.stores, kitchen.plans, kitchen.ingredients, kitchen.recipes, kitchen.leftovers, kitchen.settings, shopping.items, shopping.trips, shopping.pending, controls.low, controls.left, auth.member]);
	$effect(() => {
		void data;
		outdated();
	});
	$effect(() => {
		void data;
		if (!auth.member || tabAt < 0 || !(pantry.loaded && kitchen.loaded)) return;
		const near = [tabs[tabAt + 1], tabs[tabAt - 1]].filter((t) => !!t).map((t) => t.href);
		prepare(near, tabs.filter((t, i) => i !== tabAt && !near.includes(t.href)).map((t) => t.href));
	});

	onMount(() => {
		auth.onSwitch = () => {
			resetStores();
			forget();
			forgetPlaces();
		};
		auth.init();
		// Bij wegklikken de laatste stand bewaren, voor gebruik zonder internet.
		let away = 0;
		const save = () => {
			if (document.visibilityState === 'visible') {
				// Even weg geweest, bijvoorbeeld in je AI-app: ophalen wat er intussen veranderd is.
				if (away && (ai.asked || Date.now() - away > 30_000) && navigator.onLine) {
					if (pantry.loaded) pantry.load(true);
					if (kitchen.loaded) kitchen.load(true);
					if (shopping.loaded) shopping.load(true);
				}
				// Ook als de telefoon de hele tijd dacht dat er internet was.
				shopping.flush();
				cookSync.wake();
				ai.asked = false;
				away = 0;
			} else {
				away = Date.now();
				pantry.snapshot();
				kitchen.snapshot();
				shopping.snapshot();
			}
		};
		document.addEventListener('visibilitychange', save);
		const online = () => cookSync.wake();
		window.addEventListener('online', online);
		// Kwam er net te weinig door, dan zo nu en dan opnieuw: de telefoon meldt niet dat het bereik weer goed is.
		const again = setInterval(() => { if (document.visibilityState !== 'visible') return; shopping.flush(); cookSync.wake(); if (pantry.unsure) pantry.load(true); if (kitchen.unsure) kitchen.load(true); }, 30_000);
		const stop = watchKeyboard();
		const stopClock = clock.start();
		const stopVersion = watchVersion(version, resolve('/'));
		const stopSwipe = watchSwipe(
			() => {
				if (tabAt < 0 || !auth.member) return null;
				return { at: tabAt, sides: tabs.map((t) => ({ href: t.href, pane: () => pane(t.href, t.head) })) };
			},
			async (href) => {
				const to = resolve(href as '/week');
				if (newVersion()) {
					// Herlaadt de app; tot die er is, blijft de laag staan.
					location.href = to;
					return new Promise(() => {});
				}
				const y = places.scroll[href as '/week'] ?? 0;
				await goto(to);
				if (y) window.scrollTo(0, y);
			}
		);
		const stopTouch = watchTouch();
		// iPhones negeren het verbod op zoomen soms; dit houdt knijpen ook daar tegen.
		const noZoom = (e: Event) => e.preventDefault();
		document.addEventListener('gesturestart', noZoom);
		return () => {
			document.removeEventListener('visibilitychange', save);
			window.removeEventListener('online', online);
			clearInterval(again);
			stop();
			stopClock();
			stopVersion();
			stopSwipe();
			stopTouch();
			document.removeEventListener('gesturestart', noZoom);
		};
	});

	// Samen koken: vinkjes en timers gelijk met de andere toestellen in huis.
	$effect(() => { if (auth.member && auth.session && auth.canEdit) cookSync.start(auth.member.household_id); });

	// Voor de vormgeving: waar staan de knoppen, en staat er nu een balk onderin?
	$effect(() => {
		const c = document.documentElement.classList;
		c.toggle('low', controls.low);
		c.toggle('left', controls.left);
		c.toggle('docked', controls.docks > 0);
	});

	$effect(() => {
		if (!auth.ready || !isConfigured || isOpen) return;
		if (!auth.session) goto(resolve('/login'), { replaceState: true });
		// Alleen lijst: de rest van de app is er voor deze persoon niet.
		else if (!auth.canEdit && !['/lijst', '/meer/huishouden', '/meer/bediening'].some((p) => page.url.pathname.startsWith(resolve(p as '/lijst'))) && page.url.pathname !== resolve('/meer')) goto(resolve('/lijst'), { replaceState: true });
		// Dit huishouden gebruikt de lijst niet, bijvoorbeeld na een oude link of snelkoppeling.
		else if (auth.canEdit && kitchen.loaded && !kitchen.listOn && page.url.pathname.startsWith(resolve('/lijst'))) goto(resolve('/week'), { replaceState: true });
	});
</script>

{#if !auth.ready}
	<div class="splash" aria-busy="true"><Logo height={40} /></div>
{:else}
	{#if !isConfigured && inApp}
		<div class="demo" role="status">Voorbeeldweergave: er is nog geen database gekoppeld.</div>
	{/if}
	{#if inApp && isConfigured && auth.session && !auth.member}
		<main class="page stack">
			<Logo height={34} />
			<h1>Nog geen huishouden</h1>
			<p>Je bent ingelogd als <strong>{auth.email}</strong>, maar je hoort nog niet bij een huishouden. Open de uitnodigingslink die je hebt gekregen, of vraag iemand uit je huishouden om je uit te nodigen.</p>
			<button class="btn" onclick={() => auth.signOut()}>Uitloggen</button>
		</main>
	{:else}
		{@render children()}
		{#if inApp && auth.member}<TimerBar />{/if}
		{#if inApp}<TabBar />{/if}
		{#if inApp && auth.member && tabAt >= 0}<PageArrows {tabs} at={tabAt} />{/if}
		<Toast />
	{/if}
{/if}

<style>
	.splash { min-height: 100dvh; display: grid; place-items: center; }
	.demo { background: var(--yellow); color: #13251d; font-size: 13px; font-weight: 600; text-align: center; padding: calc(env(safe-area-inset-top) + 6px) 12px 6px; }
</style>
