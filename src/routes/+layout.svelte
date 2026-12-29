<script lang="ts">
	import '../app.css';
	import { onMount } from 'svelte';
	import { goto } from '$app/navigation';
	import { page } from '$app/state';
	import { resolve } from '$app/paths';
	import { auth } from '#lib/auth.svelte.js';
	import { isConfigured } from '#lib/supabase.js';
	import TabBar from '#lib/components/TabBar.svelte';
	import { pantry } from '#lib/pantry.svelte.js';
	import { kitchen } from '#lib/kitchen.svelte.js';
	import { shopping } from '#lib/shopping.svelte.js';
	import { ai } from '#lib/ai.svelte.js';
	import { resetStores } from '#lib/stores.js';
	import Logo from '#lib/components/Logo.svelte';
	import Toast from '#lib/components/Toast.svelte';
	import { controls } from '#lib/controls.svelte.js';
	import { watchKeyboard } from '#lib/keyboard.js';

	let { children } = $props();

	// Pagina's die je zonder huishouden mag zien.
	const open = ['/login', '/start', '/doe-mee', '/privacy'].map((p) => resolve(p as '/login'));
	const isOpen = $derived(open.some((p) => page.url.pathname.startsWith(p)));
	const inApp = $derived(!isOpen);

	onMount(() => {
		auth.onSwitch = resetStores;
		auth.init();
		// Bij wegklikken de laatste stand bewaren, voor gebruik zonder internet.
		let away = 0;
		const save = () => {
			if (document.visibilityState === 'visible') {
				// Even weg geweest, bijvoorbeeld in je AI-app: ophalen wat er intussen veranderd is.
				if (away && (ai.asked || Date.now() - away > 30_000) && navigator.onLine) {
					if (pantry.loaded) pantry.load(true);
					if (kitchen.loaded) kitchen.load(true);
					if (shopping.loaded && !shopping.pending.length) shopping.load(true);
				}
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
		const stop = watchKeyboard();
		return () => {
			document.removeEventListener('visibilitychange', save);
			stop();
		};
	});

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
		{#if inApp}<TabBar />{/if}
		<Toast />
	{/if}
{/if}

<style>
	.splash { min-height: 100dvh; display: grid; place-items: center; }
	.demo { background: var(--yellow); color: #13251d; font-size: 13px; font-weight: 600; text-align: center; padding: calc(env(safe-area-inset-top) + 6px) 12px 6px; }
</style>
