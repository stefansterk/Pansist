<script lang="ts">
	import type { Diet } from '../types';
	import DietMark from './DietMark.svelte';
	/** Begin van de regel onder een gerecht: dieet als icoontje vooraan, dan de tijd. Vlees en vis staan er als woord achter. */
	let { minutes, diets }: { minutes: number | null | undefined; diets: Diet[] } = $props();
	const veg = (d: Diet) => d === 'vegan' || d === 'vega';
	const lead = $derived(diets.length > 1 || (diets.length === 1 && veg(diets[0])));
</script>

{#if lead}{#each diets as d, i (d)}{i ? ' of ' : ''}<DietMark diet={d} icon />{/each}{#if minutes}{diets.length > 1 ? ' · ' : ' '}{/if}{/if}{minutes ? `${minutes} min` : ''}{#if !lead && diets.length}{minutes ? ' · ' : ''}<DietMark diet={diets[0]} />{/if}
