<script lang="ts">
	import { pantry } from '#lib/pantry.svelte.js';
	import { shopping, type ShoppingItem } from '#lib/shopping.svelte.js';
	import { friendlyError } from '#lib/auth.svelte.js';
	import { addDaysISO, agoText, fmtEuro, fmtPack, todayISO } from '#lib/format.js';

	/** Wat kost het? Na het afvinken (item), of los voor een product op de lijst. */
	let { item, product, storeId = null, onDone }: { item?: ShoppingItem; product?: string | null; storeId?: string | null; onDone: () => void } = $props();

	// svelte-ignore state_referenced_locally
	const p = pantry.product(item?.product_id ?? product ?? '');
	// svelte-ignore state_referenced_locally
	const sid = item?.store_id ?? storeId ?? p?.store_id ?? null;
	const known = p ? pantry.priceAt(p.id, sid) : null;
	/** Van een ander huishouden: alleen als hulp, want jij ziet wat het nu echt kost. */
	const seen = known?.seen ? known : null;
	const last = seen ? null : known;
	const elsewhere = p ? pantry.pricesOf(p.id).find((x) => x.store_id !== sid && (!known || x.price < known.price - 0.005)) : undefined;
	let price = $state(last ? last.price.toFixed(2).replace('.', ',') : '');
	let offer = $state(!!last?.is_offer);
	let until = $state(last?.offer_until ?? addDaysISO(todayISO(), 6));
	let busy = $state(false);
	let error = $state('');

	function same() {
		price = seen!.price.toFixed(2).replace('.', ',');
		offer = seen!.is_offer;
		until = seen!.offer_until ?? until;
	}
	async function save(e: SubmitEvent) {
		e.preventDefault();
		const n = Number(price.replace(',', '.').replace('€', '').trim());
		if (!price.trim() || !(n >= 0)) return (error = 'Vul een prijs in, bijvoorbeeld 1,29.');
		busy = true;
		error = '';
		try {
			if (item) await shopping.paid(item, n, offer, offer ? until : null);
			else if (p) await pantry.addPrice(p.id, sid, n, offer, offer ? until : null);
			onDone();
		} catch (err) {
			error = friendlyError(err);
		} finally {
			busy = false;
		}
	}
</script>

{#if p}
	<form class="stack" onsubmit={save}>
		<p class="sub" style="margin: 0">{last ? `Vorige keer ${fmtEuro(last.price)}` : seen ? 'Nog geen eigen prijs' : 'Nog geen prijs bekend'}{pantry.store(sid) ? ` bij ${pantry.store(sid)!.name}` : ''}, {fmtPack(p)}.</p>
		<!-- svelte-ignore a11y_autofocus -->
		<input class="input" inputmode="decimal" placeholder="€ 0,00" bind:value={price} aria-label={`Prijs ${fmtPack(p)}`} autofocus onfocus={(e) => e.currentTarget.select()} />
		{#if seen}<button type="button" class="seen" onclick={same}><span>Een ander zag {agoText(seen.seen!.on)} {seen.is_offer ? 'een aanbieding voor' : ''} {fmtEuro(seen.price)}</span><b>Klopt</b></button>{/if}
		<label class="chk"><input type="checkbox" bind:checked={offer} /> Aanbieding</label>
		{#if offer}<label class="chk">Geldig t/m <input class="input" type="date" bind:value={until} style="max-width: 180px" /></label>{/if}
		{#if elsewhere}<p class="note" style="margin: 0">Goedkoper bij {pantry.store(elsewhere.store_id)?.name ?? 'een andere winkel'}: {fmtEuro(elsewhere.price)}{elsewhere.seen ? `, ${agoText(elsewhere.seen.on)} gezien door een ander` : ''}</p>{/if}
		{#if error}<div class="error" role="alert">{error}</div>{/if}
		<div class="two">
			<button type="button" class="btn" onclick={onDone}>{item ? 'Overslaan' : 'Annuleren'}</button>
			<button class="btn primary" disabled={busy}>{busy ? 'Opslaan…' : 'Opslaan'}</button>
		</div>
	</form>
{/if}

<style>
	.chk { display: flex; align-items: center; gap: 10px; min-height: 44px; font-size: 16px; }
	.chk input[type='checkbox'] { width: 22px; height: 22px; accent-color: var(--green); }
	.seen { display: flex; justify-content: space-between; align-items: center; gap: 12px; min-height: 48px; padding: 8px 14px; border: 1px solid var(--line); border-radius: 14px; background: var(--card); color: var(--ink); font: inherit; font-size: 15px; text-align: left; cursor: pointer; }
	.seen b { color: var(--green-ink); font-weight: 600; }
	.two { display: grid; grid-template-columns: 1fr 2fr; gap: 10px; }
</style>
