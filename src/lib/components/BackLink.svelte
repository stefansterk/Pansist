<script lang="ts">
	import type { Snippet } from 'svelte';
	import { controls } from '#lib/controls.svelte.js';
	import Dock from './Dock.svelte';

	/** Terug naar het vorige scherm: bovenaan, of onderin binnen bereik van de duim. children: andere knoppen van dit scherm. */
	let { href, label, children }: { href: string; label: string; children?: Snippet } = $props();
</script>

{#if controls.low}
	<Dock label="Knoppen van dit scherm">
		{#if children}<div class="more">{@render children()}</div>{/if}
		<a class={['dk', !children && 'grow']} {href}><span aria-hidden="true">‹</span> {label}</a>
	</Dock>
{:else}
	<a class="back" {href}>‹ {label}</a>
{/if}

<style>
	.back { text-decoration: none; font-weight: 600; min-height: 40px; display: inline-flex; align-items: center; align-self: flex-start; }
	.more { flex: 1; min-width: 0; }
</style>
