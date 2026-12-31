<script lang="ts">
	import BackLink from '#lib/components/BackLink.svelte';
	import { resolve } from '$app/paths';
	import { auth, friendlyError } from '#lib/auth.svelte.js';
	import { pantry } from '#lib/pantry.svelte.js';
	import { addDaysISO, agoText, fmtEuro, fmtQty, todayISO } from '#lib/format.js';
	import { offerTerms } from '#lib/offers.js';
	import { toast } from '#lib/toast.svelte.js';
	import StoreDot from '#lib/components/StoreDot.svelte';
	import Choice from '#lib/components/Choice.svelte';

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
	<BackLink href={resolve('/meer')} label="Meer" />
	<h1>Aanbiedingen</h1>
	{#if auth.member && pantry.loaded}
		{#if pantry.offers.length}
			{#each [{ title: '', items: pantry.offers.filter((o) => !o.coming) }, { title: 'Binnenkort', items: pantry.offers.filter((o) => o.coming) }].filter((g) => g.items.length) as g (g.title)}
				{#if g.title}<h2>{g.title}</h2>{/if}
				<ul class="card list">
					{#each g.items as { pr, p, regular, coming } (pr.id)}
						{const v = $derived(pantry.judge(pr))}
						<li>
							<div class="t">
								<strong>{p.name}{pr.organic ? ' (bio)' : ''}</strong>
								<div class="sub" style="margin: 0"><StoreDot color={pantry.store(pr.store_id)?.color ?? null} color2={pantry.store(pr.store_id)?.color2 ?? null} /> {pantry.store(pr.store_id)?.name ?? 'Onbekende winkel'}{pr.offer_text || pr.offer_until || pr.offer_card || coming ? ` · ${offerTerms(pr, todayISO()).replace(/^aanbieding, /, '')}` : ''}{pr.seen ? ` · ${agoText(pr.seen.on)} gezien door ${pr.seen.households > 1 ? `${pr.seen.households} anderen` : 'een ander'}` : ''}</div>
								{#if v}<div class={['sub', v.good && 'good']} style="margin: 0">{v.text}</div>{/if}
							</div>
							<div class="p"><strong>{fmtEuro(pr.price)}</strong>{#if regular && regular.price > pr.price}<s>{fmtEuro(regular.price)}</s>{/if}</div>
							{#if !pr.seen}<button class="btn link" onclick={() => run(() => pantry.endOffer(pr.id), coming ? 'Aanbieding verwijderd' : 'Aanbieding gestopt')} disabled={busy} aria-label={`Aanbieding van ${p.name} ${coming ? 'verwijderen' : 'stoppen'}`}>{coming ? 'Weg' : 'Stop'}</button>{/if}
						</li>
					{/each}
				</ul>
			{/each}
		{:else}
			<p class="card" style="margin: 0">Er lopen geen aanbiedingen.</p>
		{/if}

		<form class="card stack" onsubmit={save}>
			<h2>Aanbieding toevoegen</h2>
			<div class="field"><label for="of-p">Product</label><Choice id="of-p" label="Product" placeholder="Kies een product" bind:value={pid} onchange={(v) => (sid = pantry.product(v)?.store_id ?? sid)} options={products.map((p) => ({ id: p.id, name: p.name, hint: [p.brand, pantry.isBio(p) && 'biologisch'].filter(Boolean).join(', ') }))} /></div>
			<div class="field"><label for="of-s">Winkel</label><Choice id="of-s" label="Winkel" placeholder="Kies een winkel" bind:value={sid} options={pantry.stores.map((s) => ({ ...s, dot: true }))} /></div>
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
	.list { list-style: none; margin: 0; padding: 2px 14px; }
	li { display: flex; align-items: center; gap: 10px; padding: 10px 0; border-top: 1px solid var(--line); }
	li:first-child { border-top: none; }
	.t { flex: 1; min-width: 0; }
	.p { display: flex; flex-direction: column; align-items: flex-end; }
	.good { color: var(--green-ink); font-weight: 600; }
	s { font-size: 13px; color: var(--muted); }
	.two { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; align-items: end; }
</style>
