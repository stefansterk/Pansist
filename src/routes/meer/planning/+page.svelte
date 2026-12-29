<script lang="ts">
	import BackLink from '#lib/components/BackLink.svelte';
	import { resolve } from '$app/paths';
	import { auth } from '#lib/auth.svelte.js';
	import PlanningSettings from '#lib/components/PlanningSettings.svelte';
</script>

<svelte:head><title>Koken, planning en allergieën · Pansist</title></svelte:head>

<main class="page stack">
	<BackLink href={resolve('/meer')} label="Meer" />
	<h1>Koken, planning en allergieën</h1>
	{#if auth.member}<PlanningSettings showTitle={false} />{/if}
</main>

