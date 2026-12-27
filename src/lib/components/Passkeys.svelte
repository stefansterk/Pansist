<script lang="ts">
	import { onMount } from 'svelte';
	import { supabase } from '#lib/supabase.js';
	import { friendlyError } from '#lib/auth.svelte.js';
	import { fmtDate, localISO } from '#lib/format.js';
	import { toast } from '#lib/toast.svelte.js';
	import Confirm from './Confirm.svelte';

	/** Inloggen met vingerafdruk of gezicht: toestellen toevoegen en weghalen. */
	type Key = { id: string; friendly_name?: string; created_at: string };
	let keys = $state<Key[]>([]);
	let busy = $state(false);
	let error = $state('');
	let removing = $state<Key | null>(null);
	let open = $state(false);

	async function load() {
		const { data } = await supabase!.auth.passkey.list();
		if (data) keys = data;
	}
	onMount(load);
	async function add() {
		busy = true;
		error = '';
		try {
			const { error: e } = await supabase!.auth.registerPasskey();
			if (e) throw e;
			toast.show('Gelukt. Volgende keer kun je hiermee inloggen');
			await load();
		} catch (e) {
			const name = (e as { name?: string })?.name ?? '';
			// Zelf geannuleerd: geen foutmelding nodig.
			if (!/NotAllowed|Abort/.test(name + friendlyError(e))) error = `Toevoegen lukte niet: ${friendlyError(e)}`;
		} finally {
			busy = false;
		}
	}
</script>

<div class="stack" style="gap: 8px">
	<h3>Vingerafdruk of gezicht</h3>
	{#each keys as k (k.id)}
		<div class="row"><span><strong>{k.friendly_name || 'Toestel'}</strong><br /><span class="sub">toegevoegd {fmtDate(localISO(new Date(k.created_at)))}</span></span><button class="btn link warn" onclick={() => { removing = k; open = true; }} disabled={busy}>Verwijderen</button></div>
	{/each}
	<button class="btn" onclick={add} disabled={busy}>{keys.length ? 'Nog een toestel toevoegen' : 'Dit toestel gebruiken om in te loggen'}</button>
	{#if error}<div class="error" role="alert">{error}</div>{/if}
	<p class="sub" style="margin: 0">Je vingerafdruk of gezicht blijft op je toestel. Inloggen met een code kan altijd nog.</p>
</div>
<Confirm bind:open title="Toestel verwijderen?" text="Je kunt met dit toestel daarna niet meer met je vingerafdruk of gezicht inloggen. Een code per mail werkt nog wel." confirmLabel="Verwijderen" danger onConfirm={async () => { if (!removing) return; const { error: e } = await supabase!.auth.passkey.delete({ passkeyId: removing.id }); if (e) throw e; await load(); }} />

<style>
	h3 { margin: 0; font-size: 14px; }
	.row { display: flex; justify-content: space-between; align-items: center; gap: 10px; min-height: 52px; }
	.warn { color: var(--danger); }
</style>
