<script lang="ts">
	import { kitchen } from '#lib/kitchen.svelte.js';
	import { pantry } from '#lib/pantry.svelte.js';
	import { auth, friendlyError } from '#lib/auth.svelte.js';
	import { nameNextTo, fmtAmount, todayISO } from '#lib/format.js';
	import { dietName, type MealKind, type MealPlan } from '#lib/types.js';

	let { date, presetRecipe = null, onDone }: { date: string; presetRecipe?: string | null; onDone: () => void } = $props();

	// svelte-ignore state_referenced_locally
	const existing = kitchen.plan(date);
	// svelte-ignore state_referenced_locally
	const preset = presetRecipe;
	let kind = $state<MealKind>(preset ? 'recept' : (existing?.kind ?? 'recept'));
	let recipeId = $state<string | null>(preset ?? existing?.recipe_id ?? null);
	let cooks = $state<string[]>(existing?.cooks ?? []);
	let eaters = $state<string[]>(existing ? kitchen.eatersOf(existing) : kitchen.members.map((m) => m.id));
	let guests = $state(existing?.guests ?? 0);
	let note = $state(existing?.note ?? '');
	let q = $state('');
	let picking = $state(!(preset ?? existing?.recipe_id) && (preset ? 'recept' : (existing?.kind ?? 'recept')) === 'recept');
	let busy = $state(false);
	let error = $state('');
	let cookStep = $state(false);
	// svelte-ignore state_referenced_locally
	let leftoverId = $state<string | null>(existing?.leftover_id ?? null);
	let leftPortions = $state(0);
	const freeLeftovers = $derived(kitchen.freeLeftovers(date).concat(kitchen.leftovers.filter((l) => l.id === existing?.leftover_id)));
	$effect(() => {
		if (cookStep && recipe) leftPortions = Math.max(0, recipe.servings - portions);
	});

	const norm = (s: string) => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
	const options = $derived(
		kitchen.recipes
			.filter((r) => !q.trim() || norm(r.name).includes(norm(q.trim())))
			.sort((a, b) => Number(b.favorite) - Number(a.favorite) || (kitchen.lastCooked(a.id) ?? '').localeCompare(kitchen.lastCooked(b.id) ?? '') || a.name.localeCompare(b.name, 'nl'))
			.slice(0, 30)
	);
	const suggested = $derived(q.trim() ? [] : kitchen.suggestions(date, [], 3).filter((x) => x.score > -10));
	const fair = $derived(kitchen.fairCook());
	const portions = $derived(Math.max(1, eaters.length + guests));
	const recipe = $derived(kitchen.recipe(recipeId));
	const needs = $derived(recipeId ? kitchen.needs(recipeId, portions) : { needs: [], unknown: [] });
	const isPast = $derived(date <= todayISO());
	const allIds = $derived(kitchen.members.map((m) => m.id));
	const short = $derived(needs.needs.filter((n) => !pantry.covered(n.product_id, n.qty)));
	const deductRows = $derived(
		kitchen.deduction(needs.needs).map((n) => ({ ...n, p: pantry.product(n.product_id), uses: n.uses.map((u) => ({ u, q: pantry.product(u.product_id)! })) }))
	);

	const toggle = (list: string[], id: string) => (list.includes(id) ? list.filter((x) => x !== id) : [...list, id]);

	async function save() {
		error = '';
		if (kind === 'recept' && !recipeId) return (error = 'Kies een gerecht, of kies Restjes, Uit eten of Geen.');
		busy = true;
		try {
			const everyone = eaters.length === allIds.length && allIds.every((id) => eaters.includes(id));
			await kitchen.savePlan({
				id: existing?.id,
				date,
				kind,
				recipe_id: kind === 'recept' ? recipeId : null,
				cooks: kind === 'recept' || kind === 'restjes' ? cooks : [],
				eaters: everyone ? null : eaters,
				guests,
				note: note.trim() || null,
				leftover_id: kind === 'restjes' ? leftoverId : null,
				cooked_at: existing && existing.recipe_id === recipeId ? existing.cooked_at : null
			});
			onDone();
		} catch (e) {
			error = friendlyError(e);
		} finally {
			busy = false;
		}
	}

	async function clear() {
		if (!existing) return onDone();
		busy = true;
		try {
			await kitchen.clearPlan(existing.id);
			onDone();
		} catch (e) {
			error = friendlyError(e);
		} finally {
			busy = false;
		}
	}

	async function cooked() {
		busy = true;
		error = '';
		try {
			const plan = await kitchen.savePlan({ id: existing?.id, date, kind: 'recept', recipe_id: recipeId, cooks, eaters: eaters.length === allIds.length ? null : eaters, guests, note: note.trim() || null });
			await kitchen.markCooked(plan as MealPlan, needs.needs);
			if (leftPortions > 0 && recipe) await kitchen.addLeftover(recipe.name, recipe.id, leftPortions);
			onDone();
		} catch (e) {
			error = friendlyError(e);
		} finally {
			busy = false;
		}
	}
</script>

{#if cookStep && recipe}
	<div class="stack">
		<p style="margin: 0">Dit gaat van de voorraad af voor <strong>{portions} {portions === 1 ? 'persoon' : 'personen'}</strong>:</p>
		<ul class="card plain">
			{#each deductRows as { product_id, p, uses, short } (product_id)}
				{#each uses as { u, q } (u.product_id)}
					<li><span>{q.id !== p?.id ? nameNextTo(q, p) : q.name}{#if q.id !== p?.id}<br /><span class="sub" style="margin: 0">in plaats van {p ? nameNextTo(p, q) : ''}</span>{/if}</span><span class="sub">{fmtAmount(q, u.qty)}{short ? ' (alles wat er was)' : ''}</span></li>
				{:else}
					<li><span>{p?.name}</span><span class="sub">niet in huis</span></li>
				{/each}
			{:else}
				<li class="sub">Geen gekoppelde ingrediënten; de voorraad blijft zoals hij is.</li>
			{/each}
		</ul>
		<div class="leftover">
			<span><strong>Restjes over?</strong><br /><span class="sub" style="margin: 0">Komen bij Voorraad en als voorstel in de week</span></span>
			<div class="lstep">
				<button class="btn" onclick={() => (leftPortions = Math.max(0, leftPortions - 1))} aria-label="Eén portie minder">−</button>
				<output>{leftPortions} {leftPortions === 1 ? 'portie' : 'porties'}</output>
				<button class="btn" onclick={() => (leftPortions = Math.min(20, leftPortions + 1))} aria-label="Eén portie meer">+</button>
			</div>
		</div>
		{#if error}<div class="error" role="alert">{error}</div>{/if}
		<div class="two">
			<button class="btn" onclick={() => (cookStep = false)} disabled={busy}>Terug</button>
			<button class="btn primary" onclick={cooked} disabled={busy}>{busy ? 'Bezig…' : 'Klopt, afboeken'}</button>
		</div>
	</div>
{:else}
	<div class="stack">
		<div class="seg" role="radiogroup" aria-label="Wat eten jullie?">
			{#each [['recept', 'Gerecht'], ['restjes', 'Restjes'], ['uit', 'Uit eten'], ['geen', 'Geen']] as [k, label] (k)}
				<button role="radio" aria-checked={kind === k} class={{ on: kind === k }} onclick={() => { kind = k as MealKind; if (k === 'recept' && !recipeId) picking = true; }}>{label}</button>
			{/each}
		</div>

		{#if kind === 'recept'}
			{#if picking || !recipe}
				{#if suggested.length}
					<div class="sugtitle">Voorstellen voor deze dag</div>
					<ul class="card plain pick">
						{#each suggested as x (x.r.id)}
							<li><button onclick={() => { recipeId = x.r.id; picking = false; }}>
								<span class="name">✨ {x.r.name}</span>
								<span class="sub" style="margin: 0">{[dietName(kitchen.dietOf(x.r)), ...x.reasons].join(' · ')}</span>
							</button></li>
						{/each}
					</ul>
				{/if}
				<input class="input" type="search" placeholder="Zoek een gerecht" bind:value={q} aria-label="Zoek een gerecht" />
				<ul class="card plain pick">
					{#each options as r (r.id)}
						<li><button onclick={() => { recipeId = r.id; picking = false; }}>
							<span class="name">{r.favorite ? '★ ' : ''}{r.name}</span>
							<span class="sub" style="margin: 0">{[dietName(kitchen.dietOf(r)), r.prep_minutes ? `${r.prep_minutes} min` : null, kitchen.lastCooked(r.id) ? 'eerder gegeten' : null].filter(Boolean).join(' · ')}</span>
						</button></li>
					{:else}
						<li class="sub">{kitchen.recipes.length ? 'Niets gevonden.' : 'Nog geen gerechten. Voeg ze toe onder Gerechten.'}</li>
					{/each}
				</ul>
			{:else}
				<div class="chosen card">
					<div>
						<div class="name">{recipe.name}</div>
						<div class="sub" style="margin: 0">{[dietName(kitchen.dietOf(recipe)), recipe.prep_minutes ? `${recipe.prep_minutes} min` : null].filter(Boolean).join(' · ')}</div>
					</div>
					<button class="btn link" onclick={() => (picking = true)}>Ander gerecht</button>
				</div>
				{#if needs.needs.length}
					{#if short.length}
						<div class="note warnnote">Nog nodig: {short.map((n) => pantry.product(n.product_id)?.name).join(', ')}</div>
					{:else}
						<div class="note">Alles voor dit gerecht is in huis.</div>
					{/if}
				{/if}
			{/if}
		{/if}

		{#if kind === 'restjes'}
			{#if freeLeftovers.length}
				<fieldset>
					<legend>Welke restjes?</legend>
					<div class="people">
						{#each freeLeftovers as l (l.id)}
							<button role="radio" aria-checked={leftoverId === l.id} class={{ on: leftoverId === l.id }} onclick={() => (leftoverId = leftoverId === l.id ? null : l.id)}>{l.name} · {l.portions}×{l.location === 'vriezer' ? ' · vriezer' : ''}</button>
						{/each}
					</div>
				</fieldset>
			{:else}
				<p class="sub" style="margin: 0">Geen bewaarde restjes. Na het koken kun je aangeven hoeveel er over is.</p>
			{/if}
		{/if}

		{#if kind === 'recept' || kind === 'restjes'}
			<fieldset>
				<legend>Wie kookt?{#if fair && cooks.length === 0}<button class="btn link fairbtn" onclick={() => (cooks = [fair.id])}>Voorstel: {fair.name} (kookte minst vaak)</button>{/if}</legend>
				<div class="people">
					{#each kitchen.members as m (m.id)}
						<button role="checkbox" aria-checked={cooks.includes(m.id)} class={{ on: cooks.includes(m.id) }} onclick={() => (cooks = toggle(cooks, m.id))}>{m.name}{m.id === auth.member?.id ? ' (ik)' : ''}</button>
					{/each}
				</div>
			</fieldset>
		{/if}

		{#if kind !== 'geen'}
			<fieldset>
				<legend>Wie eet mee? <span class="sub">({portions} {portions === 1 ? 'portie' : 'porties'})</span></legend>
				<div class="people">
					{#each kitchen.members as m (m.id)}
						<button role="checkbox" aria-checked={eaters.includes(m.id)} class={{ on: eaters.includes(m.id) }} onclick={() => (eaters = toggle(eaters, m.id))}>{m.name}</button>
					{/each}
				</div>
				<div class="guests">
					<span>Gasten</span>
					<button class="btn" onclick={() => (guests = Math.max(0, guests - 1))} aria-label="Eén gast minder">−</button>
					<output>{guests}</output>
					<button class="btn" onclick={() => (guests = Math.min(30, guests + 1))} aria-label="Eén gast meer">+</button>
				</div>
			</fieldset>
		{/if}

		<input class="input" placeholder="Notitie (optioneel)" bind:value={note} maxlength="200" aria-label="Notitie" />

		{#if error}<div class="error" role="alert">{error}</div>{/if}
		<div class="two">
			<button class="btn" onclick={clear} disabled={busy}>{existing ? 'Leegmaken' : 'Annuleren'}</button>
			<button class="btn primary" onclick={save} disabled={busy}>{busy ? 'Opslaan…' : 'Opslaan'}</button>
		</div>
		{#if kind === 'restjes' && existing && existing.kind === 'restjes' && isPast && !existing.cooked_at}
			<button class="btn" onclick={async () => { busy = true; try { await kitchen.eatLeftover(existing); onDone(); } catch (e) { error = friendlyError(e); } finally { busy = false; } }} disabled={busy}>Opgegeten</button>
		{/if}
		{#if kind === 'recept' && recipe && isPast}
			{#if existing?.cooked_at}
				<button class="btn" onclick={() => existing && kitchen.undoCooked(existing).then(onDone)} disabled={busy}>Gekookt ✓ · ongedaan maken</button>
				<p class="sub" style="margin: 0">Ongedaan maken zet de voorraad niet terug. Pas die zo nodig aan onder Voorraad.</p>
			{:else}
				<button class="btn" onclick={() => (cookStep = true)} disabled={busy}>Gekookt: ingrediënten afboeken</button>
			{/if}
		{/if}
	</div>
{/if}

<style>
	.two { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; }
	.seg { display: grid; grid-template-columns: repeat(4, 1fr); background: var(--card); border: 1px solid var(--line); border-radius: 12px; padding: 3px; gap: 3px; }
	.seg button { min-height: 40px; border: none; border-radius: 9px; background: none; color: var(--ink); font-size: 14px; font-weight: 500; cursor: pointer; }
	.seg button.on { background: var(--green); color: #fff; font-weight: 600; }
	@media (prefers-color-scheme: dark) { .seg button.on { color: #0d1f16; } }
	.plain { list-style: none; margin: 0; padding: 4px 14px; }
	.plain li { display: flex; justify-content: space-between; gap: 10px; padding: 8px 0; border-top: 1px solid var(--line); }
	.plain li:first-child { border-top: none; }
	.pick { max-height: 40dvh; overflow: auto; }
	.pick button { width: 100%; text-align: left; border: none; background: none; color: var(--ink); display: flex; flex-direction: column; gap: 2px; padding: 4px 0; cursor: pointer; }
	.name { font-weight: 600; }
	.leftover { display: flex; justify-content: space-between; align-items: center; gap: 10px; background: var(--card); border: 1px solid var(--line); border-radius: 14px; padding: 12px; }
	.lstep { display: grid; grid-template-columns: 40px 86px 40px; align-items: center; gap: 4px; flex-shrink: 0; }
	.lstep .btn { min-height: 38px; padding: 0; font-size: 18px; }
	.lstep output { text-align: center; font-weight: 600; font-size: 14px; }
	.sugtitle { font-size: 12px; font-weight: 700; letter-spacing: 0.06em; text-transform: uppercase; color: var(--muted); }
	.fairbtn { min-height: 28px; font-size: 13px; padding: 0 0 0 8px; }
	.chosen { display: flex; justify-content: space-between; align-items: center; gap: 10px; }
	.warnnote { background: #fdf0d2; color: #8a5300; }
	@media (prefers-color-scheme: dark) { .warnnote { background: #3d3214; color: var(--yellow); } }
	fieldset { border: none; padding: 0; margin: 0; display: flex; flex-direction: column; gap: 8px; }
	legend { font-size: 14px; font-weight: 600; padding: 0; margin-bottom: 8px; }
	.people { display: flex; flex-wrap: wrap; gap: 8px; }
	.people button { min-height: 40px; padding: 0 14px; border-radius: 999px; border: 1px solid var(--line); background: var(--card); color: var(--ink); font-size: 15px; cursor: pointer; }
	.people button.on { background: var(--green-soft); border-color: var(--green); color: var(--green-ink); font-weight: 600; }
	.guests { display: grid; grid-template-columns: 1fr 44px 40px 44px; align-items: center; gap: 6px; }
	.guests .btn { min-height: 40px; padding: 0; font-size: 20px; }
	.guests output { text-align: center; font-weight: 600; }
</style>
