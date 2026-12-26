<script lang="ts">
	import { pantry } from '#lib/pantry.svelte.js';
	import { friendlyError } from '#lib/auth.svelte.js';
	import { fmtStock } from '#lib/format.js';
	import type { Product } from '#lib/types.js';

	/** Producten die elkaar mogen vervangen, en de biologische variant. */
	let { product: p }: { product: Product } = $props();

	const members = $derived(pantry.groupOf(p));
	const options = $derived(
		pantry.products
			.filter((x) => x.id !== p.id && !members.some((m) => m.id === x.id))
			.sort((a, b) => Number(b.category === p.category) - Number(a.category === p.category) || a.name.localeCompare(b.name, 'nl'))
	);
	let adding = $state(false);
	let pick = $state('');
	let bio = $state(false);
	let busy = $state(false);
	let error = $state('');
	const chosen = $derived(pantry.product(pick));
	// Eén bio-variant per product, en geen bio-variant van een bio-variant.
	const canBio = $derived(!!chosen && !p.bio_of && !pantry.bioVariant(p) && !chosen.bio_of && !pantry.bioVariant(chosen) && !(p.organic && chosen.organic));
	// Is dit product zelf biologisch en het andere niet, dan is dit de bio-variant van het andere.
	const reversed = $derived(!!p.organic && !!chosen && !chosen.organic);
	const label = (x: Product) => [x.name, x.brand].filter(Boolean).join(' · ');

	async function act(fn: () => Promise<void>) {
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
	const link = () =>
		act(async () => {
			if (reversed) await pantry.linkSubs(pick, p.id, bio && canBio);
			else await pantry.linkSubs(p.id, pick, bio && canBio);
			adding = false;
			pick = '';
			bio = false;
		});
</script>

<section class="card stack">
	<div class="head"><h3>Vervangers</h3>{#if !adding && options.length}<button class="btn link" onclick={() => (adding = true)}>+ Koppelen</button>{/if}</div>
	{#if !members.length && !adding}<p class="sub" style="margin: 0">Koppel een product dat ook goed is, zoals een ander merk of de bio-variant. De voorraad telt dan samen.</p>{/if}
	{#each members as m (m.id)}
		<div class="row">
			<div>
				<div class="nm">{label(m)}{#if pantry.isBio(m)}<span class="bio">bio</span>{/if}</div>
				<div class="sub" style="margin: 0">{fmtStock(m, pantry.stockOf(m.id))}{#if pantry.whyNot(p, m)} · telt niet mee: {pantry.whyNot(p, m)}{/if}</div>
			</div>
			<button class="btn link warn" onclick={() => act(() => pantry.unlinkSub(m.id))} disabled={busy} aria-label={`${m.name} loskoppelen`}>Los</button>
		</div>
	{/each}
	{#if adding}
		<select class="input" bind:value={pick} onchange={() => (bio = !!p.organic !== !!pantry.product(pick)?.organic)} aria-label="Product om te koppelen">
			<option value="">Kies een product</option>
			{#each options as o (o.id)}<option value={o.id}>{label(o)}</option>{/each}
		</select>
		{#if canBio}<label class="chk"><input type="checkbox" bind:checked={bio} /> {reversed ? `${p.name} is de biologische variant hiervan` : 'Dit is de biologische variant'}</label>{/if}
		{#if chosen && pantry.whyNot(p, chosen)}<p class="sub" style="margin: 0">Je kunt het koppelen, maar het telt niet vanzelf mee: {pantry.whyNot(p, chosen)}.</p>{/if}
		<div class="two">
			<button class="btn" onclick={() => (adding = false)}>Annuleren</button>
			<button class="btn primary" onclick={link} disabled={busy || !pick}>Koppelen</button>
		</div>
	{/if}
	{#if error}<div class="error" role="alert">{error}</div>{/if}
</section>

<style>
	.head, .row { display: flex; justify-content: space-between; align-items: center; gap: 10px; }
	h3 { margin: 0; font-size: 15px; }
	.row { border-top: 1px solid var(--line); padding-top: 8px; }
	.nm { font-weight: 600; }
	.bio { margin-left: 6px; font-size: 11px; font-weight: 700; background: #e3f1d8; color: #2f5c12; padding: 2px 7px; border-radius: 999px; }
	.chk { display: flex; gap: 10px; align-items: center; font-size: 15px; }
	.chk input { width: 20px; height: 20px; accent-color: var(--green); }
	.two { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; }
	.warn { color: var(--danger) !important; }
</style>
