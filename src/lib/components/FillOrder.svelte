<script lang="ts">
	import { pantry } from '#lib/pantry.svelte.js';
	import { shopping } from '#lib/shopping.svelte.js';
	import { friendlyError } from '#lib/auth.svelte.js';
	import { fmtEuro, fmtQty, fmtStock } from '#lib/format.js';
	import type { Product, Store } from '#lib/types.js';

	/** Aanvullen tot het minimum met houdbare producten; wat (bijna) op is staat bovenaan. */
	let { store, short, onClose }: { store: Store; short: number; onClose: () => void } = $props();

	let busy = $state('');
	let error = $state('');
	const onList = $derived(new Set([...shopping.lines.map((l) => l.product_id), ...shopping.items.filter((i) => i.ordered_at && !i.checked_at).map((i) => i.product_id)]));
	const rank = { op: 0, bijna: 1, leeg: 2, ok: 3 } as const;
	const rows = $derived(
		pantry.products
			.filter((p) => !onList.has(p.id) && pantry.shelfDays(p) === null)
			.map((p) => ({ p, st: pantry.statusOf(p), price: pantry.costOf(p.id, p.pack, store.id), own: p.store_id === store.id }))
			.sort((a, b) => Number(b.own) - Number(a.own) || rank[a.st] - rank[b.st] || a.p.name.localeCompare(b.p.name, 'nl'))
			.slice(0, 40)
	);
	async function add(p: Product) {
		busy = p.id;
		error = '';
		try {
			await shopping.addManual(p.name, p.id, p.pack, store.id);
		} catch (e) {
			error = friendlyError(e);
		} finally {
			busy = '';
		}
	}
</script>

<div class="stack">
	<p style="margin: 0">{short > 0 ? `Nog ongeveer ${fmtEuro(short)} tot het minimum van ${store.name}.` : `Je zit boven het minimum van ${store.name}.`} Dit zijn alleen lang houdbare producten, zodat je niets bestelt wat bederft.</p>
	<ul class="card list">
		{#each rows as { p, st, price, own } (p.id)}
			<li>
				<div class="t"><strong>{p.name}</strong><div class="sub" style="margin: 0">{[st === 'op' ? 'op' : st === 'bijna' ? 'bijna op' : fmtStock(p, pantry.stockOf(p.id)).toLowerCase(), price !== null ? fmtEuro(price) : null, own ? null : `koop je anders bij ${pantry.store(p.store_id)?.name ?? 'geen vaste winkel'}`].filter(Boolean).join(' · ')}</div></div>
				<button class="btn" onclick={() => add(p)} disabled={busy === p.id} aria-label={`${p.name} toevoegen`}>+ {fmtQty(p.unit, p.pack)}</button>
			</li>
		{:else}
			<li class="sub">Geen houdbare producten die nog niet op de lijst staan.</li>
		{/each}
	</ul>
	{#if error}<div class="error" role="alert">{error}</div>{/if}
	<button class="btn primary" onclick={onClose}>Klaar</button>
</div>

<style>
	.list { list-style: none; margin: 0; padding: 2px 14px; }
	li { display: flex; justify-content: space-between; align-items: center; gap: 10px; padding: 10px 0; border-top: 1px solid var(--line); }
	li:first-child { border-top: none; }
	.t { min-width: 0; }
	li .btn { min-height: 42px; padding: 0 12px; flex-shrink: 0; }
</style>
