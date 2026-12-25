<script lang="ts">
	import { auth, friendlyError } from '#lib/auth.svelte.js';
	import { pantry } from '#lib/pantry.svelte.js';
	import { kitchen } from '#lib/kitchen.svelte.js';
	import { shopping, type Line, type ShoppingItem } from '#lib/shopping.svelte.js';
	import { isConfigured } from '#lib/supabase.js';
	import { CATEGORIES } from '#lib/types.js';
	import { fmtQty, fmtDate, fmtEuro } from '#lib/format.js';
	import { fmtIngredientQty } from '#lib/ingredients.js';
	import Empty from '#lib/components/Empty.svelte';

	$effect(() => {
		if (auth.member) {
			pantry.load();
			kitchen.load();
			shopping.load();
		}
	});

	let store = $state<string>('alle');
	let text = $state('');
	let error = $state('');
	let busy = $state('');
	let showLater = $state(false);
	let showDone = $state(false);

	const ready = $derived(pantry.loaded && kitchen.loaded && shopping.loaded);
	const all = $derived(ready ? shopping.lines : []);
	const now = $derived(all.filter((l) => !l.later));
	const later = $derived(all.filter((l) => l.later));
	const done = $derived(shopping.done);

	const storeTabs = $derived([
		...pantry.stores.map((s) => ({ id: s.id, name: s.name, color: s.color, n: now.filter((l) => l.store_id === s.id).length })),
		{ id: 'geen', name: 'Geen winkel', color: null, n: now.filter((l) => !l.store_id || !pantry.store(l.store_id)).length }
	].filter((t) => t.n > 0 || t.id === store));

	const inStore = (l: Line) => store === 'alle' || (store === 'geen' ? !l.store_id || !pantry.store(l.store_id) : l.store_id === store);
	const groups = $derived(
		CATEGORIES.map((c) => ({ ...c, items: now.filter((l) => l.category === c.id && inStore(l)).sort((a, b) => a.name.localeCompare(b.name, 'nl')) })).filter((g) => g.items.length)
	);

	const norm = (s: string) => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
	const suggestions = $derived(text.trim().length < 2 ? [] : pantry.products.filter((p) => norm(p.name).includes(norm(text.trim()))).slice(0, 5));

	const qtyText = (l: Line) => {
		const p = l.product_id ? pantry.product(l.product_id) : undefined;
		if (p && l.qty) return p.pack > 1 || p.unit !== 'st' ? `${Math.round(l.qty / p.pack)} × ${fmtQty(p.unit, p.pack)}` : fmtQty(p.unit, l.qty);
		return fmtIngredientQty(l.qty, l.unit);
	};

	async function run(key: string, fn: () => Promise<unknown>) {
		busy = key;
		error = '';
		try {
			await fn();
		} catch (e) {
			error = friendlyError(e);
		} finally {
			busy = '';
		}
	}

	async function add(e?: SubmitEvent, productId?: string) {
		e?.preventDefault();
		const name = text.trim();
		if (!name && !productId) return;
		const match = productId ?? pantry.products.find((p) => norm(p.name) === norm(name))?.id ?? null;
		await run('add', () => shopping.addManual(name, match, null, store !== 'alle' && store !== 'geen' ? store : null));
		text = '';
	}

	// Kosten: per regel de prijs bij de winkel van die regel, anders de goedkoopste bekende
	const costOf = (l: Line) => (l.product_id && l.qty ? pantry.costOf(l.product_id, l.qty, l.store_id) : null);
	const cheaperElsewhere = (l: Line) => {
		if (!l.product_id || !l.qty) return null;
		const here = pantry.priceAt(l.product_id, l.store_id);
		const best = pantry.pricesOf(l.product_id)[0];
		if (!here || !best || best.store_id === l.store_id || best.price >= here.price - 0.05) return null;
		const p = pantry.product(l.product_id)!;
		return { store: pantry.store(best.store_id)?.name ?? 'elders', save: (here.price - best.price) * (l.qty / p.pack) };
	};
	const offerOf = (l: Line) => {
		if (!l.product_id) return null;
		const pr = pantry.priceAt(l.product_id, l.store_id);
		return pr?.is_offer ? pr : null;
	};
	const visibleLines = $derived(groups.flatMap((g) => g.items));
	const total = $derived(visibleLines.reduce((s, l) => s + (costOf(l) ?? 0), 0));
	const priced = $derived(visibleLines.filter((l) => costOf(l) !== null).length);

	let priceFor = $state<string>('');
	let priceText = $state('');
	async function savePaid(item: ShoppingItem) {
		const n = Number(priceText.replace(',', '.').replace('€', '').trim());
		if (!(n >= 0) || !priceText.trim()) return;
		await run(item.id, () => shopping.setPaid(item, n));
		priceFor = '';
		priceText = '';
	}

	const doneName = (i: ShoppingItem) => (i.product_id ? (pantry.product(i.product_id)?.name ?? i.name) : i.name);
</script>

<svelte:head><title>Boodschappen · Pansist</title></svelte:head>

<main class="page stack">
	<div>
		<h1>Boodschappen</h1>
		<div class="sub">{ready ? `${now.length} op de lijst${later.length ? ` · ${later.length} voor later` : ''}` : (auth.household?.name ?? '')}</div>
	</div>

	{#if !shopping.online}
		<div class="offline" role="status">Geen internet. Je kunt gewoon afvinken; het wordt verwerkt zodra je weer online bent{shopping.pending.length ? ` (${shopping.pending.length} wachtend)` : ''}.</div>
	{:else if shopping.pending.length}
		<div class="note" role="status">Bezig met verwerken van {shopping.pending.length} afgevinkte items…</div>
	{/if}

	{#if !isConfigured || !auth.member}
		<Empty title="Je lijst is leeg" text="Log in om je boodschappenlijst te gebruiken." />
	{:else if !ready}
		<p class="sub">Laden…</p>
	{:else}
		<form class="addrow" onsubmit={add}>
			<input class="input" placeholder="Iets toevoegen" bind:value={text} aria-label="Iets toevoegen aan de lijst" autocomplete="off" />
			<button class="btn primary" disabled={busy === 'add' || !text.trim()}>Voeg toe</button>
		</form>
		{#if suggestions.length}
			<div class="sugg">
				{#each suggestions as p (p.id)}
					<button onclick={() => add(undefined, p.id)}>+ {p.name}</button>
				{/each}
			</div>
		{/if}

		{#if storeTabs.length > 1 || store !== 'alle'}
			<div class="chips" role="tablist" aria-label="Winkel">
				<button role="tab" aria-selected={store === 'alle'} class={{ on: store === 'alle' }} onclick={() => (store = 'alle')}>Alle ({now.length})</button>
				{#each storeTabs as t (t.id)}
					<button role="tab" aria-selected={store === t.id} class={{ on: store === t.id }} onclick={() => (store = t.id)}>
						{#if t.color}<span class="dot" style="background: {t.color}" aria-hidden="true"></span>{/if}{t.name} ({t.n})
					</button>
				{/each}
			</div>
		{/if}

		{#if error}<div class="error" role="alert">{error}</div>{/if}

		{#if groups.length === 0}
			<div class="card emptylist">
				<h2>Niets nodig{store !== 'alle' ? ' bij deze winkel' : ''}</h2>
				<p class="sub" style="margin: 0">Wat je weekmenu nodig heeft en wat onder het minimum komt, verschijnt hier vanzelf.</p>
			</div>
		{/if}

		{#each groups as g (g.id)}
			<section aria-labelledby={`lg-${g.id}`}>
				<h2 class="group" id={`lg-${g.id}`}>{g.name}</h2>
				<ul class="card list">
					{#each g.items as l (l.key)}
						<li>
							<button class="check" onclick={() => run(l.key, () => shopping.check(l))} disabled={busy === l.key} aria-label={`${l.name} afvinken`}>
								<span class="box" aria-hidden="true"></span>
							</button>
							<div class="txt">
								<span class="name">{l.name}</span>
								<span class="meta">{[qtyText(l), l.reasons.join(' · ')].filter(Boolean).join(' · ')}{store === 'alle' && l.store_id && pantry.store(l.store_id) ? ` · ${pantry.store(l.store_id)?.name}` : ''}</span>
								{#if offerOf(l) || cheaperElsewhere(l)}
									<span class="tags">
										{#if offerOf(l)}<span class="offer">aanbieding</span>{/if}
										{#if cheaperElsewhere(l)}<span class="cheaper">{fmtEuro(cheaperElsewhere(l)!.save)} goedkoper bij {cheaperElsewhere(l)!.store}</span>{/if}
									</span>
								{/if}
							</div>
							{#if costOf(l) !== null}<span class="cost">{fmtEuro(costOf(l)!)}</span>{/if}
							{#if l.manual}
								<button class="x" onclick={() => run(l.key, () => shopping.removeManual(l.manual!.id))} aria-label={`${l.name} van de lijst halen`}>×</button>
							{/if}
						</li>
					{/each}
				</ul>
			</section>
		{/each}

		{#if priced > 0}
			<div class="total"><span>Geschat{priced < visibleLines.length ? ` (${priced} van ${visibleLines.length} met prijs)` : ''}</span><strong>{fmtEuro(total)}</strong></div>
		{/if}

		{#if later.length}
			<button class="toggle" onclick={() => (showLater = !showLater)} aria-expanded={showLater}>
				{showLater ? '▾' : '▸'} Later kopen ({later.length}) <span class="sub">vers, voor later in de week</span>
			</button>
			{#if showLater}
				<ul class="card list">
					{#each later as l (l.key)}
						<li>
							<button class="check" onclick={() => run(l.key, () => shopping.check(l))} disabled={busy === l.key} aria-label={`${l.name} nu al afvinken`}><span class="box" aria-hidden="true"></span></button>
							<div class="txt">
								<span class="name">{l.name}</span>
								<span class="meta">{qtyText(l)} · koop vanaf {fmtDate(l.later!)} · {l.reasons.join(' · ')}</span>
							</div>
						</li>
					{/each}
				</ul>
			{/if}
		{/if}

		{#if done.length}
			<button class="toggle" onclick={() => (showDone = !showDone)} aria-expanded={showDone}>
				{showDone ? '▾' : '▸'} Afgevinkt ({done.length})
			</button>
			{#if showDone}
				<ul class="card list donelist">
					{#each done as { item, pending } (`${item.id}-${pending}`)}
						<li>
							<span class="box on" aria-hidden="true">✓</span>
							<div class="txt">
								<span class="name">{doneName(item)}</span>
								<span class="meta">{item.qty && item.product_id && pantry.product(item.product_id) ? `${fmtQty(pantry.product(item.product_id)!.unit, item.qty)} · ` : ''}{pending ? 'wacht op internet' : item.product_id ? 'in voorraad gezet' : 'gekocht'}</span>
							</div>
							{#if !pending && item.product_id}
								{#if priceFor === item.id}
									<form class="paid" onsubmit={(e) => { e.preventDefault(); savePaid(item); }}>
										<input class="input" inputmode="decimal" placeholder="€" bind:value={priceText} aria-label="Betaalde prijs" />
										<button class="btn">OK</button>
									</form>
								{:else}
									<button class="btn link" onclick={() => { priceFor = item.id; priceText = ''; }}>{item.price_paid != null ? fmtEuro(item.price_paid) : 'Prijs'}</button>
								{/if}
							{/if}
							<button class="btn link" onclick={() => run(item.id, () => shopping.uncheck(item, pending))} disabled={busy === item.id}>Terug</button>
						</li>
					{/each}
				</ul>
				<button class="btn link" onclick={() => run('clear', () => shopping.clearDone())}>Afgevinkte lijst wissen</button>
			{/if}
		{/if}
	{/if}
</main>

<style>
	.offline { background: var(--yellow); color: #13251d; border-radius: 12px; padding: 12px 14px; font-size: 14px; font-weight: 600; }
	.addrow { display: grid; grid-template-columns: 1fr auto; gap: 8px; }
	.sugg { display: flex; flex-wrap: wrap; gap: 8px; margin-top: -4px; }
	.sugg button { min-height: 34px; padding: 0 12px; border-radius: 999px; border: 1px solid var(--line); background: var(--card); color: var(--ink); font-size: 14px; cursor: pointer; }
	.chips { display: flex; gap: 8px; overflow-x: auto; scrollbar-width: none; }
	.chips button { flex-shrink: 0; display: inline-flex; align-items: center; gap: 6px; min-height: 36px; padding: 0 14px; border-radius: 999px; border: 1px solid var(--line); background: var(--card); color: var(--ink); font-size: 14px; cursor: pointer; }
	.chips button.on { background: var(--green); border-color: var(--green); color: #fff; font-weight: 600; }
	@media (prefers-color-scheme: dark) { .chips button.on { color: #0d1f16; } }
	.dot { width: 10px; height: 10px; border-radius: 50%; }
	.group { font-size: 12px; font-weight: 700; letter-spacing: 0.06em; text-transform: uppercase; color: var(--muted); margin: 6px 0 8px; }
	.emptylist { text-align: center; }
	.list { list-style: none; margin: 0; padding: 0 6px 0 4px; }
	.list li { display: flex; align-items: center; gap: 4px; border-top: 1px solid var(--line); min-height: 58px; }
	.list li:first-child { border-top: none; }
	.check { width: 48px; height: 48px; flex-shrink: 0; display: grid; place-items: center; border: none; background: none; cursor: pointer; }
	.box { width: 24px; height: 24px; border-radius: 7px; border: 2px solid var(--muted); display: grid; place-items: center; font-size: 14px; font-weight: 700; flex-shrink: 0; }
	.box.on { background: var(--green); border-color: var(--green); color: #fff; margin: 0 12px; }
	.check:hover .box { border-color: var(--green); }
	.txt { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 2px; padding: 8px 0; }
	.name { font-weight: 600; }
	.meta { font-size: 13px; color: var(--muted); }
	.x { width: 40px; height: 40px; border: none; background: none; color: var(--muted); font-size: 22px; cursor: pointer; }
	.toggle { border: none; background: none; color: var(--ink); font-weight: 600; font-size: 15px; text-align: left; padding: 8px 0; cursor: pointer; display: flex; gap: 6px; align-items: baseline; }
	.cost { font-size: 14px; font-weight: 600; color: var(--muted); padding: 0 4px; white-space: nowrap; }
	.tags { display: flex; gap: 6px; flex-wrap: wrap; margin-top: 2px; }
	.offer { font-size: 11px; font-weight: 700; background: #fdf0d2; color: #8a5300; padding: 2px 7px; border-radius: 999px; }
	.cheaper { font-size: 11px; font-weight: 700; background: var(--green-soft); color: var(--green-ink); padding: 2px 7px; border-radius: 999px; }
	.total { display: flex; justify-content: space-between; align-items: baseline; padding: 4px 4px 0; color: var(--muted); }
	.total strong { color: var(--ink); font-size: 18px; }
	.paid { display: grid; grid-template-columns: 70px auto; gap: 4px; }
	.paid .input { min-height: 38px; padding: 0 8px; font-size: 15px; }
	.paid .btn { min-height: 38px; padding: 0 10px; }
	.donelist .name { text-decoration: line-through; color: var(--muted); font-weight: 500; }
</style>
