<script lang="ts">
	import { resolve } from '$app/paths';
	import { auth, friendlyError } from '#lib/auth.svelte.js';
	import { supabase, functionsUrl } from '#lib/supabase.js';
	import { fmtDate } from '#lib/format.js';
	import { toast } from '#lib/toast.svelte.js';
	import { ai, AI_APPS, type AiApp } from '#lib/ai.svelte.js';
	import Confirm from '#lib/components/Confirm.svelte';

	type Key = { id: string; label: string; hint: string; created_at: string; last_used_at: string | null };
	let keys = $state<Key[]>([]);
	let loaded = $state(false);
	let error = $state('');
	let label = $state('');
	let busy = $state(false);
	let fresh = $state('');
	let revoke = $state<Key | null>(null);
	let revokeOpen = $state(false);

	const endpoint = $derived(functionsUrl ? `${functionsUrl}/mcp` : '');
	const withKey = $derived(fresh ? `${endpoint}?key=${fresh}` : '');

	async function load() {
		if (!supabase) return;
		const { data, error: e } = await supabase.from('mcp_keys').select('id,label,hint,created_at,last_used_at').order('created_at');
		if (e) error = friendlyError(e);
		else keys = data as Key[];
		loaded = true;
	}
	$effect(() => {
		if (auth.member) load();
	});

	let saving = $state(false);
	async function setPref(p: { ai_button?: boolean; ai_app?: AiApp }) {
		saving = true;
		try {
			await ai.save(p);
		} catch (err) {
			toast.show(friendlyError(err), 'warn');
		} finally {
			saving = false;
		}
	}

	async function create(e: SubmitEvent) {
		e.preventDefault();
		if (!supabase) return;
		busy = true;
		error = '';
		try {
			const { data, error: err } = await supabase.rpc('create_mcp_key', { p_label: label.trim() || 'Mijn AI' });
			if (err) throw err;
			fresh = data as string;
			label = '';
			await load();
		} catch (err) {
			error = friendlyError(err);
		} finally {
			busy = false;
		}
	}

	async function copy(text: string, what: string) {
		try {
			await navigator.clipboard.writeText(text);
			toast.show(`${what} gekopieerd`);
		} catch {
			toast.show('Kopiëren lukte niet; selecteer de tekst en kopieer hem zelf', 'warn');
		}
	}

	async function doRevoke() {
		if (!supabase || !revoke) return;
		const id = revoke.id;
		const { error: err } = await supabase.from('mcp_keys').delete().eq('id', id);
		if (err) error = friendlyError(err);
		else {
			keys = keys.filter((k) => k.id !== id);
			toast.show('Sleutel ingetrokken');
		}
		revoke = null;
	}
</script>

<svelte:head><title>Eigen AI · Pansist</title></svelte:head>

<main class="page stack">
	<a class="back" href={resolve('/meer')}>‹ Meer</a>
	<h1>Eigen AI koppelen</h1>
	<p class="sub" style="margin: 0">Pansist heeft geen ingebouwde AI. Je koppelt je eigen AI-app (zoals Claude of ChatGPT) via MCP. Die kan dan je week, gerechten, voorraad en boodschappenlijst zien, gerechten opslaan, wijzigen en verwijderen, dagen plannen en boodschappen toevoegen. Het werkt met jouw abonnement en alleen voor jouw huishouden.</p>
	<a class="card changes" href={resolve('/meer/ai/wijzigingen')}><span><span class="lbl">Veranderd door je AI</span><br /><span class="sub">Bekijk wat je AI heeft gedaan en maak het ongedaan</span></span><span aria-hidden="true">›</span></a>

	{#if fresh}
		<section class="card stack fresh" aria-labelledby="nieuw">
			<h2 id="nieuw">Je nieuwe sleutel</h2>
			<p class="sub" style="margin: 0"><strong>Je ziet hem maar één keer.</strong> Bewaar hem in je AI-app en deel hem met niemand: wie de sleutel heeft, kan bij je huishouden.</p>
			<div class="field">
				<span class="lbl">Adres met sleutel (voor apps die alleen een adres vragen)</span>
				<code>{withKey}</code>
				<button class="btn" onclick={() => copy(withKey, 'Adres')}>Adres kopiëren</button>
			</div>
			<div class="field">
				<span class="lbl">Alleen de sleutel (voor "Bearer token" of "API key")</span>
				<code>{fresh}</code>
				<button class="btn" onclick={() => copy(fresh, 'Sleutel')}>Sleutel kopiëren</button>
			</div>
			<button class="btn primary" onclick={() => (fresh = '')}>Ik heb hem bewaard</button>
		</section>
	{/if}

	<section class="card stack" aria-labelledby="sleutels">
		<h2 id="sleutels">Jouw sleutels</h2>
		{#if !loaded}
			<p class="sub" style="margin: 0">Laden…</p>
		{:else}
			{#if keys.length}
				<ul class="keys">
					{#each keys as k (k.id)}
						<li>
							<div>
								<div class="lbl">{k.label} <span class="sub">…{k.hint}</span></div>
								<div class="sub" style="margin: 0">Gemaakt {fmtDate(k.created_at.slice(0, 10))} · {k.last_used_at ? `laatst gebruikt ${fmtDate(k.last_used_at.slice(0, 10))}` : 'nog niet gebruikt'}</div>
							</div>
							<button class="btn danger" onclick={() => { revoke = k; revokeOpen = true; }}>Intrekken</button>
						</li>
					{/each}
				</ul>
			{:else}
				<p class="sub" style="margin: 0">Nog geen sleutels.</p>
			{/if}
			{#if keys.length < 5}
				<form class="add" onsubmit={create}>
					<input class="input" placeholder="Naam, bijv. Claude op mijn telefoon" bind:value={label} maxlength="40" aria-label="Naam van de sleutel" />
					<button class="btn primary" disabled={busy}>{busy ? 'Bezig…' : 'Sleutel maken'}</button>
				</form>
			{/if}
		{/if}
		{#if error}<p class="error" role="alert">{error}</p>{/if}
	</section>

	<section class="card stack" aria-labelledby="knop">
		<h2 id="knop">Knop "Vraag je AI"</h2>
		<label class="row">
			<span><span class="lbl">Knop tonen</span><br /><span class="sub">Bij Week rechtsonder en bij het toevoegen van een gerecht. Geldt alleen voor jou.</span></span>
			<input type="checkbox" checked={ai.button} disabled={saving} onchange={(e) => { const el = e.currentTarget; setPref({ ai_button: el.checked }).then(() => (el.checked = ai.button)); }} />
		</label>
		{#if ai.button}
			<div class="field">
				<span class="lbl" id="welke">Welke AI gebruik je?</span>
				<div class="apps" role="radiogroup" aria-labelledby="welke">
					{#each AI_APPS as a (a.id)}
						<button role="radio" aria-checked={ai.app === a.id} class={{ on: ai.app === a.id }} disabled={saving} onclick={() => setPref({ ai_app: a.id })}>{a.name}</button>
					{/each}
				</div>
			</div>
		{/if}
	</section>

	<section class="card stack" aria-labelledby="hoe">
		<h2 id="hoe">Zo koppel je</h2>
		<div class="field">
			<span class="lbl">Adres van de MCP-server</span>
			<code>{endpoint}</code>
		</div>
		<ol class="steps">
			<li><strong>Claude:</strong> Instellingen → Connectors → Aangepaste connector toevoegen. Plak het adres <em>met</em> sleutel.</li>
			<li><strong>ChatGPT:</strong> Instellingen → Apps &amp; Connectors → ontwikkelaarsmodus aan → Maken. Plak het adres met sleutel, zonder verificatie.</li>
			<li><strong>Andere apps (bijv. Claude Code, Cursor):</strong> gebruik het adres zonder sleutel en zet de sleutel als <code class="inline">Authorization: Bearer …</code>.</li>
		</ol>
		<p class="sub" style="margin: 0">Vraag daarna bijvoorbeeld: "Plan de komende week, met twee vega-dagen en wat er in huis is" of "Zet alles voor lasagne op de boodschappenlijst". Je AI vraagt eerst of het voorstel goed is.</p>
	</section>
</main>

<Confirm bind:open={revokeOpen} title="Sleutel intrekken?" text={revoke ? `"${revoke.label}" werkt daarna niet meer. Je AI-app kan dan niet meer bij Pansist.` : ''} confirmLabel="Intrekken" danger onConfirm={doRevoke} />

<style>
	.back { text-decoration: none; font-weight: 600; min-height: 40px; display: inline-flex; align-items: center; }
	.changes { display: flex; justify-content: space-between; align-items: center; gap: 12px; color: var(--ink); text-decoration: none; }
	.fresh { border: 2px solid var(--green); }
	.field { display: grid; gap: 6px; }
	.lbl { font-weight: 600; }
	code { display: block; padding: 10px 12px; border-radius: 10px; background: var(--bg); border: 1px solid var(--line); font-size: 13px; word-break: break-all; user-select: all; }
	code.inline { display: inline; padding: 1px 5px; }
	.keys { list-style: none; margin: 0; padding: 0; display: grid; }
	.keys li { display: flex; justify-content: space-between; align-items: center; gap: 12px; padding: 10px 0; border-top: 1px solid var(--line); }
	.keys li:first-child { border-top: none; padding-top: 0; }
	.add { display: grid; grid-template-columns: 1fr auto; gap: 8px; }
	.steps { margin: 0; padding-left: 20px; display: grid; gap: 8px; }
	.row { display: flex; justify-content: space-between; align-items: center; gap: 14px; min-height: 48px; }
	.row input { width: 24px; height: 24px; accent-color: var(--green); flex-shrink: 0; }
	.apps { display: flex; flex-wrap: wrap; gap: 8px; }
	.apps button { min-height: 42px; padding: 0 16px; border-radius: 999px; border: 1px solid var(--line); background: var(--card); color: var(--ink); font-size: 15px; cursor: pointer; }
	.apps button.on { background: var(--green-soft); border-color: var(--green); color: var(--green-ink); font-weight: 600; }
	.error { color: var(--danger); margin: 0; }
</style>
