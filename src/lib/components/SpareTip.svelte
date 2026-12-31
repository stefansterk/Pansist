<script lang="ts">
	import type { Surplus } from '#lib/finishUp.js';
	import { daysUntil, fmtAmount, fmtDate } from '#lib/format.js';
	import { pantry } from '#lib/pantry.svelte.js';

	/** Er blijft iets over dat daarna niet meer opgaat. Past het erbij, dan kan het er met één tik in. */
	let { s, on, after = false, other = false, onToggle }: { s: Surplus & { product_id: string }; on: boolean; /** Bij het afboeken: het eten is al klaar. */ after?: boolean; /** Het is een vervanger van het ingrediënt erboven. */ other?: boolean; onToggle: () => void } = $props();

	const p = $derived(pantry.product(s.product_id));
	const amount = $derived(p ? `${fmtAmount(p, Math.round(s.rest * 100) / 100).replace(/ st$/, '')}${other ? ` ${p.name}` : ''}` : '');
	const left = $derived(daysUntil(s.until));
	const day = $derived(left <= 0 ? 'vandaag' : left === 1 ? 'morgen' : fmtDate(s.until));
</script>

{#if p}
	<div class={['spare', on && 'on']}>
		{#if on}
			<span class="tx"><strong>{after ? `Met de laatste ${amount} erbij` : `${amount} erbij, dan is het op`}</strong></span>
			<button onclick={onToggle}>Toch niet</button>
		{:else}
			<span class="tx"><strong>{s.add && !after ? `Nog ${amount}, maak gelijk op` : `Er blijft ${amount} over`}</strong><span>{s.opened ? `Open goed tot ± ${day}` : `Goed t/m ${day}`}, niet gepland</span></span>
			{#if s.add}<button onclick={onToggle} aria-label={`${p.name}: ${after ? 'ook gebruikt' : 'alles erin'}`}>{after ? 'Ook gebruikt' : 'Alles erin'}</button>{/if}
		{/if}
	</div>
{/if}

<style>
	.spare { display: flex; align-items: center; gap: 10px; padding: 8px 8px 8px 12px; border-radius: 12px; background: var(--bg); background: color-mix(in srgb, var(--amber) 12%, var(--card)); color: var(--ink); font-size: 14px; line-height: 1.4; }
	.spare.on { background: none; border: 1px solid var(--line); }
	.tx { flex: 1; min-width: 0; }
	.tx strong { display: block; font-weight: 600; }
	button { flex-shrink: 0; min-height: 44px; padding: 0 12px; border: 1px solid var(--line); border-radius: 12px; background: var(--card); color: var(--green-ink); font: inherit; font-weight: 600; cursor: pointer; }
</style>
