<script lang="ts">
	import { pantry } from '#lib/pantry.svelte.js';
	import { fmtStock } from '#lib/format.js';
	import { CATEGORIES } from '#lib/types.js';
	import StockPicker from './StockPicker.svelte';

	/** Loopt de voorraad product voor product langs: klopt het, of hoeveel is er nog? */
	let { onClose }: { onClose: () => void } = $props();

	// De volgorde ligt vast bij het openen, zodat producten niet verspringen als je iets op 'op' zet.
	const order = CATEGORIES.map((c) => c.id);
	const ids = pantry.products
		.filter((p) => pantry.stockOf(p.id) > 0 || p.min_qty > 0)
		.sort((a, b) => order.indexOf(a.category) - order.indexOf(b.category) || a.name.localeCompare(b.name, 'nl'))
		.map((p) => p.id);
	let i = $state(0);
	const p = $derived(pantry.product(ids[i] ?? ''));
	const next = () => (i += 1);
</script>

{#if i >= ids.length}
	<div class="stack">
		<p style="margin: 0"><strong>Klaar.</strong> {ids.length ? `Alle ${ids.length} producten nagelopen. De boodschappenlijst is meteen bijgewerkt.` : 'Er is niets om na te lopen.'}</p>
		<button class="btn primary" onclick={onClose}>Sluiten</button>
	</div>
{:else}
	<div class="stack">
		<div class="sub" style="margin: 0">{i + 1} van {ids.length} · {CATEGORIES.find((c) => c.id === p?.category)?.name ?? ''}</div>
		<progress max={ids.length} value={i} aria-label="Voortgang"></progress>
		{#if p}
			<div>
				<h3>{p.name}</h3>
				<div class="sub" style="margin: 0">Volgens Pansist: {fmtStock(p, pantry.stockOf(p.id)).toLowerCase()}</div>
			</div>
			{#key p.id}<StockPicker product={p} saveLabel="Aanpassen" onSaved={next} />{/key}
		{/if}
		<div class="two">
			<button class="btn" onclick={() => (i -= 1)} disabled={i === 0}>Vorige</button>
			<button class="btn" onclick={next}>Overslaan</button>
		</div>
	</div>
{/if}

<style>
	h3 { margin: 0; font-size: 20px; }
	progress { width: 100%; height: 6px; accent-color: var(--green); }
	.two { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; }
</style>
