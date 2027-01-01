<script lang="ts">
	import { MODES } from '#lib/useMode.js';
	import type { UseMode } from '#lib/types.js';

	/** De drie manieren om Pansist te gebruiken, als keuze. */
	let { value, onPick, disabled = false }: { value: UseMode; onPick: (mode: UseMode) => void; disabled?: boolean } = $props();
</script>

<div class="modes" role="radiogroup" aria-label="Wat gebruiken jullie?">
	{#each MODES as m (m.id)}
		<button type="button" role="radio" aria-checked={value === m.id} class={{ on: value === m.id }} onclick={() => onPick(m.id)} {disabled}>
			<span class="t">{m.name}</span><span class="s">{m.text}</span>
		</button>
	{/each}
</div>

<style>
	.modes { display: grid; gap: 10px; }
	.modes button { display: grid; gap: 3px; min-height: 72px; padding: 12px 16px; border: 2px solid var(--line); border-radius: var(--radius); background: var(--card); color: var(--ink); font: inherit; text-align: left; cursor: pointer; }
	.modes button.on { border-color: var(--green); }
	.t { font-weight: 600; }
	.on .t { color: var(--green-ink); }
	.s { font-size: 14px; line-height: 1.4; color: var(--muted); }
</style>
