<script lang="ts">
	let { showTitle = true }: { showTitle?: boolean } = $props();
	import { auth, friendlyError } from '#lib/auth.svelte.js';
	import { supabase } from '#lib/supabase.js';
	import Confirm from './Confirm.svelte';

	let token = $state<string | null>(null);
	let loaded = $state(false);
	let busy = $state(false);
	let error = $state('');
	let copied = $state(false);
	let confirmOff = $state(false);

	const base = 'gnfwlkdvhbjszxgxtzgz.supabase.co/functions/v1/agenda';
	const https = $derived(token ? `https://${base}?t=${token}` : '');
	const webcal = $derived(token ? `webcal://${base}?t=${token}` : '');

	$effect(() => {
		if (!supabase || !auth.member || loaded) return;
		supabase.from('calendar_tokens').select('token').eq('member_id', auth.member.id).maybeSingle().then(({ data }) => {
			token = (data as { token: string } | null)?.token ?? null;
			loaded = true;
		});
	});

	async function create() {
		if (!supabase || !auth.member) return;
		busy = true;
		error = '';
		try {
			await supabase.from('calendar_tokens').delete().eq('member_id', auth.member.id);
			const { data, error: e } = await supabase.from('calendar_tokens').insert({ member_id: auth.member.id }).select('token').single();
			if (e) throw e;
			token = (data as { token: string }).token;
			copied = false;
		} catch (e) {
			error = friendlyError(e);
		} finally {
			busy = false;
		}
	}

	async function revoke() {
		if (!supabase || !auth.member) return;
		const { error: e } = await supabase.from('calendar_tokens').delete().eq('member_id', auth.member.id);
		if (e) throw new Error(friendlyError(e));
		token = null;
	}

	async function copy() {
		await navigator.clipboard.writeText(https);
		copied = true;
	}
</script>

<section class="card stack" aria-labelledby="agenda">
	<h2 id="agenda" class={{ "sr-only": !showTitle }}>Avondeten in mijn agenda</h2>
	<p class="sub" style="margin: 0">Zet het avondeten in je eigen agenda (Google, Apple of Outlook). Je ziet alleen de dagen waarop je mee-eet. Pansist leest je agenda niet.</p>
	{#if !loaded}
		<p class="sub">Laden…</p>
	{:else if !token}
		<button class="btn primary" onclick={create} disabled={busy}>Agenda-link maken</button>
	{:else}
		<a class="btn primary" href={webcal}>Toevoegen aan agenda op dit apparaat</a>
		<button class="btn" onclick={copy}>{copied ? 'Link gekopieerd' : 'Link kopiëren'}</button>
		<details class="how">
			<summary>Hoe voeg ik hem toe?</summary>
			<ul>
				<li><strong>iPhone/Mac:</strong> tik op de knop hierboven en kies Abonneer.</li>
				<li><strong>Google Agenda:</strong> kopieer de link en ga op een computer naar Google Agenda → Andere agenda's → + → Via URL.</li>
				<li><strong>Outlook:</strong> kopieer de link, ga naar Agenda → Agenda toevoegen → Abonneren via internet.</li>
			</ul>
			<p class="sub">Agenda-apps verversen zo'n abonnement zelf, meestal een paar keer per dag. Google kan er tot een dag over doen.</p>
		</details>
		<p class="sub" style="margin: 0">Deel deze link niet: wie hem heeft, ziet jullie avondeten. Je kunt hem altijd intrekken.</p>
		<div class="two">
			<button class="btn" onclick={create} disabled={busy}>Nieuwe link</button>
			<button class="btn warn" onclick={() => (confirmOff = true)} disabled={busy}>Intrekken</button>
		</div>
	{/if}
	{#if error}<div class="error" role="alert">{error}</div>{/if}
</section>

<Confirm bind:open={confirmOff} title="Agenda-link intrekken?" text="Je agenda krijgt dan geen avondeten meer van Pansist. Verwijder het abonnement ook in je agenda-app." confirmLabel="Intrekken" danger onConfirm={revoke} />

<style>
	.two { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; }
	.how summary { cursor: pointer; font-weight: 600; color: var(--green); min-height: 36px; display: flex; align-items: center; }
	.how ul { margin: 6px 0; padding-left: 20px; line-height: 1.5; font-size: 14px; }
	.warn { color: var(--danger) !important; }
</style>
