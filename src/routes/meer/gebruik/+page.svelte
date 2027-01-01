<script lang="ts">
	import { resolve } from '$app/paths';
	import { auth } from '#lib/auth.svelte.js';
	import { kitchen } from '#lib/kitchen.svelte.js';
	import { pantry } from '#lib/pantry.svelte.js';
	import BackLink from '#lib/components/BackLink.svelte';
	import Loading from '#lib/components/Loading.svelte';
	import UseMode from '#lib/components/UseMode.svelte';

	$effect(() => {
		if (auth.member) {
			pantry.load();
			kitchen.load();
		}
	});
</script>

<svelte:head><title>Wat gebruiken jullie? · Pansist</title></svelte:head>

<main class="page stack">
	<BackLink href={resolve('/meer')} label="Meer" />
	<h1>Wat gebruiken jullie?</h1>
	<p class="sub" style="margin: 0">Geldt voor het hele huishouden. Je kunt altijd wisselen: wat je uitzet verdwijnt uit beeld, maar wordt niet gewist.</p>
	{#if auth.member}{#if kitchen.loaded && pantry.loaded}<UseMode />{:else}<Loading />{/if}{/if}
</main>
