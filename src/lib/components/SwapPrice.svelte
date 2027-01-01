<script lang="ts">
	import { shopping, type Line } from '#lib/shopping.svelte.js';
	import { kitchen } from '#lib/kitchen.svelte.js';
	import { pantry } from '#lib/pantry.svelte.js';
	import { fmtEuro, fmtQty } from '#lib/format.js';
	import type { Product } from '#lib/types.js';

	/** Een product als keuze in plaats van wat er op de lijst staat: naam, hoeveel je nodig hebt en wat dat kost. */
	let { line, product, storeId = null }: { line: Line; product: Product; storeId?: string | null } = $props();

	const s = $derived(shopping.swap(line, product, storeId));
	const at = $derived(s.price ? pantry.store(s.price.store_id)?.name : undefined);
	/** Prijs van een andere winkel dan waar je het haalt, of van een ander huishouden: een schatting. */
	const elsewhere = $derived(!!s.price && !!storeId && s.price.store_id !== storeId);
</script>

<span class="what">
	<span>{product.name}{product.brand ? ` · ${product.brand}` : ''}</span>
	<span class="how">{s.packs > 1 ? `${s.packs} × ` : ''}{fmtQty(product.unit, product.pack)}{#if s.price && at}{elsewhere ? ` · prijs van ${at}` : ` · ${at}`}{/if}{#if s.price?.is_offer}{' · '}<span class="deal">aanbieding</span>{/if}</span>
</span>
{#if s.price}<span class="cost">{elsewhere || s.price.seen ? '± ' : ''}{fmtEuro(s.price.price * s.packs)}{#if pantry.unitSay(product, s.price.price)}<span class="unit">{pantry.unitSay(product, s.price.price)}</span>{/if}</span>{:else if kitchen.pricesOn}<span class="none">geen prijs</span>{/if}

<style>
	.what { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 1px; padding: 8px 0; text-align: left; overflow-wrap: anywhere; font-weight: inherit; }
	.how { font-size: 13px; font-weight: 400; color: var(--muted); }
	.deal { font-weight: 700; color: #b06a00; }
	@media (prefers-color-scheme: dark) { .deal { color: var(--yellow); } }
	.cost { flex-shrink: 0; font-weight: 600; font-variant-numeric: tabular-nums; }
	.cost { text-align: right; }
	.unit { display: block; font-size: 13px; font-weight: 400; color: var(--muted); }
	.none { flex-shrink: 0; font-size: 13px; font-weight: 400; color: var(--muted); }
</style>
