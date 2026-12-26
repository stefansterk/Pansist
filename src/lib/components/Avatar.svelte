<script lang="ts">
	import { kitchen } from '#lib/kitchen.svelte.js';
	/** Eerste letter van een huisgenoot in zijn eigen kleur. Zonder id: een vraagteken. */
	let { id = null, size = 24 }: { id?: string | null; size?: number } = $props();
	const m = $derived(id ? kitchen.member(id) : undefined);
</script>

<span class={['av', !m && 'q']} style="width: {size}px; height: {size}px; font-size: {Math.round(size * 0.46)}px; {m ? `background: ${kitchen.colorOf(m.id)}` : ''}" aria-hidden="true">{m ? m.name.slice(0, 1).toUpperCase() : '?'}</span>

<style>
	.av { display: inline-grid; place-items: center; flex-shrink: 0; border-radius: 50%; color: #fff; font-weight: 700; line-height: 1; border: 1.5px solid var(--card); box-sizing: border-box; }
	.q { background: none; border: 1.5px dashed var(--muted); color: var(--muted); }
</style>
