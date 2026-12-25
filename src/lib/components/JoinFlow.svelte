<script lang="ts">
	import { page } from '$app/state';
	import { goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { auth, friendlyError } from '#lib/auth.svelte.js';
	import { supabase, isConfigured } from '#lib/supabase.js';
	import Logo from '#lib/components/Logo.svelte';
	import CodeLogin from '#lib/components/CodeLogin.svelte';

	/** 'create' = nieuw huishouden via aanmaaklink; 'join' = lid worden via uitnodiging. */
	let { mode }: { mode: 'create' | 'join' } = $props();

	const code = $derived(page.url.searchParams.get('code')?.trim() ?? '');
	let householdName = $state('');
	let myName = $state('');
	let busy = $state(false);
	let error = $state('');

	async function finish(e: SubmitEvent) {
		e.preventDefault();
		error = '';
		if (!supabase) return;
		if (!myName.trim() || (mode === 'create' && !householdName.trim())) {
			error = 'Vul alle velden in.';
			return;
		}
		busy = true;
		try {
			const { error: err } =
				mode === 'create'
					? await supabase.rpc('create_household', { p_code: code, p_household_name: householdName.trim(), p_member_name: myName.trim() })
					: await supabase.rpc('accept_member_invite', { p_code: code, p_member_name: myName.trim() });
			if (err) throw err;
			await auth.loadMembership();
			goto(resolve('/week'), { replaceState: true });
		} catch (err) {
			const m = friendlyError(err);
			error = /invite_invalid/.test(m) ? 'Deze link is al gebruikt of verlopen. Vraag een nieuwe link aan.' : /already_member/.test(m) ? 'Je hoort al bij een huishouden.' : m;
		} finally {
			busy = false;
		}
	}
</script>

<main class="auth">
	<div class="head"><Logo height={56} /></div>
	<div class="card stack">
		<h1>{mode === 'create' ? 'Huishouden aanmaken' : 'Doe mee met je huishouden'}</h1>
		{#if !code}
			<div class="error">Deze link is niet compleet. Open de link opnieuw vanuit het bericht dat je kreeg.</div>
		{:else if !isConfigured}
			<div class="note">Er is nog geen database gekoppeld. Deze link werkt zodra Pansist live staat.</div>
		{:else if !auth.session}
			<p style="margin: 0" class="sub">Stap 1 van 2 · Bevestig je e-mailadres.</p>
			<CodeLogin allowNewAccount />
		{:else if auth.member}
			<div class="note">Je hoort al bij {auth.household?.name ?? 'een huishouden'}.</div>
			<a class="btn primary block" href={resolve('/week')}>Naar de app</a>
		{:else}
			<p style="margin: 0" class="sub">Stap 2 van 2 · Ingelogd als {auth.email}</p>
			<form class="stack" onsubmit={finish}>
				{#if mode === 'create'}
					<div class="field">
						<label for="hh">Naam van je huishouden</label>
						<input id="hh" class="input" placeholder="Bijvoorbeeld: Familie Jansen" bind:value={householdName} maxlength="60" />
					</div>
				{/if}
				<div class="field">
					<label for="me">Jouw naam</label>
					<input id="me" class="input" autocomplete="given-name" placeholder="Hoe noemen anderen je?" bind:value={myName} maxlength="40" />
				</div>
				{#if error}<div class="error" role="alert">{error}</div>{/if}
				<button class="btn primary block" disabled={busy}>{busy ? 'Bezig…' : mode === 'create' ? 'Huishouden aanmaken' : 'Meedoen'}</button>
			</form>
		{/if}
	</div>
</main>

<style>
	.auth { max-width: 420px; margin: 0 auto; padding: calc(env(safe-area-inset-top) + 48px) 16px 32px; display: flex; flex-direction: column; gap: 20px; }
	.head { display: flex; justify-content: center; padding-bottom: 8px; }
</style>
