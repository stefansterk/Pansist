<script lang="ts" module>
	import { betterKind } from '#lib/categorize.js';
	import { pantry } from '#lib/pantry.svelte.js';
	const KEY = 'pansist:soort-goed';
	/** Producten waarvan je zei dat de soort goed staat; daar vragen we niet nog eens naar. */
	let fine = $state<string[]>((() => { try { return JSON.parse(localStorage.getItem(KEY) ?? '[]'); } catch { return []; } })());
	export const kindsToCheck = () => pantry.products.flatMap((p) => { const to = fine.includes(p.id) ? null : betterKind(p); return to ? [{ p, to }] : []; });
</script>

<script lang="ts">
	import Choice from './Choice.svelte';
	import { friendlyError } from '#lib/auth.svelte.js';
	import { toast } from '#lib/toast.svelte.js';
	import { CATEGORIES, catName, type Category } from '#lib/types.js';

	/** Bestaande producten die beter bij een andere soort passen. Er verandert niets tot je opslaat. */
	let { onClose }: { onClose: () => void } = $props();

	let list = $state(kindsToCheck().map(({ p, to }) => ({ id: p.id, name: p.name, from: p.category, to, on: true })).sort((a, b) => a.to.localeCompare(b.to) || a.name.localeCompare(b.name, 'nl')));
	const n = $derived(list.filter((x) => x.on).length);
	let busy = $state(false);
	let error = $state('');

	async function save() {
		busy = true;
		error = '';
		try {
			const changed = list.filter((x) => x.on);
			for (const x of changed) {
				const p = pantry.product(x.id);
				if (p) await pantry.saveProduct({ id: p.id, name: p.name, brand: p.brand, category: x.to });
			}
			fine = [...new Set([...fine, ...list.map((x) => x.id)])];
			try {
				localStorage.setItem(KEY, JSON.stringify(fine));
			} catch {
				/* privé-venster: dan vraagt de app het later nog eens */
			}
			if (changed.length) toast.show(`${changed.length} ${changed.length === 1 ? 'product' : 'producten'} ingedeeld`);
			onClose();
		} catch (e) {
			error = friendlyError(e);
		} finally {
			busy = false;
		}
	}
</script>

<div class="stack">
	<ul class="card">
		{#each list as x (x.id)}
			<li>
				<label><input type="checkbox" bind:checked={x.on} /><span><strong>{x.name}</strong><span class="sub">nu {catName(x.from)}</span></span></label>
				<div class="to"><Choice small label={`Soort van ${x.name}`} value={x.to} onchange={(v) => { x.to = v as Category; x.on = true; }} options={CATEGORIES} /></div>
			</li>
		{/each}
	</ul>
	<div class="savebar">
		{#if error}<div class="error" role="alert">{error}</div>{/if}
		<button class="btn" onclick={onClose} disabled={busy}>Annuleren</button>
		<button class="btn primary" onclick={save} disabled={busy}>{busy ? 'Opslaan…' : n ? `${n} wijzigen` : 'Zo laten'}</button>
	</div>
</div>

<style>
	ul { list-style: none; margin: 0; padding: 0 14px; }
	li { display: flex; align-items: center; justify-content: space-between; gap: 10px; padding: 8px 0; }
	li + li { border-top: 1px solid var(--line); }
	label { flex: 1; min-width: 0; min-height: 44px; display: flex; align-items: center; gap: 10px; cursor: pointer; }
	label span { min-width: 0; overflow-wrap: anywhere; }
	.to { width: 47%; flex-shrink: 0; }
	.sub { display: block; margin: 0; }
	input { width: 22px; height: 22px; accent-color: var(--green); flex-shrink: 0; }
</style>
