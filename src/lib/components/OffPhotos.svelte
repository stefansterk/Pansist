<script lang="ts">
	import { supabase } from '#lib/supabase.js';
	import { uploadOffPhoto } from '#lib/off.js';
	import type { Product } from '#lib/types.js';

	/** shared: belofte van het delen; foto's kunnen pas als het product bij Open Food Facts staat. */
	let { product, shared, onDone }: { product: Product; shared: Promise<string>; onDone: () => void } = $props();

	type Field = 'front' | 'ingredients' | 'nutrition';
	const FIELDS: { id: Field; label: string; hint: string }[] = [
		{ id: 'front', label: 'Voorkant', hint: 'Het hele product, recht van voren' },
		{ id: 'ingredients', label: 'Ingrediënten', hint: 'De ingrediëntenlijst, scherp en leesbaar' },
		{ id: 'nutrition', label: 'Voedingswaarden', hint: 'De tabel met voedingswaarden' }
	];
	let tiles = $state<Record<Field, 'leeg' | 'bezig' | 'klaar' | 'fout'>>({ front: 'leeg', ingredients: 'leeg', nutrition: 'leeg' });
	let status = $state<'wachten' | 'added' | 'exists' | 'not_configured' | 'failed'>('wachten');
	let error = $state('');

	$effect(() => {
		shared.then((r) => (status = r as typeof status));
	});

	async function pick(field: Field, e: Event) {
		const input = e.currentTarget as HTMLInputElement;
		const file = input.files?.[0];
		input.value = '';
		if (!file || !supabase) return;
		tiles[field] = 'bezig';
		error = '';
		try {
			const r = await shared;
			if (r !== 'added') throw new Error('Het product staat niet bij Open Food Facts, dus foto\'s toevoegen kan niet.');
			await uploadOffPhoto(supabase, product.barcode!, field, file);
			tiles[field] = 'klaar';
		} catch (err) {
			tiles[field] = 'fout';
			error = (err as Error).message;
		}
	}
	const busy = $derived(Object.values(tiles).includes('bezig'));
</script>

<div class="stack">
	{#if status === 'wachten'}
		<div class="note">Bezig met delen met Open Food Facts…</div>
	{:else if status === 'added'}
		<div class="note">Bedankt! {product.name} staat nu in Open Food Facts.</div>
	{:else if status === 'exists'}
		<div class="note">{product.name} stond intussen al in Open Food Facts. Je product is opgeslagen.</div>
	{:else if status === 'not_configured'}
		<div class="error">Delen met Open Food Facts is nog niet ingesteld. Je product is wel opgeslagen.</div>
	{:else}
		<div class="error">Delen met Open Food Facts lukte niet. Je product is wel opgeslagen.</div>
	{/if}

	{#if status === 'wachten' || status === 'added'}
		<h3>Maak het compleet met foto's</h3>
		<p class="sub" style="margin: 0">Uit de foto's halen Open Food Facts en vrijwilligers de ingrediënten en voedingswaarden. Zorg dat er alleen de verpakking op staat, geen mensen of dingen uit huis. De foto's worden openbaar gedeeld (CC-BY-SA).</p>
		<div class="grid">
			{#each FIELDS as f (f.id)}
				<label class={['tile', tiles[f.id]]}>
					<input type="file" accept="image/*" capture="environment" onchange={(e) => pick(f.id, e)} disabled={tiles[f.id] === 'bezig' || tiles[f.id] === 'klaar'} />
					<span class="icon" aria-hidden="true">{tiles[f.id] === 'klaar' ? '✓' : tiles[f.id] === 'bezig' ? '…' : tiles[f.id] === 'fout' ? '!' : '📷'}</span>
					<span class="lbl">{f.label}</span>
					<span class="hint">{tiles[f.id] === 'klaar' ? 'Geüpload' : tiles[f.id] === 'bezig' ? 'Uploaden…' : tiles[f.id] === 'fout' ? 'Opnieuw proberen' : f.hint}</span>
				</label>
			{/each}
		</div>
		{#if error}<div class="error" role="alert">{error}</div>{/if}
	{/if}
	<button class="btn primary" onclick={onDone} disabled={busy}>{Object.values(tiles).some((v) => v === 'klaar') ? 'Klaar' : status === 'added' || status === 'wachten' ? 'Overslaan' : 'Verder'}</button>
</div>

<style>
	h3 { margin: 4px 0 0; font-size: 16px; }
	.grid { display: grid; grid-template-columns: repeat(3, 1fr); gap: 8px; }
	.tile { display: flex; flex-direction: column; align-items: center; text-align: center; gap: 4px; padding: 14px 6px; border-radius: 14px; border: 1px dashed var(--line); background: var(--card); cursor: pointer; min-height: 120px; }
	.tile input { position: absolute; width: 1px; height: 1px; opacity: 0; }
	.tile.klaar { border-style: solid; border-color: var(--green); background: var(--green-soft); }
	.tile.fout { border-color: var(--danger); }
	.icon { font-size: 24px; }
	.lbl { font-weight: 600; font-size: 14px; }
	.hint { font-size: 12px; color: var(--muted); line-height: 1.3; }
</style>
