<script lang="ts">
	import type { Diet } from '../types';
	import DietMark from './DietMark.svelte';
	/** Begin van de regel onder een gerecht: dieet als icoontje vooraan, dan de tijd. */
	let { minutes, diets }: { minutes: number | null | undefined; diets: Diet[] } = $props();
</script>

{#each diets as d, i (d)}{i ? ' of ' : ''}<DietMark diet={d} icon />{/each}{#if minutes}{diets.length > 1 ? ' · ' : diets.length ? ' ' : ''}{minutes} min{/if}
