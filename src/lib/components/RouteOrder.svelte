<script lang="ts">
	import { CATEGORIES, type Category, type Store } from '#lib/types.js';
	import { friendlyError } from '#lib/auth.svelte.js';
	import { routes } from '#lib/route.svelte.js';

	/** Zelf de volgorde van de afdelingen in een winkel bepalen. */
	let { store, onDone }: { store: Store; onDone: (msg: string) => void } = $props();

	// svelte-ignore state_referenced_locally
	let order = $state<Category[]>(CATEGORIES.map((c) => c.id).sort((a, b) => routes.pos(store.id, a) - routes.pos(store.id, b)));
	const name = (c: Category) => CATEGORIES.find((x) => x.id === c)!.name;
	let busy = $state(false);
	let error = $state('');
	let said = $state('');

	function move(i: number, d: 1 | -1) {
		const j = i + d;
		if (j < 0 || j >= order.length) return;
		const next = [...order];
		[next[i], next[j]] = [next[j], next[i]];
		order = next;
		said = `${name(next[j])} staat nu op plaats ${j + 1}`;
	}
	async function go(fn: () => Promise<void>, msg: string) {
		busy = true;
		error = '';
		try {
			await fn();
			onDone(msg);
		} catch (e) {
			error = friendlyError(e);
		} finally {
			busy = false;
		}
	}
</script>

<div class="stack">
	<p class="sub" style="margin: 0">Zet bovenaan waar je binnenkomt. Deze volgorde blijft staan; afvinken verandert er niets meer aan.</p>
	<ol class="card">
		{#each order as c, i (c)}
			<li>
				<span class="n">{name(c)}</span>
				<button onclick={() => move(i, -1)} disabled={i === 0} aria-label={`${name(c)} omhoog`}>↑</button>
				<button onclick={() => move(i, 1)} disabled={i === order.length - 1} aria-label={`${name(c)} omlaag`}>↓</button>
			</li>
		{/each}
	</ol>
	<span class="sr-only" role="status">{said}</span>
	{#if error}<div class="error" role="alert">{error}</div>{/if}
	<button class="btn primary" onclick={() => go(() => routes.setOrder(store.id, order), 'Volgorde opgeslagen')} disabled={busy}>Opslaan</button>
	{#if routes.learned(store.id)}<button class="btn link" onclick={() => go(() => routes.reset(store.id), 'Volgorde gewist; de app leert hem opnieuw')} disabled={busy}>Wissen en opnieuw leren</button>{/if}
</div>

<style>
	ol { list-style: none; margin: 0; padding: 4px 14px; }
	li { display: flex; align-items: center; gap: 8px; min-height: 52px; border-top: 1px solid var(--line); }
	li:first-child { border-top: none; }
	.n { flex: 1; min-width: 0; }
	li button { width: 44px; height: 44px; border-radius: 12px; border: 1px solid var(--line); background: var(--bg); color: var(--ink); font-size: 18px; cursor: pointer; }
	li button:disabled { opacity: 0.35; }
</style>
