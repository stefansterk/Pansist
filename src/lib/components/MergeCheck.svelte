<script lang="ts" module>
	import { pantry } from '#lib/pantry.svelte.js';
	import { sameThing } from '#lib/sets.js';
	import type { Product } from '#lib/types.js';
	const KEY = 'pansist:niet-hetzelfde';
	const id = (list: Product[]) => list.map((p) => p.id).sort().join('+');
	/** Waarvan je zei dat het niet hetzelfde is; daar vragen we niet nog eens naar. */
	let apart = $state<string[]>((() => { try { return JSON.parse(localStorage.getItem(KEY) ?? '[]'); } catch { return []; } })());
	/** Losse producten die hetzelfde lijken: zelfde naam, los van merk en winkel, en over en weer te gebruiken. */
	export const mergesToCheck = () => {
		const free = pantry.products.filter((p) => !p.group_id);
		const used = new Set<string>();
		return free.flatMap((p) => {
			if (used.has(p.id)) return [];
			const list = [p, ...free.filter((x) => x.id !== p.id && !used.has(x.id) && x.category === p.category && sameThing(p, x))];
			if (list.length < 2 || list.some((a) => list.some((b) => a.id !== b.id && pantry.whyNot(a, b))) || apart.includes(id(list))) return [];
			for (const x of list) used.add(x.id);
			return [list];
		});
	};
</script>

<script lang="ts">
	import { friendlyError } from '#lib/auth.svelte.js';
	import { toast } from '#lib/toast.svelte.js';
	import { setName } from '#lib/sets.js';
	import { organicFromName } from '#lib/categorize.js';

	/** Producten samenvoegen tot een groep. Er verandert niets tot je opslaat. */
	let { onClose }: { onClose: () => void } = $props();

	let list = $state(mergesToCheck().map((set) => ({ key: id(set), name: setName(set.map((p) => p.name)), items: set.map((p) => ({ id: p.id, text: [p.name, p.brand].filter(Boolean).join(' · ') })), on: true })));
	const n = $derived(list.filter((x) => x.on).length);
	let busy = $state(false);
	let error = $state('');

	async function save() {
		busy = true;
		error = '';
		try {
			for (const g of list.filter((x) => x.on)) {
				const items = g.items.flatMap((i) => pantry.product(i.id) ?? []);
				const isBio = (p: Product) => pantry.isBio(p) || organicFromName(p.name);
				// Eén gewoon en één biologisch product: dan bepaalt jullie bio-keuze welke op de lijst komt.
				const [a, b] = [...items].sort((x, y) => Number(isBio(x)) - Number(isBio(y)));
				if (items.length === 2) await pantry.linkSubs(a.id, b.id, !isBio(a) && isBio(b));
				else for (const p of items.slice(1)) await pantry.linkSubs(items[0].id, p.id);
				await pantry.renameSet(pantry.product(items[0].id)!, g.name);
			}
			apart = [...new Set([...apart, ...list.filter((x) => !x.on).map((x) => x.key)])];
			try {
				localStorage.setItem(KEY, JSON.stringify(apart));
			} catch {
				/* privé-venster: dan vraagt de app het later nog eens */
			}
			if (n) toast.show(n === 1 ? `${list.find((x) => x.on)?.name.trim() || 'De groep'} staat nu op één regel` : `${n} groepen gemaakt`);
			onClose();
		} catch (e) {
			error = friendlyError(e);
		} finally {
			busy = false;
		}
	}
</script>

<div class="stack">
	<p class="sub" style="margin: 0">Samen één regel in je voorraad. Gerechten gebruiken dan wat er in huis is.</p>
	<ul class="card">
		{#each list as g (g.key)}
			<li>
				<label><input type="checkbox" bind:checked={g.on} /><span>{#each g.items as i (i.id)}<span class="sub">{i.text}</span>{/each}</span></label>
				{#if g.on}<label class="naming"><span>Naam</span><input class="input" maxlength="60" bind:value={g.name} /></label>{/if}
			</li>
		{/each}
	</ul>
	<div class="savebar">
		{#if error}<div class="error" role="alert">{error}</div>{/if}
		<button class="btn" onclick={onClose} disabled={busy}>Annuleren</button>
		<button class="btn primary" onclick={save} disabled={busy}>{busy ? 'Opslaan…' : n ? 'Samenvoegen' : 'Apart laten'}</button>
	</div>
</div>

<style>
	ul { list-style: none; margin: 0; padding: 0 14px; }
	li + li { border-top: 1px solid var(--line); }
	label { min-height: 44px; padding: 12px 0; display: flex; align-items: center; gap: 12px; cursor: pointer; }
	label span { min-width: 0; overflow-wrap: anywhere; }
	li .sub { display: block; margin: 2px 0 0; font-size: 15px; color: var(--ink); }
	.naming { padding: 0 0 12px; }
	.naming > span { color: var(--muted); font-size: 14px; }
	.naming input { flex: 1; min-width: 0; }
	input[type='checkbox'] { width: 22px; height: 22px; accent-color: var(--green); flex-shrink: 0; }
</style>
