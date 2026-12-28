<script lang="ts">
	import { sorter } from '#lib/sorter.svelte.js';
	import type { Product } from '#lib/types.js';

	/** Handvat om een product binnen zijn groep te verslepen. De rij zelf heeft data-sort met het id. */
	let { set, product, onError }: { set: Product[]; product: Product; onError: (msg: string) => void } = $props();
	const at = $derived(set.findIndex((p) => p.id === product.id));
</script>

<button
	class="grip"
	aria-label={`${product.name}, plaats ${at + 1} van ${set.length}. Pijltje omhoog of omlaag verplaatst`}
	onpointerdown={(e) => sorter.grab(e, set, product.id, onError)}
	oncontextmenu={(e) => e.preventDefault()}
	onkeydown={(e) => { if (e.key === 'ArrowUp' || e.key === 'ArrowDown') { e.preventDefault(); sorter.step(set, product.id, e.key === 'ArrowUp' ? -1 : 1, onError); } }}
	onclick={(e) => { if (e.detail === 0) sorter.step(set, product.id, at ? -1 : 1, onError); }}
>
	<svg aria-hidden="true" width="18" height="18" viewBox="0 0 18 18" fill="currentColor"><circle cx="6" cy="4" r="1.6" /><circle cx="12" cy="4" r="1.6" /><circle cx="6" cy="9" r="1.6" /><circle cx="12" cy="9" r="1.6" /><circle cx="6" cy="14" r="1.6" /><circle cx="12" cy="14" r="1.6" /></svg>
</button>

<style>
	.grip { width: 44px; height: 44px; margin-left: -12px; margin-right: -6px; display: grid; place-items: center; flex-shrink: 0; border: none; border-radius: 12px; background: none; color: var(--muted); cursor: grab; touch-action: none; user-select: none; -webkit-touch-callout: none; }
	.grip:active { cursor: grabbing; color: var(--green); }
</style>
