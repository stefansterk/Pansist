<script lang="ts">
	import { resolve } from '$app/paths';
	import { auth } from '#lib/auth.svelte.js';
	import CalendarCard from '#lib/components/CalendarCard.svelte';
</script>

<svelte:head><title>Avondeten in je agenda · Pansist</title></svelte:head>

<main class="page stack">
	<a class="back" href={resolve('/meer')}>‹ Meer</a>
	<h1>Avondeten in je agenda</h1>
	{#if auth.member}<CalendarCard showTitle={false} />{/if}
</main>

<style>
	.back { text-decoration: none; font-weight: 600; min-height: 40px; display: inline-flex; align-items: center; }
</style>
