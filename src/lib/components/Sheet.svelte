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
		<!-- Knoppen onderin: sluiten kan dan zonder naar boven te reiken. Heeft het venster zelf al zulke knoppen, dan blijft deze weg. -->
		{#if !bare}<div class="foot"><button type="button" class="btn" onclick={() => (open = false)}>Sluiten</button></div>{/if}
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
	.foot { display: none; }
	:global(.left) .bar { flex-direction: row-reverse; }
	:global(.left) .bar h2 { flex: 1; }
	:global(.low) dialog { max-height: min(84dvh, calc(var(--seen, 100dvh) - 12px)); }
	:global(.low) .inner:not(.bare):not(:has(:global(.savebar), :global(.closes))) { padding-bottom: 0; }
	:global(.low) .inner:not(:has(:global(.savebar), :global(.closes))) > .foot { position: sticky; bottom: 0; z-index: 4; display: block; margin: 14px -16px 0; padding: 8px 16px calc(env(safe-area-inset-bottom) + 10px); background: var(--bg); border-top: 1px solid var(--line); }
	:global(.low) .inner:not(:has(:global(.savebar), :global(.closes))) .close { display: none; }
	/* Een eigen sluitknop in het venster (klasse closes) vervangt het kruisje bovenin. */
	:global(.low) .inner:has(:global(.closes)) .close { display: none; }
	:global(.low) .inner :global(.stack > .closes) { position: sticky; bottom: calc(env(safe-area-inset-bottom) + 10px); z-index: 4; box-shadow: 0 0 0 8px var(--bg); }
	:global(.low.typing) .inner > .foot { position: static !important; }
	.foot .btn { width: 100%; }
	.close { width: 40px; height: 40px; flex-shrink: 0; border-radius: 50%; border: none; background: var(--card); color: var(--ink); display: grid; place-items: center; cursor: pointer; }
</style>
