<script lang="ts">
	import type { Snippet } from 'svelte';
	import Dock from './Dock.svelte';

	/** Zoeken en filteren onderin beeld. top: het begin van de lijst; daar staan de beste resultaten. */
	let { q = $bindable(''), open = $bindable(false), placeholder, active = '', filter = true, top, children }: { q?: string; /** Het filtervenster. */ open?: boolean; placeholder: string; /** Naam van het filter dat aan staat. */ active?: string; /** Is er iets te filteren? */ filter?: boolean; top?: HTMLElement; children?: Snippet } = $props();

	function typed() {
		if (!top) return;
		const y = top.getBoundingClientRect().top + window.scrollY - 60;
		if (window.scrollY > y) window.scrollTo({ top: Math.max(0, y) });
	}
</script>

<Dock label="Zoeken en filteren">
	<input class="input" type="search" enterkeyhint="search" {placeholder} aria-label={placeholder} bind:value={q} oninput={typed} onkeydown={(e) => e.key === 'Enter' && e.currentTarget.blur()} />
	{#if filter}<button class={['dk', active && 'on']} onclick={() => (open = true)} aria-label={active ? `Filter: ${active}` : 'Filter'} aria-haspopup="dialog">
		<svg aria-hidden="true" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M4 7h16M7 12h10M10 17h4" /></svg>
		{#if active}<span class="nm">{active}</span>{/if}
	</button>{/if}
	{@render children?.()}
</Dock>

<style>
	.nm { max-width: 84px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
	@media (max-width: 359px) { .nm { display: none; } }
</style>
