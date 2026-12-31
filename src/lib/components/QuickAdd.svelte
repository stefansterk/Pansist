<script lang="ts">
	import { friendlyError } from '#lib/auth.svelte.js';
	import { fmtIngredientQty } from '#lib/ingredients.js';
	import { fmtPacks, fmtQty } from '#lib/format.js';
	import { kitchen } from '#lib/kitchen.svelte.js';
	import { matching } from '#lib/matchOrder.js';
	import { pantry } from '#lib/pantry.svelte.js';
	import { findOwn, readWish, splitWishes, wishQty } from '#lib/quickAdd.js';
	import { shopping } from '#lib/shopping.svelte.js';
	import type { Product } from '#lib/types.js';

	/** Iets op de lijst zetten, ook meer tegelijk: "2 melk, brood en kaas". Je ziet eerst wat de app ervan maakt. */
	let { store }: { /** Winkel die in beeld is, of null. */ store: string | null } = $props();

	let text = $state('');
	let added = $state<string[]>([]);
	let error = $state('');
	let busy = $state(false);
	let input = $state<HTMLInputElement>();
	export const focus = () => input?.focus();

	/** Zelf gekozen, per getypt stukje: een product, of null = gewoon als woord. */
	let picked = $state<Record<string, string | null>>({});
	/** Van deze regel staan de andere keuzes open. */
	let open = $state('');

	const names = $derived(pantry.products.map((p) => p.name));
	/** Vaste boodschappen en wat in gerechten zit eerst. */
	const used = $derived(new Set(kitchen.ingredients.map((i) => i.product_id)));
	const weight = (p: Product) => Number(p.min_qty > 0) * 2 + Number(used.has(p.id));
	const same = (a: Product, b: Product) => pantry.setOf(a).some((x) => x.id === b.id);
	const rows = $derived(
		splitWishes(text, names).slice(0, 30).map((raw) => {
			const w = readWish(raw, names);
			const { product, maybe } = findOwn(w.name, pantry.products, same, (l) => pantry.buyChoice(pantry.setOf(l[0]).find((x) => l.includes(x)) ?? l[0]));
			const mine = picked[raw];
			const p = mine === undefined ? product : mine ? (pantry.product(mine) ?? null) : null;
			const qty = p ? wishQty(w.qty, w.unit, p) : w.qty;
			return { raw, name: w.name, unit: w.unit, p, qty, chosen: mine !== undefined, maybe: [...maybe].sort((a, b) => weight(b) - weight(a)).slice(0, 5) };
		})
	);
	/** Eén woord zonder aantal: dan volstaan de bekende knopjes, die meteen toevoegen. */
	const simple = $derived(rows.length < 2 && !rows[0]?.qty && !rows[0]?.p && !rows[0]?.chosen);
	const suggestions = $derived(!simple || text.trim().length < 2 ? [] : matching(pantry.products, text.trim(), (p) => p.name).slice(0, 5));

	const amount = (r: (typeof rows)[number]) => (r.p ? (r.qty ? (r.p.pack > 1 || r.p.unit !== 'st' ? fmtPacks(r.p, Math.round(r.qty / r.p.pack)) : fmtQty(r.p.unit, r.qty)) : '') : fmtIngredientQty(r.qty, r.unit));

	async function add(e?: SubmitEvent, only?: Product) {
		e?.preventDefault();
		if (busy) return;
		const list = only ? [{ raw: text, name: only.name, unit: null, p: only, qty: null as number | null }] : rows;
		if (!list.length) return;
		busy = true;
		error = '';
		let n = 0;
		try {
			for (const r of list) {
				await shopping.addManual(r.p?.name ?? r.name, r.p?.id ?? null, r.qty, store, r.unit);
				added = [r.p?.name ?? r.name, ...added];
				n++;
			}
			text = '';
			picked = {};
			open = '';
		} catch (err) {
			error = friendlyError(err);
			// Wat al op de lijst staat, komt er bij opnieuw proberen niet dubbel op.
			if (n) text = list.slice(n).map((r) => r.raw).join(', ');
		} finally {
			busy = false;
		}
		input?.focus();
	}
	function choose(raw: string, id: string | null) {
		picked = { ...picked, [raw]: id };
		open = '';
		input?.focus();
	}
	/** Een geplakte lijst staat onder elkaar; in dit veld past maar één regel. */
	function paste(e: ClipboardEvent) {
		const t = e.clipboardData?.getData('text') ?? '';
		if (!/[\r\n]/.test(t.trim())) return;
		e.preventDefault();
		text = [text.trim(), ...t.split(/[\r\n]+/).map((x) => x.trim())].filter(Boolean).join(', ');
	}
</script>

<div class="stack">
	{#if added.length}<p class="sub" style="margin: 0" role="status">Toegevoegd: {added.join(', ')}</p>{/if}
	{#if error}<div class="error" role="alert">{error}</div>{/if}
	{#if suggestions.length}
		<div class="sugg">
			{#each suggestions as p (p.id)}
				<button onclick={() => add(undefined, p)} disabled={busy}>+ {p.name}</button>
			{/each}
		</div>
	{:else if !simple}
		<ul class="card" aria-label="Dit komt op je lijst">
			{#each rows as r, i (`${i}-${r.raw}`)}
				{const ask = $derived(!r.p && !r.chosen && r.maybe.length > 0)}
				<li>
					<div class="row">
						<span class="t"><strong>{r.p?.name ?? r.name}</strong>{#if amount(r)}<span class="n">{amount(r)}</span>{/if}</span>
						{#if !ask && (r.maybe.length > 1 || (r.maybe.length && (r.chosen || r.maybe[0].name.toLowerCase() !== r.name.toLowerCase())))}<button class="other" onclick={() => (open = open === r.raw ? '' : r.raw)} aria-expanded={open === r.raw} aria-label={`Iets anders dan ${r.p?.name ?? r.name}`}>Anders</button>{/if}
					</div>
					{#if ask || open === r.raw}
						<div class="sugg" role="group" aria-label={`Welke ${r.name}?`}>
							{#each r.maybe.filter((p) => p.id !== r.p?.id) as p (p.id)}<button onclick={() => choose(r.raw, p.id)}>{p.name}</button>{/each}
							{#if r.p || ask}<button class="loose" onclick={() => choose(r.raw, null)}>gewoon "{r.name}"</button>{/if}
						</div>
					{/if}
				</li>
			{/each}
		</ul>
	{/if}
	<form class="addrow" onsubmit={add}>
		<input class="input" placeholder="2 melk, brood, kaas" bind:value={text} bind:this={input} onpaste={paste} aria-label="Iets toevoegen aan de lijst" autocomplete="off" enterkeyhint="done" />
		<button class="btn primary" disabled={busy || !rows.length}>{rows.length > 1 ? `Voeg ${rows.length} toe` : 'Voeg toe'}</button>
	</form>
	{#if !text && !added.length}<p class="sub" style="margin: 0">Meer tegelijk mag, ook met de microfoon van je toetsenbord.</p>{/if}
</div>

<style>
	ul { list-style: none; margin: 0; padding: 2px 14px; max-height: 40dvh; overflow-y: auto; }
	li { padding: 6px 0; }
	li + li { border-top: 1px solid var(--line); }
	.row { min-height: 40px; display: flex; align-items: center; justify-content: space-between; gap: 10px; }
	.t { min-width: 0; display: flex; flex-wrap: wrap; align-items: baseline; gap: 2px 8px; overflow-wrap: anywhere; }
	.n { font-size: 14px; color: var(--muted); }
	.other { min-height: 40px; padding: 0 4px; border: none; background: none; font: inherit; font-size: 14px; color: var(--green-ink); cursor: pointer; }
	.sugg { display: flex; flex-wrap: wrap; gap: 8px; }
	li .sugg { padding: 2px 0 6px; }
	.sugg button { min-height: 40px; padding: 0 12px; border-radius: 999px; border: 1px solid var(--line); background: var(--card); color: var(--ink); font-size: 14px; cursor: pointer; }
	.sugg .loose { border-style: dashed; color: var(--muted); }
	.addrow { display: flex; gap: 10px; }
	.addrow .input { flex: 1; min-width: 0; }
	.addrow .btn { flex-shrink: 0; }
</style>
