<script lang="ts">
	import { friendlyError } from '#lib/auth.svelte.js';
	import { kitchen } from '#lib/kitchen.svelte.js';
	import { matching } from '#lib/matchOrder.js';
	import { addDaysISO, todayISO } from '#lib/format.js';
	import type { Leftover } from '#lib/types.js';

	/** Restjes zelf invoeren of aanpassen: uit de vriezer, of gekregen. */
	let { name = $bindable(''), existing, start = 'vriezer', onSaved, onCancel }: { name?: string; existing?: Leftover; start?: Leftover['location']; onSaved: (l: Leftover) => void; onCancel?: () => void } = $props();

	const until0 = (l: Leftover['location']) => addDaysISO(todayISO(), l === 'vriezer' ? 90 : kitchen.prefs.fridge_days);
	// svelte-ignore state_referenced_locally
	const old = existing;
	// svelte-ignore state_referenced_locally
	if (old) name = old.name;
	let recipeId = $state<string | null>(old?.recipe_id ?? null);
	let portions = $state(old?.portions ?? Math.max(1, kitchen.members.length));
	// svelte-ignore state_referenced_locally
	let location = $state<Leftover['location']>(old?.location ?? start);
	// svelte-ignore state_referenced_locally
	let until = $state(old?.until ?? until0(location));
	let busy = $state(false);
	let error = $state('');

	const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();
	const hits = $derived(name.trim().length < 2 || recipeId ? [] : matching(kitchen.recipes, name, (r) => r.name).slice(0, 4));

	function where(l: Leftover['location']) {
		if (l === location) return;
		// Een zelf gekozen datum blijft staan.
		if (until === until0(location)) until = until0(l);
		location = l;
	}
	async function save(e: SubmitEvent) {
		e.preventDefault();
		if (!name.trim()) return (error = 'Vul in wat het is, bijvoorbeeld lasagne.');
		if (!until || until < (old && old.until < todayISO() ? old.until : todayISO())) return (error = 'Kies een datum vanaf vandaag.');
		busy = true;
		error = '';
		try {
			const recipe_id = recipeId ?? kitchen.recipes.find((r) => same(r.name, name))?.id ?? null;
			const row = { name: name.trim(), recipe_id, portions, location, until };
			onSaved(old ? await kitchen.updateLeftover(old.id, row) : await kitchen.addLeftover(row.name, recipe_id, portions, location, until));
		} catch (err) {
			error = friendlyError(err);
		} finally {
			busy = false;
		}
	}
</script>

<form class="stack" onsubmit={save}>
	<label class="field"><span>Wat is het?</span>
		<input class="input" placeholder="Bijvoorbeeld lasagne van oma" maxlength="100" bind:value={name} oninput={() => (recipeId = null)} autocomplete="off" /></label>
	{#if hits.length}
		<div class="hits" role="group" aria-label="Uit jullie gerechten">{#each hits as r (r.id)}<button type="button" onclick={() => { name = r.name; recipeId = r.id; }}>{r.name}</button>{/each}</div>
	{/if}
	<div class="row"><span>Porties</span>
		<div class="step">
			<button type="button" onclick={() => (portions = Math.max(1, portions - 1))} disabled={portions <= 1} aria-label="Eén portie minder">−</button>
			<output>{portions}</output>
			<button type="button" onclick={() => (portions = Math.min(50, portions + 1))} disabled={portions >= 50} aria-label="Eén portie meer">+</button>
		</div>
	</div>
	<div class="where" role="radiogroup" aria-label="Waar bewaar je het?">
		{#each [['vriezer', 'Vriezer'], ['koelkast', 'Koelkast']] as const as [k, label] (k)}<button type="button" role="radio" aria-checked={location === k} class={{ on: location === k }} onclick={() => where(k)}>{label}</button>{/each}
	</div>
	<label class="row"><span>Goed t/m</span><input class="input" type="date" min={todayISO()} bind:value={until} /></label>
	{#if kitchen.prefs.allergies.length && !recipeId}<p class="note" style="margin: 0">Pansist weet niet wat hierin zit en waarschuwt dus niet voor allergieën.</p>{/if}
	{#if error}<div class="error" role="alert">{error}</div>{/if}
	<div class={{ two: !!onCancel }}>
		{#if onCancel}<button type="button" class="btn" onclick={onCancel} disabled={busy}>Annuleren</button>{/if}
		<button class="btn primary full" disabled={busy}>{busy ? 'Opslaan…' : old ? 'Opslaan' : 'Toevoegen'}</button>
	</div>
</form>

<style>
	.field { display: grid; gap: 6px; font-weight: 600; }
	.field .input { font-weight: 400; }
	.hits { display: flex; flex-wrap: wrap; gap: 8px; }
	.hits button { min-height: 44px; padding: 0 14px; border: 1px solid var(--line); border-radius: 999px; background: var(--card); color: var(--ink); font: inherit; font-size: 15px; cursor: pointer; }
	.row { display: flex; justify-content: space-between; align-items: center; gap: 12px; font-weight: 600; min-height: 48px; }
	.row .input { max-width: 180px; font-weight: 400; }
	.step { display: grid; grid-template-columns: 46px 52px 46px; align-items: center; text-align: center; }
	.step button { width: 46px; height: 46px; border-radius: 50%; border: 1px solid var(--line); background: var(--card); color: var(--ink); font-size: 22px; cursor: pointer; }
	.step button:disabled { opacity: 0.4; }
	.step output { font-size: 18px; }
	.where { display: grid; grid-template-columns: 1fr 1fr; gap: 3px; padding: 3px; border: 1px solid var(--line); border-radius: 12px; background: var(--card); }
	.where button { min-height: 44px; border: none; border-radius: 9px; background: none; color: var(--ink); font: inherit; font-weight: 500; cursor: pointer; }
	.where button.on { background: var(--green); color: #fff; font-weight: 600; }
	@media (prefers-color-scheme: dark) { .where button.on { color: #0d1f16; } }
	.two { display: grid; grid-template-columns: 1fr 2fr; gap: 10px; }
	.full { width: 100%; }
</style>
