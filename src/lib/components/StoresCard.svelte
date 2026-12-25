<script lang="ts">
	import { auth, friendlyError } from '#lib/auth.svelte.js';
	import { pantry } from '#lib/pantry.svelte.js';
	import type { Store } from '#lib/types.js';
	import Confirm from './Confirm.svelte';

	const SUGGESTIONS: { name: string; kind: Store['kind']; color: string }[] = [
		{ name: 'Albert Heijn', kind: 'winkel', color: '#00ADE6' },
		{ name: 'Jumbo', kind: 'winkel', color: '#EEB717' },
		{ name: 'Lidl', kind: 'winkel', color: '#0050AA' },
		{ name: 'Aldi', kind: 'winkel', color: '#00005F' },
		{ name: 'Plus', kind: 'winkel', color: '#7AB51D' },
		{ name: 'Dirk', kind: 'winkel', color: '#E30613' },
		{ name: 'Picnic', kind: 'bezorg', color: '#E1171E' },
		{ name: 'Pieter Pot', kind: 'bezorg', color: '#2D5B3C' }
	];

	$effect(() => {
		if (auth.member) pantry.load();
	});

	let name = $state('');
	let busy = $state(false);
	let error = $state('');
	let removing = $state<Store | null>(null);
	let confirmOpen = $state(false);

	const left = $derived(SUGGESTIONS.filter((s) => !pantry.stores.some((x) => x.name.toLowerCase() === s.name.toLowerCase())));

	async function add(s: { name: string; kind?: Store['kind']; color?: string | null }) {
		if (!s.name.trim()) return;
		busy = true;
		error = '';
		try {
			await pantry.saveStore({ name: s.name, kind: s.kind ?? 'winkel', color: s.color ?? null });
			name = '';
		} catch (e) {
			error = friendlyError(e);
		} finally {
			busy = false;
		}
	}

	const usedBy = (id: string) => pantry.products.filter((p) => p.store_id === id).length;
</script>

<section class="card stack" aria-labelledby="winkels">
	<h2 id="winkels">Winkels</h2>
	{#if pantry.stores.length}
		<ul class="list">
			{#each pantry.stores as s (s.id)}
				<li>
					<span class="dot" style="background: {s.color ?? 'var(--line)'}" aria-hidden="true"></span>
					<span class="nm">{s.name}{#if s.kind === 'bezorg'}<span class="tag">bezorgt</span>{/if}</span>
					<button class="btn link warn" onclick={() => { removing = s; confirmOpen = true; }} disabled={busy}>Verwijder</button>
				</li>
			{/each}
		</ul>
	{:else}
		<p class="sub" style="margin: 0">Waar doen jullie boodschappen? Kies hieronder of typ een eigen winkel.</p>
	{/if}

	{#if left.length}
		<div class="chips">
			{#each left as s (s.name)}
				<button onclick={() => add(s)} disabled={busy}>+ {s.name}</button>
			{/each}
		</div>
	{/if}
	<form class="row" onsubmit={(e) => { e.preventDefault(); add({ name }); }}>
		<input class="input" placeholder="Andere winkel, bijvoorbeeld de markt" bind:value={name} maxlength="40" aria-label="Naam van de winkel" />
		<button class="btn" disabled={busy || !name.trim()}>Toevoegen</button>
	</form>
	{#if error}<div class="error" role="alert">{error}</div>{/if}
</section>

<Confirm
	bind:open={confirmOpen}
	title={`${removing?.name ?? ''} verwijderen?`}
	text={removing && usedBy(removing.id) ? `${usedBy(removing.id)} product(en) hebben deze winkel als vaste winkel. Die krijgen dan geen vaste winkel meer.` : 'De winkel verdwijnt uit je lijst.'}
	confirmLabel="Verwijderen"
	danger
	onConfirm={async () => { if (removing) await pantry.deleteStore(removing.id); }}
/>

<style>
	.list { list-style: none; margin: 0; padding: 0; }
	.list li { display: flex; align-items: center; gap: 10px; min-height: 44px; border-top: 1px solid var(--line); }
	.list li:first-child { border-top: none; }
	.dot { width: 14px; height: 14px; border-radius: 50%; flex-shrink: 0; }
	.nm { flex: 1; display: flex; gap: 8px; align-items: center; }
	.tag { font-size: 11px; font-weight: 600; color: var(--green-ink); background: var(--green-soft); border-radius: 999px; padding: 2px 7px; }
	.chips { display: flex; flex-wrap: wrap; gap: 8px; }
	.chips button { min-height: 36px; padding: 0 12px; border-radius: 999px; border: 1px solid var(--line); background: var(--bg); color: var(--ink); font-size: 14px; cursor: pointer; }
	.row { display: grid; grid-template-columns: 1fr auto; gap: 8px; }
	.warn { color: var(--danger) !important; }
</style>
