<script lang="ts">
	import { resolve } from '$app/paths';
	import { auth } from '#lib/auth.svelte.js';
	import { aiChanges, describe, type AiChange, type AiSession } from '#lib/aiChanges.svelte.js';
	import { kitchen } from '#lib/kitchen.svelte.js';
	import { pantry } from '#lib/pantry.svelte.js';
	import { fmtDate, localISO } from '#lib/format.js';
	import { toast } from '#lib/toast.svelte.js';
	import Confirm from '#lib/components/Confirm.svelte';

	$effect(() => {
		if (auth.member) {
			kitchen.load();
			pantry.load();
			aiChanges.load();
		}
	});
	// Terug uit de AI-app: meteen de laatste wijzigingen tonen.
	const back = () => { if (auth.member && document.visibilityState === 'visible') aiChanges.load(); };

	const when = (iso: string) => { const d = new Date(iso); return `${fmtDate(localISO(d))} ${d.toLocaleTimeString('nl-NL', { hour: '2-digit', minute: '2-digit' })}`; };
	const who = (id: string | null) => (id && kitchen.member(id)?.name) || 'een oud-lid';
	const blocks = $derived(aiChanges.sessions.map((s) => ({ ...s, rows: s.items.map((c) => ({ c, d: describe(c) })) })));
	const open = (s: AiSession) => s.items.filter((c) => !c.undone_at);

	let asked = $state<AiChange[]>([]);
	let askOpen = $state(false);
	function ask(items: AiChange[]) {
		asked = items;
		askOpen = true;
	}
	const one = $derived(asked.length === 1 ? asked[0] : null);
	const question = $derived.by(() => {
		if (!one) return `Alles van dit blok gaat terug naar hoe het was, de laatste wijziging eerst. Wat jullie daarna zelf hebben veranderd, blijft staan.`;
		const name = one.title;
		if (one.tool === 'gerecht_toevoegen') return `${name} verdwijnt uit je gerechten. Terugzetten kan onderaan Gerechten.`;
		if (one.tool === 'gerecht_verwijderen') return `${name} komt terug bij je gerechten.`;
		if (one.tool === 'week_plannen') return one.before ? 'Wat er eerst stond, komt terug.' : `${name} gaat weer uit de planning.`;
		if (one.tool === 'product_toevoegen') return `${name} verdwijnt weer uit je producten. Dat kan alleen als het nog nergens gebruikt is.`;
		if (one.tool === 'ingredient_koppelen') return `De ingrediënten van ${name} horen weer bij de producten van eerst.`;
		if (one.tool === 'restjes_toevoegen') return `${name} verdwijnt weer bij de restjes.`;
		if (one.tool === 'prijzen_opslaan') return one.before ? `De prijs van ${name} wordt weer zoals eerst.` : `Deze prijs van ${name} gaat weer weg.`;
		if (one.tool === 'aanbieding_verwijderen') return `De aanbieding voor ${name} komt terug.`;
		if (one.tool === 'aanbiedingen_toevoegen') return one.before ? `De aanbieding voor ${name} wordt weer zoals eerst.` : `De aanbieding voor ${name} gaat weer weg.`;
		if (one.tool === 'boodschap_toevoegen') return `${name} gaat weer van de lijst.`;
		return `${name} wordt weer zoals voor deze wijziging. Wat jullie daarna zelf hebben veranderd, blijft staan.`;
	});
	async function undo() {
		const n = asked.length;
		const done = await aiChanges.undo(asked);
		if (done === n) toast.show(n === 1 ? 'Ongedaan gemaakt' : `${n} wijzigingen ongedaan gemaakt`);
		else toast.show(n === 1 ? 'Dit kan niet meer ongedaan worden gemaakt' : `${done} van de ${n} ongedaan gemaakt. Bij de rest staat waarom niet`, 'warn', 7000);
	}
</script>

<svelte:head><title>Veranderd door je AI · Pansist</title></svelte:head>
<svelte:document onvisibilitychange={back} />

<main class="page stack">
	<a class="back" href={resolve('/meer/ai')}>‹ Eigen AI</a>
	<h1>Veranderd door je AI</h1>
	<p class="sub" style="margin: 0">Blijft 90 dagen staan.</p>

	{#if aiChanges.error}
		<p class="error" role="alert">{aiChanges.error}</p>
		<button class="btn" onclick={() => aiChanges.load()}>Opnieuw proberen</button>
	{:else if !aiChanges.loaded}
		<p class="sub">Laden…</p>
	{:else if !aiChanges.list.length}
		<div class="card"><p class="sub" style="margin: 0">Nog niets.</p></div>
	{/if}

	{#each blocks as s (s.id)}
		<section class="card" aria-label={`${when(s.at)}, ${who(s.member_id)}`}>
			<div class="head">
				<div><strong>{when(s.at)}</strong><div class="sub" style="margin: 0">{who(s.member_id)}{s.app ? ` · ${s.app}` : ''}</div></div>
				{#if open(s).length > 1}<button class="btn small" onclick={() => ask(open(s))}>Alles ongedaan maken</button>{/if}
			</div>
			<ul>
				{#each s.rows as { c, d } (c.id)}
					<li class={{ undone: !!c.undone_at }}>
						<div class="tx">
							<span class="what">{d.what}</span>
							<span class="t">{d.title}</span>
							{#each d.lines.slice(0, 12) as l, i (i)}<span class="l">{l}</span>{/each}
							{#if d.lines.length > 12}<span class="l">en nog {d.lines.length - 12}</span>{/if}
							{#if d.oldSteps}<details><summary>Vorige bereiding</summary><p>{d.oldSteps}</p></details>{/if}
							{#if c.undone_at}<span class="ok">Ongedaan gemaakt door {who(c.undone_by)}, {when(c.undone_at)}</span>{/if}
							{#if aiChanges.failed[c.id] && !c.undone_at}<span class="no" role="alert">{aiChanges.failed[c.id]}</span>{/if}
						</div>
						{#if !c.undone_at}<button class="btn small" onclick={() => ask([c])} aria-label={`${d.what}, ${d.title}: ongedaan maken`}>Ongedaan maken</button>{/if}
					</li>
				{/each}
			</ul>
		</section>
	{/each}
</main>

<Confirm bind:open={askOpen} title={one ? 'Ongedaan maken?' : `${asked.length} wijzigingen ongedaan maken?`} text={question} confirmLabel="Ongedaan maken" onConfirm={undo} />

<style>
	.back { text-decoration: none; font-weight: 600; min-height: 40px; display: inline-flex; align-items: center; }
	.head { display: flex; justify-content: space-between; align-items: center; gap: 10px; padding-bottom: 10px; }
	.small { min-height: 44px; padding: 0 12px; font-size: 14px; flex-shrink: 0; }
	ul { list-style: none; margin: 0; padding: 0; }
	li { display: flex; justify-content: space-between; align-items: flex-start; gap: 12px; padding: 12px 0; border-top: 1px solid var(--line); }
	li:last-child { padding-bottom: 0; }
	.tx { display: grid; gap: 2px; min-width: 0; overflow-wrap: anywhere; }
	.what { font-size: 13px; color: var(--muted); }
	.t { font-weight: 600; }
	.l { font-size: 14px; }
	.undone .t, .undone .l { color: var(--muted); text-decoration: line-through; }
	.ok { font-size: 13px; color: var(--green-ink); }
	.no, .error { font-size: 14px; color: var(--danger); margin: 0; }
	details { font-size: 14px; }
	summary { min-height: 36px; display: flex; align-items: center; color: var(--muted); cursor: pointer; }
	details p { margin: 0; white-space: pre-line; }
</style>
