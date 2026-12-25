<script lang="ts">
	import { auth, friendlyError } from '#lib/auth.svelte.js';
	import { pantry } from '#lib/pantry.svelte.js';
	import { isConfigured } from '#lib/supabase.js';
	import { CATEGORIES, type Product } from '#lib/types.js';
	import { fmtStock, fmtQty, fmtDate, daysUntil } from '#lib/format.js';
	import Empty from '#lib/components/Empty.svelte';
	import Sheet from '#lib/components/Sheet.svelte';
	import AddProduct from '#lib/components/AddProduct.svelte';
	import ProductDetail from '#lib/components/ProductDetail.svelte';

	$effect(() => {
		if (auth.member) pantry.load();
	});

	let q = $state('');
	let filter = $state<'alles' | 'bijna' | 'datum' | 'inhuis'>('alles');
	let addOpen = $state(false);
	let detailOpen = $state(false);
	let detailId = $state('');
	let busyId = $state('');
	let error = $state('');

	const norm = (s: string) => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');

	const counts = $derived({
		bijna: pantry.products.filter((p) => ['op', 'bijna'].includes(pantry.statusOf(p))).length,
		datum: pantry.products.filter((p) => pantry.expiringSoon(p.id)).length,
		inhuis: pantry.products.filter((p) => pantry.stockOf(p.id) > 0).length
	});

	const visible = $derived(
		pantry.products.filter((p) => {
			if (q.trim() && !norm(`${p.name} ${p.brand ?? ''}`).includes(norm(q.trim()))) return false;
			if (filter === 'bijna') return ['op', 'bijna'].includes(pantry.statusOf(p));
			if (filter === 'datum') return pantry.expiringSoon(p.id);
			if (filter === 'inhuis') return pantry.stockOf(p.id) > 0;
			return true;
		})
	);

	const groups = $derived(
		CATEGORIES.map((c) => ({ ...c, items: visible
			.filter((p) => p.category === c.id)
			.sort((a, b) => a.name.localeCompare(b.name, 'nl'))
			.map((p) => ({ p, st: pantry.statusOf(p), stock: pantry.stockOf(p.id), exp: pantry.nextExpiry(p.id) })) })).filter((g) => g.items.length)
	);

	function open(p: Product) {
		detailId = p.id;
		addOpen = false;
		detailOpen = true;
	}

	async function quick(p: Product, dir: 1 | -1) {
		busyId = p.id;
		error = '';
		try {
			if (dir > 0) await pantry.add(p.id, p.pack, pantry.defaultExpiry(p));
			else await pantry.use(p.id, Math.min(p.pack, pantry.stockOf(p.id)));
		} catch (e) {
			error = friendlyError(e);
		} finally {
			busyId = '';
		}
	}
</script>

<svelte:head><title>Voorraad · Pansist</title></svelte:head>

<main class="page stack">
	<div class="head">
		<div>
			<h1>Voorraad</h1>
			<div class="sub">{pantry.products.length} producten · {counts.inhuis} in huis{counts.bijna ? ` · ${counts.bijna} bijna op` : ''}</div>
		</div>
		{#if auth.member}
			<button class="add" onclick={() => (addOpen = true)} aria-label="Product toevoegen">
				<svg aria-hidden="true" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><path d="M12 5v14M5 12h14" /></svg>
			</button>
		{/if}
	</div>

	{#if !isConfigured || !auth.member}
		<Empty title="Nog geen producten" text="Log in om je voorraad bij te houden." />
	{:else if !pantry.loaded}
		<p class="sub">Laden…</p>
	{:else if pantry.products.length === 0}
		<div class="card empty stack">
			<h2>Begin met je voorraad</h2>
			<p class="sub" style="margin: 0">Zoek een product, scan de barcode of vul het zelf in. Begin met wat je altijd in huis wilt hebben, zoals melk, brood en eieren.</p>
			<button class="btn primary" onclick={() => (addOpen = true)}>Eerste product toevoegen</button>
		</div>
	{:else}
		<input class="input" type="search" placeholder="Zoek in je voorraad" bind:value={q} aria-label="Zoek in je voorraad" />
		<div class="chips" role="group" aria-label="Filter">
			<button class={{ on: filter === 'alles' }} onclick={() => (filter = 'alles')}>Alles</button>
			<button class={{ on: filter === 'inhuis' }} onclick={() => (filter = 'inhuis')}>In huis</button>
			<button class={{ on: filter === 'bijna' }} onclick={() => (filter = 'bijna')}>Bijna op{counts.bijna ? ` (${counts.bijna})` : ''}</button>
			<button class={{ on: filter === 'datum' }} onclick={() => (filter = 'datum')}>Datum{counts.datum ? ` (${counts.datum})` : ''}</button>
		</div>
		{#if error}<div class="error" role="alert">{error}</div>{/if}

		{#each groups as g (g.id)}
			<section aria-labelledby={`g-${g.id}`}>
				<h2 class="group" id={`g-${g.id}`}>{g.name}</h2>
				<ul class="card list">
					{#each g.items as { p, st, stock, exp } (p.id)}
						<li>
							<button class="main" onclick={() => open(p)}>
								<span class="name">{p.name}</span>
								<span class="meta">
									<span class={['qty', st]}>{fmtStock(p, stock)}</span>
									{#if st === 'bijna'}<span class="badge bijna">bijna op</span>{/if}
									{#if st === 'op'}<span class="badge op">op</span>{/if}
									{#if exp && daysUntil(exp) <= 2}<span class={['badge', daysUntil(exp) < 0 ? 'op' : 'bijna']}>{daysUntil(exp) < 0 ? 'over datum' : `tot ${fmtDate(exp)}`}</span>{/if}
								</span>
							</button>
							<div class="quick">
								<button onclick={() => quick(p, -1)} disabled={busyId === p.id || stock <= 0} aria-label={`${fmtQty(p.unit, p.pack)} ${p.name} minder`}>−</button>
								<button onclick={() => quick(p, 1)} disabled={busyId === p.id} aria-label={`${fmtQty(p.unit, p.pack)} ${p.name} erbij`}>+</button>
							</div>
						</li>
					{/each}
				</ul>
			</section>
		{:else}
			<p class="sub" style="text-align: center">Niets gevonden.</p>
		{/each}
	{/if}
</main>

<Sheet bind:open={addOpen} title="Product toevoegen">
	<AddProduct onOpen={open} onDone={(p) => open(p)} />
</Sheet>

<Sheet bind:open={detailOpen} title={pantry.product(detailId)?.name ?? 'Product'}>
	<ProductDetail productId={detailId} onClose={() => (detailOpen = false)} />
</Sheet>

<style>
	.head { display: flex; justify-content: space-between; align-items: flex-start; gap: 12px; }
	.add { width: 46px; height: 46px; border-radius: 14px; border: none; background: var(--green); color: #fff; display: grid; place-items: center; cursor: pointer; flex-shrink: 0; }
	@media (prefers-color-scheme: dark) { .add { color: #0d1f16; } }
	.empty { text-align: left; }
	.chips { display: flex; gap: 8px; overflow-x: auto; scrollbar-width: none; }
	.chips button { flex-shrink: 0; min-height: 36px; padding: 0 14px; border-radius: 999px; border: 1px solid var(--line); background: var(--card); color: var(--ink); font-size: 14px; cursor: pointer; }
	.chips button.on { background: var(--green); border-color: var(--green); color: #fff; font-weight: 600; }
	@media (prefers-color-scheme: dark) { .chips button.on { color: #0d1f16; } }
	.group { font-size: 12px; font-weight: 700; letter-spacing: 0.06em; text-transform: uppercase; color: var(--muted); margin: 6px 0 8px; }
	.list { list-style: none; margin: 0; padding: 0 0 0 14px; }
	.list li { display: flex; align-items: center; gap: 8px; border-top: 1px solid var(--line); min-height: 58px; }
	.list li:first-child { border-top: none; }
	.main { flex: 1; min-width: 0; display: flex; flex-direction: column; align-items: flex-start; gap: 3px; padding: 8px 0; border: none; background: none; color: var(--ink); text-align: left; cursor: pointer; }
	.name { font-weight: 600; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; max-width: 100%; }
	.meta { display: flex; gap: 6px; align-items: center; flex-wrap: wrap; font-size: 13px; color: var(--muted); }
	.qty.op, .qty.leeg { color: var(--muted); }
	.badge { font-size: 11px; font-weight: 700; padding: 2px 7px; border-radius: 999px; }
	.badge.bijna { background: #fdf0d2; color: #8a5300; }
	.badge.op { background: var(--danger-soft); color: var(--danger); }
	@media (prefers-color-scheme: dark) { .badge.bijna { background: #3d3214; color: var(--yellow); } }
	.quick { display: flex; gap: 6px; padding-right: 10px; }
	.quick button { width: 40px; height: 40px; border-radius: 12px; border: 1px solid var(--line); background: var(--bg); color: var(--ink); font-size: 20px; cursor: pointer; }
	.quick button:disabled { opacity: 0.4; }
</style>
