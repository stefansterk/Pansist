<script lang="ts">
	let { showTitle = true }: { showTitle?: boolean } = $props();
	import { auth, friendlyError } from '#lib/auth.svelte.js';
	import { supabase } from '#lib/supabase.js';
	import Confirm from './Confirm.svelte';
	import { kitchen, MEAL_NAMES } from '#lib/kitchen.svelte.js';
	import { addDaysISO, todayISO } from '#lib/format.js';

	$effect(() => {
		if (auth.member) kitchen.load();
	});
	/** Wat er de komende week in mijn agenda komt: avondeten waar ik bij ben, en een kookblok als ik kook. */
	const preview = $derived(events(7));
	function events(days: number) {
		const me = auth.member?.id ?? '';
		const time = kitchen.prefs.dinner_time.slice(0, 5);
		const out: { key: string; day: string; time: string; title: string; note: string; date: string; from: number; to: number }[] = [];
		const [dh, dm] = time.split(':').map(Number);
		const dinner = dh * 60 + dm;
		for (let i = 0; i < days; i++) {
			const d = addDaysISO(todayISO(), i);
			const p = kitchen.plan(d);
			if (!p || p.skipped || (p.kind !== 'recept' && p.kind !== 'restjes') || !kitchen.eatersOf(p).includes(me)) continue;
			const r = kitchen.recipe(p.recipe_id);
			const name = r?.name ?? (p.note ? `Restjes: ${p.note}` : 'Restjes');
			const day = new Date(d + 'T12:00:00').toLocaleDateString('nl-NL', { weekday: 'short', day: 'numeric' });
			if (cookBlock && r && p.cooks.includes(me)) {
				const t = Math.max(0, dinner - (r.prep_minutes ?? 30));
				out.push({ key: `${d}k`, day, time: `${String(Math.floor(t / 60)).padStart(2, '0')}:${String(t % 60).padStart(2, '0')}`, title: `Koken: ${name}`, note: '', date: d, from: t, to: dinner });
			}
			const cooks = p.cooks.map((id) => kitchen.member(id)?.name).filter(Boolean);
			out.push({ key: d, day, time, title: `${MEAL_NAMES.diner}: ${name}`, note: cooks.length ? `${cooks.join(' en ')} ${cooks.length > 1 ? 'koken' : 'kookt'}` : '', date: d, from: dinner, to: Math.min(1439, dinner + kitchen.prefs.dinner_minutes) });
		}
		return out;
	}
	/** Los bestand met de komende twee weken; dat werkt zichzelf niet bij. */
	function saveFile() {
		const list = events(14);
		if (!list.length) return toast.show('De komende twee weken staat er niets gepland waar jij bij bent', 'warn');
		const esc = (s: string) => s.replace(/[\\;,]/g, (c) => `\\${c}`);
		const at = (d: string, m: number) => `${d.replace(/-/g, '')}T${String(Math.floor(m / 60)).padStart(2, '0')}${String(m % 60).padStart(2, '0')}00`;
		const now = new Date().toISOString().replace(/[-:]|\.\d+/g, '');
		// Tijden zonder tijdzone: de agenda leest ze als plaatselijke tijd.
		const ics = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Pansist//Avondeten//NL', ...list.flatMap((e) => ['BEGIN:VEVENT', `UID:los-${e.key}@pansist`, `DTSTAMP:${now}`, `DTSTART:${at(e.date, e.from)}`, `DTEND:${at(e.date, e.to)}`, `SUMMARY:${esc(e.title)}`, ...(e.note ? [`DESCRIPTION:${esc(e.note)}`] : []), 'TRANSP:TRANSPARENT', 'END:VEVENT']), 'END:VCALENDAR'].join('\r\n');
		const a = document.createElement('a');
		a.href = URL.createObjectURL(new Blob([ics], { type: 'text/calendar' }));
		a.download = 'pansist-avondeten.ics';
		a.click();
		setTimeout(() => URL.revokeObjectURL(a.href), 1000);
	}
	import { toast } from '#lib/toast.svelte.js';

	let token = $state<string | null>(null);
	// undefined = de database kent het kookblok nog niet; dan blijft de keuze verborgen.
	let cookBlock = $state<boolean | undefined>(undefined);
	let loaded = $state(false);
	let busy = $state(false);
	let error = $state('');
	let copied = $state(false);
	let confirmOff = $state(false);

	const base = 'gnfwlkdvhbjszxgxtzgz.supabase.co/functions/v1/agenda';

	$effect(() => {
		if (!supabase || !auth.member || loaded) return;
		supabase.from('calendar_tokens').select('*').eq('member_id', auth.member.id).maybeSingle().then(({ data }) => {
			cookBlock = (data as { cook_block?: boolean } | null)?.cook_block;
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
			const { data, error: e } = await supabase.from('calendar_tokens').insert({ member_id: auth.member.id, ...(cookBlock === undefined ? {} : { cook_block: cookBlock }) }).select('token').single();
			if (e) throw e;
			token = (data as { token: string }).token;
			copied = false;
		} catch (e) {
			error = friendlyError(e);
		} finally {
			busy = false;
		}
	}

	async function setCookBlock(on: boolean) {
		if (!supabase || !auth.member) return;
		busy = true;
		error = '';
		const { error: e } = await supabase.from('calendar_tokens').update({ cook_block: on }).eq('member_id', auth.member.id);
		if (e) error = friendlyError(e);
		else cookBlock = on;
		busy = false;
	}

	async function revoke() {
		if (!supabase || !auth.member) return;
		const { error: e } = await supabase.from('calendar_tokens').delete().eq('member_id', auth.member.id);
		if (e) throw new Error(friendlyError(e));
		token = null;
	}

	async function ensure(): Promise<string | null> {
		if (!token) await create();
		return token;
	}

	const enc = encodeURIComponent;
	const NAME = 'Pansist avondeten';
	const apps = {
		apple: (t: string) => `webcal://${base}?t=${t}`,
		google: (t: string) => `https://calendar.google.com/calendar/render?cid=${enc(`webcal://${base}?t=${t}`)}`,
		// Microsofts eigen inloglink: die onthoudt tijdens het inloggen waar je heen moet. outlook.live.com direct
		// openen zonder inlog geeft een reclamepagina; login.live.com met wreply geeft na het inloggen fout 401.
		outlook: (t: string) =>
			`https://go.microsoft.com/fwlink/p/?LinkID=2125442&deeplink=${enc(`calendar/0/addfromweb?url=${enc(`https://${base}?t=${t}`)}&name=${enc(NAME)}`)}`,
		// Werkt alleen als je in deze browser al ingelogd bent bij Outlook.
		outlookDirect: (t: string) => `https://outlook.live.com/calendar/0/addfromweb?url=${enc(`https://${base}?t=${t}`)}&name=${enc(NAME)}`,
		werk: (t: string) => `https://outlook.office.com/calendar/0/addfromweb?url=${enc(`https://${base}?t=${t}`)}&name=${enc(NAME)}`
	};
	type App = keyof typeof apps;

	/** Opent de agenda-app met het abonnement al ingevuld; je hoeft alleen nog te bevestigen. */
	let outlookHelp = $state<App | null>(null);
	let outlookOpened = $state(false);
	const mobile = typeof navigator !== 'undefined' && /Android|iPhone|iPad/.test(navigator.userAgent);

	async function addTo(app: App) {
		// Op telefoons kan het niet: de Outlook-app en Outlook in de telefoonbrowser hebben allebei geen
		// scherm om een agenda toe te voegen (geprobeerd op Android). Dan de link naar een computer sturen.
		if ((app === 'outlook' || app === 'werk') && mobile) {
			outlookHelp = app;
			outlookOpened = false;
			await ensure();
			return;
		}
		if (app === 'outlook') {
			outlookHelp = 'outlook';
			outlookOpened = true;
		} else if (app !== 'outlookDirect') outlookHelp = null;
		// Een nieuw venster moet direct bij de tik open, anders blokkeert de browser het.
		const win = app === 'apple' ? null : window.open('', '_blank');
		const t = await ensure();
		if (!t) return win?.close();
		const url = apps[app](t);
		if (win) win.location.href = url;
		else location.href = url;
	}

	const apple = typeof navigator !== 'undefined' && /iPhone|iPad|Macintosh/.test(navigator.userAgent);
	const order: { app: App; label: string }[] = [
		...(apple ? [{ app: 'apple' as App, label: 'Apple Agenda' }] : []),
		{ app: 'google', label: 'Google Agenda' },
		{ app: 'outlook', label: 'Outlook' },
		...(apple ? [] : [{ app: 'apple' as App, label: 'Apple Agenda' }])
	];

	/** Opent het deelmenu van de telefoon, zodat je de link naar jezelf kunt mailen of appen. */
	async function sendToComputer() {
		const t = token;
		if (!t || !outlookHelp) return;
		const url = apps[outlookHelp](t);
		if (navigator.share) {
			try {
				await navigator.share({ title: 'Pansist-avondeten toevoegen aan Outlook', text: 'Open deze link op je computer om het avondeten aan Outlook toe te voegen:', url });
			} catch (e) {
				if ((e as { name?: string })?.name !== 'AbortError') error = 'Delen lukte niet. Gebruik "Link kopiëren" onder Andere agenda-app.';
			}
			return;
		}
		await navigator.clipboard.writeText(url);
		toast.show('Link gekopieerd');
	}

	async function copy() {
		const t = await ensure();
		if (!t) return;
		await navigator.clipboard.writeText(`https://${base}?t=${t}`);
		copied = true;
	}
</script>

<section class="card stack" aria-labelledby="agenda">
	<h2 id="agenda" class={{ "sr-only": !showTitle }}>Avondeten in mijn agenda</h2>
	<p class="sub" style="margin: 0">Zet het avondeten in je eigen agenda (Google, Apple of Outlook). Je ziet alleen de dagen waarop je mee-eet. Pansist leest je agenda niet.</p>
	{#if !loaded}
		<p class="sub">Laden…</p>
	{:else}
		<div class="apps">
			{#each order as o, i (o.app)}
				<button class={['btn', i === 0 && 'primary']} onclick={() => addTo(o.app)} disabled={busy}>Toevoegen aan {o.label}</button>
			{/each}
		</div>
		{#if outlookHelp}
			<div class="help" role="note">
				{#if outlookOpened}
					<p style="margin: 0"><strong>Outlook is geopend in je browser.</strong> Log in en bevestig de agenda. Zag je na het inloggen alleen je mail? Tik dan hieronder; je bent nu ingelogd en komt direct bij de agenda uit.</p>
					<button class="btn primary" onclick={() => addTo('outlookDirect')} disabled={busy}>Ik ben ingelogd, open de agenda</button>
					<button class="btn" onclick={() => (outlookHelp = null)}>Klaar</button>
				{:else}
					<p style="margin: 0"><strong>Outlook toevoegen kan alleen op een computer.</strong> Op een telefoon heeft Outlook geen scherm om een agenda toe te voegen. Eén keer is genoeg: daarna hoort het avondeten ook in je Outlook-app te staan.</p>
					<p style="margin: 0">Stuur de link naar jezelf en open hem op je computer. Of open daar Pansist en ga naar Meer → Avondeten in je agenda.</p>
					<button class="btn primary" onclick={sendToComputer} disabled={busy || !token}>Link naar mezelf sturen</button>
					<button class="btn" onclick={() => (outlookHelp = null)}>Sluiten</button>
					<p class="sub" style="margin: 0">Stuur hem alleen naar jezelf: wie de link heeft, ziet jullie avondeten.</p>
				{/if}
			</div>
		{/if}
		<p class="sub" style="margin: 0">Je agenda-app opent met alles ingevuld; tik daar op Toevoegen of Abonneer. Voor Outlook van je werk: <button class="linkish" onclick={() => addTo('werk')} disabled={busy}>Outlook (werk of school)</button>.</p>
		<details class="how">
			<summary>Zo komt het in je agenda</summary>
			{#each preview as x (x.key)}
				<div class="ev"><span class="d"><strong>{x.day}</strong><br />{x.time}</span><span class="e"><strong>{x.title}</strong>{#if x.note}<br />{x.note}{/if}</span></div>
			{:else}
				<p class="sub">De komende week staat er niets gepland waar jij bij bent.</p>
			{/each}
		</details>
		<details class="how">
			<summary>Andere agenda-app</summary>
			<p class="sub">Kopieer de link en voeg hem in je agenda-app toe als agenda via internet (abonneren via URL).</p>
			<button class="btn" onclick={copy} disabled={busy}>{copied ? 'Link gekopieerd' : 'Link kopiëren'}</button>
			<p class="sub">Agenda-apps verversen zo'n abonnement zelf, meestal een paar keer per dag. Google kan er tot een dag over doen.</p>
			<button class="btn" onclick={saveFile}>Los bestand downloaden (.ics)</button>
			<p class="sub">De komende twee weken, eenmalig. Verandert de planning, dan verandert je agenda niet mee.</p>
		</details>
		{#if token}
			{#if cookBlock !== undefined}<label class="blk"><span><strong>Ook een kookblok</strong><br /><span class="sub">Kook jij? Dan komt ook de kooktijd in je agenda.</span></span><input type="checkbox" checked={cookBlock} disabled={busy} onchange={(e) => { const el = e.currentTarget; setCookBlock(el.checked).then(() => (el.checked = !!cookBlock)); }} /></label>{/if}
			<p class="sub" style="margin: 0">Deel je agenda-link niet: wie hem heeft, ziet jullie avondeten. Een nieuwe link maakt de oude ongeldig.</p>
			<div class="two">
				<button class="btn" onclick={create} disabled={busy}>Nieuwe link</button>
				<button class="btn warn" onclick={() => (confirmOff = true)} disabled={busy}>Intrekken</button>
			</div>
		{/if}
	{/if}
	{#if error}<div class="error" role="alert">{error}</div>{/if}
</section>

<Confirm bind:open={confirmOff} title="Agenda-link intrekken?" text="Je agenda krijgt dan geen avondeten meer van Pansist. Verwijder het abonnement ook in je agenda-app." confirmLabel="Intrekken" danger onConfirm={revoke} />

<style>
	.ev { display: flex; gap: 12px; padding: 8px 0; font-size: 14px; line-height: 1.4; }
	.ev .d { width: 56px; flex-shrink: 0; color: var(--muted); }
	.ev .e { border-left: 3px solid var(--green); padding-left: 10px; }
	.blk { display: flex; justify-content: space-between; align-items: center; gap: 14px; min-height: 48px; }
	.blk input { width: 24px; height: 24px; accent-color: var(--green); flex-shrink: 0; }
	.two { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; }
	.how summary { cursor: pointer; font-weight: 600; color: var(--green); min-height: 36px; display: flex; align-items: center; }
	.warn { color: var(--danger) !important; }
	.apps { display: grid; gap: 8px; }
	.linkish { border: none; background: none; padding: 0; font: inherit; color: var(--green); text-decoration: underline; cursor: pointer; }
	.help { display: grid; gap: 10px; padding: 12px; border-radius: 12px; background: var(--bg); border: 1px solid var(--line); font-size: 14px; }
</style>
