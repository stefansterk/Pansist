<script lang="ts">
	import { getContext, onMount, type Snippet } from 'svelte';
	import { PEEK } from '#lib/peek.js';
	import { controls } from '#lib/controls.svelte.js';

	/**
	 * Balk met de knoppen van een scherm, net boven de tabbalk: binnen bereik van de duim en op elk scherm op dezelfde plek.
	 * Zet de belangrijkste knop als laatste; wie de telefoon links vasthoudt, krijgt de volgorde omgekeerd.
	 */
	let { label, away = false, children }: { label: string; /** Even weg, bijvoorbeeld tijdens het slepen. */ away?: boolean; children: Snippet } = $props();
	// Voor een kopie van de pagina ernaast telt de balk niet mee.
	const copy = getContext(PEEK);
	onMount(() => {
		if (copy) return;
		controls.docks++;
		return () => controls.docks--;
	});
</script>

<div class={['dock', away && 'away']} role="group" aria-label={label}><div class={['row', controls.left && 'left']}>{@render children()}</div></div>

<style>
	.dock {
		position: fixed; left: 0; right: 0; bottom: calc(var(--tabbar) + env(safe-area-inset-bottom)); z-index: 9;
		padding: 7px max(12px, env(safe-area-inset-right)) 7px max(12px, env(safe-area-inset-left));
		background: color-mix(in srgb, var(--bg) 94%, transparent); backdrop-filter: blur(12px); border-top: 1px solid var(--line);
	}
	.away { opacity: 0; pointer-events: none; }
	.row { max-width: 536px; margin: 0 auto; display: flex; align-items: center; gap: 8px; }
	.row.left { flex-direction: row-reverse; }
	/* Typ je in de balk, dan staat hij net boven het toetsenbord. */
	:global(.typing) .dock { bottom: var(--kb, 0px); }
	.row :global(.dk) {
		min-width: 50px; min-height: 50px; flex-shrink: 0; display: inline-flex; align-items: center; justify-content: center; gap: 7px; padding: 0 12px;
		border: 1px solid var(--line); border-radius: 15px; background: var(--card); color: var(--ink); font: inherit; font-size: 15px; font-weight: 600; text-decoration: none; cursor: pointer; touch-action: pan-x pan-y;
	}
	.row :global(.dk.grow) { flex: 1; min-width: 0; }
	.row :global(.dk.on) { border-color: var(--green); background: var(--green-soft); color: var(--green-ink); }
	.row :global(.dk:disabled) { opacity: 0.55; cursor: default; }
	.row :global(.dk svg) { flex-shrink: 0; }
	.row :global(.input) { flex: 1; min-width: 0; min-height: 50px; border-radius: 15px; }
	@media (max-width: 359px) { .row { gap: 6px; } .row :global(.dk) { padding: 0 9px; min-width: 46px; font-size: 14px; } }
</style>
