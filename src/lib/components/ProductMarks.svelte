<script lang="ts">
	import { pantry } from '#lib/pantry.svelte.js';
	import type { Look } from '#lib/variants.js';
	import GrainMark from './GrainMark.svelte';
	import StoreDot from './StoreDot.svelte';

	/** Waaraan je twee alternatieven met dezelfde naam uit elkaar houdt: BIO, volkoren, en de winkel als die verschilt. */
	let { look, short = false }: { look: Look; /** Alleen het bolletje van de winkel, zonder naam. */ short?: boolean } = $props();
	const store = $derived(pantry.store(look.store));
</script>

{#if look.bio}{' '}<span class="bio" title="Biologisch">BIO</span>{/if}{#if look.whole}{' '}<GrainMark />{/if}{#if store}{' '}<span class="store" title={store.name}><StoreDot color={store.color} color2={store.color2} size={12} /><span class={{ 'sr-only': short }}>{store.name}</span></span>{/if}{#if look.extra}{' '}<span class="extra">{look.extra}</span>{/if}

<style>
	.bio { font-size: 11px; font-weight: 700; background: #e3f1d8; color: #2f5c12; padding: 2px 7px; border-radius: 999px; white-space: nowrap; vertical-align: 1px; }
	.store { display: inline-flex; align-items: center; gap: 4px; margin-left: 3px; font-size: 13.5px; font-weight: 400; color: var(--muted); white-space: nowrap; }
	.extra { font-size: 13.5px; font-weight: 400; color: var(--muted); }
</style>
