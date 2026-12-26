<script lang="ts">
	import { resolve } from '$app/paths';
	import { auth, friendlyError } from '#lib/auth.svelte.js';
	import { supabase } from '#lib/supabase.js';
	import { isAppAdmin } from '#lib/admin.js';
	import { fmtDate } from '#lib/format.js';
	import { toast } from '#lib/toast.svelte.js';

	type Overview = {
		generated_at: string;
		database_bytes: number;
		storage_bytes: number;
		users: number; users_confirmed: number; signups_7d: number; signups_30d: number; active_7d: number; active_30d: number;
		households: number; members: number; products: number; batches: number; recipes: number; plans: number; plans_30d: number; cooked_30d: number;
		shopping_items: number; checked_30d: number; prices: number; calendar_links: number; calendar_used_7d: number;
		off: Record<string, number>;
		tables: { name: string; bytes: number; rows: number }[] | null;
		households_list: { name: string; created_at: string; members: number; products: number; recipes: number; last_plan: string | null }[];
		links: { code: string; note: string | null; created_at: string; expires_at: string; used_at: string | null; used_by: string | null }[];
	};

	// Gratis Supabase-plan: harde grenzen waarboven het project alleen-lezen wordt.
	const DB_LIMIT = 500 * 1024 * 1024;
	const STORAGE_LIMIT = 1024 * 1024 * 1024;

	let data = $state<Overview | null>(null);
	let error = $state('');
	let note = $state('');
	let days = $state(14);
	let busy = $state(false);
	let newLink = $state('');

	async function load() {
		if (!supabase) return;
		const { data: d, error: e } = await supabase.rpc('admin_overview');
		if (e) error = /not_app_admin/.test(e.message) ? 'Deze pagina is alleen voor de maker van de app.' : friendlyError(e);
		else data = d as Overview;
	}
	$effect(() => {
		if (auth.session && isAppAdmin(auth.email) && !data) load();
	});

	const mb = (b: number) => (b / 1024 / 1024).toLocaleString('nl-NL', { maximumFractionDigits: b < 10 * 1024 * 1024 ? 1 : 0 }) + ' MB';
	const pct = (a: number, b: number) => Math.min(100, (a / b) * 100);
	const linkUrl = (code: string) => `${location.origin}${resolve('/start')}?code=${code}`;

	// Gedeelde productcatalogus: iets onjuists of ongepasts weghalen
	type Entry = { id: string; code: string; shop: string; name: string; brand: string | null; updated_at: string };
	let entries = $state<Entry[] | null>(null);
	let search = $state('');
	async function loadEntries(e?: SubmitEvent) {
		e?.preventDefault();
		const { data: d, error: er } = await supabase!.rpc('admin_catalog', { p_search: search.trim() });
		if (er) toast.show(friendlyError(er), 'warn');
		else entries = d as Entry[];
	}
	async function removeEntry(x: Entry) {
		const { error: er } = await supabase!.rpc('admin_catalog_delete', { p_id: x.id });
		if (er) return toast.show(friendlyError(er), 'warn');
		entries = entries?.filter((y) => y.id !== x.id) ?? null;
		toast.show(`${x.name} is weg uit de catalogus`);
	}

	async function createLink(e: SubmitEvent) {
		e.preventDefault();
		if (!supabase) return;
		busy = true;
		try {
			const { data: code, error: er } = await supabase.rpc('admin_create_link', { p_note: note, p_days: days });
			if (er) throw er;
			newLink = linkUrl(code as string);
			note = '';
			await load();
		} catch (er) {
			toast.show(friendlyError(er), 'warn');
		} finally {
			busy = false;
		}
	}
	async function revoke(code: string) {
		if (!supabase) return;
		const { error: er } = await supabase.rpc('admin_revoke_link', { p_code: code });
		if (er) toast.show(friendlyError(er), 'warn');
		else await load();
	}
	async function copy(text: string) {
		await navigator.clipboard.writeText(text);
		toast.show('Link gekopieerd');
	}
</script>

<svelte:head><title>App-beheer · Pansist</title></svelte:head>

<main class="page stack">
	<a class="back" href={resolve('/meer')}>‹ Meer</a>
	<h1>App-beheer</h1>

	{#if !isAppAdmin(auth.email)}
		<div class="error">Deze pagina is alleen voor de maker van de app.</div>
	{:else if error}
		<div class="error">{error}</div>
	{:else if !data}
		<p class="sub">Laden…</p>
	{:else}
		<p class="sub" style="margin: 0">Bijgewerkt {new Date(data.generated_at).toLocaleTimeString('nl-NL', { hour: '2-digit', minute: '2-digit' })} · <button class="btn link inline" onclick={load}>Vernieuwen</button></p>

		<section class="card stack">
			<h2>Supabase-gebruik</h2>
			<div class="meter">
				<div class="mh"><span>Database</span><span>{mb(data.database_bytes)} van 500 MB</span></div>
				<div class="track"><span class={['fill', pct(data.database_bytes, DB_LIMIT) > 80 && 'warn']} style="width: {pct(data.database_bytes, DB_LIMIT)}%"></span></div>
			</div>
			<div class="meter">
				<div class="mh"><span>Bestandsopslag</span><span>{mb(data.storage_bytes)} van 1 GB</span></div>
				<div class="track"><span class={['fill', pct(data.storage_bytes, STORAGE_LIMIT) > 80 && 'warn']} style="width: {pct(data.storage_bytes, STORAGE_LIMIT)}%"></span></div>
			</div>
			<p class="sub" style="margin: 0">Grenzen van het gratis plan. Dataverkeer, aanroepen van functies en verstuurde mails staan in het Supabase-dashboard onder Usage.</p>
			{#if data.tables?.length}
				<details>
					<summary>Grootste tabellen</summary>
					{#each data.tables.slice(0, 10) as t (t.name)}
						<div class="row"><span>{t.name}</span><span class="sub" style="margin: 0">{t.rows.toLocaleString('nl-NL')} rijen · {mb(t.bytes)}</span></div>
					{/each}
				</details>
			{/if}
		</section>

		<section class="card stack">
			<h2>Gebruikers</h2>
			<div class="grid">
				<div><span class="big">{data.users}</span><span class="lbl">accounts ({data.users_confirmed} bevestigd)</span></div>
				<div><span class="big">{data.active_7d}</span><span class="lbl">actief, 7 dagen</span></div>
				<div><span class="big">{data.active_30d}</span><span class="lbl">actief, 30 dagen</span></div>
				<div><span class="big">{data.signups_30d}</span><span class="lbl">nieuw, 30 dagen</span></div>
			</div>
		</section>

		<section class="card stack">
			<h2>Gebruik van de app</h2>
			<div class="grid">
				<div><span class="big">{data.households}</span><span class="lbl">huishoudens</span></div>
				<div><span class="big">{data.members}</span><span class="lbl">leden</span></div>
				<div><span class="big">{data.products}</span><span class="lbl">producten</span></div>
				<div><span class="big">{data.recipes}</span><span class="lbl">gerechten</span></div>
				<div><span class="big">{data.plans_30d}</span><span class="lbl">geplande dagen, 30 d</span></div>
				<div><span class="big">{data.cooked_30d}</span><span class="lbl">gekookt, 30 d</span></div>
				<div><span class="big">{data.checked_30d}</span><span class="lbl">afgevinkt, 30 d</span></div>
				<div><span class="big">{data.prices}</span><span class="lbl">prijzen</span></div>
				<div><span class="big">{data.calendar_links}</span><span class="lbl">agenda-links ({data.calendar_used_7d} actief)</span></div>
				<div><span class="big">{data.off.toegevoegd ?? 0}</span><span class="lbl">naar Open Food Facts{data.off.foto ? ` · ${data.off.foto} foto's` : ''}</span></div>
			</div>
			{#if (data.off.mislukt ?? 0) + (data.off.foto_mislukt ?? 0) > 0}<p class="sub" style="margin: 0">Mislukt bij Open Food Facts: {data.off.mislukt ?? 0} producten, {data.off.foto_mislukt ?? 0} foto's.</p>{/if}
		</section>

		<section class="card stack">
			<h2>Huishoudens</h2>
			{#each data.households_list as h, i (i)}
				<div class="row"><span><strong>{h.name}</strong><br /><span class="sub" style="margin: 0">sinds {fmtDate(h.created_at.slice(0, 10))}</span></span><span class="sub" style="margin: 0; text-align: right">{h.members} leden · {h.products} producten · {h.recipes} gerechten{h.last_plan ? ` · laatst gepland ${fmtDate(h.last_plan)}` : ''}</span></div>
			{/each}
		</section>

		<section class="card stack">
			<h2>Gedeelde producten</h2>
			<form class="two" onsubmit={loadEntries}><input class="input" placeholder="Naam of barcode" bind:value={search} aria-label="Zoeken in gedeelde producten" /><button class="btn">{search.trim() ? 'Zoeken' : 'Laatste tonen'}</button></form>
			{#each entries ?? [] as x (x.id)}
				<div class="row"><span><strong>{x.name}</strong><br /><span class="sub" style="margin: 0">{[x.brand, x.code, x.shop].filter(Boolean).join(' · ')}</span></span><button class="btn link warn" onclick={() => removeEntry(x)} aria-label={`${x.name} weghalen`}>Weghalen</button></div>
			{:else}{#if entries}<p class="sub" style="margin: 0">Niets gevonden.</p>{/if}{/each}
		</section>

		<section class="card stack">
			<h2>Aanmaaklinks</h2>
			<form class="stack" onsubmit={createLink}>
				<input class="input" placeholder="Voor wie? (bijvoorbeeld Familie Jansen)" bind:value={note} maxlength="60" aria-label="Notitie" />
				<div class="two">
					<label class="sub" style="display: flex; gap: 8px; align-items: center; margin: 0">Geldig <input class="input" type="number" min="1" max="90" bind:value={days} style="width: 80px" /> dagen</label>
					<button class="btn primary" disabled={busy}>Link maken</button>
				</div>
			</form>
			{#if newLink}
				<div class="note stack" style="gap: 8px"><span>Nieuwe link, werkt één keer:</span><input class="input" readonly value={newLink} onfocus={(e) => e.currentTarget.select()} aria-label="Nieuwe aanmaaklink" /><button class="btn" onclick={() => copy(newLink)}>Kopiëren</button></div>
			{/if}
			{#each data.links as l (l.code)}
				<div class="row">
					<span><strong>{l.note ?? 'Zonder notitie'}</strong><br /><span class="sub" style="margin: 0">{l.used_at ? `gebruikt ${fmtDate(l.used_at.slice(0, 10))}${l.used_by ? ` door ${l.used_by}` : ''}` : new Date(l.expires_at) < new Date() ? 'verlopen' : `geldig t/m ${fmtDate(l.expires_at.slice(0, 10))}`}</span></span>
					{#if !l.used_at && new Date(l.expires_at) > new Date()}
						<span class="acts"><button class="btn link" onclick={() => copy(linkUrl(l.code))}>Kopieer</button><button class="btn link warn" onclick={() => revoke(l.code)}>Intrekken</button></span>
					{/if}
				</div>
			{/each}
		</section>
	{/if}
</main>

<style>
	.back { text-decoration: none; font-weight: 600; min-height: 40px; display: inline-flex; align-items: center; }
	.inline { min-height: auto; padding: 0; font-size: 14px; }
	.meter { display: flex; flex-direction: column; gap: 6px; }
	.mh { display: flex; justify-content: space-between; font-size: 14px; }
	.track { height: 10px; border-radius: 5px; background: var(--green-soft); overflow: hidden; }
	.fill { display: block; height: 100%; background: var(--green); border-radius: 5px; min-width: 3px; }
	.fill.warn { background: #e08a3c; }
	.grid { display: grid; grid-template-columns: 1fr 1fr; gap: 12px; }
	.grid div { display: flex; flex-direction: column; }
	.big { font-size: 22px; font-weight: 700; }
	.lbl { font-size: 13px; color: var(--muted); }
	.row { display: flex; justify-content: space-between; gap: 10px; border-top: 1px solid var(--line); padding-top: 8px; font-size: 14px; align-items: flex-start; }
	details summary { cursor: pointer; font-weight: 600; color: var(--green); min-height: 36px; display: flex; align-items: center; }
	.two { display: grid; grid-template-columns: 1fr auto; gap: 10px; align-items: center; }
	.acts { display: flex; gap: 4px; flex-shrink: 0; }
	.warn { color: var(--danger) !important; }
</style>
