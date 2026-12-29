<script lang="ts">
	/** Wat er aan een gerecht nog ontbreekt: 'link' = niet gekoppeld (gebroken schakel), 'price' = geen prijs (euroteken met streep). */
	let { kind, n = 0, label, size = 16 }: { kind: 'link' | 'price'; n?: number; label: string; size?: number } = $props();
</script>

<span class={['gap', kind]} title={label}><svg aria-hidden="true" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">{#if kind === 'link'}<path d="M9.5 14.5L6.5 17.5a3.5 3.5 0 0 1-5-5l4-4a3.5 3.5 0 0 1 4-.7M14.5 9.5l3-3a3.5 3.5 0 0 1 5 5l-4 4a3.5 3.5 0 0 1-4 .7M10 3v2.5M14 21v-2.5" />{:else}<path d="M19 6.2A7.5 7.5 0 0 0 7 12a7.5 7.5 0 0 0 12 5.8M3.5 10h9M3.5 14h9M21.5 2.5l-19 19" />{/if}</svg>{#if n}<span aria-hidden="true">{n}</span>{/if}<span class="sr-only">{label}</span></span>

<style>
	.gap { display: inline-flex; align-items: center; gap: 3px; white-space: nowrap; font-weight: 600; vertical-align: -3px; }
	.link { color: #8a5300; }
	.price { color: var(--muted); }
	@media (prefers-color-scheme: dark) { .link { color: var(--yellow); } }
</style>
