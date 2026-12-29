<script lang="ts">
	import { pantry } from '#lib/pantry.svelte.js';
	import { fmtStock } from '#lib/format.js';
	import { CATEGORIES, type Product } from '#lib/types.js';
	import { friendlyError } from '#lib/auth.svelte.js';
	import { toast } from '#lib/toast.svelte.js';
	import StockPicker from './StockPicker.svelte';

	/** Loopt de voorraad product voor product langs: klopt het, of hoeveel is er nog? */
	let { onClose }: { onClose: () => void } = $props();

	// De volgorde ligt vast bij het openen, zodat producten niet verspringen als je iets op 'op' zet.
	const order = CATEGORIES.map((c) => c.id);
	const sorted = (list: Product[]) => list.sort((a, b) => order.indexOf(a.category) - order.indexOf(b.category) || a.name.localeCompare(b.name, 'nl')).map((p) => p.id);
	const all = sorted(pantry.products.filter((p) => pantry.stockOf(p.id) > 0 || p.min_qty > 0));
	const why = new Map(pantry.doubts.map((x) => [x.p.id, x.why]));
	const unsure = sorted(pantry.doubts.map((x) => x.p));
	// Snel: alleen waar de app niet zeker van is.
	let quick = $state(unsure.length > 0 && unsure.length < all.length);
	const ids = $derived(quick ? unsure : all);
	let i = $state(0);
	let busy = $state(false);
	async function run(fn: () => Promise<unknown>) {
		busy = true;
		try {
			await fn();
		} catch (e) {
			toast.show(friendlyError(e), 'warn');
		} finally {
			busy = false;
		}
	}
	const p = $derived(pantry.product(ids[i] ?? ''));
	const next = () => (i += 1);
</script>

{#if i >= ids.length}
	<div class="stack">
		<p style="margin: 0"><strong>Klaar.</strong> {ids.length ? `${ids.length === 1 ? 'Eén product' : `${ids.length} producten`} nagelopen. De boodschappenlijst is meteen bijgewerkt.` : 'Er is niets om na te lopen.'}</p>
		<button class="closes btn primary" onclick={onClose}>Sluiten</button>
		{#if quick}<button class="btn" onclick={() => { quick = false; i = 0; }}>Ook de rest nalopen ({all.length} producten)</button>{/if}
	</div>
{:else}
	<div class="stack">
		<div class="sub" style="margin: 0">{i + 1} van {ids.length} · {CATEGORIES.find((c) => c.id === p?.category)?.name ?? ''}{quick ? ' · alleen twijfelgevallen' : ''}</div>
		<progress max={ids.length} value={i} aria-label="Voortgang"></progress>
		{#if p}
			<div>
				<h3>{p.name}</h3>
				<div class="sub" style="margin: 0">Volgens Pansist: {fmtStock(p, pantry.stockOf(p.id)).toLowerCase()}{why.get(p.id) ? ` · ${why.get(p.id)}` : ''}</div>
			</div>
			{#key p.id}<StockPicker product={p} saveLabel="Aanpassen" onSaved={next} />{/key}
		{/if}
		{#if p && pantry.stockOf(p.id) > 0}
			<button class="btn" onclick={() => run(async () => { await pantry.setStock(p, 0); next(); })} disabled={busy}>Is op</button>
			<label class="up"><input type="checkbox" checked={!!p.use_up} disabled={busy} onchange={(e) => run(() => pantry.patchProduct(p.id, { use_up: e.currentTarget.checked }))} /> Moet op: stel gerechten hiermee voor</label>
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
	.up { display: flex; gap: 10px; align-items: center; min-height: 44px; font-weight: 600; }
	.up input { width: 22px; height: 22px; accent-color: var(--green); }
	.two { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; }
</style>
