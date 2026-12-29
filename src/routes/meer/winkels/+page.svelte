<script lang="ts">
	import BackLink from '#lib/components/BackLink.svelte';
	import { resolve } from '$app/paths';
	import { auth } from '#lib/auth.svelte.js';
	import StoresCard from '#lib/components/StoresCard.svelte';
</script>

<svelte:head><title>Winkels en bezorging · Pansist</title></svelte:head>

<main class="page stack">
	<BackLink href={resolve('/meer')} label="Meer" />
	<h1>Winkels en bezorging</h1>
	{#if auth.member}<StoresCard showTitle={false} />{/if}
</main>

