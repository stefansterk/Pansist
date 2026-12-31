<script lang="ts">
	/** Klein tandwiel naast de titel: de instellingen die bij deze pagina horen. Zonder rand, want je gebruikt het niet elke dag. */
	let { label, onclick }: { label: string; onclick: () => void } = $props();
</script>

<button {onclick} aria-label={label} title={label}><svg aria-hidden="true" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="3.1" /><path d="M10.3 3.2h3.4l.5 2.4 1.9 1.1 2.3-.8 1.7 3-1.8 1.6v2.2l1.8 1.6-1.7 3-2.3-.8-1.9 1.1-.5 2.4h-3.4l-.5-2.4-1.9-1.1-2.3.8-1.7-3 1.8-1.6v-2.2L3.9 8.9l1.7-3 2.3.8 1.9-1.1z" /></svg></button>

<style>
	button { width: 44px; height: 44px; flex-shrink: 0; margin-right: -10px; display: grid; place-items: center; padding: 0; border: none; background: none; color: var(--ink); cursor: pointer; }
</style>
