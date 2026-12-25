<script lang="ts">
	import { goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { isConfigured } from '#lib/supabase.js';
	import Logo from '#lib/components/Logo.svelte';
	import CodeLogin from '#lib/components/CodeLogin.svelte';
</script>

<svelte:head><title>Inloggen · Pansist</title></svelte:head>

<main class="auth">
	<div class="head"><Logo height={56} /></div>
	<div class="card stack">
		<h1>Inloggen</h1>
		{#if isConfigured}
			<CodeLogin onDone={() => goto(resolve('/week'), { replaceState: true })} />
		{:else}
			<div class="note">Er is nog geen database gekoppeld, dus inloggen kan nog niet. Je kunt de app wel alvast bekijken.</div>
			<a class="btn primary block" href={resolve('/week')}>Bekijk de app</a>
		{/if}
	</div>
	<p class="sub center">Nog geen account? Je hebt een uitnodiging nodig van iemand uit je huishouden.<br /><a href={resolve('/privacy')}>Privacyverklaring</a></p>
</main>

<style>
	.auth { max-width: 420px; margin: 0 auto; padding: calc(env(safe-area-inset-top) + 48px) 16px 32px; display: flex; flex-direction: column; gap: 20px; }
	.head { display: flex; justify-content: center; padding-bottom: 8px; }
	.center { text-align: center; }
</style>
