<script lang="ts">
	import { pantry } from '#lib/pantry.svelte.js';
	import { shopping } from '#lib/shopping.svelte.js';
	import { friendlyError } from '#lib/auth.svelte.js';
	import { fmtEuro, fmtQty } from '#lib/format.js';
	import { gramsFor, kiloFor } from '#lib/weighed.js';
	import type { Weighed } from '#lib/barcode.js';
	import type { Product } from '#lib/types.js';

	/** Gewogen product gescand: prijs uit de code, gewicht uitrekenen of overnemen van het etiket. */
	let { scan, discount, product, storeId = null, onStocked, onNew, onOther, onOpen }: {
		scan: Weighed;
		discount: number | null;
		product: Product | null;
		/** Waar het nu gehaald is, als dat is aangegeven. */
		storeId?: string | null;
		onStocked: (p: Product, grams: number) => void;
		onNew: (grams: number, kilo: number | null) => void;
		onOther: () => void;
		onOpen: (p: Product) => void;
	} = $props();

	const num = (s: string) => { const n = Number(s.replace(/[€\s]/g, '').replace(',', '.')); return n > 0 ? n : null; };
	const text = (n: number) => n.toLocaleString('nl-NL', { minimumFractionDigits: 2, maximumFractionDigits: 2, useGrouping: false });
	// svelte-ignore state_referenced_locally
	const known = product ? pantry.kiloPrice(product.id, storeId) : null;
	// svelte-ignore state_referenced_locally
	const guess = scan.grams ?? (scan.price && known ? Math.round((scan.price / known) * 1000) : null);
	let grams = $state(guess ? String(guess) : '');
	let kilo = $state(known ? text(known) : '');
	let touched = $state(false);
	/** Net afgevinkt op de lijst: dan staat er al een stuk met het gewone gewicht, en is dit waarschijnlijk hetzelfde stuk. */
	// svelte-ignore state_referenced_locally
	const guessed = product ? shopping.guessedPiece(product) : null;
	let instead = $state(!!guessed);
	let busy = $state(false);
	let error = $state('');

	const g = $derived(num(grams));
	const k = $derived(num(kilo));
	// Het bedrag staat vast door de code. Gewicht en kiloprijs volgen elkaar, welke van de twee je ook aanpast.
	// Wat je zelf invulde (of al bekend was) blijft staan zolang het klopt, ook als het andere veld cijfer voor cijfer verandert.
	let ownKilo = known;
	// svelte-ignore state_referenced_locally
	let ownGrams: number | null = scan.grams;
	function setKilo(v: string) {
		kilo = v;
		touched = true;
		const n = num(v);
		if (n) ownKilo = n;
		if (scan.price && n) grams = String(gramsFor(scan.price, n, ownGrams));
	}
	function setGrams(v: string) {
		grams = v;
		touched = true;
		const n = num(v);
		if (n) ownGrams = n;
		if (scan.price && n) kilo = text(kiloFor(scan.price, n, ownKilo));
	}
	/** Wat we bewaren: niet afgerond op centen als de kiloprijs is uitgerekend. */
	const kiloNow = $derived(g && scan.price ? kiloFor(scan.price, g, k) : k);
	const changed = $derived(!!known && !!kiloNow && Math.abs(kiloNow - known) > 0.02);

	async function save(e: SubmitEvent) {
		e.preventDefault();
		error = '';
		if (!g || g > 50000) return (error = 'Vul het gewicht in gram in.');
		if (!product) return onNew(g, kiloNow);
		busy = true;
		try {
			await pantry.addWeighed(product, scan.key, g, kiloNow, storeId, instead ? guessed!.id : null);
			onStocked(product, g);
		} catch (err) {
			error = friendlyError(err);
		} finally {
			busy = false;
		}
	}
</script>

<form class="stack" onsubmit={save}>
	<div class="card">
		<strong>{product ? product.name : 'Gewogen product'}</strong>
		<span class="sub">{#if scan.price}Prijs volgens de code: {fmtEuro(scan.price)}{:else}Gewicht volgens de code: {fmtQty('g', scan.grams!)}{/if}{product?.store_id ? ` · ${pantry.store(product.store_id)?.name ?? ''}` : ''}</span>
		{#if discount && scan.price}<span class="deal">{discount}% korting: je betaalt ongeveer {fmtEuro(scan.price * (1 - discount / 100))}</span>{/if}
	</div>
	<div class="two">
		<div class="field">
			<label for="ws-g">Gewicht (gram)</label>
			<input id="ws-g" class="input" inputmode="decimal" value={grams} oninput={(e) => setGrams(e.currentTarget.value)} placeholder="Zie etiket" />
		</div>
		<div class="field">
			<label for="ws-k">Prijs per kilo (€)</label>
			<input id="ws-k" class="input" inputmode="decimal" value={kilo} oninput={(e) => setKilo(e.currentTarget.value)} placeholder={scan.price ? 'Zie etiket' : 'Mag leeg'} />
		</div>
	</div>
	<p class="sub">
		{#if changed}Vorige keer was het {fmtEuro(known!)} per kilo. De app onthoudt de nieuwe kiloprijs.
		{:else if guess && !touched && scan.price}Het gewicht is uitgerekend met de kiloprijs van vorige keer. Kijk even of het klopt met het etiket.
		{:else if scan.price && !g}Neem het gewicht of de kiloprijs over van het etiket, de app rekent het andere uit.
		{:else}De kiloprijs is zonder korting, zoals op het etiket.{/if}
	</p>
	{#if guessed}<label class="chk"><input type="checkbox" bind:checked={instead} /> Dit is het stuk dat al van de lijst is afgevinkt</label>{/if}
	{#if error}<div class="error" role="alert">{error}</div>{/if}
	<button class="btn primary" disabled={busy || !g}>{busy ? 'Opslaan…' : product ? `${g ? fmtQty('g', g) : ''} in voorraad zetten`.trim() : 'Verder'}</button>
	{#if product}
		<div class="two">
			<button type="button" class="btn" onclick={() => onOpen(product)}>Alleen bekijken</button>
			<button type="button" class="btn" onclick={onOther}>Ander product</button>
		</div>
	{/if}
</form>

<style>
	.card { display: grid; gap: 4px; }
	.sub { margin: 0; }
	.chk { display: flex; align-items: center; gap: 10px; min-height: 44px; }
	.chk input { width: 22px; height: 22px; accent-color: var(--green); }
	.deal { font-size: 14px; font-weight: 600; color: #8a5300; }
	@media (prefers-color-scheme: dark) { .deal { color: var(--yellow); } }
	.two { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; }
</style>
