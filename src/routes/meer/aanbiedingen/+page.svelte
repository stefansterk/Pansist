<script lang="ts">
	import { resolve } from '$app/paths';
	import { auth, friendlyError } from '#lib/auth.svelte.js';
	import { pantry } from '#lib/pantry.svelte.js';
	import { addDaysISO, fmtDate, fmtEuro, fmtQty, todayISO } from '#lib/format.js';
	import { toast } from '#lib/toast.svelte.js';
	import StoreDot from '#lib/components/StoreDot.svelte';

	$effect(() => {
		if (auth.member) pantry.load();
	});

	let pid = $state('');
	let sid = $state('');
	let price = $state('');
	let until = $state(addDaysISO(todayISO(), 6));
	let busy = $state(false);
	let error = $state('');
	const products = $derived([...pantry.products].sort((a, b) => a.name.localeCompare(b.name, 'nl')));
	const chosen = $derived(pantry.product(pid));

	async function run(fn: () => Promise<unknown>, msg: string) {
		busy = true;
		error = '';
		try {
			await fn();
			toast.show(msg);
		} catch (e) {
			error = friendlyError(e);
		} finally {
			busy = false;
		}
	}
	function save(e: SubmitEvent) {
		e.preventDefault();
		const n = Number(price.replace(',', '.').replace('€', '').trim());
		if (!pid || !sid) return (error = 'Kies een product en een winkel.');
		if (!price.trim() || !(n >= 0)) return (error = 'Vul de actieprijs in, bijvoorbeeld 1,29.');
		run(async () => {
			await pantry.addPrice(pid, sid, n, true, until || null);
			pid = '';
			price = '';
		}, 'Aanbieding toegevoegd');
	}
</script>

<svelte:head><title>Aanbiedingen · Pansist</title></svelte:head>

<main class="page stack">
	<a class="back" href={resolve('/meer')}>‹ Meer</a>
	<h1>Aanbiedingen</h1>
	<p class="sub" style="margin: 0">Pansist rekent met deze prijzen tot de einddatum en stelt gerechten met een aanbieding iets eerder voor.</p>
	{#if auth.member && pantry.loaded}
		{#if pantry.offers.length}
			<ul class="card list">
				{#each pantry.offers as { pr, p, regular } (pr.id)}
					<li>
						<div class="t">
							<strong>{p.name}{pr.organic ? ' (bio)' : ''}</strong>
							<div class="sub" style="margin: 0"><StoreDot color={pantry.store(pr.store_id)?.color ?? null} color2={pantry.store(pr.store_id)?.color2 ?? null} /> {pantry.store(pr.store_id)?.name ?? 'Onbekende winkel'}{pr.offer_until ? ` · t/m ${fmtDate(pr.offer_until)}` : ''}</div>
						</div>
						<div class="p"><strong>{fmtEuro(pr.price)}</strong>{#if regular && regular.price > pr.price}<s>{fmtEuro(regular.price)}</s>{/if}</div>
						<button class="btn link" onclick={() => run(() => pantry.endOffer(pr.id), 'Aanbieding gestopt')} disabled={busy} aria-label={`Aanbieding van ${p.name} stoppen`}>Stop</button>
					</li>
				{/each}
			</ul>
		{:else}
			<p class="card" style="margin: 0">Er lopen geen aanbiedingen.</p>
		{/if}

		<form class="card stack" onsubmit={save}>
			<h2>Aanbieding toevoegen</h2>
			<div class="field"><label for="of-p">Product</label><select id="of-p" class="input" bind:value={pid} onchange={() => (sid = pantry.product(pid)?.store_id ?? sid)}><option value="">Kies een product</option>{#each products as p (p.id)}<option value={p.id}>{p.name}{p.brand ? ` · ${p.brand}` : ''}</option>{/each}</select></div>
			<div class="field"><label for="of-s">Winkel</label><select id="of-s" class="input" bind:value={sid}><option value="">Kies een winkel</option>{#each pantry.stores as s (s.id)}<option value={s.id}>{s.name}</option>{/each}</select></div>
			<div class="two">
				<div class="field"><label for="of-e">Actieprijs{chosen ? ` per ${fmtQty(chosen.unit, chosen.pack)}` : ''}</label><input id="of-e" class="input" inputmode="decimal" placeholder="€" bind:value={price} /></div>
				<div class="field"><label for="of-u">Geldig t/m</label><input id="of-u" class="input" type="date" bind:value={until} min={todayISO()} /></div>
			</div>
			<p class="sub" style="margin: 0">Bij 1+1 gratis vul je de helft van de prijs in.</p>
			{#if error}<div class="error" role="alert">{error}</div>{/if}
			<button class="btn primary" disabled={busy}>Toevoegen</button>
		</form>
	{/if}
</main>

<style>
	.back { text-decoration: none; font-weight: 600; min-height: 40px; display: inline-flex; align-items: center; }
	.list { list-style: none; margin: 0; padding: 2px 14px; }
	li { display: flex; align-items: center; gap: 10px; padding: 10px 0; border-top: 1px solid var(--line); }
	li:first-child { border-top: none; }
	.t { flex: 1; min-width: 0; }
	.p { display: flex; flex-direction: column; align-items: flex-end; }
	s { font-size: 13px; color: var(--muted); }
	.two { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; align-items: end; }
	select.input { padding-right: 10px; }
</style>
