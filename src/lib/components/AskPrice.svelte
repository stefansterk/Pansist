<script lang="ts">
	import { pantry } from '#lib/pantry.svelte.js';
	import { shopping, type ShoppingItem } from '#lib/shopping.svelte.js';
	import { friendlyError } from '#lib/auth.svelte.js';
	import { toast } from '#lib/toast.svelte.js';
	import { offerTerms, packsFor } from '#lib/offers.js';
	import { addDaysISO, agoText, fmtEuro, fmtPack, todayISO } from '#lib/format.js';

	/** Wat kost het? Na het afvinken (item), of los voor een product op de lijst. */
	let { item, product, storeId = null, onDone, onSkip }: { item?: ShoppingItem; product?: string | null; storeId?: string | null; onDone: () => void; /** Bij een reeks vragen: overslaan is iets anders dan opslaan. */ onSkip?: () => void } = $props();

	// svelte-ignore state_referenced_locally
	const p = pantry.product(item?.product_id ?? product ?? '');
	// svelte-ignore state_referenced_locally
	const sid = item?.store_id ?? storeId ?? p?.store_id ?? null;
	// svelte-ignore state_referenced_locally
	const known = p ? pantry.priceAt(p.id, sid, undefined, item?.qty ? packsFor(item.qty, p.pack) : 1) : null;
	/** Van een ander huishouden: alleen als hulp, want jij ziet wat het nu echt kost. */
	const seen = known?.seen ? known : null;
	const last = seen ? null : known;
	/** Staat er een bio-prijs, dan gaat het hier ook over de bio-prijs. */
	const bio = !!known?.organic;
	const disc = p ? pantry.discountAt(p.id, sid, bio) : 0;
	const elsewhere = p ? pantry.pricesOf(p.id).find((x) => x.store_id !== sid && (!known || x.price < known.price - 0.005)) : undefined;
	let price = $state(last ? pantry.shelfPrice(last).toFixed(2).replace('.', ',') : '');
	let offer = $state(!!last?.is_offer);
	let until = $state(last?.offer_until ?? addDaysISO(todayISO(), 6));
	let busy = $state(false);
	let error = $state('');

	function same() {
		price = pantry.shelfPrice(seen!).toFixed(2).replace('.', ',');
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
			if (item) await shopping.paid(item, n, offer, offer ? until : null, bio, last);
			else if (p) await pantry.addPrice(p.id, sid, n, offer, offer ? until : null, bio, last);
			const news = p && !offer && (!last || last.is_offer || Math.abs(n - pantry.shelfPrice(last)) > 0.005) ? pantry.changeText(p.id, sid, bio) : '';
			if (news) toast.show(`${p!.name}: ${news}`, 'ok', 6000);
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
		<p class="sub" style="margin: 0">{last ? `Vorige keer ${fmtEuro(pantry.shelfPrice(last))}` : seen ? 'Nog geen eigen prijs' : 'Nog geen prijs bekend'}{pantry.store(sid) ? ` bij ${pantry.store(sid)!.name}` : ''}, {fmtPack(p)}{bio ? ', biologisch' : ''}.{disc > 0 ? ` Vul de prijs van het schap in; je bio-korting van ${disc}% rekent Pansist zelf uit.` : ''}</p>
		<!-- svelte-ignore a11y_autofocus -->
		<input class="input" inputmode="decimal" placeholder="€ 0,00" bind:value={price} aria-label={`Prijs ${fmtPack(p)}`} autofocus onfocus={(e) => e.currentTarget.select()} />
		{#if seen}<button type="button" class="seen" onclick={same}><span>Een ander zag {agoText(seen.seen!.on)} {seen.is_offer ? 'een aanbieding voor' : ''} {fmtEuro(pantry.shelfPrice(seen))}</span><b>Klopt</b></button>{/if}
		<label class="chk"><input type="checkbox" bind:checked={offer} /> Aanbieding</label>
		{#if offer && last?.is_offer && (last.offer_text || last.offer_card)}<p class="note" style="margin: 0">{offerTerms(last, todayISO())}</p>{/if}
		{#if offer}<label class="chk">Geldig t/m <input class="input" type="date" bind:value={until} style="max-width: 180px" /></label>{/if}
		{#if elsewhere}<p class="note" style="margin: 0">Goedkoper bij {pantry.store(elsewhere.store_id)?.name ?? 'een andere winkel'}: {fmtEuro(elsewhere.price)}{elsewhere.seen ? `, ${agoText(elsewhere.seen.on)} gezien door een ander` : ''}</p>{/if}
		{#if error}<div class="error" role="alert">{error}</div>{/if}
		<div class="two">
			<button type="button" class="btn" onclick={onSkip ?? onDone}>{onSkip || item ? 'Overslaan' : 'Annuleren'}</button>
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
