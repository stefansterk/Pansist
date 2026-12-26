<script lang="ts">
	import { supabase } from '#lib/supabase.js';
	import { friendlyError } from '#lib/auth.svelte.js';
	import { fmtDate, localISO } from '#lib/format.js';
	import { toast } from '#lib/toast.svelte.js';
	import Confirm from './Confirm.svelte';

	/** Waar je bent ingelogd, met uitloggen op afstand. */
	type Device = { id: string; created_at: string; last_used_at: string; user_agent: string | null; current: boolean };
	let list = $state<Device[] | null>(null);
	let error = $state('');
	let busy = $state(false);
	let ask = $state<Device | 'rest' | null>(null);
	let askOpen = $state(false);

	/** Leesbare naam uit de browsergegevens, zoals "Chrome op Android". */
	function label(ua: string | null): string {
		if (!ua) return 'Onbekend apparaat';
		const os = /iPhone/.test(ua) ? 'iPhone' : /iPad/.test(ua) ? 'iPad' : /Android/.test(ua) ? 'Android' : /Windows/.test(ua) ? 'Windows' : /Mac OS X|Macintosh/.test(ua) ? 'Mac' : /CrOS/.test(ua) ? 'Chromebook' : /Linux/.test(ua) ? 'Linux' : '';
		const app = /SamsungBrowser/.test(ua) ? 'Samsung Internet' : /Edg/.test(ua) ? 'Edge' : /Firefox|FxiOS/.test(ua) ? 'Firefox' : /Chrome|CriOS/.test(ua) ? 'Chrome' : /Safari/.test(ua) ? 'Safari' : 'Browser';
		return os ? `${app} op ${os}` : app;
	}
	const day = (iso: string) => fmtDate(localISO(new Date(iso)));

	async function load() {
		error = '';
		const { data, error: e } = await supabase!.rpc('my_sessions');
		if (e) error = friendlyError(e);
		else list = data as Device[];
	}
	async function confirmed() {
		busy = true;
		try {
			const { error: e } = ask === 'rest' ? await supabase!.auth.signOut({ scope: 'others' }) : await supabase!.rpc('end_session', { p_id: (ask as Device).id });
			if (e) throw e;
			toast.show(ask === 'rest' ? 'Overal anders uitgelogd' : 'Apparaat uitgelogd');
			await load();
		} finally {
			busy = false;
		}
	}
</script>

{#if list}
	<ul>
		{#each list as d (d.id)}
			<li>
				<span class="tx"><strong>{label(d.user_agent)}</strong><span class="sub">{d.current ? 'Dit apparaat' : `Laatst gebruikt: ${day(d.last_used_at)}`} · ingelogd {day(d.created_at)}</span></span>
				{#if !d.current}<button class="btn link warn" onclick={() => { ask = d; askOpen = true; }} disabled={busy} aria-label={`${label(d.user_agent)} uitloggen`}>Uitloggen</button>{/if}
			</li>
		{/each}
	</ul>
	{#if list.filter((d) => !d.current).length > 1}<button class="btn" onclick={() => { ask = 'rest'; askOpen = true; }} disabled={busy}>Overal anders uitloggen</button>{/if}
{:else}
	<button class="btn" onclick={load}>Ingelogde apparaten bekijken</button>
{/if}
{#if error}<div class="error" role="alert">{error}</div>{/if}

<Confirm bind:open={askOpen} title={ask === 'rest' ? 'Overal anders uitloggen?' : `${ask ? label((ask as Device).user_agent) : ''} uitloggen?`} text="Wie daar bezig is, kan nog hooguit een uur door. Daarna is een nieuwe inlogcode nodig." confirmLabel="Uitloggen" danger onConfirm={confirmed} />

<style>
	ul { list-style: none; margin: 0; padding: 0; }
	li { display: flex; justify-content: space-between; align-items: center; gap: 12px; min-height: 56px; border-top: 1px solid var(--line); }
	li:first-child { border-top: none; }
	.tx { display: grid; gap: 2px; }
	.sub { margin: 0; }
	.warn { color: var(--danger); }
</style>
