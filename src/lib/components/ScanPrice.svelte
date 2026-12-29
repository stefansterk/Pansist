<script lang="ts">
	import { pantry } from '#lib/pantry.svelte.js';
	import { friendlyError } from '#lib/auth.svelte.js';
	import { onlyElsewhere } from '#lib/listPlan.js';
	import { priceDue, readPrice } from '#lib/haul.js';
	import { fmtDate, fmtEuro, fmtPack, dayOf, todayISO } from '#lib/format.js';
	import type { Product } from '#lib/types.js';

	/** Net gescand en bij deze winkel gehaald: wat kostte het daar? Invullen hoeft niet. */
	let { product, storeId }: { product: Product; storeId: string } = $props();

	// Vast bij het openen: na het opslaan blijft het vakje staan, met wat er bewaard is.
	// svelte-ignore state_referenced_locally
	const p = product;
	// svelte-ignore state_referenced_locally
	const store = pantry.store(storeId);
	const known = store ? pantry.priceAt(p.id, store.id, undefined, 1) : null;
	const bio = !!known?.organic;
	const last = known && !known.seen && !known.is_offer ? known : null;
	const ask = !!store && !onlyElsewhere(p, store.name) && priceDue(last ? dayOf(last.recorded_at) : null, todayISO());
	const disc = store ? pantry.discountAt(p.id, store.id, bio) : 0;
	const old = last ? pantry.shelfPrice(last) : null;

	let text = $state('');
	let saved = $state<number | null>(null);
	let news = $state('');
	let busy = $state(false);
	let error = $state('');
	/** Dezelfde verpakking bij een andere winkel, de goedkoopste eerst. */
	const other = $derived(pantry.pricesOf(p.id, bio).find((x) => x.store_id !== storeId));

	async function keep(n: number) {
		busy = true;
		error = '';
		try {
			await pantry.addPrice(p.id, storeId, n, false, null, bio);
			news = old === null || Math.abs(old - n) > 0.005 ? pantry.changeText(p.id, storeId, bio) : '';
			saved = n;
			text = '';
			return true;
		} catch (e) {
			error = friendlyError(e);
			return false;
		} finally {
			busy = false;
		}
	}
	/** Bewaart wat er is ingevuld. False: er klopt iets niet, dus nog niet verder gaan. */
	export async function flush(): Promise<boolean> {
		if (!text.trim()) return true;
		const n = readPrice(text);
		if (n === null) {
			error = 'Vul een prijs in, bijvoorbeeld 1,29.';
			return false;
		}
		return keep(n);
	}
	function submit(e: SubmitEvent) {
		e.preventDefault();
		if (busy) return;
		if (!text.trim() && old !== null) keep(old);
		else flush();
	}
</script>

{#if ask && store}
	<div class="box">
		{#if saved !== null}
			<div role="status"><strong>{fmtEuro(saved)} bij {store.name} bewaard</strong>{#if news}<span class="hint">{news}</span>{/if}</div>
		{:else}
			<form onsubmit={submit}>
				<label for="scanprijs"><strong>Prijs bij {store.name}</strong><span class="hint">{fmtPack(p).replace(/^./, (c) => c.toUpperCase())}, zonder aanbieding{bio ? ', biologisch' : ''}.{old !== null ? ` Op ${fmtDate(dayOf(last!.recorded_at))} was het ${fmtEuro(old)}.` : ''}{disc > 0 ? ` Vul de prijs van het schap in, de ${disc}% bio-korting gaat er vanzelf af.` : ''}</span></label>
				<div class="line">
					<input id="scanprijs" inputmode="decimal" enterkeyhint="done" autocomplete="off" placeholder={old !== null ? fmtEuro(old) : '€ 0,00'} bind:value={text} />
					<button disabled={busy || (!text.trim() && old === null)}>{!text.trim() && old !== null ? 'Klopt nog' : 'Bewaren'}</button>
				</div>
			</form>
		{/if}
		{#if other}<span class="hint">Bij {pantry.store(other.store_id)?.name ?? 'een andere winkel'} {fmtEuro(other.price)}{other.is_offer ? ', in de aanbieding' : ''}{other.seen ? ', volgens een ander huishouden' : ''}.</span>{/if}
		{#if error}<div class="error" role="alert">{error}</div>{/if}
	</div>
{/if}

<style>
	.box { display: grid; gap: 10px; background: var(--card); border: 1px solid var(--line); border-radius: 18px; padding: 14px 16px; font-size: 15px; line-height: 1.45; }
	form { display: grid; gap: 10px; }
	strong, .hint { display: block; }
	.hint { font-size: 14px; color: var(--muted); }
	.line { display: grid; grid-template-columns: 1fr auto; gap: 8px; }
	input { min-width: 0; min-height: 48px; padding: 0 14px; border: 1px solid var(--line); border-radius: 13px; background: var(--bg); color: var(--ink); font: inherit; font-size: 17px; font-weight: 600; }
	button { min-height: 48px; padding: 0 16px; border: 1px solid var(--green); border-radius: 13px; background: var(--green-soft); color: var(--green-ink); font: inherit; font-weight: 600; cursor: pointer; }
	button:disabled { opacity: 0.55; cursor: default; }
</style>
