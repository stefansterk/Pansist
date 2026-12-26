<script lang="ts">
	import { flushSync } from 'svelte';
	import AddButton from '#lib/components/AddButton.svelte';
	import BoughtOther from '#lib/components/BoughtOther.svelte';
	import Sheet from '#lib/components/Sheet.svelte';
	import StoreDot from '#lib/components/StoreDot.svelte';
	import { routes } from '#lib/route.svelte.js';
	import type { Category } from '#lib/types.js';
	import { toast } from '#lib/toast.svelte.js';
	import { resolve } from '$app/paths';
	import { auth, friendlyError } from '#lib/auth.svelte.js';
	import { pantry } from '#lib/pantry.svelte.js';
	import { kitchen } from '#lib/kitchen.svelte.js';
	import { shopping, type Line, type ShoppingItem } from '#lib/shopping.svelte.js';
	import { isConfigured } from '#lib/supabase.js';
	import { CATEGORIES } from '#lib/types.js';
	import { fmtQty, fmtDate, fmtEuro } from '#lib/format.js';
	import { fmtIngredientQty } from '#lib/ingredients.js';
	import Empty from '#lib/components/Empty.svelte';
	import Confirm from '#lib/components/Confirm.svelte';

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
		...pantry.stores.map((s) => ({ id: s.id, name: s.name, color: s.color, color2: s.color2 ?? null, n: now.filter((l) => l.store_id === s.id).length })),
		{ id: 'geen', name: 'Geen winkel', color: null, color2: null, n: now.filter((l) => !l.store_id || !pantry.store(l.store_id)).length }
	].filter((t) => t.id !== 'geen' || t.n > 0 || t.id === store));

	const inStore = (l: Line) => store === 'alle' || (store === 'geen' ? !l.store_id || !pantry.store(l.store_id) : l.store_id === store);
	const activeStore = $derived(store !== 'alle' && store !== 'geen' ? pantry.store(store) : undefined);
	const groups = $derived(
		CATEGORIES.map((c) => ({ ...c, items: now.filter((l) => l.category === c.id && inStore(l)).sort((a, b) => a.name.localeCompare(b.name, 'nl')) }))
			.filter((g) => g.items.length)
			.sort((a, b) => (activeStore ? routes.pos(activeStore.id, a.id) - routes.pos(activeStore.id, b.id) : 0))
	);
	const routeLearned = $derived(activeStore?.kind === 'winkel' && routes.learned(activeStore.id));
	async function resetRoute() {
		if (!activeStore) return;
		await run('route', () => routes.reset(activeStore!.id));
		toast.show('Volgorde gewist; de app leert hem opnieuw');
	}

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
		error = '';
		await run('add', () => shopping.addManual(name, match, null, store !== 'alle' && store !== 'geen' ? store : null));
		// Na het toevoegen meteen verder kunnen typen; bij een fout blijft de tekst staan.
		if (!error) {
			added = [pantry.product(match ?? '')?.name ?? name, ...added];
			text = '';
		}
		addInput?.focus();
	}

	let addOpen = $state(false);
	let addInput = $state<HTMLInputElement>();
	let added = $state<string[]>([]);
	function openAdd() {
		added = [];
		text = '';
		error = '';
		addOpen = true;
		// Meteen tekenen en focussen binnen de tik, anders opent het toetsenbord op de telefoon niet.
		flushSync();
		addInput?.focus();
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

	// ---------- bezorgwinkels ----------
	const deliveryOf = (l: Line) => (l.store_id && pantry.store(l.store_id)?.kind === 'bezorg' ? shopping.nextDelivery(l.store_id) : null);
	const tooLate = (l: Line) => { const d = deliveryOf(l); return d ? l.needBy < d.date : false; };
	const fmtDeadline = (d: Date) => d.toLocaleDateString('nl-NL', { weekday: 'short' }) + ' ' + d.toLocaleTimeString('nl-NL', { hour: '2-digit', minute: '2-digit' });
	const activeDelivery = $derived(activeStore?.kind === 'bezorg' ? shopping.nextDelivery(activeStore.id) : null);
	const orderTotal = (sid: string, date: string) =>
		shopping.orders.filter((o) => o.store_id === sid && o.date === date).flatMap((o) => o.items).reduce((s, i) => s + (i.product_id && i.qty ? (pantry.costOf(i.product_id, i.qty, sid) ?? 0) : 0), 0);
	const basketSum = $derived(activeStore && activeDelivery ? orderTotal(activeStore.id, activeDelivery.date) : 0);
	let deliverOpen = $state(false);
	let deliverItems = $state<ShoppingItem[]>([]);
	let deliverLabel = $state('');

	async function tap(l: Line) {
		const d = deliveryOf(l);
		if (d && !tooLate(l)) return run(l.key, () => shopping.order(l, l.store_id!, d.date));
		routes.record(l.store_id, l.category as Category);
		return run(l.key, () => shopping.check(l));
	}

	let menuFor = $state<string>('');
	// Bio kan een eigen product zijn (bio-variant) of alleen een bio-prijs bij hetzelfde product.
	const isBio = (l: Line) => !!l.product_id && (!!pantry.product(l.product_id)?.bio_of || (pantry.wantsBio(l.product_id) && pantry.hasBioPrice(l.product_id)));
	const bioPossible = (l: Line) => {
		const p = l.product_id ? pantry.product(l.product_id) : undefined;
		return !!p && !l.manual && (!!p.bio_of || !!pantry.bioVariant(p) || pantry.hasBioPrice(p.id));
	};
	let otherOpen = $state(false);
	let otherLine = $state<Line | null>(null);
	async function toggleBio(l: Line) {
		menuFor = '';
		const p = l.product_id ? pantry.product(l.product_id) : undefined;
		if (!p) return;
		const want = !isBio(l);
		// Bij een bio-variant geldt de keuze voor het paar: het gewone product en de bio-variant.
		const pair = [p, p.bio_of ? pantry.product(p.bio_of) : pantry.bioVariant(p)].filter((x) => !!x);
		const name = (p.bio_of ? pantry.product(p.bio_of)?.name : p.name) ?? p.name;
		await run(l.key, async () => { for (const x of pair) await pantry.patchProduct(x.id, { bio_pref: want ? 'ja' : 'nee' }); });
		toast.show(want ? `${name} voortaan biologisch` : `${name} voortaan niet biologisch`);
	}
	async function moveStore(l: Line, sid: string | null) {
		menuFor = '';
		if (l.manual) await run(l.key, () => shopping.moveManual(l.manual!.id, sid));
		else if (l.product_id) await run(l.key, () => pantry.patchProduct(l.product_id!, { store_id: sid }));
	}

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
		<div class="sub">{ready ? `${now.length} op de lijst${later.length ? ` · ${later.length} voor later` : ''}${total > 0 ? ` · ± ${fmtEuro(total)}` : ''}` : (auth.household?.name ?? '')}</div>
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
		{#if pantry.stores.length}
			<div class="chips" role="tablist" aria-label="Winkel">
				<button role="tab" aria-selected={store === 'alle'} class={{ on: store === 'alle' }} onclick={() => (store = 'alle')}>Alle ({now.length})</button>
				{#each storeTabs as t (t.id)}
					<button role="tab" aria-selected={store === t.id} class={{ on: store === t.id }} onclick={() => (store = t.id)}>
						{#if t.color}<StoreDot color={t.color} color2={t.color2} />{/if}{t.name} ({t.n})
					</button>
				{/each}
			</div>
		{/if}

		{#if activeStore?.kind === 'bezorg'}
			<div class="card delivery">
				{#if activeDelivery}
					<div><strong>{activeStore.name}</strong> bezorgt <strong>{fmtDate(activeDelivery.date)}</strong> · bestellen vóór {fmtDeadline(activeDelivery.deadline)}</div>
					{#if activeStore.min_order}
						<div class="sub" style="margin: 0">In je mandje: {fmtEuro(basketSum)} · minimum {fmtEuro(activeStore.min_order)}{basketSum < activeStore.min_order ? ` (nog ${fmtEuro(activeStore.min_order - basketSum)})` : ' ✓'}</div>
					{/if}
					<div class="sub" style="margin: 0">Vink aan wat je in het mandje van {activeStore.name} doet. Het gaat pas in je voorraad als het bezorgd is.</div>
				{:else}
					<div>Stel onder <strong>Meer → Winkels</strong> de bezorgdagen van {activeStore.name} in, dan houdt Pansist de bestelling en de deadline bij.</div>
				{/if}
			</div>
		{/if}

		{#if error}<div class="error" role="alert">{error}</div>{/if}

		{#if groups.length === 0}
			<div class="card emptylist">
				<h2>Niets nodig{store !== 'alle' ? ' bij deze winkel' : ''}</h2>
				<p class="sub" style="margin: 0">Wat je weekmenu nodig heeft en wat onder het minimum komt, verschijnt hier vanzelf.</p>
			</div>
		{/if}

		{#if activeStore?.kind === 'winkel' && groups.length > 1}
			<p class="route sub">
				{#if routeLearned}
					Op volgorde van jullie looproute bij {activeStore.name}. <button class="linkish" onclick={resetRoute} disabled={busy === 'route'}>Opnieuw leren</button>
				{:else}
					Vink af in de volgorde waarin je door de winkel loopt; de lijst leert die volgorde.
				{/if}
			</p>
		{/if}

		{#each groups as g (g.id)}
			<section aria-labelledby={`lg-${g.id}`}>
				<h2 class="group" id={`lg-${g.id}`}>{g.name}</h2>
				<ul class="card list">
					{#each g.items as l (l.key)}
						<li>
							<button class="check" onclick={() => tap(l)} disabled={busy === l.key} aria-label={deliveryOf(l) && !tooLate(l) ? `${l.name} in het mandje bij ${pantry.store(l.store_id)?.name}` : `${l.name} afvinken`}>
								<span class={['box', deliveryOf(l) && !tooLate(l) && 'cart']} aria-hidden="true"></span>
							</button>
							<div class="txt">
								<span class="name">{l.name}</span>
								<span class="meta">{[qtyText(l), l.reasons.join(' · ')].filter(Boolean).join(' · ')}{store === 'alle' && l.store_id && pantry.store(l.store_id) ? ` · ${pantry.store(l.store_id)?.name}` : ''}</span>
								{#if deliveryOf(l)}
									<span class="tags">
										{#if tooLate(l)}<span class="late">nodig vóór de bezorging · afvinken = zelf halen</span>{:else}<span class="via">via {pantry.store(l.store_id)?.name}, bezorgt {fmtDate(deliveryOf(l)!.date)}</span>{/if}
									</span>
								{/if}
								{#if offerOf(l) || cheaperElsewhere(l) || isBio(l)}
									<span class="tags">
										{#if isBio(l)}<span class="bio">bio</span>{/if}
										{#if offerOf(l)}<span class="offer">aanbieding</span>{/if}
										{#if cheaperElsewhere(l)}<span class="cheaper">{fmtEuro(cheaperElsewhere(l)!.save)} goedkoper bij {cheaperElsewhere(l)!.store}</span>{/if}
									</span>
								{/if}
							</div>
							{#if costOf(l) !== null}<span class="cost">{fmtEuro(costOf(l)!)}</span>{/if}
							<button class="x" onclick={() => (menuFor = menuFor === l.key ? '' : l.key)} aria-label={`Meer voor ${l.name}`} aria-expanded={menuFor === l.key}>⋯</button>
						</li>
						{#if menuFor === l.key}
							<li class="menu">
								<span class="sub" style="margin: 0">{l.manual ? 'Halen bij' : 'Vaste winkel'}:</span>
								{#each pantry.stores as st (st.id)}
									<button class={{ on: l.store_id === st.id }} onclick={() => moveStore(l, st.id)}>{st.name}</button>
								{/each}
								<button class={{ on: !l.store_id }} onclick={() => moveStore(l, null)}>Geen</button>
								{#if l.manual}<button class="rm" onclick={() => { menuFor = ''; run(l.key, () => shopping.removeManual(l.manual!.id)); }}>Van de lijst halen</button>{/if}
								<button onclick={() => { menuFor = ''; otherLine = l; otherOpen = true; }}>Iets anders gekocht</button>
								{#if bioPossible(l)}<button onclick={() => toggleBio(l)}>{isBio(l) ? 'Niet bio' : 'Bio'}</button>{/if}
								{#if !l.manual && l.product_id}<a class="rm" href={resolve('/voorraad')}>Minimum aanpassen bij Voorraad</a>{/if}
							</li>
						{/if}
					{/each}
				</ul>
			</section>
		{/each}

		{#if priced > 0}
			<div class="total"><span>Geschat{priced < visibleLines.length ? ` (${priced} van ${visibleLines.length} met prijs)` : ''}</span><strong>{fmtEuro(total)}</strong></div>
		{/if}

		{#each shopping.orders as o (`${o.store_id}|${o.date}`)}
			<section class="card order">
				<div class="ohead">
					<div><strong>Onderweg · {pantry.store(o.store_id)?.name ?? 'Bezorging'}</strong><div class="sub" style="margin: 0">bezorgt {fmtDate(o.date)} · {o.items.length} {o.items.length === 1 ? 'item' : 'items'}</div></div>
					<button class="btn primary small" onclick={() => { deliverItems = o.items; deliverLabel = `${pantry.store(o.store_id)?.name ?? 'De bestelling'} van ${fmtDate(o.date)}`; deliverOpen = true; }}>Bezorgd</button>
				</div>
				<ul class="olist">
					{#each o.items as i (i.id)}
						<li><span>{i.product_id ? (pantry.product(i.product_id)?.name ?? i.name) : i.name}{i.qty && i.product_id && pantry.product(i.product_id) ? ` · ${fmtQty(pantry.product(i.product_id)!.unit, i.qty)}` : ''}</span>
						<button class="btn link" onclick={() => run(i.id, () => shopping.unorder(i))} disabled={busy === i.id}>Uit mandje</button></li>
					{/each}
				</ul>
			</section>
		{/each}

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
	{#if ready}<AddButton label="Iets toevoegen" onclick={openAdd} />{/if}
</main>

<Confirm bind:open={deliverOpen} title="Bestelling bezorgd?" text={`Alles van ${deliverLabel} gaat nu in je voorraad. Ontbrak er iets? Haal dat dan eerst uit het mandje.`} confirmLabel="Ja, in voorraad zetten" onConfirm={() => shopping.delivered(deliverItems)} />

<Sheet bind:open={addOpen} title={activeStore ? `Toevoegen aan ${activeStore.name}` : 'Toevoegen aan je lijst'}>
	<div class="stack">
		{#if added.length}<p class="sub" style="margin: 0" role="status">Toegevoegd: {added.join(', ')}</p>{/if}
		{#if error}<div class="error" role="alert">{error}</div>{/if}
		{#if suggestions.length}
			<div class="sugg">
				{#each suggestions as p (p.id)}
					<button onclick={() => add(undefined, p.id)} disabled={busy === 'add'}>+ {p.name}</button>
				{/each}
			</div>
		{/if}
		<form class="addrow" onsubmit={add}>
			<input class="input" placeholder="Bijv. koffie" bind:value={text} bind:this={addInput} aria-label="Iets toevoegen aan de lijst" autocomplete="off" enterkeyhint="done" />
			<button class="btn primary" disabled={busy === 'add' || !text.trim()}>Voeg toe</button>
		</form>
	</div>
</Sheet>

<Sheet bind:open={otherOpen} title="Iets anders gekocht">
	{#if otherOpen && otherLine}
		{#key otherLine.key}<BoughtOther line={otherLine} onDone={(m, warn) => { otherOpen = false; toast.show(m, warn ? 'warn' : 'ok', warn ? 8000 : 4000); }} />{/key}
	{/if}
</Sheet>

<style>
	.offline { background: var(--yellow); color: #13251d; border-radius: 12px; padding: 12px 14px; font-size: 14px; font-weight: 600; }
	.addrow { display: grid; grid-template-columns: 1fr auto; gap: 8px; }
	.sugg { display: flex; flex-wrap: wrap; gap: 8px; }
	.sugg button { min-height: 40px; padding: 0 12px; border-radius: 999px; border: 1px solid var(--line); background: var(--card); color: var(--ink); font-size: 14px; cursor: pointer; }
	.chips { display: flex; gap: 8px; overflow-x: auto; scrollbar-width: none; }
	.chips button { flex-shrink: 0; display: inline-flex; align-items: center; gap: 6px; min-height: 36px; padding: 0 14px; border-radius: 999px; border: 1px solid var(--line); background: var(--card); color: var(--ink); font-size: 14px; cursor: pointer; }
	.chips button.on { background: var(--green); border-color: var(--green); color: #fff; font-weight: 600; }
	@media (prefers-color-scheme: dark) { .chips button.on { color: #0d1f16; } }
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
	.menu { display: flex; flex-wrap: wrap; gap: 6px; align-items: center; padding: 8px 8px 12px 52px !important; min-height: 0 !important; border-top: none !important; }
	.menu button, .menu a { min-height: 32px; padding: 0 10px; border-radius: 999px; border: 1px solid var(--line); background: var(--bg); color: var(--ink); font-size: 13px; cursor: pointer; text-decoration: none; display: inline-flex; align-items: center; }
	.menu button.on { background: var(--green-soft); border-color: var(--green); color: var(--green-ink); font-weight: 600; }
	.menu .rm { color: var(--danger); border-color: transparent; background: none; }
	.menu a.rm { color: var(--green); }
	.x { width: 40px; height: 40px; border: none; background: none; color: var(--muted); font-size: 22px; cursor: pointer; }
	.toggle { border: none; background: none; color: var(--ink); font-weight: 600; font-size: 15px; text-align: left; padding: 8px 0; cursor: pointer; display: flex; gap: 6px; align-items: baseline; }
	.cost { font-size: 14px; font-weight: 600; color: var(--muted); padding: 0 4px; white-space: nowrap; }
	.tags { display: flex; gap: 6px; flex-wrap: wrap; margin-top: 2px; }
	.bio { font-size: 11px; font-weight: 700; background: #e3f1d8; color: #2f5c12; padding: 2px 7px; border-radius: 999px; }
	.offer { font-size: 11px; font-weight: 700; background: #fdf0d2; color: #8a5300; padding: 2px 7px; border-radius: 999px; }
	.cheaper { font-size: 11px; font-weight: 700; background: var(--green-soft); color: var(--green-ink); padding: 2px 7px; border-radius: 999px; }
	.total { display: flex; justify-content: space-between; align-items: baseline; padding: 4px 4px 0; color: var(--muted); }
	.total strong { color: var(--ink); font-size: 18px; }
	.paid { display: grid; grid-template-columns: 70px auto; gap: 4px; }
	.paid .input { min-height: 38px; padding: 0 8px; font-size: 15px; }
	.paid .btn { min-height: 38px; padding: 0 10px; }
	.box.cart { border-style: dashed; border-color: var(--green); }
	.via { font-size: 11px; font-weight: 600; color: var(--green-ink); background: var(--green-soft); padding: 2px 7px; border-radius: 999px; }
	.late { font-size: 11px; font-weight: 700; color: #8a5300; background: #fdf0d2; padding: 2px 7px; border-radius: 999px; }
	.delivery { display: flex; flex-direction: column; gap: 6px; font-size: 15px; line-height: 1.45; border-color: var(--green); }
	.order { display: flex; flex-direction: column; gap: 8px; border-color: var(--green); }
	.ohead { display: flex; justify-content: space-between; align-items: center; gap: 10px; }
	.small { min-height: 40px; padding: 0 14px; }
	.olist { list-style: none; margin: 0; padding: 0; }
	.olist li { display: flex; justify-content: space-between; align-items: center; gap: 8px; border-top: 1px solid var(--line); min-height: 42px; font-size: 15px; }
	.donelist .name { text-decoration: line-through; color: var(--muted); font-weight: 500; }
	.route { margin: 0; font-size: 13px; }
	.linkish { border: none; background: none; padding: 0; font: inherit; color: var(--green); text-decoration: underline; cursor: pointer; }
</style>
