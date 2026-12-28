<script lang="ts">
	/** Karretje met het aantal producten dat nog gehaald moet worden voor een gerecht. Zelfde kar als bij Lijst onderin. */
	let { n = 0, size = 16 }: { n?: number; size?: number } = $props();
</script>

<span class="cart" role={n ? 'img' : undefined} aria-hidden={n ? undefined : 'true'} aria-label={n ? `nog ${n} ${n === 1 ? 'product' : 'producten'} halen` : undefined}><svg aria-hidden="true" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 5h2l2.5 11h11L21 8H7M10 20h.01M18 20h.01" /></svg>{#if n}{n}{/if}</span>

<style>
	.cart { display: inline-flex; align-items: center; gap: 3px; vertical-align: -2px; white-space: nowrap; color: #8a5300; font-weight: 600; }
	@media (prefers-color-scheme: dark) { .cart { color: var(--yellow); } }
</style>
