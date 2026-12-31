<script lang="ts">
	import { pantry } from '#lib/pantry.svelte.js';
	import { friendlyError } from '#lib/auth.svelte.js';
	import { toast } from '#lib/toast.svelte.js';
	import { agoText, fmtEuro, fmtDate, addDaysISO, todayISO } from '#lib/format.js';
	import { minPacks, offerTerms } from '#lib/offers.js';
	import type { Price, Product } from '#lib/types.js';
	import Choice from './Choice.svelte';
	import PriceHistory from './PriceHistory.svelte';

	let { product }: { product: Product } = $props();

	const list = $derived(pantry.pricesOf(product.id, false));
	const bioList = $derived(pantry.pricesOf(product.id, true));
	/** Prijzen die pas tellen als je er meer koopt, of die nog moeten beginnen. */
	const later = $derived(pantry.offers.filter((o) => o.p.id === product.id && (o.coming || minPacks(o.pr) > 1)).map((o) => o.pr));
	let organic = $state(false);
	const prefs = [
		{ id: 'auto', name: 'Zoals ingesteld' },
		{ id: 'ja', name: 'Altijd' },
		{ id: 'nee', name: 'Nooit' }
	] as const;
	async function setPref(v: 'auto' | 'ja' | 'nee') {
		try {
			await pantry.patchProduct(product.id, { bio_pref: v });
		} catch (err) {
			error = friendlyError(err);
		}
	}
	/** Kleine regel onder de winkel: aanbieding, bio-korting, goedkoopst of jullie vaste winkel. */
	function extra(pr: Price, bio: boolean, cheap: boolean) {
		const t: string[] = [];
		const disc = pantry.store(pr.store_id)?.bio_discount ?? 0;
		if (pr.is_offer) t.push(offerTerms(pr, todayISO()));
		else if (bio && disc > 0) t.push(`met ${disc}% bio-korting`);
		if (pr.seen) t.push(`${agoText(pr.seen.on)} gezien door ${pr.seen.households > 1 ? `${pr.seen.households} anderen` : 'een ander'}`);
		if (!pr.seen && !pr.is_offer) {
			const news = pantry.changeText(product.id, pr.store_id, bio);
			if (news) t.push(news);
		}
		if (cheap) t.push('goedkoopst');
		if (pr.store_id && pr.store_id === product.store_id) t.push('vaste winkel');
		return t.join(', ');
	}
	const weighed = $derived(pantry.isWeighed(product));
	let adding = $state(false);
	// svelte-ignore state_referenced_locally
	let store = $state<string | null>(product.store_id);
	let price = $state('');
	let offer = $state(false);
	let until = $state(addDaysISO(todayISO(), 6));
	let busy = $state(false);
	let error = $state('');

	async function save(e: SubmitEvent) {
		e.preventDefault();
		const n = Number(price.replace(',', '.').replace('€', '').trim());
		if (!(n >= 0) || !price.trim()) return (error = 'Vul een prijs in, bijvoorbeeld 1,29.');
		busy = true;
		error = '';
		try {
			await pantry.addPrice(product.id, store, weighed ? pantry.packPrice(product, n) : n, offer, offer ? until : null, organic);
			const news = offer ? '' : pantry.changeText(product.id, store, organic);
			if (news) toast.show(`${product.name}: ${news}`, 'ok', 6000);
			adding = false;
			price = '';
			offer = false;
			organic = false;
		} catch (err) {
			error = friendlyError(err);
		} finally {
			busy = false;
		}
	}
</script>

<!-- Per kilo of liter; bij gewogen producten staat dat er al, en bij een pak van precies 1 kilo is het hetzelfde. -->
{#snippet each(pr: Price)}{#if !weighed && product.pack !== 1000 && pantry.unitSay(product, pr.price)}<span class="ex unit">{pantry.unitSay(product, pr.price)}</span>{/if}{/snippet}

{#snippet verdict(pr: Price)}{const v = $derived(pantry.judge(pr))}{#if v}<span class={['ex', v.good && 'good']}>{v.text}</span>{/if}{/snippet}

<section class="stack prices">
	{#if list.length || bioList.length || later.length}
		<div class="rows">
			{#each [...list.map((pr, i) => ({ pr, bio: false, cheap: i === 0 && list.length > 1 })), ...bioList.map((pr, i) => ({ pr, bio: true, cheap: i === 0 && bioList.length > 1 }))] as { pr, bio, cheap } (`${pr.id}${bio}`)}
				<div class="row">
					<span><span class="nm">{pantry.store(pr.store_id)?.name ?? 'Onbekende winkel'}{#if bio}<span class="bio">bio</span>{/if}</span>{#if extra(pr, bio, cheap)}<span class="ex">{extra(pr, bio, cheap)}</span>{/if}{#if pr.is_offer}{@render verdict(pr)}{/if}</span>
					<span class={['val', pr.seen && 'seen']}>{pantry.priceSay(product, pr.price)}{@render each(pr)}</span>
				</div>
			{/each}
			{#each later as pr (pr.id)}
				<div class="row">
					<span><span class="nm">{pantry.store(pr.store_id)?.name ?? 'Onbekende winkel'}{#if pr.organic}<span class="bio">bio</span>{/if}</span><span class="ex">{offerTerms(pr, todayISO())}</span>{@render verdict(pr)}</span>
					<span class="val seen">{pantry.priceSay(product, pr.price)}{@render each(pr)}</span>
				</div>
			{/each}
		</div>
	{:else if !adding}
		<p class="ex" style="margin: 0">Nog geen prijs. Met prijzen ziet Pansist wat je boodschappen en gerechten kosten.</p>
	{/if}
	{#if !adding}<button class="btn add" onclick={() => (adding = true)}>Prijs of aanbieding toevoegen</button>{/if}
	{#if adding}
		<form class="stack" onsubmit={save}>
			<div class="two">
				<Choice label="Winkel" bind:value={store} options={[{ id: null, name: 'Geen winkel' }, ...pantry.stores.map((s) => ({ ...s, dot: true }))]} />
				<input class="input" inputmode="decimal" placeholder={weighed ? '€ per kilo' : '€ 0,00'} bind:value={price} aria-label={weighed ? 'Prijs per kilo' : 'Prijs'} />
			</div>
			<label class="chk"><input type="checkbox" bind:checked={organic} /> Biologisch</label>
			<label class="chk"><input type="checkbox" bind:checked={offer} /> Aanbieding</label>
			{#if offer}<label class="chk">Geldig t/m <input class="input" type="date" bind:value={until} style="max-width: 170px" /></label>{/if}
			{#if error}<div class="error" role="alert">{error}</div>{/if}
			<div class="two">
				<button type="button" class="btn" onclick={() => (adding = false)}>Annuleren</button>
				<button class="btn primary" disabled={busy}>Opslaan</button>
			</div>
		</form>
	{:else}
		<PriceHistory {product} />
		<div>
			<h3>Biologisch kopen</h3>
			<div class="pref" role="group" aria-label="Biologisch kopen">
				{#each prefs as o (o.id)}
					<button class={{ on: (product.bio_pref ?? 'auto') === o.id }} onclick={() => setPref(o.id)} aria-pressed={(product.bio_pref ?? 'auto') === o.id}>{o.name}</button>
				{/each}
			</div>
			{#if bioList.length || (product.bio_pref ?? 'auto') !== 'auto'}<p class="ex" style="margin: 8px 0 0">{pantry.wantsBio(product.id) ? (bioList.length ? 'Op de lijst en in de prijzen telt de bio-prijs.' : 'Bio gewenst, maar nog geen bio-prijs bekend.') : 'Op de lijst en in de prijzen telt de gewone prijs.'}</p>{/if}
			{#if error}<div class="error" role="alert">{error}</div>{/if}
		</div>
	{/if}
</section>

<style>
	.stack { gap: 18px; }
	form.stack { gap: 12px; }
	h3 { margin: 0 0 10px; font-size: 16px; }
	.rows { background: var(--card); border: 1px solid var(--line); border-radius: 18px; padding: 0 16px; }
	.row { display: flex; justify-content: space-between; align-items: center; gap: 10px; min-height: 64px; padding: 8px 0; }
	.row + .row { border-top: 1px solid var(--line); }
	.nm { display: flex; align-items: center; gap: 8px; font-size: 16px; }
	.ex { display: block; font-size: 14px; color: var(--muted); line-height: 1.45; }
	.good { color: var(--green-ink); font-weight: 600; }
	.val { text-align: right; }
	.unit { display: block; font-weight: 400; }
	.val { flex-shrink: 0; font-size: 17px; font-weight: 600; white-space: nowrap; }
	.val.seen { color: var(--muted); }
	.add { min-height: 52px; border-radius: 16px; color: var(--green-ink); }
	.two { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; }
	.chk { display: flex; gap: 10px; align-items: center; font-size: 15px; min-height: 44px; }
	.chk input[type='checkbox'] { width: 22px; height: 22px; accent-color: var(--green); }
	.bio { font-size: 13px; font-weight: 600; background: #e3f1d8; color: #2f5c12; padding: 2px 8px; border-radius: 10px; }
	.pref { display: grid; grid-template-columns: 1.5fr 1fr 1fr; gap: 4px; background: var(--line); border-radius: 14px; padding: 4px; }
	.pref button { min-height: 44px; border: none; border-radius: 11px; background: none; font: inherit; font-size: 15px; color: var(--ink); cursor: pointer; padding: 0; }
	.pref button.on { background: var(--card); font-weight: 600; }
</style>
