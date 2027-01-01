<script lang="ts">
	import { controls } from '#lib/controls.svelte.js';
	/** De plusknop: in de balk onderin, of zwevend boven de tabbalk. Links of rechts, wat iemand zelf kiest. */
	let { label, onclick, icon = 'plus', away = false }: { label: string; onclick: () => void; icon?: 'plus' | 'ai'; /** Even weg, bijvoorbeeld tijdens het slepen. Bij scrollen gebeurt dat vanzelf. */ away?: boolean } = $props();

	// Tijdens het scrollen gaat de knop even weg, zodat hij nooit over de lijst hangt.
	let scrolling = $state(false);
	let timer: ReturnType<typeof setTimeout> | undefined;
	function onscroll() {
		scrolling = true;
		clearTimeout(timer);
		timer = setTimeout(() => (scrolling = false), 500);
	}
	$effect(() => () => clearTimeout(timer));
</script>

<svelte:window {onscroll} />

<!-- Houdt onderaan ruimte vrij, zodat de knop nooit over de laatste regel blijft staan. -->
{#if !controls.low}<div class="room" aria-hidden="true"></div>{/if}
<button {onclick} aria-label={label} class={{ inbar: controls.low, left: controls.left, away: !controls.low && (away || scrolling) }}>
	{#if icon === 'ai'}
		<svg aria-hidden="true" width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M20 11.5a7.5 7.5 0 0 1-10.8 6.7L4.5 19.5l1.3-4.4A7.5 7.5 0 0 1 12.5 4" /><path d="M18 2.5l.9 2.6 2.6.9-2.6.9L18 9.5l-.9-2.6-2.6-.9 2.6-.9z" fill="currentColor" stroke-width="1" /></svg>
	{:else}
	<svg aria-hidden="true" width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><path d="M12 5v14M5 12h14" /></svg>
	{/if}
</button>

<style>
	.room { height: 60px; }
	button {
		position: fixed; z-index: 9;
		right: max(calc(env(safe-area-inset-right) + 16px), calc(50vw - 264px));
		bottom: calc(var(--tabbar) + var(--timers) + env(safe-area-inset-bottom) + 16px);
		width: 58px; height: 58px; border-radius: 18px; border: none;
		display: grid; place-items: center; cursor: pointer;
		background: var(--green); color: #fff;
		box-shadow: 0 4px 14px rgb(0 0 0 / 0.28);
	}
	button.left { right: auto; left: max(calc(env(safe-area-inset-left) + 16px), calc(50vw - 264px)); }
	button.inbar { position: static; flex-shrink: 0; width: 54px; height: 50px; border-radius: 15px; box-shadow: none; }
	.away { opacity: 0; pointer-events: none; }
	button:active { transform: scale(0.95); }
	@media (prefers-color-scheme: dark) { button { color: #0d1f16; } }
	@media (prefers-reduced-motion: no-preference) { button { transition: transform 0.12s, opacity 0.15s; } }
</style>
