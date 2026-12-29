<script lang="ts">
	import { pantry } from '#lib/pantry.svelte.js';
	import { kitchen } from '#lib/kitchen.svelte.js';
	import { friendlyError } from '#lib/auth.svelte.js';
	import { lookupCode } from '#lib/barcode.js';
	import { lookupAllergens, type OffAllergens } from '#lib/off.js';
	import { ALLERGENS, allergyHits, type Allergen } from '#lib/allergens.js';
	import type { Product } from '#lib/types.js';

	/** Allergenen ophalen bij Open Food Facts en per product nakijken. Er wordt niets opgeslagen zonder tik. */
	let { onClose }: { onClose: () => void } = $props();

	let found = $state<Record<string, OffAllergens>>({});
	let loading = $state(true);
	let failed = $state('');
	let error = $state('');
	let busy = $state('');
	let open = $state('');
	let skipped = $state<string[]>([]);
	let last = $state<{ id: string; name: string } | null>(null);
	// Wat je zelf aanpast, gaat voor wat er is opgehaald.
	let own = $state<Record<string, Allergen[]>>({});

	const codeOf = (p: Product) => lookupCode(p);
	// Eerst waar iets gevonden is, dan waar je zelf moet kijken.
	const rank = (p: Product) => { const f = found[codeOf(p)]; return f?.has.length ? 0 : f ? 1 : 2; };
	const todo = $derived(pantry.allergensMissing.filter((p) => !skipped.includes(p.id)).sort((a, b) => rank(a) - rank(b)));
	const picked = (p: Product): Allergen[] => own[p.id] ?? found[codeOf(p)]?.has ?? [];
	const names = (ids: string[]) => ids.map((id) => ALLERGENS.find((a) => a.id === id)?.name ?? id).join(', ');

	async function load() {
		loading = true;
		failed = '';
		try {
			found = await lookupAllergens(pantry.allergensMissing.map(codeOf).filter(Boolean));
		} catch (e) {
			failed = friendlyError(e);
		} finally {
			loading = false;
		}
	}
	load();

	function toggle(p: Product, a: Allergen) {
		const now = picked(p);
		own = { ...own, [p.id]: now.includes(a) ? now.filter((x) => x !== a) : [...now, a] };
	}
	async function save(p: Product) {
		busy = p.id;
		error = '';
		try {
			await pantry.patchProduct(p.id, { allergens: picked(p), ...(found[codeOf(p)]?.traces.length ? { traces: found[codeOf(p)].traces } : {}) });
			last = { id: p.id, name: p.name };
			open = '';
		} catch (e) {
			error = friendlyError(e);
		} finally {
			busy = '';
		}
	}
	async function undo() {
		if (!last) return;
		error = '';
		try {
			await pantry.patchProduct(last.id, { allergens: null });
			last = null;
		} catch (e) {
			error = friendlyError(e);
		}
	}
</script>

<div class="stack">
	<div class="note">Open Food Facts wordt door gebruikers ingevuld en kan fouten bevatten of achterlopen. Vergelijk met het etiket voordat je op Klopt tikt, zeker bij een allergie.</div>
	{#if last}<div class="saved" role="status"><span>{last.name} opgeslagen</span><button class="btn link" onclick={undo}>Ongedaan maken</button></div>{/if}
	{#if error}<div class="error" role="alert">{error}</div>{/if}
	{#if loading}
		<p class="sub" style="margin: 0">Ophalen bij Open Food Facts…</p>
	{:else}
		{#if failed}<div class="error" role="alert">Ophalen lukte niet: {failed} <button class="btn link" onclick={load}>Opnieuw</button></div>{/if}
		{#each todo as p (p.id)}
			{@render card(p, found[codeOf(p)], picked(p))}
		{:else}
			<p style="margin: 0">{skipped.length ? `Klaar. ${skipped.length} overgeslagen; die blijven op niet ingevuld staan.` : 'Van alle producten zijn de allergenen ingevuld.'}</p>
		{/each}
	{/if}
	<button class="closes btn" onclick={onClose}>Sluiten</button>
</div>

{#snippet card(p: Product, f: OffAllergens | undefined, sel: Allergen[])}
	<section class="card item" aria-label={p.name}>
		<div><strong>{p.name}</strong>{#if p.brand}<span class="sub"> · {p.brand}</span>{/if}</div>
		{#if own[p.id]}
			<p>{sel.length ? `Bevat ${names(sel)}` : 'Bevat geen van deze'}</p>
		{:else if sel.length}
			<p>Bevat volgens Open Food Facts: <strong>{names(sel)}</strong></p>
		{:else if f}
			<p>Open Food Facts noemt geen allergenen. Dat kan ook betekenen dat ze niet zijn ingevuld.</p>
		{:else}
			<p>{codeOf(p) ? 'Niet gevonden bij Open Food Facts.' : 'Geen barcode om mee op te zoeken.'} Kijk op het etiket en vul het zelf in.</p>
		{/if}
		{#if allergyHits(kitchen.prefs.allergies, sel).length}<p class="warn">Past niet bij jullie allergie: {allergyHits(kitchen.prefs.allergies, sel).join(', ')}</p>{/if}
		{#if f?.traces.length}<p class="sub">Kan sporen bevatten van {names(f.traces)}. Dat bewaart de app apart{kitchen.prefs.traces_count ? '; bij jullie telt het mee als allergie' : ''}.</p>{/if}
		{#if f?.other.length}<p class="sub">Ook genoemd: {f.other.join(', ')}. Dat houdt Pansist niet bij.</p>{/if}
		{#if f?.ingredients}<details><summary>Ingrediënten volgens Open Food Facts</summary><p class="sub">{f.ingredients}</p></details>{/if}
		{#if open === p.id}
			<div class="chips" role="group" aria-label={`Allergenen in ${p.name}`}>
				{#each ALLERGENS as a (a.id)}<button class={{ on: sel.includes(a.id) }} aria-pressed={sel.includes(a.id)} onclick={() => toggle(p, a.id)}>{a.name}</button>{/each}
			</div>
		{/if}
		<div class="acts">
			{#if sel.length || own[p.id]}
				<button class="btn primary" onclick={() => save(p)} disabled={busy === p.id} aria-label={`${p.name}: klopt`}>{busy === p.id ? 'Opslaan…' : 'Klopt'}</button>
			{:else if open === p.id}
				<button class="btn primary" onclick={() => save(p)} disabled={busy === p.id} aria-label={`${p.name}: geen van deze`}>Geen van deze, nagekeken</button>
			{/if}
			<button class="btn" onclick={() => (open = open === p.id ? '' : p.id)} aria-expanded={open === p.id} aria-label={`${p.name}: ${sel.length ? 'aanpassen' : 'zelf invullen'}`}>{open === p.id ? 'Inklappen' : sel.length ? 'Aanpassen' : 'Zelf invullen'}</button>
			<button class="btn link" onclick={() => (skipped = [...skipped, p.id])} aria-label={`${p.name} overslaan`}>Overslaan</button>
		</div>
	</section>
{/snippet}

<style>
	.item { display: flex; flex-direction: column; gap: 8px; }
	.item p { margin: 0; line-height: 1.45; }
	.warn { color: var(--danger); font-weight: 600; }
	summary { min-height: 40px; display: flex; align-items: center; font-size: 14px; font-weight: 600; color: var(--green-ink); cursor: pointer; }
	.chips { display: flex; flex-wrap: wrap; gap: 8px; }
	.chips button { min-height: 44px; padding: 0 14px; border-radius: 999px; border: 1px solid var(--line); background: var(--bg); color: var(--ink); font: inherit; font-size: 14px; cursor: pointer; }
	.chips button.on { background: var(--green-soft); border-color: var(--green); color: var(--green-ink); font-weight: 600; }
	.acts { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; }
	.saved { display: flex; justify-content: space-between; align-items: center; gap: 10px; background: var(--green-soft); color: var(--green-ink); border-radius: 12px; padding: 4px 6px 4px 14px; font-weight: 600; font-size: 14px; }
</style>
