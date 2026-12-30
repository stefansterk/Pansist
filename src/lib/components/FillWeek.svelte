<script lang="ts">
	import { cap, todayISO } from '#lib/format.js';
	import { kitchen } from '#lib/kitchen.svelte.js';
	import { friendlyError } from '#lib/auth.svelte.js';
	import Ago from './Ago.svelte';
	import DishFacts from './DishFacts.svelte';

	let { dates, onDone }: { dates: string[]; onDone: () => void } = $props();

	// svelte-ignore state_referenced_locally
	const rest = kitchen.fillLeftovers(dates);
	// svelte-ignore state_referenced_locally
	let restKeep = $state(rest.map(() => true));
	// svelte-ignore state_referenced_locally
	let proposals = $state(kitchen.fillWeek(dates.filter((d) => !rest.some((x) => x.date === d))).map((p) => ({ ...p, keep: !kitchen.usuallyAway(p.date) })));
	/** Hoe lang het geleden is, ook als het gerecht hierboven al eens voorgesteld wordt. */
	const gap = (i: number) => kitchen.gapFor(proposals[i].recipe_id, proposals[i].date, proposals.filter((_, j) => j !== i).map((p) => ({ date: p.date, recipe_id: p.recipe_id, choices: p.choices })));
	const repeats = $derived(proposals.some((_, i) => kitchen.tooSoon(gap(i))));
	const total = $derived(proposals.filter((p) => p.keep).length + restKeep.filter(Boolean).length);
	// svelte-ignore state_referenced_locally
	const skipped = dates.filter((d) => d >= todayISO() && !kitchen.plan(d)).length - proposals.length - rest.length;
	let busy = $state(false);
	let error = $state('');

	/** Vaak niet thuis op deze dag: dan staat hij uit, en zeggen we waarom. */
	const awayText = (d: string) => { const a = kitchen.usuallyAway(d); return a ? `Meestal niet thuis: ${a.away} van de ${a.of} keer` : ''; };
	const label = (d: string) => new Date(d + 'T12:00:00').toLocaleDateString('nl-NL', { weekday: 'long', day: 'numeric', month: 'short' });

	function swap(i: number) {
		const others = proposals.filter((_, j) => j !== i).map((p) => ({ date: p.date, recipe_id: p.recipe_id, choices: p.choices }));
		const current = proposals[i];
		const options = kitchen.suggestions(current.date, others, { limit: 12, all: true });
		const idx = options.findIndex((x) => x.r.id === current.recipe_id);
		const next = options[(idx + 1) % options.length];
		if (next) proposals[i] = { ...current, recipe_id: next.r.id, reasons: next.reasons, choices: next.choices, keep: true };
	}

	async function save() {
		busy = true;
		error = '';
		try {
			for (const { date, l } of rest.filter((_, i) => restKeep[i])) await kitchen.savePlan({ date, kind: 'restjes', recipe_id: null, leftover_id: l.id, note: l.name, cooks: [], eaters: null, guests: 0 });
			for (const p of proposals.filter((x) => x.keep)) await kitchen.savePlan({ date: p.date, kind: 'recept', recipe_id: p.recipe_id, choices: kitchen.slotsOf(p.recipe_id).length ? p.choices : null, cooks: [], eaters: null, guests: 0 });
			if (kitchen.prefs.auto_cook && kitchen.members.length > 1 && kitchen.helpers.length) {
				const days = proposals.filter((x) => x.keep).map((x) => x.date);
				for (const [d, id] of kitchen.fairCooks(days)) {
					const plan = kitchen.plan(d);
					if (plan) await kitchen.savePlan({ ...plan, cooks: [id] });
				}
			}
			onDone();
		} catch (e) {
			error = friendlyError(e);
		} finally {
			busy = false;
		}
	}
</script>

{#snippet facts(p: (typeof proposals)[number], i: number)}
	{const r = $derived(kitchen.recipe(p.recipe_id))}
	{const ago = $derived(gap(i).ago)}
	{const diet = $derived(r ? kitchen.dietOf(r, p.choices) : null)}
	<DishFacts minutes={r?.prep_minutes} diets={diet ? [diet] : []} />{#if ago !== null}{r?.prep_minutes || diet ? ' · ' : ''}<Ago days={ago} soon={ago < kitchen.prefs.no_repeat_days} />{/if}{p.reasons.length ? ` · ${p.reasons.slice(0, 2).join(' · ')}` : ''}
{/snippet}

<div class="stack">
	{#if proposals.length + rest.length === 0}
		<p style="margin: 0">{kitchen.recipes.length < 2 ? 'Voeg eerst een paar gerechten toe, dan kan Pansist voorstellen doen.' : 'Alle dagen zijn al gepland.'}</p>
		<button class="closes btn" onclick={onDone}>Sluiten</button>
	{:else}
		{#if skipped > 0}<div class="note">Voor {skipped === 1 ? 'één dag' : `${skipped} dagen`} zijn er te weinig verschillende gerechten. Voeg er een paar toe of plan die zelf.</div>{/if}
		{#if repeats}<div class="note">Er zijn te weinig gerechten om {kitchen.prefs.no_repeat_days} dagen niets te herhalen. Bij het klokje zie je hoeveel dagen ertussen zitten.</div>{/if}
		<ul class="list">
			{#each rest as { date, l }, i (l.id)}
				<li class={{ off: !restKeep[i] }}>
					<label class="keep"><input type="checkbox" bind:checked={restKeep[i]} aria-label={`${label(date)} meenemen`} /></label>
					<div class="txt"><span class="day">{cap(label(date))}</span><span class="name">Restjes: {l.name}</span><span class="why">{l.portions} {l.portions === 1 ? 'portie' : 'porties'} · geen boodschappen nodig</span></div>
				</li>
			{/each}
			{#each proposals as p, i (p.date)}
				<li class={{ off: !p.keep }}>
					<label class="keep"><input type="checkbox" bind:checked={p.keep} aria-label={`${label(p.date)} meenemen`} /></label>
					<div class="txt">
						<span class="day">{cap(label(p.date))}</span>
						{#if awayText(p.date)}<span class="away">{awayText(p.date)}</span>{/if}
						<span class="name">{kitchen.recipe(p.recipe_id)?.name}{kitchen.variantOf(p.recipe_id, p.choices) ? ` · ${kitchen.variantOf(p.recipe_id, p.choices)}` : ''}</span>
						<span class="why">{@render facts(p, i)}</span>
					</div>
					<button class="btn link" onclick={() => swap(i)}>Ander</button>
				</li>
			{/each}
		</ul>
		{#if error}<div class="error" role="alert">{error}</div>{/if}
		<div class="two">
			<button class="btn" onclick={onDone} disabled={busy}>Annuleren</button>
			<button class="btn primary" onclick={save} disabled={busy || !total}>{busy ? 'Opslaan…' : `${total} ${total === 1 ? 'dag' : 'dagen'} plannen`}</button>
		</div>
	{/if}
</div>

<style>
	.two { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; }
	.list { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 8px; }
	.list li { display: flex; align-items: center; gap: 8px; background: var(--card); border: 1px solid var(--line); border-radius: 14px; padding: 10px 8px 10px 4px; }
	.list li.off { opacity: 0.5; }
	.keep { width: 40px; display: grid; place-items: center; }
	.keep input { width: 22px; height: 22px; accent-color: var(--green); }
	.txt { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 2px; }
	.day { font-size: 12px; color: var(--muted); }
	.name { font-weight: 600; }
	.away { font-size: 13px; font-weight: 600; color: var(--ink); }
	.why { font-size: 13px; color: var(--muted); }
</style>
