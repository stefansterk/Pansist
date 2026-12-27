<script lang="ts">
	import { friendlyError } from '#lib/auth.svelte.js';
	import { compareStores } from '#lib/compareStores.js';
	import { fmtEuro } from '#lib/format.js';
	import { pantry } from '#lib/pantry.svelte.js';
	import { shopping, type Line } from '#lib/shopping.svelte.js';
	import { toast } from '#lib/toast.svelte.js';
	import StoreDot from './StoreDot.svelte';

	/** Wat kost de hele lijst per winkel, en wat kun je beter ergens anders halen? */
	let { lines }: { lines: Line[] } = $props();

	const name = (id: string) => pantry.store(id)?.name ?? 'Winkel';
	const rows = $derived(lines.filter((l) => l.product_id && l.qty).map((l) => {
		const at: Record<string, number> = {};
		for (const s of pantry.stores) {
			const c = pantry.costIn(l.product_id!, l.qty!, s.id, l.bio);
			if (c !== null) at[s.id] = c;
		}
		return { key: l.key, store: l.store_id, at };
	}));
	const cmp = $derived(compareStores(rows, pantry.stores.map((s) => s.id)));
	const missing = $derived(lines.length - cmp.rows);
	const good = $derived(cmp.stores.filter((s) => s.enough));
	const few = $derived(cmp.stores.filter((s) => !s.enough));
	const compared = $derived(good.length > 1 && good.some((s) => Math.abs(s.sum - good[0].sum) >= 0.05));
	const lineOf = (key: string) => lines.find((l) => l.key === key);
	// Alleen verplaatsen naar een winkel waar je zelf heen gaat; bij een bezorging gelden dagen en een minimum.
	const savings = $derived(cmp.savings.flatMap((s) => { const l = lineOf(s.key); return l && pantry.store(s.to)?.kind === 'winkel' && !l.plan && pantry.store(l.store_id)?.kind !== 'bezorg' ? [{ ...s, l }] : []; }));
	const total = $derived(savings.reduce((n, s) => n + s.save, 0));

	let busy = $state('');
	/** Alleen voor deze keer: de vaste winkel van het product blijft zoals hij is. */
	async function move(l: Line, to: string) {
		busy = l.key;
		try {
			const from = l.store_id;
			let undo: () => Promise<unknown>;
			if (l.manual) {
				const id = l.manual.id;
				const was = l.manual.store_id;
				await shopping.moveManual(id, to);
				undo = () => shopping.moveManual(id, was);
			} else {
				const id = await shopping.addManual(l.name, l.product_id, l.qty, to);
				undo = () => shopping.removeManual(id);
			}
			await shopping.accept(from, l.product_id);
			toast.show(`${l.name} staat nu bij ${name(to)}`, 'ok', 6000, { label: 'Ongedaan maken', run: () => { undo().catch((e) => toast.show(friendlyError(e), 'warn')); } });
		} catch (e) {
			toast.show(friendlyError(e), 'warn');
		} finally {
			busy = '';
		}
	}
</script>

<div class="stack">
	{#if compared}
		<ul class="card">
			<li><span class="t"><strong>Zoals je lijst nu is</strong></span><strong class="sum">{fmtEuro(cmp.now)}</strong></li>
			{#each good as s, i (s.id)}
				<li>
					<StoreDot color={pantry.store(s.id)?.color ?? null} color2={pantry.store(s.id)?.color2 ?? null} />
					<span class="t"><span>Alles bij {name(s.id)}</span><span class="sub">{s.known === cmp.rows ? 'alle prijzen bekend' : `${s.known} van ${cmp.rows} prijzen bekend`}{i === 0 ? ', goedkoopst' : ''}</span></span>
					<strong class={['sum', i === 0 && 'best']}>{s.known === cmp.rows ? '' : '± '}{fmtEuro(s.sum)}</strong>
				</li>
			{/each}
			{#each few as s (s.id)}
				<li class="few"><StoreDot color={pantry.store(s.id)?.color ?? null} color2={pantry.store(s.id)?.color2 ?? null} /><span class="t"><span>{name(s.id)}</span><span class="sub">te weinig prijzen: {s.known} van {cmp.rows}</span></span></li>
			{/each}
		</ul>
	{:else}
		<p class="card note0">Nog te weinig prijzen om hele winkels te vergelijken. Vul bij een paar producten ook de prijs van een andere winkel in, via ⋯ op je lijst of bij Voorraad.</p>
	{/if}

	{#if savings.length}
		<section>
			<h3>Goedkoper bij een andere winkel</h3>
			<p class="sub lead">{savings.length === 1 ? 'Scheelt' : 'Samen scheelt dit'} {fmtEuro(total)}. Halen bij een andere winkel geldt alleen voor deze keer.</p>
			<ul class="card">
				{#each savings as s (s.key)}
					<li><span class="t"><span class="nm">{s.l.name}</span><span class="sub">{fmtEuro(s.save)} goedkoper dan bij {name(s.l.store_id!)}</span></span><button class="btn small" onclick={() => move(s.l, s.to)} disabled={!!busy} aria-label={`${s.l.name} halen bij ${name(s.to)}`}>Naar {name(s.to)}</button></li>
				{/each}
			</ul>
		</section>
	{/if}

	<p class="sub foot">
		{#if missing > 0}{missing === 1 ? '1 ding op je lijst heeft' : `${missing} dingen op je lijst hebben`} nog geen prijs en {missing === 1 ? 'telt' : 'tellen'} niet mee. {/if}
		{#if compared}Kennen we een prijs bij een winkel niet, dan rekenen we met wat het nu kost.{/if}
		{#if pantry.sharing} Prijzen van andere huishoudens tellen ook mee.{/if}
	</p>
</div>

<style>
	ul { list-style: none; margin: 0; padding: 2px 14px; }
	li { display: flex; align-items: center; gap: 10px; min-height: 56px; padding: 8px 0; border-top: 1px solid var(--line); }
	li:first-child { border-top: none; }
	.t { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 1px; }
	.t .sub { margin: 0; font-size: 13px; }
	.nm { font-weight: 600; }
	.sum { white-space: nowrap; }
	.best { color: var(--green-ink); }
	.few { color: var(--muted); }
	h3 { margin: 6px 0 2px; font-size: 16px; }
	.lead { margin: 0 0 10px; }
	.foot { margin: 0; }
	.note0 { margin: 0; line-height: 1.45; }
	.btn { white-space: nowrap; }
</style>
