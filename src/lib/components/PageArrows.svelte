<script lang="ts">
	import { goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { heading, slide } from '#lib/swipe.svelte.js';
	import type { TABS } from '#lib/tabs.js';

	/** Op de pc: knoppen naast de pagina, en de pijltjestoetsen, om naar de pagina ernaast te gaan. */
	let { tabs, at }: { tabs: (typeof TABS)[number][]; at: number } = $props();
	/** Is de beweging al bezig, dan telt waar je naartoe gaat. */
	const now = $derived(heading.to ? tabs.findIndex((t) => t.href === heading.to) : at);
	const prev = $derived(tabs[now - 1]);
	const next = $derived(tabs[now + 1]);

	function step(dir: -1 | 1) {
		const to = dir === 1 ? next : prev;
		if (to && !slide.to(to.href)) goto(resolve(to.href));
	}
	function key(e: KeyboardEvent) {
		if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
		if (e.defaultPrevented || e.repeat || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey || document.querySelector('dialog[open]')) return;
		// In een invoerveld verplaatsen de pijltjes de cursor. Een aangevinkt vakje doet er niets mee.
		if (e.target instanceof Element && e.target.closest('input:not([type=checkbox]), textarea, select, [contenteditable]')) return;
		e.preventDefault();
		step(e.key === 'ArrowRight' ? 1 : -1);
	}
</script>

<svelte:window onkeydown={key} />

{#snippet arrow(dir: -1 | 1, label: string)}
	<button class={dir === 1 ? 'next' : 'prev'} aria-label={`Naar ${label}`} title={`${label} (${dir === 1 ? '→' : '←'})`} onclick={() => step(dir)}>
		<svg aria-hidden="true" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d={dir === 1 ? 'M9 5l7 7-7 7' : 'M15 5l-7 7 7 7'} /></svg>
	</button>
{/snippet}
{#if prev}{@render arrow(-1, prev.label)}{/if}
{#if next}{@render arrow(1, next.label)}{/if}

<style>
	button { display: none; }
	/* Alleen met een muis en genoeg ruimte naast de pagina; op de telefoon veeg je. */
	@media (min-width: 760px) and (hover: hover) and (pointer: fine) {
		button {
			position: fixed; top: calc(50% - var(--tabbar) / 2 - 24px); z-index: 10; display: grid; place-items: center;
			width: 48px; height: 48px; padding: 0; border-radius: 50%; cursor: pointer;
			background: var(--card); color: var(--muted); border: 1px solid var(--line);
		}
		button:hover { color: var(--green); border-color: var(--green); }
		.prev { left: calc(50% - 280px - 72px); }
		.next { right: calc(50% - 280px - 72px); }
	}
</style>
