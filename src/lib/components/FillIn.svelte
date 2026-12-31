<script lang="ts">
	import { onMount } from 'svelte';
	import { friendlyError } from '#lib/auth.svelte.js';
	import { fillIn } from '#lib/fillIn.svelte.js';
	import type { Ask } from '#lib/fillIn.js';
	import { fmtPacks, fmtPack } from '#lib/format.js';
	import { pantry } from '#lib/pantry.svelte.js';
	import type { Product } from '#lib/types.js';
	import AskPrice from './AskPrice.svelte';
	import StoreDot from './StoreDot.svelte';

	/** Wat er nog ontbreekt, één vraag tegelijk. Elk antwoord wordt meteen bewaard; stoppen kan altijd. */
	let { onClose }: { onClose: () => void } = $props();

	const ROUND = 8;
	// Vastgelegd bij het begin van een ronde, zodat de volgorde niet verspringt door je antwoorden.
	let round = $state.raw<Ask[]>(fillIn.asks.slice(0, ROUND));
	let i = $state(0);
	let answered = $state(0);
	let busy = $state(false);
	let error = $state('');
	onMount(() => fillIn.hide());

	const ask = $derived(round[i]);
	const p = $derived(ask ? pantry.product(ask.id) : undefined);
	const left = $derived(fillIn.asks.length);
	/** Staat de winkel in het merk of de naam, dan staat die vooraan. */
	const stores = $derived.by(() => {
		const say = `${p?.brand ?? ''} ${p?.name ?? ''}`.toLowerCase();
		return [...pantry.stores].sort((a, b) => Number(say.includes(b.name.toLowerCase())) - Number(say.includes(a.name.toLowerCase())));
	});

	function next() {
		error = '';
		do i += 1;
		// Een prijs hoort bij een winkel; koos je er geen, dan slaan we die vraag over.
		while (round[i] && (!pantry.product(round[i].id) || (round[i].kind === 'prijs' && !pantry.product(round[i].id)!.store_id)));
	}
	async function answer(fn?: () => Promise<unknown>, days = 365) {
		busy = true;
		error = '';
		try {
			await fn?.();
			if (fn) answered++;
			else fillIn.done(ask, days);
			next();
		} catch (e) {
			error = friendlyError(e);
		} finally {
			busy = false;
		}
	}
	const store = (pr: Product, id: string) => answer(() => pantry.patchProduct(pr.id, { store_id: id }));
	const keep = (pr: Product, packs: number) => answer(() => pantry.patchProduct(pr.id, { min_qty: packs * pr.pack }));
	function more() {
		round = fillIn.asks.slice(0, ROUND);
		i = 0;
	}
</script>

{#if !ask || !p}
	<div class="stack">
		<p style="margin: 0"><strong>{answered ? 'Klaar voor nu.' : 'Klaar.'}</strong> {answered ? `${answered} ${answered === 1 ? 'ding' : 'dingen'} aangevuld.` : 'Er is nu niets aangevuld.'}{left ? ` Er ${left === 1 ? 'is' : 'zijn'} nog ${left} ${left === 1 ? 'vraag' : 'vragen'}.` : ' Alles wat je gebruikt is compleet.'}</p>
		{#if left}<button class="btn" onclick={more}>Nog {left > ROUND ? ROUND : left}</button>{/if}
		<button class="btn primary" onclick={onClose}>Sluiten</button>
	</div>
{:else}
	<div class="stack">
		<div class="sub" style="margin: 0">{i + 1} van {round.length}</div>
		<progress max={round.length} value={i} aria-label="Voortgang"></progress>
		{#key `${ask.id}:${ask.kind}`}
			<div>
				<h3>{p.name}</h3>
				<div class="sub" style="margin: 0">{[p.brand, fmtPack(p).replace(/^per /, '')].filter(Boolean).join(' · ')}</div>
			</div>
			{#if ask.kind === 'winkel'}
				<p class="q">Waar koop je dit meestal?</p>
				<div class="grid">
					{#each stores as s (s.id)}<button class="btn opt" onclick={() => store(p, s.id)} disabled={busy}><StoreDot color={s.color} color2={s.color2} /><span>{s.name}</span></button>{/each}
				</div>
				<div class="two">
					<button class="btn link" onclick={() => answer()} disabled={busy}>Maakt niet uit</button>
					<button class="btn link" onclick={() => answer(undefined, 30)} disabled={busy}>Weet ik niet</button>
				</div>
			{:else if ask.kind === 'prijs'}
				<p class="q">Wat kost dit?</p>
				<AskPrice product={p.id} storeId={p.store_id} onDone={() => { answered++; next(); }} onSkip={() => answer(undefined, 30)} />
			{:else}
				<p class="q">Wil je dit altijd in huis hebben?</p>
				<p class="sub" style="margin: 0">Zo ja, dan komt het vanzelf op de lijst als het bijna op is.</p>
				<div class="grid">
					<button class="btn opt" onclick={() => keep(p, 1)} disabled={busy}>Ja, {fmtPacks(p, 1)}</button>
					<button class="btn opt" onclick={() => keep(p, 2)} disabled={busy}>Ja, {fmtPacks(p, 2)}</button>
				</div>
				<button class="btn" onclick={() => answer()} disabled={busy}>Nee, hoeft niet</button>
			{/if}
		{/key}
		{#if error}<div class="error" role="alert">{error}</div>{/if}
	</div>
{/if}

<style>
	h3 { margin: 0; font-size: 20px; }
	.q { margin: 0; font-size: 17px; font-weight: 600; }
	progress { width: 100%; height: 6px; accent-color: var(--green); }
	.grid { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; }
	.opt { min-height: 56px; display: flex; align-items: center; justify-content: center; gap: 8px; }
	.two { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; }
</style>
