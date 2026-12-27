<script lang="ts">
	import { friendlyError } from '#lib/auth.svelte.js';
	import { categoryFromName } from '#lib/categorize.js';
	import { fmtQty } from '#lib/format.js';
	import { pantry } from '#lib/pantry.svelte.js';
	import type { AllergyNote } from '#lib/searchRank.js';
	import type { Product, Unit } from '#lib/types.js';
	import Choice from './Choice.svelte';
	import Nutri from './Nutri.svelte';

	type Draft = Partial<Product> & { name: string };
	/** Korte controle van een gevonden product. Alleen als de inhoud ontbreekt, moet je iets invullen. */
	let { draft, packKnown, note, askStock, onSaved, onAdjust, onBack }: { draft: Draft; packKnown: boolean; note: AllergyNote | null; askStock: boolean; onSaved: (p: Product) => void; onAdjust: (d: Draft, packs: number) => void; onBack: () => void } = $props();

	// svelte-ignore state_referenced_locally
	let unit = $state<Unit>(packKnown ? (draft.unit ?? 'st') : 'g');
	// svelte-ignore state_referenced_locally
	let size = $state(packKnown ? String(draft.pack ?? 1) : '');
	// svelte-ignore state_referenced_locally
	let store = $state<string | null>(draft.store_id ?? null);
	let packs = $state(0);
	let busy = $state(false);
	let error = $state('');
	const pack = $derived(Number(size.replace(',', '.')));
	const units: { id: Unit; name: string }[] = [{ id: 'g', name: 'gram' }, { id: 'ml', name: 'ml' }, { id: 'st', name: 'stuks' }];

	const filled = (): Draft => ({ ...draft, unit, pack: pack > 0 ? pack : 1, pieces: unit === 'st' ? null : (draft.pieces ?? null), store_id: store, category: draft.category && draft.category !== 'overig' ? draft.category : (categoryFromName(draft.name) ?? 'overig') });
	async function save() {
		error = '';
		if (!(pack > 0)) return (error = 'Vul in hoeveel er in de verpakking zit. Het staat op het etiket.');
		busy = true;
		try {
			const p = await pantry.saveProduct({ min_qty: 0, shelf_days: null, ...filled() });
			if (packs > 0) await pantry.add(p.id, packs * pack, pantry.defaultExpiry(p));
			onSaved({ ...p, pack });
		} catch (e) {
			const m = friendlyError(e);
			error = /duplicate key.*barcode/.test(m) ? 'Er is al een product met deze barcode.' : m;
		} finally {
			busy = false;
		}
	}
</script>

<div class="stack">
	<div class="who">
		{#if draft.image_url}<img src={draft.image_url} alt="" />{/if}
		<div class="t">
			<strong>{draft.name}</strong>
			<span class="sub">{[draft.brand, packKnown ? fmtQty(unit, pack) : ''].filter(Boolean).join(' · ')}</span>
			{#if (draft.nutriscore && draft.nutriscore !== 'onbekend') || draft.organic}<span class="marks">{#if draft.nutriscore && draft.nutriscore !== 'onbekend'}<Nutri grade={draft.nutriscore} />{/if}{#if draft.organic}<span class="bio">bio</span>{/if}</span>{/if}
		</div>
	</div>
	{#if note}<p class={['al', note.level]} role="note">{note.level === 'onbekend' ? 'Allergenen zijn bij dit product niet ingevuld.' : `Let op: ${note.text}.`} Kijk altijd op het etiket.</p>{/if}

	<div class="card">
		{#if !packKnown}
			<div class="line size">
				<label for="qp-size">Inhoud per verpakking</label>
				<input id="qp-size" class="input" inputmode="decimal" bind:value={size} placeholder="Bijv. 500" maxlength="7" />
				<div class="units" role="group" aria-label="Eenheid">{#each units as u (u.id)}<button type="button" class={{ on: unit === u.id }} aria-pressed={unit === u.id} onclick={() => (unit = u.id)}>{u.name}</button>{/each}</div>
			</div>
		{/if}
		{#if askStock}
			<div class="line">
				<span>Nu in huis</span>
				<span class="step">
					<button class="pm" type="button" onclick={() => (packs = Math.max(0, packs - 1))} disabled={!packs} aria-label="Eén verpakking minder">−</button>
					<output>{packs}</output>
					<button class="pm" type="button" onclick={() => packs++} aria-label="Eén verpakking meer">+</button>
				</span>
			</div>
		{/if}
		{#if pantry.stores.length}
			<div class="line"><span>Winkel</span><span class="pick"><Choice small label="Winkel" bind:value={store} options={[{ id: null, name: 'Geen vaste winkel' }, ...pantry.stores.map((s) => ({ ...s, dot: true }))]} /></span></div>
		{/if}
	</div>

	{#if error}<div class="error" role="alert">{error}</div>{/if}
	<div class="two">
		<button type="button" class="btn" onclick={onBack}>Terug</button>
		<button type="button" class="btn primary" onclick={save} disabled={busy}>{busy ? 'Opslaan…' : 'Toevoegen'}</button>
	</div>
	<button type="button" class="btn link" onclick={() => onAdjust(filled(), packs)}>Naam, soort en meer aanpassen</button>
</div>

<style>
	.who { display: flex; align-items: center; gap: 14px; }
	.who img { width: 84px; height: 84px; object-fit: contain; border-radius: 14px; background: #fff; flex-shrink: 0; }
	.t { min-width: 0; display: flex; flex-direction: column; align-items: flex-start; gap: 3px; }
	.t strong { font-size: 18px; line-height: 1.3; overflow-wrap: anywhere; }
	.t .sub { margin: 0; }
	.marks { display: flex; align-items: center; gap: 6px; }
	.bio { font-size: 12px; font-weight: 700; background: #e3f1d8; color: #2f5c12; padding: 2px 8px; border-radius: 999px; }
	.al { margin: 0; padding: 10px 14px; border-radius: 14px; font-size: 14px; line-height: 1.45; background: var(--card); border: 1px solid var(--line); color: var(--muted); }
	.al.bevat { border-color: var(--danger); color: var(--danger); font-weight: 600; }
	.al.sporen { border-color: var(--amber); color: var(--amber); }
	.card { padding: 0 16px; }
	.line { min-height: 60px; display: flex; justify-content: space-between; align-items: center; gap: 12px; padding: 8px 0; }
	.line + .line { border-top: 1px solid var(--line); }
	.size { flex-wrap: wrap; }
	.size label { flex: 1; }
	.size .input { width: 112px; text-align: center; }
	.units { width: 100%; display: grid; grid-template-columns: repeat(3, 1fr); gap: 8px; }
	.units button { min-height: 44px; border: 1px solid var(--line); border-radius: 12px; background: var(--card); color: var(--ink); font: inherit; font-size: 14px; font-weight: 600; cursor: pointer; }
	.units .on { border-color: var(--green); background: var(--green-soft); color: var(--green-ink); }
	.step { display: flex; align-items: center; gap: 10px; }
	.step output { min-width: 28px; text-align: center; font-size: 17px; font-weight: 700; }
	.pick { min-width: 0; flex: 0 1 200px; }
	.two { display: grid; grid-template-columns: 1fr 1.6fr; gap: 10px; }
</style>
