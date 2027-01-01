<script lang="ts">
	import { kitchen } from '#lib/kitchen.svelte.js';
	import { pantry } from '#lib/pantry.svelte.js';
	import { shopping, type Line } from '#lib/shopping.svelte.js';
	import { convert } from '#lib/substitutes.js';
	import { friendlyError } from '#lib/auth.svelte.js';
	import { organicFromName } from '#lib/categorize.js';
	import { fmtQty, nameNextTo } from '#lib/format.js';
	import type { Product } from '#lib/types.js';
	import AddProduct from './AddProduct.svelte';
	import SwapPrice from './SwapPrice.svelte';

	/** In de winkel iets anders gepakt dan op de lijst stond. */
	let { line, onDone }: { line: Line; onDone: (message: string, warn: boolean) => void } = $props();

	const want = $derived(line.product_id ? pantry.product(line.product_id) : undefined);
	const known = $derived(want ? pantry.groupOf(want) : []);
	let chosenId = $state('');
	const chosen = $derived(pantry.product(chosenId));
	let packs = $state(1);
	let bio = $state(false);
	let busy = $state(false);
	let error = $state('');

	const linked = $derived(!!want && !!chosen && !!want.group_id && want.group_id === chosen.group_id);
	const canBio = $derived(!!want && !!chosen && !linked && !want.bio_of && !pantry.bioVariant(want) && !chosen.bio_of && !pantry.bioVariant(chosen) && !want.organic);
	const why = $derived(want && chosen ? pantry.whyNot(want, chosen) : null);

	function choose(p: Product) {
		chosenId = p.id;
		error = '';
		// Voorstel: genoeg verpakkingen om te dekken wat er op de lijst stond.
		const q = want && line.qty ? convert(line.qty, want, p) : null;
		packs = q ? Math.max(1, Math.ceil(q / p.pack - 1e-9)) : 1;
		bio = (!!p.organic || organicFromName(`${p.name} ${p.brand ?? ''}`)) && !want?.organic && !organicFromName(want?.name ?? '');
	}
	async function save() {
		if (!chosen) return;
		busy = true;
		error = '';
		try {
			const name = nameNextTo(chosen, want);
			const instead = want ? nameNextTo(want, chosen) : line.name;
			const reason = await shopping.buyOther(line, chosen, packs * chosen.pack, bio && canBio);
			onDone(reason && kitchen.stockOn ? `${name} staat in de voorraad. ${instead} blijft op de lijst: ${name} ${reason}.` : `${name} gekocht in plaats van ${instead}`, !!reason);
		} catch (e) {
			error = friendlyError(e);
		} finally {
			busy = false;
		}
	}
</script>

{#if chosen}
	<div class="stack">
		<div><strong>{chosen.name}</strong>{#if chosen.brand}<span class="sub"> · {chosen.brand}</span>{/if}<div class="sub" style="margin: 0">in plaats van {line.name}</div></div>
		<div class="rowx">
			<span>Aantal ({fmtQty(chosen.unit, chosen.pack)})</span>
			<div class="step">
				<button class="pm" onclick={() => (packs = Math.max(1, packs - 1))} disabled={packs <= 1} aria-label="Eén minder">−</button>
				<output>{packs}</output>
				<button class="pm" onclick={() => (packs += 1)} aria-label="Eén meer">+</button>
			</div>
		</div>
		{#if canBio}<label class="chk"><input type="checkbox" bind:checked={bio} /> Dit is de biologische variant van {want?.name}</label>{/if}
		{#if want}
			<p class="sub" style="margin: 0">{why ? `Let op: dit telt niet mee voor ${want.name}, want het ${why}. ${want.name} blijft op de lijst.` : linked ? 'Deze producten zijn al vervangers van elkaar.' : 'De app onthoudt dat deze producten elkaar mogen vervangen. Loskoppelen kan bij het product.'}</p>
		{/if}
		{#if error}<div class="error" role="alert">{error}</div>{/if}
		<div class="two">
			<button class="btn" onclick={() => (chosenId = '')} disabled={busy}>Terug</button>
			<button class="btn primary" onclick={save} disabled={busy}>{busy ? 'Bezig…' : 'Gekocht'}</button>
		</div>
	</div>
{:else}
	<div class="stack">
		{#if known.length}
			<div class="lbl">Bekende vervangers</div>
			{#each known as k (k.id)}
				<button class="btn pick" onclick={() => choose(k)}><SwapPrice {line} product={k} storeId={line.store_id} /></button>
			{/each}
			<div class="lbl">Of iets anders</div>
		{/if}
		<AddProduct onOpen={choose} onDone={choose} askStock={false} />
	</div>
{/if}

<style>
	.rowx { display: flex; justify-content: space-between; align-items: center; gap: 10px; }
	.step { display: flex; align-items: center; gap: 10px; }
	.step output { min-width: 24px; text-align: center; font-weight: 700; }
	.lbl { font-weight: 600; font-size: 14px; }
	.pick { text-align: left; justify-content: flex-start; }
	.chk { display: flex; gap: 10px; align-items: center; font-size: 15px; }
	.chk input { width: 20px; height: 20px; accent-color: var(--green); }
	.two { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; }
</style>
