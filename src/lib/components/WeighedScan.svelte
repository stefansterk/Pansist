<script lang="ts">
	import { pantry } from '#lib/pantry.svelte.js';
	import { friendlyError } from '#lib/auth.svelte.js';
	import { fmtEuro, fmtQty } from '#lib/format.js';
	import type { Weighed } from '#lib/barcode.js';
	import type { Product } from '#lib/types.js';

	/** Gewogen product gescand: prijs uit de code, gewicht uitrekenen of overnemen van het etiket. */
	let { scan, discount, product, onStocked, onNew, onOther, onOpen }: {
		scan: Weighed;
		discount: number | null;
		product: Product | null;
		onStocked: (p: Product, grams: number) => void;
		onNew: (grams: number, kilo: number | null) => void;
		onOther: () => void;
		onOpen: (p: Product) => void;
	} = $props();

	const num = (s: string) => { const n = Number(s.replace(/[€\s]/g, '').replace(',', '.')); return n > 0 ? n : null; };
	const text = (n: number) => n.toLocaleString('nl-NL', { minimumFractionDigits: 2, maximumFractionDigits: 2, useGrouping: false });
	// svelte-ignore state_referenced_locally
	const known = product ? pantry.kiloPrice(product.id) : null;
	// svelte-ignore state_referenced_locally
	const guess = scan.grams ?? (scan.price && known ? Math.round((scan.price / known) * 1000) : null);
	let grams = $state(guess ? String(guess) : '');
	let kilo = $state(known ? text(known) : '');
	let gramsOwn = $state(false);
	let busy = $state(false);
	let error = $state('');

	const g = $derived(num(grams));
	const k = $derived(num(kilo));
	/** Of gewicht en kiloprijs samen de prijs op het etiket geven (op een halve cent na). */
	const fits = (grams: number, kilo: number) => scan.price === null || Math.abs((grams / 1000) * kilo - scan.price) <= 0.0051;

	function setKilo(v: string) {
		kilo = v;
		const n = num(v);
		if (scan.price && n && !gramsOwn) grams = String(Math.round((scan.price / n) * 1000));
	}
	function setGrams(v: string) {
		grams = v;
		gramsOwn = !!v.trim();
	}
	// Klopt de bekende kiloprijs niet bij het gewicht, dan is de prijs veranderd: reken hem opnieuw uit.
	const kiloNow = $derived(g && scan.price ? (k && fits(g, k) ? k : (scan.price / g) * 1000) : k);
	const changed = $derived(!!g && !!k && !!kiloNow && Math.abs(kiloNow - k) > 0.005);

	async function save(e: SubmitEvent) {
		e.preventDefault();
		error = '';
		if (!g || g > 50000) return (error = 'Vul het gewicht in gram in.');
		if (!product) return onNew(g, kiloNow);
		busy = true;
		try {
			await pantry.addWeighed(product, scan.key, g, kiloNow);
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
			<input id="ws-k" class="input" inputmode="decimal" value={kilo} oninput={(e) => setKilo(e.currentTarget.value)} placeholder="Mag leeg" />
		</div>
	</div>
	<p class="sub" style="margin: 0">
		{#if changed}Bij dit gewicht hoort een kiloprijs van {fmtEuro(kiloNow!)}. Die onthoudt de app.
		{:else if guess && !gramsOwn && scan.price}Uitgerekend met de kiloprijs. Kijk even of het klopt met het etiket.
		{:else if scan.price && !g}Neem het gewicht over van het etiket. De volgende keer rekent de app het zelf uit.
		{:else}De kiloprijs is zonder korting, zoals op het etiket.{/if}
	</p>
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
	.deal { font-size: 14px; font-weight: 600; color: #8a5300; }
	@media (prefers-color-scheme: dark) { .deal { color: var(--yellow); } }
	.two { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; }
</style>
