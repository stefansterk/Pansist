<script lang="ts">
	import BackLink from '#lib/components/BackLink.svelte';
	import { goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { auth, friendlyError, type Member } from '#lib/auth.svelte.js';
	import { supabase, isConfigured } from '#lib/supabase.js';
	import Confirm from '#lib/components/Confirm.svelte';
	import { resetStores } from '#lib/stores.js';
	import Passkeys from '#lib/components/Passkeys.svelte';
	import { canPasskey } from '#lib/options.js';
	import Devices from '#lib/components/Devices.svelte';
	import { fmtDate, localISO } from '#lib/format.js';
	import { kitchen, MEMBER_COLORS } from '#lib/kitchen.svelte.js';
	import { pantry } from '#lib/pantry.svelte.js';
	import { shopping } from '#lib/shopping.svelte.js';
	import { clearSnapshots, waitingCount } from '#lib/snapshot.js';

	type Row = Pick<Member, 'id' | 'name' | 'role'> & { user_id: string | null; auto_pick: boolean };
	let members = $state<Row[]>([]);
	let inviteLink = $state('');
	let copied = $state(false);
	let busy = $state(false);
	let error = $state('');
	let notice = $state('');

	const isAdmin = $derived(auth.member?.role === 'beheerder');
	// Alleen wie een account heeft, kan het huishouden overnemen.
	const others = $derived(members.filter((m) => m.id !== auth.member?.id && m.user_id && m.role !== 'lijst'));
	const ROLES = { beheerder: 'beheerder', lid: 'lid', lijst: 'alleen lijst' };

	// Wisselen tussen huishoudens
	async function switchTo(id: string) {
		if (shopping.waiting.length) return void (error = 'Er wacht nog iets op internet. Wissel zodra je weer verbinding hebt.');
		await run(async () => {
			await auth.switchTo(id);
			inviteLink = '';
			editing = '';
			await loadMembers();
			goto(resolve(auth.canEdit ? '/week' : '/lijst'));
		}).catch(() => {});
	}

	// Openstaande uitnodigingen
	type Invite = { code: string; role: 'lid' | 'lijst'; for_member: string | null; by_member: string | null; created_at: string; expires_at: string };
	let invites = $state<Invite[]>([]);
	let choosing = $state(false);
	let revoking = $state<Invite | null>(null);
	let revokeOpen = $state(false);
	const linkOf = (code: string) => `${location.origin}${resolve('/doe-mee')}?code=${encodeURIComponent(code)}`;
	const inviteName = (i: Invite) => (i.for_member ? `Voor ${i.for_member}` : i.role === 'lijst' ? 'Alleen lijst' : 'Nieuwe huisgenoot');
	async function loadInvites() {
		if (!supabase || !auth.member || !auth.canEdit) return;
		const { data } = await supabase.rpc('open_invites');
		invites = (data as Invite[] | null) ?? [];
	}
	async function setRole(m: Row, role: 'lid' | 'lijst') {
		await run(async () => {
			const { error: err } = await supabase!.rpc('set_member_role', { p_member: m.id, p_role: role });
			if (err) throw err;
			await loadMembers();
			await kitchen.load(true);
		}, role === 'lijst' ? `${m.name} kan nu alleen de lijst gebruiken.` : `${m.name} kan nu alles gebruiken.`);
	}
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
	let inviteRole = $state<'lid' | 'lijst'>('lid');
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
	let confirm = $state<{ kind: '' | 'remove' | 'admin' | 'list' | 'leave' | 'delete' | 'logout'; member?: Row }>({ kind: '' });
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
		if (auth.member) {
			kitchen.load();
			pantry.load();
			loadMembers();
			loadInvites();
		}
	});

	function rpcError(e: unknown) {
		const m = friendlyError(e);
		if (/not_admin/.test(m)) return 'Alleen de beheerder kan dit doen.';
		if (/too_many_members/.test(m)) return 'Een huishouden kan hooguit 20 leden hebben.';
		if (/invite_invalid/.test(m)) return 'Deze uitnodiging is al gebruikt of verlopen. Ververs de pagina.';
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

	async function makeInvite(m: Row | null = null, role: 'lid' | 'lijst' = 'lid') {
		if (!supabase) return;
		await run(async () => {
			const { data, error: err } = m ? await supabase!.rpc('create_member_invite_for', { p_member: m.id }) : await supabase!.rpc('create_member_invite', { p_role: role });
			if (err) throw err;
			inviteLink = linkOf(data as string);
			inviteRole = role;
			choosing = false;
			await loadInvites();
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

	/** Afgevinkt met slecht bereik en nog niet verwerkt: dat staat alleen op deze telefoon, en uitloggen wist het. */
	let unsent = $state(0);
	const unsentText = $derived(unsent ? ` Let op: ${unsent === 1 ? 'er staat nog 1 boodschap' : `er staan nog ${unsent} boodschappen`} op deze telefoon die nog niet ${unsent === 1 ? 'is' : 'zijn'} verwerkt. Die ${unsent === 1 ? 'gaat' : 'gaan'} dan verloren.` : '');
	function ask(kind: 'remove' | 'admin' | 'list' | 'leave' | 'delete' | 'logout', member?: Row) {
		unsent = waitingCount();
		confirm = { kind, member };
		confirmOpen = true;
	}

	const confirmText = $derived.by(() => {
		const n = confirm.member?.name ?? '';
		const alone = others.length === 0 && auth.canEdit;
		switch (confirm.kind) {
			case 'logout':
				return { title: 'Toch uitloggen?', text: `${unsentText.trim()} Heb je weer bereik, open dan eerst Boodschappen; dan worden ze verwerkt.`, label: 'Toch uitloggen', danger: true, word: '' };
			case 'remove':
				if (!confirm.member?.user_id) return { title: `${n} verwijderen?`, text: `${n} telt dan niet meer mee bij het koken en eten.`, label: 'Verwijderen', danger: true, word: '' };
				return { title: `${n} verwijderen?`, text: `${n} kan daarna niet meer bij ${auth.household?.name}. Met een nieuwe uitnodiging kan ${n} later weer meedoen.`, label: 'Verwijderen', danger: true, word: '' };
			case 'admin':
				return { title: `${n} beheerder maken?`, text: `${n} wordt beheerder en jij wordt een gewoon lid. Er is altijd één beheerder.`, label: 'Beheerder maken', danger: false, word: '' };
			case 'list':
				return { title: `${n} alleen de lijst geven?`, text: `${n} kan dan de boodschappenlijst zien, aanvullen en afvinken, en verder niets wijzigen. ${n} telt niet meer mee bij het koken en eten, en een eigen AI van ${n} werkt niet meer. Je kunt dit later terugdraaien.`, label: 'Alleen lijst', danger: false, word: '' };
			case 'leave':
				return alone
					? { title: 'Huishouden verlaten?', text: `Je bent het laatste lid. Als je vertrekt, wordt ${auth.household?.name} met alle gegevens verwijderd. Dit kan niet ongedaan worden gemaakt.${unsentText}`, label: 'Verlaten en verwijderen', danger: true, word: 'verlaat' }
					: { title: 'Huishouden verlaten?', text: `Je kunt daarna niet meer bij ${auth.household?.name}.${isAdmin ? ' Het langst aanwezige lid wordt beheerder.' : ''} Met een nieuwe uitnodiging kun je later weer meedoen.${unsentText}`, label: 'Verlaten', danger: true, word: '' };
			case 'delete':
				return { title: 'Account verwijderen?', text: `Je account en je e-mailadres worden verwijderd.${alone ? ` Omdat je het laatste lid bent, wordt ook ${auth.household?.name ?? 'je huishouden'} verwijderd.` : ''}${auth.households.length > 1 ? ' Je verdwijnt uit al je huishoudens; waar je het laatste lid was, wordt het huishouden verwijderd.' : ''} Dit kan niet ongedaan worden gemaakt.${unsentText}`, label: 'Account verwijderen', danger: true, word: 'verwijder' };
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
		if (k === 'list' && m) await setRole(m, 'lijst');
		if (k === 'logout') await logout();
		if (k === 'leave') await run(async () => { const { error: e } = await supabase!.rpc('leave_household'); if (e) throw e; resetStores();
		clearSnapshots(); await auth.loadMembership(); });
		if (k === 'delete') {
			await run(async () => { const { error: e } = await supabase!.rpc('delete_my_account'); if (e) throw e; });
			resetStores();
		clearSnapshots();
			await auth.signOut();
			goto(resolve('/login'), { replaceState: true });
		}
	}

	/** Eerst nog proberen te verwerken wat er wacht; blijft er iets staan, dan vragen. */
	async function askLogout() {
		if (waitingCount()) {
			busy = true;
			await shopping.flush().catch(() => {});
			busy = false;
		}
		if (waitingCount()) ask('logout');
		else await logout();
	}
	async function logout() {
		resetStores();
		clearSnapshots();
		await auth.signOut();
		goto(resolve('/login'), { replaceState: true });
	}
</script>

<svelte:head><title>Huishouden en account · Pansist</title></svelte:head>

<main class="page stack">
	<BackLink href={resolve('/meer')} label="Meer" />
	<div>
		<h1>Huishouden en account</h1>
		<div class="sub">{auth.household?.name ?? 'Voorbeeldhuishouden'} · {isConfigured ? members.length : 0} leden</div>
	</div>

	{#if notice}<div class="note" role="status">{notice}</div>{/if}
	{#if error && !confirmOpen}<div class="error" role="alert">{error}</div>{/if}

	{#if auth.households.length > 1}
		<section class="card stack" aria-labelledby="wissel">
			<h2 id="wissel">Jouw huishoudens</h2>
			<div class="homes" role="radiogroup" aria-labelledby="wissel">
				{#each auth.households as h (h.id)}<button role="radio" aria-checked={h.id === auth.household?.id} class={{ on: h.id === auth.household?.id }} disabled={busy} onclick={() => switchTo(h.id)}>{h.name}</button>{/each}
			</div>
			<p class="sub" style="margin: 0">Geldt alleen op dit apparaat.</p>
		</section>
	{/if}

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
					<li class={{ wrap: !m.user_id || (isAdmin && m.id !== auth.member?.id) }}>
						<span class="avatar" style="background: {MEMBER_COLORS[i % MEMBER_COLORS.length]}" aria-hidden="true">{m.name.slice(0, 1).toUpperCase()}</span>
						<div class="who">
							<span>{m.name}{m.id === auth.member?.id ? ' (jij)' : ''}</span>
							<span class="role">{m.user_id ? ROLES[m.role] : 'zonder account'}</span>
						</div>
						{#if m.id === auth.member?.id}
							{#if editing !== 'me'}<button class="btn link" onclick={() => startEdit('me')}>Wijzigen</button>{/if}
						{:else if !m.user_id && auth.canEdit}
							<div class="acts">
							<button class="btn link" onclick={() => startEdit(m.id)} disabled={busy}>Wijzigen</button>
							<button class="btn link" onclick={() => makeInvite(m)} disabled={busy}>Koppelen</button>
							{#if isAdmin}<button class="btn link warn" onclick={() => ask('remove', m)} disabled={busy} aria-label={`${m.name} verwijderen`}>Verwijderen</button>{/if}
							</div>
						{:else if isAdmin}
							<div class="acts">
							{#if m.role === 'lijst'}<button class="btn link" onclick={() => setRole(m, 'lid').catch(() => {})} disabled={busy}>Weer gewoon lid</button>
							{:else}
								<button class="btn link" onclick={() => ask('admin', m)} disabled={busy}>Beheerder</button>
								<button class="btn link" onclick={() => ask('list', m)} disabled={busy}>Alleen lijst</button>
							{/if}
							<button class="btn link warn" onclick={() => ask('remove', m)} disabled={busy} aria-label={`${m.name} verwijderen`}>Verwijderen</button>
							</div>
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
					<span>{inviteFor ? `Stuur deze link naar ${inviteFor.name}. Na het inloggen hoort het account bij ${inviteFor.name}, met alles wat er al stond.` : inviteRole === 'lijst' ? 'Stuur deze link naar je oppas of hulp. Diegene kan alleen de boodschappenlijst gebruiken.' : 'Stuur deze link naar degene die je wilt uitnodigen.'} Hij werkt één keer en is 7 dagen geldig.</span>
					<input class="input" readonly value={inviteLink} aria-label="Uitnodigingslink" onfocus={(e) => e.currentTarget.select()} />
					<button class="btn primary" onclick={share}>{copied ? 'Gekopieerd' : 'Delen of kopiëren'}</button>
				</div>
			{:else if auth.member && auth.canEdit && choosing}
				<div class="note stack" style="gap: 8px">
					<strong>Wat mag diegene?</strong>
					<button class="btn" onclick={() => makeInvite()} disabled={busy}>Alles, als huisgenoot</button>
					<button class="btn" onclick={() => makeInvite(null, 'lijst')} disabled={busy}>Alleen de boodschappenlijst</button>
					<button class="btn link" onclick={() => (choosing = false)}>Annuleren</button>
				</div>
			{:else if auth.member && auth.canEdit}
				<button class="btn" onclick={() => (choosing = true)} disabled={busy}>+ Iemand uitnodigen</button>
			{/if}
			{#if invites.length}
				<div>
					<h3>Nog niet gebruikt</h3>
					<ul class="inv" aria-label="Openstaande uitnodigingen">
						{#each invites as i (i.code)}
							<li>
								<span><strong>{inviteName(i)}</strong><span class="role">van {i.by_member ?? 'een oud-lid'}, tot en met {fmtDate(localISO(new Date(i.expires_at)))}</span></span>
								<button class="btn link warn" onclick={() => { revoking = i; revokeOpen = true; }} disabled={busy} aria-label={`Uitnodiging intrekken: ${inviteName(i)}`}>Intrekken</button>
							</li>
						{/each}
					</ul>
				</div>
			{/if}
			{#if auth.member && auth.canEdit}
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

	{#if kitchen.members.length > 1 && auth.canEdit}
		<section class="card stack" aria-labelledby="aanwijzen">
			<h2 id="aanwijzen">Wie mag de app aanwijzen?</h2>
			<p class="sub" style="margin: 0">Bij Week vullen en Eerlijk kiezen verdeelt Pansist het koken en de boodschappen over deze leden.</p>
			<div>
				{#each members.filter((x) => x.role !== 'lijst') as m (m.id)}
					<label class="pick"><span>{m.name}</span><input type="checkbox" checked={m.auto_pick} onchange={(e) => setPick(m, e.currentTarget.checked)} disabled={busy} /></label>
				{/each}
			</div>
		</section>
	{/if}

	<section class="card stack" aria-labelledby="account">
		<h2 id="account">Account</h2>
		{#if auth.session}
			<p class="sub" style="margin: 0">Ingelogd als {auth.email}</p>
			<Devices />
			{#if canPasskey()}<Passkeys />{/if}
			<button class="btn" onclick={askLogout} disabled={busy}>{busy ? 'Even wachten…' : 'Uitloggen'}</button>
		{:else}
			<p class="sub" style="margin: 0">Je bent niet ingelogd.</p>
			<a class="btn" href={resolve('/login')}>Naar inloggen</a>
		{/if}
	</section>

	{#if auth.session}
		<section class="card stack" aria-labelledby="privacy">
			<h2 id="privacy">Privacy en gegevens</h2>
			{#if auth.member && auth.canEdit}
				<label class="pick share"><span>Producten delen met andere huishoudens<span class="role">Alleen wat Open Food Facts niet kent, zoals gewogen kaas: naam, merk, soort en barcode. Niet van wie het komt, en geen voorraad of allergenen. Uitzetten haalt alles weg.</span></span>
				<input type="checkbox" checked={kitchen.prefs.share_products} onchange={(e) => { const on = e.currentTarget.checked; run(() => kitchen.saveSettings({ share_products: on }), on ? 'Nieuwe onbekende producten worden voortaan gedeeld.' : 'Delen staat uit. Alles wat jullie deelden is weg.').catch(() => {}); }} disabled={busy} /></label>
				<!-- Staan prijzen uit maar delen nog aan, dan moet je het delen wel kunnen stoppen. -->
				{#if pantry.sharing !== null && (kitchen.pricesOn || pantry.sharing)}
					<label class="pick share"><span>Prijzen delen met andere huishoudens<span class="role">Jullie zien dan ook de prijzen die zij zagen. Je deelt van producten met een barcode: de winkel, prijs, datum en of het een aanbieding of biologisch is, ook van de afgelopen 2 maanden. Niet van wie het komt; met weinig huishoudens is dat soms te raden. Uitzetten werkt meteen.{isAdmin ? '' : ' Alleen de beheerder kan dit wijzigen.'}</span></span>
					<input type="checkbox" bind:checked={() => !!pantry.sharing, (on) => { run(() => pantry.setSharing(on), on ? 'Jullie delen nu prijzen, en zien die van anderen.' : 'Prijzen delen staat uit. Jullie prijzen zijn niet meer te zien voor anderen.').catch(() => {}); }} disabled={busy || !isAdmin} /></label>
				{/if}
			{/if}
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
<Confirm bind:open={revokeOpen} title="Uitnodiging intrekken?" text="De link werkt daarna niet meer. Je kunt altijd een nieuwe maken." confirmLabel="Intrekken" danger
	onConfirm={async () => {
		const i = revoking;
		if (!i) return;
		await run(async () => { const { error: e } = await supabase!.rpc('revoke_member_invite', { p_code: i.code }); if (e) throw e; if (inviteLink === linkOf(i.code)) inviteLink = ''; await loadInvites(); }, 'Uitnodiging ingetrokken.');
	}} />

<style>
	.pick { display: flex; justify-content: space-between; align-items: center; min-height: 48px; border-top: 1px solid var(--line); cursor: pointer; }
	.pick:first-child { border-top: none; }
	.share { gap: 14px; border-top: none; }
	.share > span { display: grid; gap: 2px; }
	.share input { flex-shrink: 0; }
	.pick input { width: 24px; height: 24px; accent-color: var(--green); }
	.head { display: flex; justify-content: space-between; align-items: center; }
	.list { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 10px; }
	.list li { display: flex; align-items: center; gap: 10px; }
	.who { display: flex; flex-direction: column; flex: 1; min-width: 0; }
	.avatar { width: 34px; height: 34px; flex-shrink: 0; border-radius: 50%; color: #fff; display: grid; place-items: center; font-weight: 700; font-size: 14px; }
	.list li.wrap { flex-wrap: wrap; row-gap: 0; }
	.acts { flex-basis: 100%; display: flex; justify-content: flex-end; gap: 18px; }
	h3 { margin: 0; font-size: 14px; }
	.inv { list-style: none; margin: 0; padding: 0; }
	.inv li { display: flex; justify-content: space-between; align-items: center; gap: 10px; min-height: 52px; }
	.inv li > span { display: grid; }
	.homes { display: flex; flex-wrap: wrap; gap: 8px; }
	.homes button { min-height: 44px; padding: 0 16px; border-radius: 999px; border: 1px solid var(--line); background: var(--card); color: var(--ink); font: inherit; cursor: pointer; }
	.homes button.on { background: var(--green-soft); border-color: var(--green); color: var(--green-ink); font-weight: 600; }
	.role { font-size: 12px; color: var(--muted); }
	.edit { display: grid; grid-template-columns: 1fr auto auto; gap: 8px; }
	.warn { color: var(--danger) !important; }
	.row-link { display: flex; justify-content: space-between; align-items: center; min-height: 44px; padding: 0; border: none; background: none; color: var(--ink); text-decoration: none; font-size: 16px; text-align: left; cursor: pointer; border-top: 1px solid var(--line); }
	.row-link:first-of-type { border-top: none; }
	@media (max-width: 400px) { .edit { grid-template-columns: 1fr 1fr; } .edit .input { grid-column: 1 / -1; } }
</style>
