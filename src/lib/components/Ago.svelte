<script lang="ts">
	/** Klokje met het aantal dagen sinds de vorige keer. soon: korter geleden dan het huishouden wil. */
	let { days, soon = false, title }: { days: number; soon?: boolean; title?: string } = $props();
	const text = $derived(title ?? (days === 0 ? 'vandaag gegeten' : `${days} ${days === 1 ? 'dag' : 'dagen'} na de vorige keer`));
</script>

<span class={['ago', { soon }]} title={text}><svg aria-hidden="true" width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M3.5 12a8.5 8.5 0 1 0 2.7-6.2L3.5 8.3" /><path d="M3.5 3.5v4.8h4.8" /><path d="M12 7.5V12l3 2" /></svg><span aria-hidden="true">{days === 0 ? 'vandaag' : `${days}d`}</span><span class="sr-only">{text}</span></span>

<style>
	.ago { display: inline-flex; align-items: center; gap: 3px; white-space: nowrap; vertical-align: -2px; line-height: 1.2; }
	.soon { color: #8a5300; font-weight: 600; }
	@media (prefers-color-scheme: dark) { .soon { color: var(--yellow); } }
</style>
