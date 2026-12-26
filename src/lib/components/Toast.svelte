<script lang="ts">
	import { toast } from '#lib/toast.svelte.js';

	// Als popover in de bovenste laag, zodat de melding ook boven een geopend venster zichtbaar is.
	let el: HTMLDivElement | undefined = $state();
	$effect(() => {
		if (!el || !('showPopover' in el)) return;
		try {
			if (toast.message) {
				if (el.matches(':popover-open')) el.hidePopover();
				el.showPopover();
			} else if (el.matches(':popover-open')) el.hidePopover();
		} catch {
			/* oudere browser: gewone weergave */
		}
	});
</script>

<div bind:this={el} popover="manual" class="wrap" aria-live="polite">
	{#if toast.message}<div class={['toast', toast.kind]} role="status"><span>{toast.message}</span>{#if toast.action}<button onclick={() => { const a = toast.action; toast.message = ''; a?.run(); }}>{toast.action.label}</button>{/if}</div>{/if}
</div>

<style>
	.wrap { position: fixed; inset: auto 0 calc(var(--tabbar) + env(safe-area-inset-bottom) + 12px) 0; margin: 0 auto; width: fit-content; max-width: calc(100vw - 32px); border: none; padding: 0; background: transparent; overflow: visible; pointer-events: none; }
	.toast button { pointer-events: auto; border: none; background: none; color: inherit; font-weight: 700; text-decoration: underline; min-height: 32px; padding: 0 2px; cursor: pointer; flex-shrink: 0; }
	.toast { display: flex; align-items: center; gap: 14px; max-width: 520px; background: var(--ink); color: var(--bg); padding: 12px 16px; border-radius: 14px; font-size: 14px; line-height: 1.4; box-shadow: 0 6px 24px rgba(0, 0, 0, 0.2); }
	.toast.warn { background: #8a5300; color: #fff; }
</style>
