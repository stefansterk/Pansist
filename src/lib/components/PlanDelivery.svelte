<script lang="ts">
	import { pantry } from '#lib/pantry.svelte.js';
	import { kitchen } from '#lib/kitchen.svelte.js';
	import { shopping, type Line } from '#lib/shopping.svelte.js';
	import { friendlyError } from '#lib/auth.svelte.js';
	import { daysUntil, fmtDate, fmtEuro, fmtQty } from '#lib/format.js';
	import type { Store } from '#lib/types.js';

	/** Bezorging plannen: dag kiezen en nakijken wat er mee mag. Pas na de knop onderaan verhuist er iets. */
	let { store, onDone }: { store: Store; onDone: (message: string, ms: number) => void } = $props();

	// svelte-ignore state_referenced_locally
	const plan = shopping.planOf(store);
	// svelte-ignore state_referenced_locally
	const start = shopping.nextDelivery(store.id)?.date ?? '';
	let date = $state(start);
	let allDays = $state(false);
	let slot = $state(plan?.slot ?? '');
	const options = $derived(shopping.deliveryOptions(store));
	const deadline = $derived(options.find((o) => o.date === date)?.deadline);
	const can = $derived(date ? shopping.candidates(store, date) : []);
	const fixed = $derived(shopping.fixedFor(store, date));
	const basket = $derived(shopping.basketOf(store.id, start));

	// Wat je zelf aan- of uitvinkt gaat voor; anders het voorstel.
	let own = $state<Record<string, boolean>>({});
	function on(l: Line): boolean {
		const id = l.product_id!;
		if (id in own) return own[id];
		if (plan?.picks.includes(id)) return true;
		if (plan?.skips.includes(id)) return false;
		if (l.due) return true;
		// Alleen voor de vaste voorraad: mee als het snel genoeg komt.
		return daysUntil(date) <= (l.reasons.includes('op') ? 1 : 3);
	}
	const isNew = (l: Line) => !!plan && !plan.picks.includes(l.product_id!) && !plan.skips.includes(l.product_id!);
	const picked = $derived(can.filter(on));
	const cost = (ls: Line[]) => ls.reduce((s, l) => s + (l.product_id && l.qty ? (pantry.costOf(l.product_id, l.qty, store.id, l.bio) ?? 0) : 0), 0);
	const sum = $derived(cost(picked) + cost(fixed) + basket.reduce((s, i) => s + (i.product_id && i.qty ? (pantry.costOf(i.product_id, i.qty, store.id) ?? 0) : 0), 0));
	const qty = (l: Line) => {
		const p = pantry.product(l.product_id ?? '');
		return p && l.qty ? (p.pack > 1 || p.unit !== 'st' ? `${Math.round(l.qty / p.pack)} × ${fmtQty(p.unit, p.pack)}` : `${l.qty} st`) : '';
	};
	const fmtDeadline = (d: Date) => d.toLocaleDateString('nl-NL', { weekday: 'long' }) + ' ' + d.toLocaleTimeString('nl-NL', { hour: '2-digit', minute: '2-digit' });
	const products = (n: number) => `${n} ${n === 1 ? 'product' : 'producten'}`;

	let busy = $state(false);
	let error = $state('');
	async function save() {
		busy = true;
		error = '';
		try {
			const picks = picked.map((l) => l.product_id!);
			const moved = await shopping.planDelivery(store, date, picks, can.filter((l) => !on(l)).map((l) => l.product_id!), slot.trim());
			onDone(`${store.name} bezorgt ${fmtDate(date)}${picks.length ? `, ${products(picks.length)} mee` : ''}${moved ? `. Je mandje verhuist mee; pas de bezorgdag ook aan bij ${store.name}` : ''}`, moved ? 8000 : 4000);
		} catch (e) {
			error = friendlyError(e);
		} finally {
			busy = false;
		}
	}
</script>

<div class="stack">
	<div class="days" role="radiogroup" aria-label="Bezorgdag">
		{#each options.slice(0, allDays || options.findIndex((o) => o.date === start) > 6 ? undefined : 7) as o (o.date)}
			<button role="radio" aria-checked={o.date === date} class={{ on: o.date === date }} onclick={() => (date = o.date)}>{fmtDate(o.date)}</button>
		{/each}
		{#if !allDays && options.length > 7}<button onclick={() => (allDays = true)}>Later…</button>{/if}
	</div>
	{#if deadline}<p class="sub" style="margin: 0">Bestellen vóór <strong>{fmtDeadline(deadline)}</strong></p>{/if}
	<input class="input" bind:value={slot} maxlength="30" placeholder="Tijdvak (optioneel), bijv. 18:00 tot 20:00" aria-label="Tijdvak" />
	{#if basket.length && date !== start}<div class="note">{products(basket.length)} in je mandje {basket.length === 1 ? 'verhuist' : 'verhuizen'} mee naar deze dag. Pas de bezorgdag ook aan bij {store.name}.</div>{/if}

	{#if can.length}
		<div>
			<div class="top">
				<strong>{can.length === 1 ? 'Dit product kan mee' : `Deze ${can.length} producten kunnen mee`}</strong>
				<button class="btn link" onclick={() => { const v = picked.length < can.length; own = Object.fromEntries(can.map((l) => [l.product_id!, v])); }}>{picked.length < can.length ? 'Alles aan' : 'Alles uit'}</button>
			</div>
			<p class="sub" style="margin: 0">Haal het vinkje weg bij wat je liever zelf haalt.</p>
		</div>
		<ul class="card list">
			{#each can as l (l.key)}
				<li>
					<label>
						<input type="checkbox" checked={on(l)} onchange={(e) => (own = { ...own, [l.product_id!]: e.currentTarget.checked })} />
						<span class="t"><span class="nm">{l.name}{#if isNew(l)}<span class="new">nieuw</span>{/if}</span><span class="ex">{[qty(l), l.reasons.join(' · '), pantry.store(pantry.product(l.product_id!)?.store_id ?? null)?.name].filter(Boolean).join(' · ')}</span></span>
					</label>
				</li>
			{/each}
		</ul>
	{:else}
		<p style="margin: 0">Er is niets van je andere winkels dat vanaf deze dag nodig is.</p>
	{/if}
	<p class="sub" style="margin: 0">
		Wat je vóór {date ? fmtDate(date) : 'de bezorging'} nodig hebt, blijft bij je gewone winkel.{fixed.length ? ` ${products(fixed.length)} met ${store.name} als vaste winkel ${fixed.length === 1 ? 'gaat' : 'gaan'} ook mee.` : ''} Je lijst kijkt {kitchen.prefs.horizon_days === 1 ? '1 dag' : `${kitchen.prefs.horizon_days} dagen`} vooruit.
	</p>
	{#if sum > 0}<p style="margin: 0">Samen ± <strong>{fmtEuro(sum)}</strong>{store.min_order ? `, minimum ${fmtEuro(store.min_order)}${sum < store.min_order ? `: nog ${fmtEuro(store.min_order - sum)}` : ' ✓'}` : ''}</p>{/if}
	{#if error}<div class="error" role="alert">{error}</div>{/if}
	<div class="dock"><button class="btn primary block" onclick={save} disabled={busy || !date}>{busy ? 'Opslaan…' : picked.length ? `Klopt, ${products(picked.length)} naar ${store.name}` : 'Alleen de bezorgdag opslaan'}</button></div>
</div>

<style>
	.days { display: flex; flex-wrap: wrap; gap: 8px; }
	.days button { min-height: 44px; padding: 0 14px; border-radius: 999px; border: 1px solid var(--line); background: var(--card); color: var(--ink); font: inherit; font-size: 14px; cursor: pointer; }
	.days button.on { background: var(--green-soft); border-color: var(--green); color: var(--green-ink); font-weight: 600; }
	.top { display: flex; justify-content: space-between; align-items: center; gap: 10px; }
	.list { list-style: none; margin: 0; padding: 0 14px; }
	.list li { border-top: 1px solid var(--line); }
	.list li:first-child { border-top: none; }
	.list label { display: flex; align-items: center; gap: 12px; min-height: 56px; padding: 8px 0; cursor: pointer; }
	.list input { width: 24px; height: 24px; accent-color: var(--green); flex-shrink: 0; }
	.t { min-width: 0; display: flex; flex-direction: column; gap: 2px; }
	.nm { font-weight: 600; display: flex; gap: 8px; align-items: center; }
	.ex { font-size: 13px; color: var(--muted); }
	.new { font-size: 11px; font-weight: 700; background: var(--green); color: #fff; padding: 2px 7px; border-radius: 999px; }
	@media (prefers-color-scheme: dark) { .new { color: #0d1f16; } }
	.dock { position: sticky; bottom: 0; padding: 8px 0 4px; background: var(--bg); }
</style>
