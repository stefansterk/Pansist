<script lang="ts">
	import { pantry } from '#lib/pantry.svelte.js';
	import { searchOff, lookupBarcode, type OffProduct } from '#lib/off.js';
	import { fmtQty } from '#lib/format.js';
	import type { Product } from '#lib/types.js';
	import ProductForm from './ProductForm.svelte';
	import Scanner from './Scanner.svelte';

	/** onOpen: bestaand product openen; onDone: nieuw product opgeslagen */
	let { onOpen, onDone }: { onOpen: (p: Product) => void; onDone: (p: Product) => void } = $props();

	let mode = $state<'search' | 'scan' | 'form'>('search');
	let q = $state('');
	let offResults = $state<OffProduct[]>([]);
	let offBusy = $state(false);
	let offError = $state('');
	let draft = $state<Partial<Product> & { name: string }>({ name: '' });
	let notice = $state('');
	let offUnknown = $state(false);
	let ctrl: AbortController | null = null;
	let timer: ReturnType<typeof setTimeout> | undefined;

	const norm = (s: string) => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
	const own = $derived(q.trim().length < 1 ? [] : pantry.products.filter((p) => norm(`${p.name} ${p.brand ?? ''}`).includes(norm(q.trim()))).slice(0, 8));

	function onInput() {
		clearTimeout(timer);
		offError = '';
		if (q.trim().length < 3) {
			offResults = [];
			return;
		}
		timer = setTimeout(async () => {
			ctrl?.abort();
			ctrl = new AbortController();
			offBusy = true;
			try {
				offResults = await searchOff(q.trim(), ctrl.signal);
			} catch (e) {
				if ((e as Error).name !== 'AbortError') offError = (e as Error).message;
			} finally {
				offBusy = false;
			}
		}, 400);
	}

	function fromOff(o: OffProduct) {
		const existing = pantry.products.find((p) => p.barcode === o.code);
		if (existing) return onOpen(existing);
		offUnknown = false;
		draft = { name: o.name, brand: o.brand, barcode: o.code, off_code: o.code, unit: o.unit, pack: o.pack, category: o.category, diet: o.diet, image_url: o.image };
		notice = '';
		mode = 'form';
	}

	function manual() {
		offUnknown = false;
		draft = { name: q.trim() };
		notice = '';
		mode = 'form';
	}

	async function onCode(code: string) {
		const existing = pantry.products.find((p) => p.barcode === code);
		if (existing) return onOpen(existing);
		mode = 'form';
		offUnknown = false;
		draft = { name: '', barcode: code };
		notice = 'Zoeken bij Open Food Facts…';
		try {
			const o = await lookupBarcode(code);
			if (o) {
				fromOff(o);
				notice = 'Gevonden bij Open Food Facts. Controleer de gegevens.';
			} else {
				offUnknown = true;
				draft = { name: '', barcode: code };
				notice = 'Dit product is nog onbekend bij Open Food Facts. Vul het zelf in, en deel het als je wilt, dan herkent iedereen het voortaan.';
			}
		} catch {
			notice = 'Open Food Facts is even niet bereikbaar. Vul het zelf in.';
		}
	}
</script>

{#if mode === 'scan'}
	<Scanner {onCode} onClose={() => (mode = 'search')} />
{:else if mode === 'form'}
	{#if notice}<div class="note" style="margin-bottom: 12px">{notice}</div>{/if}
	{#key draft}
		<ProductForm initial={draft} isNew {offUnknown} onSaved={onDone} onCancel={() => (mode = 'search')} />
	{/key}
{:else}
	<div class="stack">
		<div class="row">
			<input class="input" type="search" placeholder="Zoek een product" bind:value={q} oninput={onInput} aria-label="Zoek een product" />
			<button class="btn scan" onclick={() => (mode = 'scan')} aria-label="Barcode scannen">
				<svg aria-hidden="true" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M3 7V5a2 2 0 0 1 2-2h2M17 3h2a2 2 0 0 1 2 2v2M21 17v2a2 2 0 0 1-2 2h-2M7 21H5a2 2 0 0 1-2-2v-2M7 8v8M11 8v8M14 8v8M17 8v8" /></svg>
			</button>
		</div>

		{#if own.length}
			<div class="group">Al in je lijst</div>
			{#each own as p (p.id)}
				<button class="item" onclick={() => onOpen(p)}>
					<span class="name">{p.name}</span>
					<span class="meta">{p.brand ? `${p.brand} · ` : ''}{fmtQty(p.unit, pantry.stockOf(p.id))} in huis</span>
				</button>
			{/each}
		{/if}

		{#if q.trim().length >= 3}
			<div class="group">Open Food Facts {offBusy ? '· zoeken…' : ''}</div>
			{#if offError}<div class="error">{offError}</div>{/if}
			{#each offResults as o (o.code)}
				<button class="item" onclick={() => fromOff(o)}>
					{#if o.image}<img src={o.image} alt="" loading="lazy" />{:else}<span class="ph" aria-hidden="true"></span>{/if}
					<span class="txt">
						<span class="name">{o.name}</span>
						<span class="meta">{[o.brand, fmtQty(o.unit, o.pack)].filter(Boolean).join(' · ')}</span>
					</span>
				</button>
			{:else}
				{#if !offBusy && !offError}<p class="sub" style="margin: 0">Niets gevonden.</p>{/if}
			{/each}
		{/if}

		<button class="btn" onclick={manual}>{q.trim() ? `"${q.trim()}" zelf invullen` : 'Zelf invullen'}</button>
		<p class="sub" style="margin: 0; text-align: center">Productgegevens van <a href="https://world.openfoodfacts.org" rel="noopener" target="_blank">Open Food Facts</a>, een open database.</p>
	</div>
{/if}

<style>
	.row { display: grid; grid-template-columns: 1fr 50px; gap: 8px; }
	.scan { padding: 0; }
	.group { font-size: 12px; font-weight: 700; letter-spacing: 0.06em; text-transform: uppercase; color: var(--muted); margin-top: 4px; }
	.item { display: flex; align-items: center; gap: 12px; text-align: left; width: 100%; padding: 10px 12px; border-radius: 12px; border: 1px solid var(--line); background: var(--card); color: var(--ink); cursor: pointer; }
	.item img, .ph { width: 44px; height: 44px; object-fit: contain; border-radius: 8px; background: #fff; flex-shrink: 0; }
	.ph { background: var(--green-soft); }
	.txt { display: flex; flex-direction: column; min-width: 0; }
	.item > .name, .txt .name { font-weight: 600; }
	.item:not(:has(.txt)) { flex-direction: column; align-items: flex-start; gap: 2px; }
	.meta { font-size: 13px; color: var(--muted); }
</style>
