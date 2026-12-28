<script lang="ts">
	import { kitchen } from '#lib/kitchen.svelte.js';
	import { pantry } from '#lib/pantry.svelte.js';
	import { shopping, type Line } from '#lib/shopping.svelte.js';
	import { friendlyError } from '#lib/auth.svelte.js';
	import { convert } from '#lib/substitutes.js';
	import { fmtEuro, fmtQty, todayISO } from '#lib/format.js';
	import { packsFor } from '#lib/offers.js';
	import StoreDot from './StoreDot.svelte';

	/** Snel even halen: alleen wat voor één dag ontbreekt, bij één winkel. */
	let { date, onDone }: { date: string; onDone: (msg?: string) => void } = $props();

	type Row = { id: string; name: string; qty: number; need: number };
	type Got = Row & { item: string };
	const plan = $derived(kitchen.plan(date));
	const rows = $derived.by<Row[]>(() =>
		(kitchen.checkDays([date]).get(date)?.missing ?? []).flatMap((m) => {
			const want = pantry.product(m.product_id);
			if (!want) return [];
			const p = pantry.buyChoice(want, plan?.bio);
			const need = convert(m.short, want, p) ?? m.short;
			return [{ id: p.id, name: p.name, need, qty: Math.ceil(need / p.pack - 1e-9) * p.pack }];
		})
	);
	let got = $state<Got[]>([]);
	let busy = $state(false);
	let error = $state('');
	const all = $derived([...rows, ...got.filter((g) => !rows.some((r) => r.id === g.id))]);

	const stores = $derived(pantry.stores.filter((s) => s.kind === 'winkel'));
	/** Prijs bij deze winkel; zonder prijs daar geschat met die van een andere winkel. */
	function priceAt(r: Row, sid: string): { v: number; known: boolean; offer: boolean } | null {
		const p = pantry.product(r.id);
		if (!p) return null;
		const n = packsFor(r.qty, p.pack);
		const here = pantry.priceAt(r.id, sid, undefined, n);
		const pr = here ?? pantry.pricesOf(r.id, undefined, n)[0] ?? null;
		return pr ? { v: (pr.price * r.qty) / p.pack, known: !!here && !here.seen, offer: !!here?.is_offer } : null;
	}
	const totals = $derived(stores.map((s) => { const ps = all.map((r) => priceAt(r, s.id)); return { s, sum: ps.reduce((a, x) => a + (x?.v ?? 0), 0), sure: ps.length > 0 && ps.every((x) => x?.known) }; }));
	/** Standaard: waar de meeste producten vandaan komen, en bij gelijke stand de goedkoopste. */
	const best = $derived.by(() => {
		const n = (sid: string) => all.filter((r) => pantry.product(r.id)?.store_id === sid).length;
		return [...totals].sort((a, b) => n(b.s.id) - n(a.s.id) || a.sum - b.sum)[0]?.s.id ?? '';
	});
	let picked = $state('');
	const sid = $derived(picked || best);
	const store = $derived(pantry.store(sid));

	async function run(fn: () => Promise<unknown>) {
		busy = true;
		error = '';
		try {
			await fn();
		} catch (e) {
			error = friendlyError(e);
		} finally {
			busy = false;
		}
	}
	const check = (r: Row) =>
		run(async () => {
			if (!shopping.online) throw new Error('Snel even halen kan pas als je weer internet hebt. Afvinken op de lijst werkt wel.');
			if (!picked) picked = sid; // tijdens het halen blijft de winkel staan
			const known = new Set(shopping.done.map((d) => d.item.id));
			const own = shopping.lines.find((l) => l.product_id === r.id && !l.later && l.manual);
			if (own && own.manual && own.store_id !== sid && (own.qty ?? 0) <= r.qty) await shopping.moveManual(own.manual.id, sid);
			const line: Line = own ? { ...own, store_id: sid } : { key: `snel-${r.id}`, product_id: r.id, name: r.name, qty: r.qty, unit: null, store_id: sid, category: '', reasons: [], later: null, needBy: date, due: date, manual: null };
			await shopping.check(line, r.qty);
			const item = shopping.done.find((d) => d.item.product_id === r.id && !known.has(d.item.id))?.item;
			got = [...got, { ...r, item: item?.id ?? '' }];
		});
	const undo = (g: Got) =>
		run(async () => {
			const d = shopping.done.find((x) => x.item.id === g.item);
			if (d) await shopping.uncheck(d.item, d.pending);
			got = got.filter((x) => x.id !== g.id);
		});
	const need = (r: Row) => { const p = pantry.product(r.id); return p ? fmtQty(p.unit, r.need) : ''; };
	const amount = (r: Row) => { const p = pantry.product(r.id); return p ? (p.pack > 1 ? `${Math.round(r.qty / p.pack)} × ${fmtQty(p.unit, p.pack)}` : fmtQty(p.unit, r.qty)) : ''; };
	const when = $derived(date === todayISO() ? 'vandaag' : new Date(date + 'T12:00:00').toLocaleDateString('nl-NL', { weekday: 'long' }));
</script>

<div class="stack">
	<p class="sub" style="margin: 0">Alleen wat ontbreekt voor {when}{kitchen.recipe(plan?.recipe_id ?? null) ? ` (${kitchen.recipe(plan!.recipe_id)!.name})` : ''}.</p>
	{#if !all.length}
		<div class="note">Alles voor deze dag is in huis.</div>
	{:else}
		{#if stores.length > 1}
			<div class="stores" role="radiogroup" aria-label="Waar ga je heen?">
				{#each totals as { s, sum, sure } (s.id)}
					<button role="radio" aria-checked={s.id === sid} class={{ on: s.id === sid }} disabled={!!got.length && s.id !== sid} onclick={() => (picked = s.id)}><StoreDot color={s.color} color2={s.color2} /><span class="n">{s.name}</span>{#if sum > 0}<span>{sure ? '' : '± '}{fmtEuro(sum)}</span>{/if}</button>
				{/each}
			</div>
		{/if}
		<ul class="card list">
			{#each all as r (r.id)}
				{@render line(r, got.find((g) => g.id === r.id))}
			{/each}
		</ul>
		<p class="sub" style="margin: 0">± is geschat met de prijs van een andere winkel.</p>
	{/if}
	{#if error}<div class="error" role="alert">{error}</div>{/if}
	<button class="btn primary" onclick={() => onDone(got.length ? `${got.length} ${got.length === 1 ? 'product' : 'producten'} gehaald${store ? ` bij ${store.name}` : ''}` : undefined)}>{got.length ? `Klaar${store ? ` bij ${store.name}` : ''} · ${got.length}` : 'Sluiten'}</button>
</div>

{#snippet line(r: Row, g: Got | undefined)}
	<li class={{ done: g }}>
		<label>
			<input type="checkbox" checked={!!g} disabled={busy} onchange={() => (g ? undo(g) : check(r))} />
			<span class="t"><span class="nm">{r.name}</span><span class="sub" style="margin: 0">{g ? 'gehaald, tik om terug te zetten' : `${need(r)} nodig`}{!g && priceAt(r, sid)?.offer ? ', in de aanbieding' : ''}</span></span>
			<span class="r"><strong>{amount(r)}</strong>{#if priceAt(r, sid)}<span class="sub" style="margin: 0">{priceAt(r, sid)!.known ? '' : '± '}{fmtEuro(priceAt(r, sid)!.v)}</span>{/if}</span>
		</label>
	</li>
{/snippet}

<style>
	.stores { display: flex; flex-wrap: wrap; gap: 8px; }
	.stores button { display: inline-flex; align-items: center; gap: 7px; min-height: 44px; padding: 0 14px; border-radius: 999px; border: 1px solid var(--line); background: var(--card); color: var(--ink); font: inherit; font-size: 15px; cursor: pointer; }
	.stores button.on { border-color: var(--green); background: var(--green-soft); color: var(--green-ink); }
	.stores button.on .n { font-weight: 600; }
	.stores button:disabled { opacity: 0.45; }
	.list { list-style: none; margin: 0; padding: 0 14px; }
	li + li { border-top: 1px solid var(--line); }
	label { display: flex; align-items: center; gap: 12px; min-height: 60px; padding: 8px 0; cursor: pointer; }
	label input { width: 24px; height: 24px; flex-shrink: 0; accent-color: var(--green); }
	.t { flex: 1; min-width: 0; }
	.nm { display: block; font-weight: 600; }
	.r { display: flex; flex-direction: column; align-items: flex-end; }
	.done .nm { text-decoration: line-through; color: var(--muted); }
</style>
