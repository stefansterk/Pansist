<script lang="ts">
	import { page } from '$app/state';
	import { goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { auth, friendlyError } from '#lib/auth.svelte.js';
	import { household, supabase, isConfigured } from '#lib/supabase.js';
	import { kitchen } from '#lib/kitchen.svelte.js';
	import { toast } from '#lib/toast.svelte.js';
	import type { UseMode } from '#lib/types.js';
	import ModePick from './ModePick.svelte';
	import Logo from '#lib/components/Logo.svelte';
	import CodeLogin from '#lib/components/CodeLogin.svelte';

	/** 'create' = nieuw huishouden via aanmaaklink; 'join' = lid worden via uitnodiging. */
	let { mode }: { mode: 'create' | 'join' } = $props();

	const code = $derived(page.url.searchParams.get('code')?.trim() ?? '');
	let householdName = $state('');
	let myName = $state('');
	let busy = $state(false);
	// Wie er al in het huishouden staat zonder account: misschien ben jij dat.
	let info = $state<{ household: string; role?: 'lid' | 'lijst'; already?: boolean; member_id: string | null; open: { id: string; name: string }[] } | null>(null);
	let asMember = $state<string | null>(null);
	let asked = '';
	$effect(() => {
		if (mode !== 'join' || !supabase || !auth.session || !code || asked === code) return;
		asked = code;
		supabase.rpc('member_invite_info', { p_code: code }).then(({ data, error: err }) => {
			if (err) {
				if (/invite_invalid/.test(err.message)) error = 'Deze link is al gebruikt of verlopen. Vraag een nieuwe link aan.';
				return;
			}
			info = data as typeof info;
			if (info?.member_id) pick(info.member_id);
		});
	});
	function pick(id: string | null) {
		asMember = id;
		myName = info?.open.find((m) => m.id === id)?.name ?? '';
	}
	/** Bij een nieuw huishouden: alvast kiezen wat jullie gebruiken. Aanpassen kan later bij Meer. */
	let use = $state<UseMode>('boodschappen');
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
			const { data, error: err } =
				mode === 'create'
					? await supabase.rpc('create_household', { p_code: code, p_household_name: householdName.trim(), p_member_name: myName.trim() })
					: await supabase.rpc('accept_member_invite_as', { p_code: code, p_member_name: myName.trim(), p_member: asMember });
			if (err) throw err;
			const joined = data as string;
			if (auth.member) await auth.switchTo(joined);
			else {
				household.id = joined;
				await auth.loadMembership();
			}
			// Lukt dit niet, dan bestaat het huishouden al wel: niet nog eens laten aanmaken.
			if (mode === 'create') await kitchen.saveSettings({ use_mode: use }).catch(() => toast.show('Je huishouden is aangemaakt. Kies bij Meer nog wat jullie gebruiken.', 'warn', 8000));
			goto(resolve(auth.canEdit ? '/week' : '/lijst'), { replaceState: true });
		} catch (err) {
			const m = friendlyError(err);
			error = /invite_invalid/.test(m) ? 'Deze link is al gebruikt of verlopen. Vraag een nieuwe link aan.' : /member_taken/.test(m) ? 'Dit lid is intussen aan een ander account gekoppeld. Kies een ander, of doe mee als nieuw lid.' : /too_many_households/.test(m) ? 'Je hoort al bij vijf huishoudens. Verlaat er eerst een.' : /already_member/.test(m) ? 'Je hoort al bij een huishouden.' : m;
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
		{:else if info?.already}
			<div class="note">Je hoort al bij {info.household}.</div>
			<a class="btn primary block" href={resolve('/week')}>Naar de app</a>
		{:else}
			<p style="margin: 0" class="sub">Stap 2 van 2 · Ingelogd als {auth.email}</p>
			{#if auth.member}<div class="note">Je hoort al bij {auth.household?.name}. Dat blijft zo; dit huishouden komt erbij. Wisselen kan daarna bij Meer.</div>{/if}
			{#if info?.role === 'lijst'}<div class="note">Je doet mee met de boodschappen van {info.household}: je kunt de lijst zien, aanvullen en afvinken.</div>{/if}
			<form class="stack" onsubmit={finish}>
				{#if mode === 'create'}
					<div class="field">
						<label for="hh">Naam van je huishouden</label>
						<input id="hh" class="input" placeholder="Bijvoorbeeld: Familie Jansen" bind:value={householdName} maxlength="60" />
					</div>
				{/if}
				{#if info?.open.length}
					<fieldset>
						<legend>Wie ben je in {info.household}?</legend>
						<div class="people" role="radiogroup" aria-label="Wie ben je?">
							{#each info.open as m (m.id)}<button type="button" role="radio" aria-checked={asMember === m.id} class={{ on: asMember === m.id }} onclick={() => pick(m.id)}>{m.name}</button>{/each}
							<button type="button" role="radio" aria-checked={!asMember} class={{ on: !asMember }} onclick={() => pick(null)}>Iemand anders</button>
						</div>
					</fieldset>
				{/if}
				<div class="field">
					<label for="me">Jouw naam</label>
					<input id="me" class="input" autocomplete="given-name" placeholder="Hoe noemen anderen je?" bind:value={myName} maxlength="40" />
				</div>
				{#if mode === 'create'}
					<fieldset>
						<legend>Wat gebruiken jullie?</legend>
						<ModePick value={use} onPick={(m) => (use = m)} disabled={busy} />
						<p class="sub" style="margin: 8px 0 0">Later aanpassen kan altijd bij Meer.</p>
					</fieldset>
				{/if}
				{#if error}<div class="error" role="alert">{error}</div>{/if}
				<button class="btn primary block" disabled={busy}>{busy ? 'Bezig…' : mode === 'create' ? 'Huishouden aanmaken' : 'Meedoen'}</button>
			</form>
		{/if}
	</div>
</main>

<style>
	fieldset { border: none; margin: 0; padding: 0; }
	legend { padding: 0; margin-bottom: 8px; font-size: 14px; font-weight: 600; }
	.people { display: flex; flex-wrap: wrap; gap: 8px; }
	.people button { min-height: 44px; padding: 0 16px; border-radius: 999px; border: 1px solid var(--line); background: var(--card); color: var(--ink); font: inherit; cursor: pointer; }
	.people button.on { background: var(--green-soft); border-color: var(--green); color: var(--green-ink); font-weight: 600; }
	.auth { max-width: 420px; margin: 0 auto; padding: calc(env(safe-area-inset-top) + 48px) 16px 32px; display: flex; flex-direction: column; gap: 20px; }
	.head { display: flex; justify-content: center; padding-bottom: 8px; }
</style>
