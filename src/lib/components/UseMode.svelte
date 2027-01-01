<script lang="ts">
	import { friendlyError } from '#lib/auth.svelte.js';
	import { kitchen } from '#lib/kitchen.svelte.js';
	import { pantry } from '#lib/pantry.svelte.js';
	import { toast } from '#lib/toast.svelte.js';
	import { MODES } from '#lib/useMode.js';
	import type { UseMode } from '#lib/types.js';
	import Sheet from './Sheet.svelte';
	import Confirm from './Confirm.svelte';

	/** Kiezen hoe het huishouden Pansist gebruikt. Aanpassen kan altijd; er gaat niets verloren. */
	let busy = $state('');
	let backOpen = $state(false);
	let emptyOpen = $state(false);

	const saved = $derived(new Set(pantry.batches.map((b) => b.product_id)).size);
	async function set(mode: UseMode) {
		if (busy || mode === kitchen.mode) return;
		// Stond er nog voorraad van de vorige keer, dan is die intussen verouderd: eerst vragen.
		if (mode === 'alles' && saved) return void (backOpen = true);
		await save(mode);
	}
	async function save(mode: UseMode) {
		busy = mode;
		try {
			await kitchen.saveSettings({ use_mode: mode });
			backOpen = false;
			toast.show(`Ingesteld: ${MODES.find((m) => m.id === mode)!.name.toLowerCase()}`);
		} catch (e) {
			toast.show(friendlyError(e), 'warn');
		} finally {
			busy = '';
		}
	}
	async function empty() {
		await kitchen.restartStock();
		backOpen = false;
		toast.show('De voorraad staat aan en begint leeg');
	}
</script>

<div class="modes" role="radiogroup" aria-label="Hoe gebruiken jullie Pansist?">
	{#each MODES as m (m.id)}
		<button role="radio" aria-checked={kitchen.mode === m.id} class={{ on: kitchen.mode === m.id }} onclick={() => set(m.id)} disabled={!!busy}>
			<span class="t">{m.name}</span><span class="s">{m.text}</span>
		</button>
	{/each}
</div>

<Sheet bind:open={backOpen} title="Voorraad weer aan">
	<div class="stack">
		<p style="margin: 0">Er staat nog voorraad van de vorige keer: {saved} {saved === 1 ? 'product' : 'producten'}. Wat je sindsdien kocht en opmaakte, is daarin niet bijgehouden.</p>
		<button class="btn primary" onclick={() => save('alles')} disabled={!!busy}>Verder met die voorraad</button>
		<button class="btn" onclick={() => (emptyOpen = true)} disabled={!!busy}>Leeg beginnen</button>
		<p class="sub" style="margin: 0">Je producten, prijzen en gerechten blijven in beide gevallen staan.</p>
	</div>
</Sheet>
<Confirm bind:open={emptyOpen} title="Leeg beginnen?" text="Alles wat er nu als voorraad staat gaat weg, met de houdbaarheidsdatums. Dit kan niet ongedaan worden gemaakt." confirmLabel="Ja, leeg beginnen" danger onConfirm={empty} />

<style>
	.modes { display: grid; gap: 10px; }
	.modes button { display: grid; gap: 3px; min-height: 72px; padding: 12px 16px; border: 2px solid var(--line); border-radius: var(--radius); background: var(--card); color: var(--ink); text-align: left; cursor: pointer; }
	.modes button.on { border-color: var(--green); }
	.t { font-weight: 600; }
	.on .t { color: var(--green-ink); }
	.s { font-size: 14px; line-height: 1.4; color: var(--muted); }
</style>
