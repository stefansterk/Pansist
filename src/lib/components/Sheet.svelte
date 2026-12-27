<script lang="ts">
	import type { Snippet } from 'svelte';
	/** bare: de inhoud tekent zelf de kop en de knoppen onderaan. onBack: terugknop; true = afgehandeld, dan blijft het venster open. */
	let { open = $bindable(false), title, bare = false, onBack, children }: { open?: boolean; title: string; bare?: boolean; onBack?: () => boolean; children: Snippet } = $props();
	let dialog: HTMLDialogElement | undefined = $state();
	$effect(() => {
		if (!dialog) return;
		if (open && !dialog.open) dialog.showModal();
		else if (!open && dialog.open) dialog.close();
	});
</script>

<dialog bind:this={dialog} onclose={() => (open = false)} oncancel={(e) => e.target === dialog && onBack?.() && e.preventDefault()} aria-label={title} onclick={(e) => e.target === dialog && (open = false)}>
	<div class={["inner", bare && "bare"]}>
		{#if !bare}<div class="bar">
			<h2>{title}</h2>
			<button type="button" class="close" onclick={() => (open = false)} aria-label="Sluiten">
				<svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M6 6l12 12M18 6L6 18" /></svg>
			</button>
		</div>{/if}
		{#if open}{@render children()}{/if}
	</div>
</dialog>

<style>
	dialog { border: none; padding: 0; margin: auto auto var(--kb, 0px); width: 100%; max-width: 560px; max-height: min(92dvh, calc(var(--seen, 100dvh) - 12px)); border-radius: 22px 22px 0 0; background: var(--bg); color: var(--ink); }
	dialog::backdrop { background: rgba(0, 0, 0, 0.45); }
	@media (min-width: 640px) { dialog { margin: auto; border-radius: 22px; } :global(.typing) dialog { margin-bottom: var(--kb, 0px); } }
	.inner { padding: 16px 16px calc(env(safe-area-inset-bottom) + 20px); }
	.inner.bare { padding: 0; }
	.bar { display: flex; align-items: center; justify-content: space-between; gap: 12px; margin-bottom: 12px; }
	.bar h2 { font-size: 20px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
	.close { width: 40px; height: 40px; flex-shrink: 0; border-radius: 50%; border: none; background: var(--card); color: var(--ink); display: grid; place-items: center; cursor: pointer; }
</style>
