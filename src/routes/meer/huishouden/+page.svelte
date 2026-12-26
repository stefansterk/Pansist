<script lang="ts">
	import { goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { auth, friendlyError, type Member } from '#lib/auth.svelte.js';
	import { supabase, isConfigured } from '#lib/supabase.js';
	import Confirm from '#lib/components/Confirm.svelte';
	import { pantry } from '#lib/pantry.svelte.js';
	import { kitchen, MEMBER_COLORS } from '#lib/kitchen.svelte.js';
	import { aiChanges } from '#lib/aiChanges.svelte.js';
	import { shopping } from '#lib/shopping.svelte.js';
	import { clearSnapshots } from '#lib/snapshot.js';

	type Row = Pick<Member, 'id' | 'name' | 'role'> & { user_id: string | null; auto_pick: boolean };
	let members = $state<Row[]>([]);
	let inviteLink = $state('');
	let copied = $state(false);
	let busy = $state(false);
	let error = $state('');
	let notice = $state('');

	const isAdmin = $derived(auth.member?.role === 'beheerder');
	// Alleen wie een account heeft, kan het huishouden overnemen.
	const others = $derived(members.filter((m) => m.id !== auth.member?.id && m.user_id));
	let adding = $state(false);
	let newName = $state('');
	async function setPick(m: Row, on: boolean) {
		await run(async () => {
			const { error: err } = await supabase!.rpc('set_auto_pick', { p_member: m.id, p_on: on });
			if (err) throw err;
			await loadMembers();
			await kitchen.load(true);
		}).catch(() => {});
	}
	let inviteFor = $state<Row | null>(null);
	async function addMember(e: SubmitEvent) {
		e.preventDefault();
		const name = newName.trim();
		if (!supabase || !name) return;
		await run(async () => {
			const { error: err } = await supabase!.rpc('add_member', { p_name: name });
			if (err) throw err;
			await loadMembers();
			await kitchen.load(true);
			adding = false;
			newName = '';
		}, `${name} hoort nu bij jullie huishouden.`).catch(() => {});
	}

	// Bewerken van namen
	let editing = $state<string>(''); // 'me', 'household' of het id van een lid zonder account
	let draft = $state('');

	// Bevestigingen
	let confirm = $state<{ kind: '' | 'remove' | 'admin' | 'leave' | 'delete'; member?: Row }>({ kind: '' });
	let confirmOpen = $state(false);

	async function loadMembers() {
		if (!supabase || !auth.member) return;
		const { data } = await supabase
			.from('members')
			.select('id, name, role, user_id, auto_pick')
			.eq('household_id', auth.member.household_id)
			.order('created_at');
		members = (data as Row[] | null) ?? [];
	}

	$effect(() => {
		if (auth.member) loadMembers();
	});

	function rpcError(e: unknown) {
		const m = friendlyError(e);
		if (/not_admin/.test(m)) return 'Alleen de beheerder kan dit doen.';
		if (/too_many_members/.test(m)) return 'Een huishouden kan hooguit 20 leden hebben.';
		if (/member_not_found/.test(m)) return 'Dit lid bestaat niet meer. Ververs de pagina.';
		return m;
	}

	async function run(fn: () => Promise<unknown>, done?: string) {
		busy = true;
		error = '';
		notice = '';
		try {
			await fn();
			if (done) notice = done;
		} catch (e) {
			error = rpcError(e);
			throw new Error(error);
		} finally {
			busy = false;
		}
	}

	function startEdit(what: string) {
		editing = what;
		draft = what === 'me' ? (auth.member?.name ?? '') : what === 'household' ? (auth.household?.name ?? '') : (members.find((m) => m.id === what)?.name ?? '');
	}

	async function saveEdit(e: SubmitEvent) {
		e.preventDefault();
		const name = draft.trim();
		if (!supabase || !name) return;
		const what = editing;
		await run(async () => {
			const q =
				what !== 'household'
					? supabase!.from('members').update({ name }).eq('id', what === 'me' ? auth.member!.id : what)
					: supabase!.from('households').update({ name }).eq('id', auth.member!.household_id);
			const { error: err } = await q;
			if (err) throw err;
			await auth.loadMembership();
			await loadMembers();
			await kitchen.load(true);
			editing = '';
		}).catch(() => {});
	}

	async function makeInvite(m: Row | null = null) {
		if (!supabase) return;
		await run(async () => {
			const { data, error: err } = m ? await supabase!.rpc('create_member_invite_for', { p_member: m.id }) : await supabase!.rpc('create_member_invite');
			if (err) throw err;
			inviteLink = `${location.origin}${resolve('/doe-mee')}?code=${encodeURIComponent(data as string)}`;
			copied = false;
			inviteFor = m;
		}).catch(() => {});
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

	async function download() {
		if (!supabase) return;
		await run(async () => {
			const { data, error: err } = await supabase!.rpc('export_my_data');
			if (err) throw err;
			const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
			const a = document.createElement('a');
			a.href = URL.createObjectURL(blob);
			a.download = `pansist-gegevens-${new Date().toISOString().slice(0, 10)}.json`;
			a.click();
			URL.revokeObjectURL(a.href);
		}, 'Je gegevens zijn gedownload.').catch(() => {});
	}

	function ask(kind: 'remove' | 'admin' | 'leave' | 'delete', member?: Row) {
		confirm = { kind, member };
		confirmOpen = true;
	}

	const confirmText = $derived.by(() => {
		const n = confirm.member?.name ?? '';
		const alone = others.length === 0;
		switch (confirm.kind) {
			case 'remove':
				if (!confirm.member?.user_id) return { title: `${n} verwijderen?`, text: `${n} telt dan niet meer mee bij het koken en eten.`, label: 'Verwijderen', danger: true, word: '' };
				return { title: `${n} verwijderen?`, text: `${n} kan daarna niet meer bij ${auth.household?.name}. Met een nieuwe uitnodiging kan ${n} later weer meedoen.`, label: 'Verwijderen', danger: true, word: '' };
			case 'admin':
				return { title: `${n} beheerder maken?`, text: `${n} wordt beheerder en jij wordt een gewoon lid. Er is altijd één beheerder.`, label: 'Beheerder maken', danger: false, word: '' };
			case 'leave':
				return alone
					? { title: 'Huishouden verlaten?', text: `Je bent het laatste lid. Als je vertrekt, wordt ${auth.household?.name} met alle gegevens verwijderd. Dit kan niet ongedaan worden gemaakt.`, label: 'Verlaten en verwijderen', danger: true, word: 'verlaat' }
					: { title: 'Huishouden verlaten?', text: `Je kunt daarna niet meer bij ${auth.household?.name}.${isAdmin ? ' Het langst aanwezige lid wordt beheerder.' : ''} Met een nieuwe uitnodiging kun je later weer meedoen.`, label: 'Verlaten', danger: true, word: '' };
			case 'delete':
				return { title: 'Account verwijderen?', text: `Je account en je e-mailadres worden verwijderd.${alone ? ` Omdat je het laatste lid bent, wordt ook ${auth.household?.name ?? 'je huishouden'} verwijderd.` : ''} Dit kan niet ongedaan worden gemaakt.`, label: 'Account verwijderen', danger: true, word: 'verwijder' };
			default:
				return { title: '', text: '', label: '', danger: false, word: '' };
		}
	});

	async function doConfirm() {
		if (!supabase) return;
		const k = confirm.kind;
		const m = confirm.member;
		if (k === 'remove' && m) await run(async () => { const { error: e } = await supabase!.rpc('remove_member', { p_member: m.id }); if (e) throw e; await loadMembers(); await kitchen.load(true); }, `${m.name} is verwijderd.`);
		if (k === 'admin' && m) await run(async () => { const { error: e } = await supabase!.rpc('make_admin', { p_member: m.id }); if (e) throw e; await auth.loadMembership(); await loadMembers(); }, `${m.name} is nu beheerder.`);
		if (k === 'leave') await run(async () => { const { error: e } = await supabase!.rpc('leave_household'); if (e) throw e; pantry.reset();
		kitchen.reset();
		aiChanges.reset();
		shopping.reset();
		clearSnapshots(); await auth.loadMembership(); });
		if (k === 'delete') {
			await run(async () => { const { error: e } = await supabase!.rpc('delete_my_account'); if (e) throw e; });
			pantry.reset();
		kitchen.reset();
		aiChanges.reset();
		shopping.reset();
		clearSnapshots();
			await auth.signOut();
			goto(resolve('/login'), { replaceState: true });
		}
	}

	async function logout() {
		pantry.reset();
		kitchen.reset();
		aiChanges.reset();
		shopping.reset();
		clearSnapshots();
		await auth.signOut();
		goto(resolve('/login'), { replaceState: true });
	}
</script>

<svelte:head><title>Huishouden en account · Pansist</title></svelte:head>

<main class="page stack">
	<a class="back" href={resolve('/meer')}>‹ Meer</a>
	<div>
		<h1>Huishouden en account</h1>
		<div class="sub">{auth.household?.name ?? 'Voorbeeldhuishouden'} · {isConfigured ? members.length : 0} leden</div>
	</div>

	{#if notice}<div class="note" role="status">{notice}</div>{/if}
	{#if error && !confirmOpen}<div class="error" role="alert">{error}</div>{/if}

	<section class="card stack" aria-labelledby="hh">
		<div class="head">
			<h2 id="hh">Huishouden</h2>
			{#if isAdmin && editing !== 'household'}<button class="btn link" onclick={() => startEdit('household')}>Naam wijzigen</button>{/if}
		</div>
		{#if editing === 'household'}
			<form class="edit" onsubmit={saveEdit}>
				<input class="input" bind:value={draft} maxlength="60" aria-label="Naam van het huishouden" />
				<button class="btn primary" disabled={busy || !draft.trim()}>Opslaan</button>
				<button type="button" class="btn" onclick={() => (editing = '')}>Annuleren</button>
			</form>
		{:else}
			<p style="margin: 0">{auth.household?.name ?? 'Hier zie je straks je huishouden.'}</p>
		{/if}

		{#if isConfigured}
			<ul class="list" aria-label="Leden">
				{#each members as m, i (m.id)}
					<li class={{ wrap: !m.user_id }}>
						<span class="avatar" style="background: {MEMBER_COLORS[i % MEMBER_COLORS.length]}" aria-hidden="true">{m.name.slice(0, 1).toUpperCase()}</span>
						<div class="who">
							<span>{m.name}{m.id === auth.member?.id ? ' (jij)' : ''}</span>
							<span class="role">{m.user_id ? m.role : 'zonder account'}</span>
						</div>
						{#if m.id === auth.member?.id}
							{#if editing !== 'me'}<button class="btn link" onclick={() => startEdit('me')}>Wijzig</button>{/if}
						{:else if !m.user_id}
							<div class="acts">
							<button class="btn link" onclick={() => startEdit(m.id)} disabled={busy}>Wijzig</button>
							<button class="btn link" onclick={() => makeInvite(m)} disabled={busy}>Koppelen</button>
							{#if isAdmin}<button class="btn link warn" onclick={() => ask('remove', m)} disabled={busy} aria-label={`${m.name} verwijderen`}>Verwijder</button>{/if}
							</div>
						{:else if isAdmin}
							<button class="btn link" onclick={() => ask('admin', m)} disabled={busy}>Beheerder</button>
							<button class="btn link warn" onclick={() => ask('remove', m)} disabled={busy}>Verwijder</button>
						{/if}
					</li>
				{/each}
			</ul>
			{#if editing && editing !== 'household'}
				<form class="edit" onsubmit={saveEdit}>
					<input class="input" bind:value={draft} maxlength="40" aria-label={editing === 'me' ? 'Jouw naam' : 'Naam van het lid'} />
					<button class="btn primary" disabled={busy || !draft.trim()}>Opslaan</button>
					<button type="button" class="btn" onclick={() => (editing = '')}>Annuleren</button>
				</form>
			{/if}
			{#if inviteLink}
				<div class="note stack" style="gap: 8px">
					<span>{inviteFor ? `Stuur deze link naar ${inviteFor.name}. Na het inloggen hoort het account bij ${inviteFor.name}, met alles wat er al stond.` : 'Stuur deze link naar degene die je wilt uitnodigen.'} Hij werkt één keer en is 7 dagen geldig.</span>
					<input class="input" readonly value={inviteLink} aria-label="Uitnodigingslink" onfocus={(e) => e.currentTarget.select()} />
					<button class="btn primary" onclick={share}>{copied ? 'Gekopieerd' : 'Delen of kopiëren'}</button>
				</div>
			{:else if auth.member}
				<button class="btn" onclick={() => makeInvite()} disabled={busy}>+ Iemand uitnodigen</button>
			{/if}
			{#if auth.member}
				{#if adding}
					<form class="edit" onsubmit={addMember}>
						<input class="input" bind:value={newName} maxlength="40" placeholder="Naam" aria-label="Naam van het nieuwe lid" />
						<button class="btn primary" disabled={busy || !newName.trim()}>Toevoegen</button>
						<button type="button" class="btn" onclick={() => (adding = false)}>Annuleren</button>
					</form>
				{:else}
					<button class="btn" onclick={() => (adding = true)} disabled={busy}>+ Lid zonder account</button>
				{/if}
				<p class="sub" style="margin: 0">Een lid zonder account eet en kookt mee, bijvoorbeeld een kind. Met Koppelen kan diegene later alsnog zelf inloggen.</p>
			{/if}
		{/if}
	</section>

	{#if members.length > 1}
		<section class="card stack" aria-labelledby="aanwijzen">
			<h2 id="aanwijzen">Wie mag de app aanwijzen?</h2>
			<p class="sub" style="margin: 0">Bij Week vullen en Eerlijk kiezen verdeelt Pansist het koken en de boodschappen over deze leden. Zelf iemand kiezen kan altijd.</p>
			<div>
				{#each members as m (m.id)}
					<label class="pick"><span>{m.name}</span><input type="checkbox" checked={m.auto_pick} onchange={(e) => setPick(m, e.currentTarget.checked)} disabled={busy} /></label>
				{/each}
			</div>
		</section>
	{/if}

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

	{#if auth.session}
		<section class="card stack" aria-labelledby="privacy">
			<h2 id="privacy">Privacy en gegevens</h2>
			<a class="row-link" href={resolve('/privacy')}>Privacyverklaring <span aria-hidden="true">›</span></a>
			<button class="row-link" onclick={download} disabled={busy}>Mijn gegevens downloaden <span aria-hidden="true">›</span></button>
			{#if auth.member}<button class="row-link warn" onclick={() => ask('leave')} disabled={busy}>Huishouden verlaten <span aria-hidden="true">›</span></button>{/if}
			<button class="row-link warn" onclick={() => ask('delete')} disabled={busy}>Account verwijderen <span aria-hidden="true">›</span></button>
		</section>
	{:else}
		<a class="sub" style="text-align: center" href={resolve('/privacy')}>Privacyverklaring</a>
	{/if}

</main>

<Confirm bind:open={confirmOpen} title={confirmText.title} text={confirmText.text} confirmLabel={confirmText.label} danger={confirmText.danger} typeWord={confirmText.word} onConfirm={doConfirm} />

<style>
	.pick { display: flex; justify-content: space-between; align-items: center; min-height: 48px; border-top: 1px solid var(--line); cursor: pointer; }
	.pick:first-child { border-top: none; }
	.pick input { width: 24px; height: 24px; accent-color: var(--green); }
	.back { text-decoration: none; font-weight: 600; min-height: 40px; display: inline-flex; align-items: center; }
	.head { display: flex; justify-content: space-between; align-items: center; }
	.list { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 10px; }
	.list li { display: flex; align-items: center; gap: 10px; }
	.who { display: flex; flex-direction: column; flex: 1; min-width: 0; }
	.avatar { width: 34px; height: 34px; flex-shrink: 0; border-radius: 50%; color: #fff; display: grid; place-items: center; font-weight: 700; font-size: 14px; }
	.list li.wrap { flex-wrap: wrap; row-gap: 0; }
	.acts { flex-basis: 100%; display: flex; justify-content: flex-end; gap: 18px; }
	.role { font-size: 12px; color: var(--muted); }
	.edit { display: grid; grid-template-columns: 1fr auto auto; gap: 8px; }
	.warn { color: var(--danger) !important; }
	.row-link { display: flex; justify-content: space-between; align-items: center; min-height: 44px; padding: 0; border: none; background: none; color: var(--ink); text-decoration: none; font-size: 16px; text-align: left; cursor: pointer; border-top: 1px solid var(--line); }
	.row-link:first-of-type { border-top: none; }
	@media (max-width: 400px) { .edit { grid-template-columns: 1fr 1fr; } .edit .input { grid-column: 1 / -1; } }
</style>
