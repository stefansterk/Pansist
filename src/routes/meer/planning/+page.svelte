<script lang="ts">
	import { resolve } from '$app/paths';
	import { auth } from '#lib/auth.svelte.js';
	import PlanningSettings from '#lib/components/PlanningSettings.svelte';
</script>

<svelte:head><title>Koken en planning · Pansist</title></svelte:head>

<main class="page stack">
	<a class="back" href={resolve('/meer')}>‹ Meer</a>
	<h1>Koken en planning</h1>
	{#if auth.member}<PlanningSettings showTitle={false} />{/if}
</main>

<style>
	.back { text-decoration: none; font-weight: 600; min-height: 40px; display: inline-flex; align-items: center; }
</style>
