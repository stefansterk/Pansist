<script lang="ts">
	import { pantry } from '#lib/pantry.svelte.js';
	import { friendlyError } from '#lib/auth.svelte.js';
	import { fmtEuro, fmtQty, fmtDate, addDaysISO, todayISO } from '#lib/format.js';
	import type { Product } from '#lib/types.js';

	let { product }: { product: Product } = $props();

	const list = $derived(pantry.pricesOf(product.id, false));
	const bioList = $derived(pantry.pricesOf(product.id, true));
	let organic = $state(false);
	const prefs = [
		{ id: 'auto', name: 'Zoals ingesteld' },
		{ id: 'ja', name: 'Altijd bio' },
		{ id: 'nee', name: 'Nooit bio' }
	] as const;
	async function setPref(v: 'auto' | 'ja' | 'nee') {
		try {
			await pantry.patchProduct(product.id, { bio_pref: v });
		} catch (err) {
			error = friendlyError(err);
		}
	}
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
			await pantry.addPrice(product.id, store, n, offer, offer ? until : null, organic);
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

<section class="card stack prices">
	<div class="head"><h3>Prijs per {fmtQty(product.unit, product.pack)}</h3>{#if !adding}<button class="btn link" onclick={() => (adding = true)}>+ Prijs</button>{/if}</div>
	{#if list.length === 0 && !adding}<p class="sub" style="margin: 0">Nog geen prijs. Met prijzen ziet Pansist wat je boodschappen en gerechten kosten.</p>{/if}
	{#each list as p, i (p.id)}
		<div class="row">
			<span>{pantry.store(p.store_id)?.name ?? 'Onbekende winkel'}</span>
			<span class="val">
				{fmtEuro(p.price)}
				{#if p.is_offer}<span class="offer">aanbieding{p.offer_until ? ` t/m ${fmtDate(p.offer_until)}` : ''}</span>{/if}
				{#if i === 0 && list.length > 1}<span class="cheap">goedkoopst</span>{/if}
			</span>
		</div>
	{/each}
	{#each bioList as p, i (p.id)}
		<div class="row">
			<span>{pantry.store(p.store_id)?.name ?? 'Onbekende winkel'} <span class="bio">bio</span></span>
			<span class="val">
				{fmtEuro(p.price)}
				{#if p.is_offer}<span class="offer">aanbieding</span>{:else if (pantry.store(p.store_id ?? '')?.bio_discount ?? 0) > 0}<span class="sub" style="margin: 0">−{pantry.store(p.store_id ?? '')?.bio_discount}% bio-korting</span>{/if}
				{#if i === 0 && bioList.length > 1}<span class="cheap">goedkoopst</span>{/if}
			</span>
		</div>
	{/each}
	{#if bioList.length || product.bio_pref !== 'auto'}
		<div class="pref" role="group" aria-label="Biologisch kopen">
			{#each prefs as o (o.id)}
				<button class={{ on: (product.bio_pref ?? 'auto') === o.id }} onclick={() => setPref(o.id)} aria-pressed={(product.bio_pref ?? 'auto') === o.id}>{o.name}</button>
			{/each}
		</div>
		<p class="sub" style="margin: 0">{pantry.wantsBio(product.id) ? (bioList.length ? 'Op de lijst en in de prijzen telt de bio-prijs.' : 'Bio gewenst, maar nog geen bio-prijs bekend.') : 'Op de lijst en in de prijzen telt de gewone prijs.'}</p>
	{/if}
	{#if adding}
		<form class="stack" onsubmit={save}>
			<div class="two">
				<select class="input" bind:value={store} aria-label="Winkel">
					<option value={null}>Geen winkel</option>
					{#each pantry.stores as s (s.id)}<option value={s.id}>{s.name}</option>{/each}
				</select>
				<input class="input" inputmode="decimal" placeholder="€ 0,00" bind:value={price} aria-label="Prijs" />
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
	{/if}
</section>

<style>
	.head { display: flex; justify-content: space-between; align-items: center; }
	h3 { margin: 0; font-size: 15px; }
	.row { display: flex; justify-content: space-between; gap: 10px; border-top: 1px solid var(--line); padding-top: 8px; }
	.val { font-weight: 600; display: flex; gap: 6px; align-items: center; flex-wrap: wrap; justify-content: flex-end; }
	.offer { font-size: 11px; font-weight: 700; background: #fdf0d2; color: #8a5300; padding: 2px 7px; border-radius: 999px; }
	.cheap { font-size: 11px; font-weight: 700; background: var(--green-soft); color: var(--green-ink); padding: 2px 7px; border-radius: 999px; }
	.two { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; }
	.chk { display: flex; gap: 10px; align-items: center; font-size: 15px; }
	.chk input[type='checkbox'] { width: 20px; height: 20px; accent-color: var(--green); }
	.bio { font-size: 11px; font-weight: 700; background: #e3f1d8; color: #2f5c12; padding: 2px 7px; border-radius: 999px; }
	.pref { display: flex; background: var(--line); border-radius: 12px; padding: 3px; gap: 3px; }
	.pref button { flex: 1; min-height: 34px; border: none; border-radius: 9px; background: none; font: inherit; font-size: 13px; color: var(--ink); cursor: pointer; }
	.pref button.on { background: var(--surface, #fff); font-weight: 600; }
</style>
