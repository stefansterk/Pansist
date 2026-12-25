<script lang="ts">
	import { goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { auth, friendlyError, type Member } from '#lib/auth.svelte.js';
	import { supabase, isConfigured } from '#lib/supabase.js';
	import Logo from '#lib/components/Logo.svelte';

	let members = $state<Pick<Member, 'id' | 'name' | 'role'>[]>([]);
	let inviteLink = $state('');
	let copied = $state(false);
	let busy = $state(false);
	let error = $state('');

	$effect(() => {
		if (supabase && auth.member) {
			supabase
				.from('members')
				.select('id, name, role')
				.eq('household_id', auth.member.household_id)
				.order('created_at')
				.then(({ data }: { data: Pick<Member, 'id' | 'name' | 'role'>[] | null }) => (members = data ?? []));
		}
	});

	async function makeInvite() {
		if (!supabase) return;
		busy = true;
		error = '';
		try {
			const { data, error: err } = await supabase.rpc('create_member_invite');
			if (err) throw err;
			inviteLink = `${location.origin}${resolve('/doe-mee')}?code=${encodeURIComponent(data as string)}`;
			copied = false;
		} catch (e) {
			error = friendlyError(e);
		} finally {
			busy = false;
		}
	}

	async function share() {
		if (navigator.share) {
			try {
				await navigator.share({ title: 'Doe mee met Pansist', text: `Doe mee met ${auth.household?.name ?? 'ons huishouden'} in Pansist:`, url: inviteLink });
				return;
			} catch {
				/* geannuleerd: val terug op kopiëren */
			}
		}
		await navigator.clipboard.writeText(inviteLink);
		copied = true;
	}

	async function logout() {
		await auth.signOut();
		goto(resolve('/login'), { replaceState: true });
	}
</script>

<svelte:head><title>Meer · Pansist</title></svelte:head>

<main class="page stack">
	<Logo height={34} />
	<div>
		<h1>Meer</h1>
		<div class="sub">{auth.household?.name ?? 'Voorbeeldhuishouden'} · {isConfigured ? members.length : 0} leden</div>
	</div>

	<section class="card stack" aria-labelledby="leden">
		<h2 id="leden">Leden</h2>
		{#if !isConfigured}
			<p class="sub" style="margin: 0">Hier zie je straks wie er bij je huishouden hoort.</p>
		{:else}
			<ul class="list">
				{#each members as m (m.id)}
					<li>
						<span class="avatar" aria-hidden="true">{m.name.slice(0, 1).toUpperCase()}</span>
						<span>{m.name}{m.id === auth.member?.id ? ' (jij)' : ''}</span>
						{#if m.role === 'beheerder'}<span class="role">beheerder</span>{/if}
					</li>
				{/each}
			</ul>
			{#if inviteLink}
				<div class="note stack" style="gap: 8px">
					<span>Deze link werkt één keer en 7 dagen lang. Stuur hem naar degene die je wilt uitnodigen.</span>
					<input class="input" readonly value={inviteLink} aria-label="Uitnodigingslink" onfocus={(e) => e.currentTarget.select()} />
					<button class="btn primary" onclick={share}>{copied ? 'Gekopieerd' : 'Delen of kopiëren'}</button>
				</div>
			{:else}
				<button class="btn" onclick={makeInvite} disabled={busy}>{busy ? 'Bezig…' : '+ Iemand uitnodigen'}</button>
			{/if}
			{#if error}<div class="error" role="alert">{error}</div>{/if}
		{/if}
	</section>

	<section class="card stack" aria-labelledby="account">
		<h2 id="account">Account</h2>
		{#if auth.session}
			<p class="sub" style="margin: 0">Ingelogd als {auth.email}</p>
			<button class="btn" onclick={logout}>Uitloggen</button>
		{:else}
			<p class="sub" style="margin: 0">Je bent niet ingelogd.</p>
			<a class="btn" href={resolve('/login')}>Naar inloggen</a>
		{/if}
	</section>

	<p class="sub" style="text-align: center">Pansist · versie {__APP_VERSION__}</p>
</main>

<style>
	.list { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 10px; }
	.list li { display: flex; align-items: center; gap: 10px; }
	.avatar { width: 32px; height: 32px; border-radius: 50%; background: var(--green-soft); color: var(--green-ink); display: grid; place-items: center; font-weight: 700; font-size: 14px; }
	.role { margin-left: auto; font-size: 12px; color: var(--muted); }
</style>
