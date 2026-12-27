<script lang="ts">
	/** Hart voor favoriet. Sterren zijn er alleen voor hoe lekker het was. */
	let { on = false, size = 20 }: { on?: boolean; size?: number } = $props();
</script>

<svg aria-hidden="true" width={size} height={size} viewBox="0 0 24 24" fill={on ? 'currentColor' : 'none'} stroke="currentColor" stroke-width="2" stroke-linejoin="round"><path d="M12 20.5s-8-4.8-8-10.6A4.4 4.4 0 0 1 12 7.2a4.4 4.4 0 0 1 8 2.7c0 5.8-8 10.6-8 10.6z" /></svg>

<style>
	svg { flex-shrink: 0; vertical-align: -0.12em; }
</style>
