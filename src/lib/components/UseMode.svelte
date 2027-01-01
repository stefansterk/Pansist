<script lang="ts">
	import { friendlyError } from '#lib/auth.svelte.js';
	import { kitchen } from '#lib/kitchen.svelte.js';
	import { pantry } from '#lib/pantry.svelte.js';
	import { toast } from '#lib/toast.svelte.js';
	import { MODES } from '#lib/useMode.js';
	import type { UseMode } from '#lib/types.js';
	import ModePick from './ModePick.svelte';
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
	async function setPrices(box: HTMLInputElement) {
		busy = 'prijzen';
		const on = box.checked;
		try {
			await kitchen.saveSettings({ show_prices: on });
			toast.show(on ? 'Prijzen en aanbiedingen staan aan' : 'Prijzen en aanbiedingen staan uit');
		} catch (e) {
			// Het vinkje volgt wat er echt is opgeslagen.
			box.checked = !on;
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

<ModePick value={kitchen.mode} onPick={set} disabled={!!busy} />

{#if kitchen.listOn}
	<label class="card prices"><span><strong>Prijzen en aanbiedingen</strong><span class="sub">Wat het kost, waar het goedkoper is en wat er in de aanbieding is. Uitzetten wist geen prijzen.</span></span><input type="checkbox" role="switch" checked={kitchen.pricesOn} onchange={(e) => setPrices(e.currentTarget)} disabled={!!busy} /></label>
{/if}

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
	.prices { display: flex; align-items: center; justify-content: space-between; gap: 14px; cursor: pointer; }
	.prices .sub { display: block; }
	input { width: 24px; height: 24px; flex-shrink: 0; margin: 0; accent-color: var(--green); }
</style>
