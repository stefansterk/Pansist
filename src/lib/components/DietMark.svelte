<script lang="ts">
	import { dietName, type Diet } from '../types';
	/** Dieet van een gerecht of product: plantje voor plantaardig, eitje voor vegetarisch. Vis en vlees staan er zonder icoon. */
	let { diet, plain = false, icon = false }: { diet: Diet; /** Kleur van de omgeving, bijvoorbeeld in een knop. */ plain?: boolean; /** Alleen het icoontje; de naam blijft voor de schermlezer. */ icon?: boolean } = $props();
	const veg = $derived(diet === 'vegan' || diet === 'vega');
</script>

<span class={['dm', veg && !plain && 'veg', veg && icon && 'solo']} title={veg && icon ? dietName(diet) : undefined}>{#if veg}<svg aria-hidden="true" width={icon ? 16 : 14} height={icon ? 16 : 14} viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">{#if diet === 'vegan'}<path d="M12 21v-8M12 13c0-4-3-6.5-7.5-6.5 0 4 3 6.5 7.5 6.5zM12 11c0-3.5 2.6-6 6.8-6 0 3.6-2.6 6-6.8 6z" />{:else}<path d="M12 3c-3.6 0-6.5 5.4-6.5 10a6.5 6.5 0 0 0 13 0C18.5 8.4 15.6 3 12 3z" />{/if}</svg>{/if}{#if veg && icon}<span class="sr-only">{dietName(diet)}</span>{:else}{dietName(diet)}{/if}</span>

<style>
	.dm { white-space: nowrap; }
	.veg { color: var(--green-ink); font-weight: 600; }
	svg { vertical-align: -2px; margin-right: 3px; }
	.solo svg { vertical-align: -3px; margin-right: 1px; }
</style>
