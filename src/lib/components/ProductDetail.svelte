<script lang="ts">
	import { gradeOf } from '#lib/nutri.js';
	import Nutri from './Nutri.svelte';
	import { pantry } from '#lib/pantry.svelte.js';
	import { friendlyError } from '#lib/auth.svelte.js';
	import { fmtQty, fmtStock, fmtPack, fmtDate, daysUntil } from '#lib/format.js';
	import { catName, type Product } from '#lib/types.js';
	import ProductForm from './ProductForm.svelte';
	import Confirm from './Confirm.svelte';
	import StockPicker from './StockPicker.svelte';
	import SubsCard from './SubsCard.svelte';
	import PriceCard from './PriceCard.svelte';
	import { toast } from '#lib/toast.svelte.js';

	let { productId, onClose }: { productId: string; onClose: () => void } = $props();

	const p = $derived(pantry.product(productId));
	const stock = $derived(pantry.stockOf(productId));
	const batches = $derived(pantry.batchesOf(productId));
	let editing = $state(false);
	let busy = $state(false);
	let error = $state('');
	let addExpiry = $state<string>('');
	let confirmDelete = $state(false);

	$effect(() => {
		if (p && !addExpiry) addExpiry = pantry.defaultExpiry(p) ?? '';
	});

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

	const plus = (pr: Product) => act(() => pantry.add(pr.id, pr.pack, addExpiry || null));
	const minus = (pr: Product) => act(async () => void (await pantry.use(pr.id, Math.min(pr.pack, stock))));
</script>

{#if !p}
	<p>Dit product bestaat niet meer.</p>
{:else if editing}
	<ProductForm initial={p} isNew={false} onSaved={() => (editing = false)} onCancel={() => (editing = false)} />
{:else}
	<div class="stack">
		<div class="top">
			{#if p.image_url}<img src={p.image_url} alt="" />{/if}
			<div>
				<div class="sub" style="margin: 0">{[p.brand, pantry.isBio(p) ? 'biologisch' : null, catName(p.category), fmtPack(p), pantry.store(p.store_id)?.name].filter(Boolean).join(' · ')}</div>
				<div class="big">{fmtStock(p, stock)}{#if stock > 0 && p.unit !== 'st' && fmtStock(p, stock) !== fmtQty(p.unit, stock)}<span class="sub"> ({fmtQty(p.unit, stock)})</span>{/if}</div>
				{#if gradeOf(p)}<div class="ns"><Nutri grade={gradeOf(p)!} size="md" /><details class="why"><summary>Nutri-Score via Open Food Facts</summary>Berekend met de nieuwste rekenmethode (2023) uit de voedingswaarden op de verpakking. Op het pak kan nog een letter volgens de oude methode staan.</details></div>{/if}
				{#if p.min_qty > 0}<div class="sub" style="margin: 0">Minimaal {fmtQty(p.unit, p.min_qty)} in huis</div>{/if}
			</div>
		</div>

		<div class="stepper">
			<button class="btn" onclick={() => minus(p)} disabled={busy || stock <= 0} aria-label="Eén verpakking minder">− {fmtQty(p.unit, p.pack)}</button>
			<button class="btn primary" onclick={() => plus(p)} disabled={busy} aria-label="Eén verpakking erbij">+ {fmtQty(p.unit, p.pack)}</button>
		</div>
		<div class="field">
			<label for="pd-exp">Houdbaar tot, voor wat je met + toevoegt</label>
			<input id="pd-exp" class="input" type="date" bind:value={addExpiry} />
		</div>

		<div class="card stack">
			<h3 class="h">Hoeveel is er nog?</h3>
			{#key `${p.id}:${stock}:${p.pieces}`}<StockPicker product={p} />{/key}
		</div>

		{#if stock > 0}
			<label class="card up"><span><strong>Moet op</strong><br /><span class="sub">Voorstellen zetten gerechten hiermee bovenaan</span></span><input type="checkbox" checked={!!p.use_up} disabled={busy} onchange={(e) => { const on = e.currentTarget.checked; act(() => pantry.patchProduct(p.id, { use_up: on })); }} /></label>
		{/if}

		{#if batches.length > 0}
			<div class="card batches">
				<h3>Houdbaarheid van wat je in huis hebt</h3>
				{#each batches as b (b.id)}
					<div class="batch">
						<span class="q">{fmtStock(p, b.qty)}</span>
						<div class="when">
							<input
								class="input"
								type="date"
								value={b.expires_on ?? ''}
								aria-label={`Houdbaar tot, ${fmtQty(p.unit, b.qty)}`}
								onchange={(e) => { const v = e.currentTarget.value || null; act(async () => { await pantry.setBatchExpiry(b.id, v); toast.show(v ? `Houdbaar tot ${fmtDate(v)}` : 'Op lang houdbaar gezet'); }); }}
								disabled={busy}
							/>
							<span class={['date', b.expires_on && daysUntil(b.expires_on) < 0 && 'over', b.expires_on && daysUntil(b.expires_on) >= 0 && daysUntil(b.expires_on) <= 2 && 'soon']}>
								{b.expires_on ? (daysUntil(b.expires_on) < 0 ? 'over datum' : daysUntil(b.expires_on) === 0 ? 'vandaag' : `nog ${daysUntil(b.expires_on)} ${daysUntil(b.expires_on) === 1 ? 'dag' : 'dagen'}`) : 'lang houdbaar'}
							</span>
						</div>
						<button class="btn link warn" onclick={() => act(() => pantry.removeBatch(b.id))} disabled={busy}>Weg</button>
					</div>
				{/each}
			</div>
		{/if}

		<SubsCard product={p} />

		<PriceCard product={p} />

		{#if error}<div class="error" role="alert">{error}</div>{/if}

		<div class="two">
			<button class="btn" onclick={() => (editing = true)}>Wijzigen</button>
			<button class="btn warn" onclick={() => (confirmDelete = true)}>Verwijderen</button>
		</div>
	</div>
	<Confirm
		bind:open={confirmDelete}
		title={`${p.name} verwijderen?`}
		text="Het product en de voorraad ervan verdwijnen uit je huishouden. Dit kan niet ongedaan worden gemaakt."
		confirmLabel="Verwijderen"
		danger
		onConfirm={async () => { await pantry.deleteProduct(p.id); onClose(); }}
	/>
{/if}

<style>
	.top { display: flex; gap: 14px; align-items: center; }
	.top img { width: 64px; height: 64px; object-fit: contain; border-radius: 12px; background: #fff; flex-shrink: 0; }
	.big { font-size: 26px; font-weight: 700; letter-spacing: -0.02em; margin: 2px 0; }
	.stepper, .two { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; }
	.up { display: flex; justify-content: space-between; align-items: center; gap: 12px; }
	.up input { width: 24px; height: 24px; accent-color: var(--green); flex-shrink: 0; }
	.h { margin: 0; font-size: 15px; }
	.batches h3 { margin: 0 0 6px; font-size: 15px; }
	.batch { display: grid; grid-template-columns: auto 1fr auto; gap: 10px; align-items: center; min-height: 40px; border-top: 1px solid var(--line); }
	.batch .q { min-width: 52px; font-weight: 600; }
	.when { display: grid; gap: 2px; padding: 6px 0; }
	.when .input { min-height: 40px; padding: 6px 10px; }
	.batch:first-of-type { border-top: none; }
	.date { color: var(--muted); font-size: 14px; }
	.date.soon { color: #b06a00; font-weight: 600; }
	.date.over { color: var(--danger); font-weight: 600; }
	.warn { color: var(--danger) !important; }
	@media (prefers-color-scheme: dark) { .date.soon { color: var(--yellow); } }
	.ns { display: flex; align-items: center; gap: 8px; margin: 6px 0; }
	.why { font-size: 13px; color: var(--muted); }
	.why summary { cursor: pointer; }
</style>
