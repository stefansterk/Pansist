<script lang="ts">
	import BackLink from '#lib/components/BackLink.svelte';
	import { resolve } from '$app/paths';
	import { auth } from '#lib/auth.svelte.js';
	import CalendarCard from '#lib/components/CalendarCard.svelte';
</script>

<svelte:head><title>Avondeten in je agenda · Pansist</title></svelte:head>

<main class="page stack">
	<BackLink href={resolve('/meer')} label="Meer" />
	<h1>Avondeten in je agenda</h1>
	{#if auth.member}<CalendarCard showTitle={false} />{/if}
</main>

