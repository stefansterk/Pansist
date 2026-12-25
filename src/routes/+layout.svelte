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
	import Logo from '#lib/components/Logo.svelte';
	import Toast from '#lib/components/Toast.svelte';

	let { children } = $props();

	// Pagina's die je zonder huishouden mag zien.
	const open = ['/login', '/start', '/doe-mee', '/privacy'].map((p) => resolve(p as '/login'));
	const isOpen = $derived(open.some((p) => page.url.pathname.startsWith(p)));
	const inApp = $derived(!isOpen);

	onMount(() => {
		auth.init();
		// Bij wegklikken de laatste stand bewaren, voor gebruik zonder internet.
		const save = () => {
			if (document.visibilityState === 'hidden') {
				pantry.snapshot();
				kitchen.snapshot();
				shopping.snapshot();
			}
		};
		document.addEventListener('visibilitychange', save);
		return () => document.removeEventListener('visibilitychange', save);
	});

	$effect(() => {
		if (!auth.ready || !isConfigured || isOpen) return;
		if (!auth.session) goto(resolve('/login'), { replaceState: true });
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
