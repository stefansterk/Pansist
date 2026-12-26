<script lang="ts">
	import { pantry } from '#lib/pantry.svelte.js';
	import { friendlyError } from '#lib/auth.svelte.js';
	import { fmtQty, fmtAmount, piecesIn } from '#lib/format.js';
	import type { Product } from '#lib/types.js';
	import Choice from './Choice.svelte';

	/** Snel aangeven hoeveel er nog is: hele verpakkingen plus een deel (breuk of losse stuks), of precies geteld. */
	let { product, saveLabel = 'Opslaan', onSaved }: { product: Product; saveLabel?: string; onSaved?: () => void } = $props();

	const FRACTIONS: [string, number][] = [['¼', 1 / 4], ['⅓', 1 / 3], ['½', 1 / 2], ['⅔', 2 / 3], ['¾', 3 / 4]];
	const pieces = $derived(piecesIn(product));
	const byPack = $derived(product.unit === 'st' || product.pack > 1);
	const showFractions = $derived(!(product.unit === 'st' && product.pack > 1));
	const stock = $derived(pantry.stockOf(product.id));

	// De ouder maakt dit onderdeel opnieuw aan ({#key}) als de voorraad verandert, dus de beginwaarde volstaat.
	// svelte-ignore state_referenced_locally
	let full = $state(Math.floor(stock / product.pack + 0.005));
	// svelte-ignore state_referenced_locally
	let part = $state(Math.max(0, stock / product.pack - Math.floor(stock / product.pack + 0.005)));
	let exact = $state('');
	// svelte-ignore state_referenced_locally
	let exactIn = $state<'eenheid' | 'stuks'>(pieces && product.unit !== 'st' ? 'stuks' : 'eenheid');
	let busy = $state(false);
	let error = $state('');

	const same = (a: number, b: number) => Math.abs(a - b) < 0.004;
	const exactNum = $derived(exact.trim() ? Number(exact.replace(',', '.')) : null);
	const target = $derived.by(() => {
		if (exactNum !== null) return exactIn === 'stuks' && pieces ? (exactNum * product.pack) / pieces : exactNum;
		return (full + part) * product.pack;
	});
	const valid = $derived(Number.isFinite(target) && target >= 0);
	const changed = $derived(valid && Math.abs(target - stock) > 0.01);

	function setPart(v: number) {
		exact = '';
		part = same(part, v) ? 0 : v;
	}
	function setFull(n: number) {
		exact = '';
		full = Math.max(0, n);
	}
	async function save() {
		busy = true;
		error = '';
		try {
			if (!valid) throw new Error('Vul een getal in.');
			if (changed) await pantry.setStock(product, target);
			else if (onSaved) await pantry.markChecked(product.id); // klopt: onthoud dat het is nagekeken
			onSaved?.();
		} catch (e) {
			error = friendlyError(e);
		} finally {
			busy = false;
		}
	}
</script>

<div class="pick">
	{#if byPack}
		<div class="rowx">
			<span class="lbl">{product.unit === 'st' && product.pack === 1 ? 'Hele stuks' : `Hele verpakkingen (${fmtQty(product.unit, product.pack)})`}</span>
			<div class="step">
				<button type="button" onclick={() => setFull(full - 1)} disabled={busy || full <= 0} aria-label="Eén hele minder">−</button>
				<output aria-label="Aantal hele">{full}</output>
				<button type="button" onclick={() => setFull(full + 1)} disabled={busy} aria-label="Eén hele meer">+</button>
			</div>
		</div>
		{#if showFractions}
			<div class="lbl">{product.unit === 'st' ? 'Plus een deel' : 'Plus een aangebroken verpakking'}</div>
			<div class="opts" role="group" aria-label="Deel van een verpakking">
				{#each FRACTIONS as [label, v] (label)}
					<button type="button" class={{ on: !exact && same(part, v) }} onclick={() => setPart(v)} disabled={busy} aria-pressed={!exact && same(part, v)}>{label}</button>
				{/each}
			</div>
		{/if}
		{#if pieces && pieces <= 24}
			<div class="lbl">{showFractions ? 'Of in losse stuks' : 'Plus losse stuks'}</div>
			<div class="opts" role="group" aria-label="Losse stuks">
				{#each Array.from({ length: pieces - 1 }, (_, i) => i + 1) as n (n)}
					<button type="button" class={{ on: !exact && same(part, n / pieces) }} onclick={() => setPart(n / pieces)} disabled={busy} aria-label={`${n} losse stuks`} aria-pressed={!exact && same(part, n / pieces)}>{n}</button>
				{/each}
			</div>
		{/if}
	{/if}
	<div class="exact">
		<input class="input" inputmode="decimal" placeholder={byPack ? 'Of precies geteld' : 'Precies geteld'} bind:value={exact} aria-label="Precieze hoeveelheid" />
		{#if pieces && product.unit !== 'st'}
			<Choice label="Eenheid" bind:value={exactIn} options={[{ id: 'stuks', name: 'stuks' }, { id: 'eenheid', name: product.unit === 'g' ? 'gram' : 'milliliter' }]} />
		{:else}
			<span class="u">{product.unit === 'st' ? 'stuks' : product.unit}</span>
		{/if}
	</div>
	{#if error}<div class="error" role="alert">{error}</div>{/if}
	<button type="button" class={['btn', (changed || onSaved) && 'primary']} onclick={save} disabled={busy || !valid || (!changed && !onSaved)}>
		{changed ? `${saveLabel}: ${target <= 0 ? 'op' : fmtAmount(product, target)}` : onSaved ? 'Klopt, volgende' : 'Kies wat er nog is'}
	</button>
</div>

<style>
	.pick { display: grid; gap: 10px; }
	.rowx { display: flex; justify-content: space-between; align-items: center; gap: 10px; }
	.lbl { font-size: 14px; font-weight: 600; }
	.step { display: flex; align-items: center; gap: 8px; flex-shrink: 0; }
	.step output { min-width: 28px; text-align: center; font-weight: 700; font-size: 18px; }
	.step button { width: 44px; height: 44px; border-radius: 12px; border: 1px solid var(--line); background: var(--bg); color: var(--ink); font-size: 20px; cursor: pointer; }
	.step button:disabled { opacity: 0.4; }
	.opts { display: grid; grid-template-columns: repeat(auto-fit, minmax(44px, 1fr)); gap: 6px; }
	.opts button { min-height: 44px; border-radius: 12px; border: 1px solid var(--line); background: var(--bg); color: var(--ink); font: inherit; font-size: 17px; cursor: pointer; padding: 0; }
	.opts button.on { background: var(--green-soft); border-color: var(--green); color: var(--green-ink); font-weight: 700; }
	.exact { display: grid; grid-template-columns: 1fr minmax(64px, auto); gap: 8px; align-items: center; }
	.u { color: var(--muted); }
</style>
