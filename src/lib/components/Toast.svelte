<script lang="ts">
	import { toast } from '#lib/toast.svelte.js';

	// Als popover in de bovenste laag, zodat de melding ook boven een geopend venster zichtbaar is.
	// Zolang er een venster open is, kun je alleen daarbinnen tikken; daarom hangt de melding dan in dat venster.
	let el: HTMLDivElement | undefined = $state();
	let home: HTMLElement | null = null;
	function show() {
		if (!el || !('showPopover' in el)) return;
		try {
			if (el.matches(':popover-open')) el.hidePopover();
			if (!toast.message) return;
			home ??= el.parentElement;
			const host = [...document.querySelectorAll<HTMLDialogElement>('dialog:modal')].pop() ?? home;
			if (host && el.parentElement !== host) host.append(el);
			el.showPopover();
		} catch {
			/* oudere browser: gewone weergave */
		}
	}
	$effect(show);
	// Een venster dat open- of dichtgaat, mag de melding niet meenemen.
	$effect(() => {
		const again = () => toast.message && requestAnimationFrame(show);
		document.addEventListener('close', again, true);
		return () => {
			document.removeEventListener('close', again, true);
			el?.remove();
		};
	});
</script>

<div bind:this={el} popover="manual" class="wrap" aria-live="polite">
	{#if toast.message}<div class={['toast', toast.kind]} role="status"><span>{toast.message}</span>{#each [toast.action, toast.second] as a, i (i)}{#if a}<button onclick={() => { toast.message = ''; a.run(); }}>{a.label}</button>{/if}{/each}</div>{/if}
</div>

<style>
	.wrap { position: fixed; inset: auto 0 calc(max(var(--tabbar) + var(--dock) + var(--timers), var(--kb, 0px)) + env(safe-area-inset-bottom) + 12px) 0; margin: 0 auto; width: fit-content; max-width: calc(100vw - 32px); border: none; padding: 0; background: transparent; overflow: visible; pointer-events: none; }
	.toast button { pointer-events: auto; border: none; background: none; color: inherit; font-weight: 700; text-decoration: underline; min-height: 32px; padding: 0 2px; cursor: pointer; flex-shrink: 0; }
	.toast { display: flex; align-items: center; gap: 14px; max-width: 520px; background: var(--ink); color: var(--bg); padding: 12px 16px; border-radius: 14px; font-size: 14px; line-height: 1.4; box-shadow: 0 6px 24px rgba(0, 0, 0, 0.2); }
	.toast.warn { background: #8a5300; color: #fff; }
</style>
