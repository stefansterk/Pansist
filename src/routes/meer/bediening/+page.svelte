<script lang="ts">
	import { resolve } from '$app/paths';
	import BackLink from '#lib/components/BackLink.svelte';
	import { controls, type Hand, type Place } from '#lib/controls.svelte.js';

	const PLACES: { id: Place; name: string; sub: string }[] = [
		{ id: 'onder', name: 'Onderaan', sub: 'Binnen bereik van je duim' },
		{ id: 'boven', name: 'Bovenaan', sub: 'Meer ruimte voor de lijst' }
	];
	const HANDS: { id: Hand; name: string; sub: string }[] = [
		{ id: 'links', name: 'Links', sub: 'Voor je linkerduim' },
		{ id: 'rechts', name: 'Rechts', sub: 'Voor je rechterduim' }
	];
</script>

<svelte:head><title>Plek van de knoppen · Pansist</title></svelte:head>

{#snippet phone(place: Place, hand: Hand)}
	<svg class="phone" aria-hidden="true" width="64" height="112" viewBox="0 0 64 112">
		<rect x="1" y="1" width="62" height="110" rx="10" fill="var(--bg)" stroke="var(--line)" stroke-width="2" />
		<g fill="var(--line)">
			{#each place === 'onder' ? [12, 24, 36, 48, 60] : [30, 42, 54, 66, 78] as y (y)}<rect x="8" {y} width={y % 24 ? 48 : 38} height="6" rx="3" />{/each}
			{#each [10, 21, 32, 43, 54] as x (x)}<circle cx={x} cy="102" r="2.5" />{/each}
		</g>
		<g transform={hand === 'links' ? 'translate(64 0) scale(-1 1)' : undefined}>
			{#if place === 'onder'}
				<rect x="7" y="79" width="32" height="12" rx="4" fill="var(--green-soft)" stroke="var(--green)" />
				<rect x="43" y="79" width="14" height="12" rx="4" fill="var(--green)" />
			{:else}
				<rect x="7" y="11" width="50" height="12" rx="4" fill="var(--green-soft)" stroke="var(--green)" />
				<rect x="43" y="79" width="14" height="14" rx="5" fill="var(--green)" />
			{/if}
		</g>
	</svg>
{/snippet}

<main class="page stack">
	<BackLink href={resolve('/meer')} label="Meer" />
	<h1>Plek van de knoppen</h1>
	<p class="sub" style="margin: 0">Zoeken, filteren, een winkel kiezen, van week wisselen, teruggaan en vensters sluiten. Geldt alleen op deze telefoon.</p>

	<section aria-labelledby="waar">
		<h2 id="waar">Hoogte</h2>
		<div class="opts" role="radiogroup" aria-labelledby="waar">
			{#each PLACES as o (o.id)}
				<button role="radio" aria-checked={controls.place === o.id} class={{ on: controls.place === o.id }} onclick={() => controls.set({ place: o.id })}>{@render phone(o.id, controls.hand)}<span class="t">{o.name}</span><span class="s">{o.sub}</span></button>
			{/each}
		</div>
	</section>
	<section aria-labelledby="kant">
		<h2 id="kant">Kant</h2>
		<div class="opts" role="radiogroup" aria-labelledby="kant">
			{#each HANDS as o (o.id)}
				<button role="radio" aria-checked={controls.hand === o.id} class={{ on: controls.hand === o.id }} onclick={() => controls.set({ hand: o.id })}>{@render phone(controls.place, o.id)}<span class="t">{o.name}</span><span class="s">{o.sub}</span></button>
			{/each}
		</div>
	</section>
</main>

<style>
	h2 { margin: 6px 0 8px; }
	.opts { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; }
	.opts button { display: flex; flex-direction: column; align-items: center; gap: 2px; padding: 16px 10px 14px; border: 2px solid var(--line); border-radius: var(--radius); background: var(--card); color: var(--ink); cursor: pointer; }
	.opts button.on { border-color: var(--green); }
	.phone { margin-bottom: 8px; }
	.t { font-weight: 600; }
	.on .t { color: var(--green-ink); }
	.s { font-size: 13px; line-height: 1.35; color: var(--muted); text-align: center; }
</style>
