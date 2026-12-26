<script lang="ts">
	/** Zwevende plusknop rechtsonder, boven de tabbalk: binnen bereik van de duim en altijd in beeld. */
	let { label, onclick }: { label: string; onclick: () => void } = $props();
</script>

<!-- Houdt onderaan ruimte vrij, zodat de knop nooit over de laatste regel blijft staan. -->
<div class="room" aria-hidden="true"></div>
<button {onclick} aria-label={label}>
	<svg aria-hidden="true" width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><path d="M12 5v14M5 12h14" /></svg>
</button>

<style>
	.room { height: 60px; }
	button {
		position: fixed; z-index: 9;
		right: max(calc(env(safe-area-inset-right) + 16px), calc(50vw - 264px));
		bottom: calc(var(--tabbar) + env(safe-area-inset-bottom) + 16px);
		width: 58px; height: 58px; border-radius: 18px; border: none;
		display: grid; place-items: center; cursor: pointer;
		background: var(--green); color: #fff;
		box-shadow: 0 4px 14px rgb(0 0 0 / 0.28);
	}
	button:active { transform: scale(0.95); }
	@media (prefers-color-scheme: dark) { button { color: #0d1f16; } }
	@media (prefers-reduced-motion: no-preference) { button { transition: transform 0.12s; } }
</style>
