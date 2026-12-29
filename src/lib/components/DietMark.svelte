<script lang="ts">
	import { dietName, type Diet } from '../types';
	/** Dieet van een gerecht of product: plantje voor plantaardig, eitje voor vegetarisch, visje voor vis en kippenbout voor vlees. */
	let { diet, plain = false, icon = false }: { diet: Diet; /** Kleur van de omgeving, bijvoorbeeld in een knop. */ plain?: boolean; /** Alleen het icoontje; de naam blijft voor de schermlezer. */ icon?: boolean } = $props();
	const veg = $derived(diet === 'vegan' || diet === 'vega');
</script>

<span class={['dm', veg && !plain && 'veg', icon && 'solo']} title={icon ? dietName(diet) : undefined}><svg aria-hidden="true" width={icon ? 16 : 14} height={icon ? 16 : 14} viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">{#if diet === 'vegan'}<path d="M12 21v-8M12 13c0-4-3-6.5-7.5-6.5 0 4 3 6.5 7.5 6.5zM12 11c0-3.5 2.6-6 6.8-6 0 3.6-2.6 6-6.8 6z" />{:else if diet === 'vega'}<path d="M12 3c-3.6 0-6.5 5.4-6.5 10a6.5 6.5 0 0 0 13 0C18.5 8.4 15.6 3 12 3z" />{:else if diet === 'vis'}<path d="M2 12c3.5-7 11-7.5 15-1.5L22 6v12l-5-4.5C13 19.5 5.5 19 2 12zM7.5 11h.01" />{:else}<path d="M8.8 15.2C6 10 9 2.8 15 2.8c3.6 0 6.2 2.6 6.2 6.2 0 6-7.2 9-12.4 6.2zM8.8 15.2l-3.6 3.6M3.8 17.7a.7.7 0 1 0 .01 0zM6.3 20.2a.7.7 0 1 0 .01 0z" />{/if}</svg>{#if icon}<span class="sr-only">{dietName(diet)}</span>{:else}{dietName(diet)}{/if}</span>

<style>
	.dm { white-space: nowrap; }
	.veg { color: var(--green-ink); font-weight: 600; }
	svg { vertical-align: -2px; margin-right: 3px; }
	.solo svg { vertical-align: -3px; margin-right: 1px; }
</style>
