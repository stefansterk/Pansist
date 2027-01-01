<script lang="ts">
	import DietMark from './DietMark.svelte';
	import ProductMarks from './ProductMarks.svelte';
	import GapMark from './GapMark.svelte';
	import Heart from './Heart.svelte';
	import { controls } from '#lib/controls.svelte.js';
	import Nutri from './Nutri.svelte';
	import { allergyText, kitchen } from '#lib/kitchen.svelte.js';
	import { plainStep, readMark, sayNumbers, stepLines } from '#lib/stepMarks.js';
	import { pantry } from '#lib/pantry.svelte.js';
	import { fmtIngredientQty, inProductUnit } from '#lib/ingredients.js';
	import { cap, daysUntil, fmtDate, fmtEuro } from '#lib/format.js';
	import { MEAL_TYPES } from '#lib/types.js';
	import { ALLERGENS, allergyHits } from '#lib/allergens.js';
	import { auth, friendlyError } from '#lib/auth.svelte.js';
	import { toast } from '#lib/toast.svelte.js';
	import RecipeForm from './RecipeForm.svelte';
	import Confirm from './Confirm.svelte';

	let { recipeId, onClose, onPlan }: { recipeId: string; onClose: () => void; onPlan?: (rid: string) => void } = $props();

	const r = $derived(kitchen.recipe(recipeId));
	const ings = $derived(kitchen.ingredientsOf(recipeId));
	const slots = $derived(kitchen.choicesOf(recipeId));
	/** Het gekoppelde product, als dat anders heet dan het ingrediënt. */
	const prodOf = (i: { name: string; product_id: string | null }, own?: string) => {
		const p = i.product_id ? pantry.product(i.product_id) : undefined;
		const name = p ? (own ?? pantry.nameOf(p)) : '';
		return name.trim().toLowerCase() === i.name.trim().toLowerCase() ? '' : name;
	};
	// Alternatieven onder elkaar, met "of" ervoor.
	const rows = $derived(
		ings.flatMap((i) => {
			const s = i.choice ? slots.find((x) => x.id === i.choice) : undefined;
			if (s && s.options[0].id !== i.id) return [];
			const look = s ? kitchen.looksOf(s.options) : [];
			return (s?.options ?? [i]).map((o, n) => ({ i: o, look: look[n], prod: prodOf(o, look[n]?.name), or: n > 0, ok: inStock(o), gap: kitchen.gapOf(o), hits: s ? kitchen.optionHits(o) : null }));
		})
	);
	let editing = $state(false);

	// ---------- inplannen ----------
	const days = $derived(kitchen.daysFor(recipeId));
	const longDay = (d: string) => new Date(d + 'T12:00:00').toLocaleDateString('nl-NL', { weekday: 'long', day: 'numeric', month: 'long' });
	const shortDay = (d: string) => { const n = daysUntil(d); return n === 0 ? 'Vandaag' : n === 1 ? 'Morgen' : cap(new Date(d + 'T12:00:00').toLocaleDateString('nl-NL', { weekday: 'short', day: 'numeric' })); };
	const soon = $derived(kitchen.upcomingOf(recipeId).slice(0, 2).map((p) => shortDay(p.date).toLowerCase()));
	let planning = $state('');
	async function planOn(d: string) {
		planning = d;
		try {
			const p = await kitchen.planOn(recipeId, d);
			toast.show(`${kitchen.recipe(recipeId)?.name} staat op ${longDay(d)}`, 'ok', 7000, { label: 'Ongedaan', run: () => { kitchen.clearPlan(p.id).catch((e) => toast.show(friendlyError(e), 'warn')); } });
			onClose();
		} catch (e) {
			toast.show(friendlyError(e), 'warn');
		} finally {
			planning = '';
		}
	}
	// Voor hoeveel personen: standaard het hele huishouden, bij bakken het recept zelf.
	// svelte-ignore state_referenced_locally
	let persons = $state((kitchen.recipe(recipeId)?.meal_type ?? 'diner') === 'bakken' ? (kitchen.recipe(recipeId)?.servings ?? 1) : Math.max(1, kitchen.members.length));
	const baking = $derived(r?.meal_type === 'bakken');
	// Bakken gaat per keer: het hele recept.
	const step = $derived(baking ? r?.servings || 1 : 1);
	const contains = $derived(kitchen.allergensOf(recipeId));
	const factor = $derived(persons / (r?.servings || 1));
	const cost = $derived(kitchen.costPerPortion(recipeId));
	const offerOf = (pid: string | null) => { const pr = pid ? pantry.pick(pid) : null; return pr?.is_offer ? [pantry.store(pr.store_id)?.name ?? 'winkel', pr.offer_card ? 'met klantenkaart' : ''].filter(Boolean).join(', ') : null; };
	async function rate(n: number, member?: string) {
		try {
			await kitchen.setRating(r!, n, member);
		} catch (e) {
			toast.show(friendlyError(e), 'warn');
		}
	}
	const traces = $derived(kitchen.tracesOf(recipeId));
	const traceHits = $derived(kitchen.prefs.traces_count ? [] : allergyHits(kitchen.prefs.allergies, traces));
	const food = $derived(kitchen.nutritionOf(recipeId));
	const gram = (x: number, d = 0) => x.toLocaleString('nl-NL', { maximumFractionDigits: d });
	let confirmDelete = $state(false);
	const deleteText = $derived.by(() => {
		const days = [...new Set(kitchen.upcomingOf(recipeId).map((p) => fmtDate(p.date)))];
		const planned = days.length ? `Het staat nog gepland op ${days.length > 1 ? `${days.slice(0, -1).join(', ')} en ${days.at(-1)}` : days[0]}. Daar wordt het weggehaald. ` : '';
		return `${planned}Je eetgeschiedenis blijft kloppen. Terugzetten kan onderaan Gerechten.`;
	});

	function inStock(i: { product_id: string | null; qty: number | null; unit: string | null }) {
		if (!kitchen.stockOn) return null;
		if (!i.product_id) return null;
		const p = pantry.product(i.product_id);
		if (!p) return null;
		const need = inProductUnit(i.qty === null ? null : i.qty * factor, i.unit, p);
		if (need === null) return [p, ...pantry.subsFor(p)].some((x) => pantry.usableOf(x.id) > 0);
		return pantry.covered(p.id, need);
	}
	const stepsList = $derived(stepLines(r?.steps));
	/** Alleen wat er zelf bij geschreven is; de volgorde die de app herkent, zie je pas tijdens het koken. */
	const after = (s: string) => { const at = readMark(s); return at?.length ? `Na stap ${sayNumbers(at)}` : ''; };
	const last = $derived(kitchen.lastCooked(recipeId));
	const bad = $derived(r ? kitchen.conflicts(r.id) : null);
	const ns = $derived(r ? kitchen.nutriOf(r.id) : null);
</script>

{#if !r || r.archived_at}
	<p>Dit gerecht is verwijderd.</p>
{:else if editing}
	<RecipeForm initial={r} onSaved={() => (editing = false)} onCancel={() => (editing = false)} />
{:else}
	<div class="stack">
		<div class="sub" style="margin: 0">
			{[r.yield_label ? `levert ${r.yield_label}` : `${r.servings} ${baking ? (r.servings === 1 ? 'portie' : 'porties') : r.servings === 1 ? 'persoon' : 'personen'}`, r.prep_minutes ? `${r.prep_minutes} min` : null].filter(Boolean).join(' · ')}{#each kitchen.dietsOf(r) as d, i (d)}{i ? ' of ' : ' · '}<DietMark diet={d} />{/each}{[cost ? `${cost.complete ? '' : '± '}${baking ? `${fmtEuro(cost.cost * r.servings)} per ${kitchen.unitOf(r)}` : `${fmtEuro(cost.cost)} p.p.`}` : null, kitchen.isWholegrain(r.id) ? 'volkoren' : kitchen.canWholegrain(r.id) ? 'kan volkoren' : null, last ? `laatst ${fmtDate(last)}` : null].filter(Boolean).map((t) => ` · ${t}`).join('')}
		</div>
		{#snippet planRow()}
			<div class="plan" role="group" aria-label="Inplannen">
				<span class="pl">Inplannen{r.meal_type && r.meal_type !== 'diner' ? ` bij ${MEAL_TYPES.find((t) => t.id === r.meal_type)!.name.toLowerCase()}` : ''} op{#if soon.length}<span class="sub">staat al op {soon.join(' en ')}</span>{/if}</span>
				<div class="days">
					{#each days as d (d)}<button class="btn" onclick={() => planOn(d)} disabled={!!planning} aria-label={`Inplannen op ${longDay(d)}`}>{shortDay(d)}</button>{/each}
					<button class="btn" onclick={() => onPlan?.(r.id)} disabled={!!planning}>Anders</button>
				</div>
			</div>
		{/snippet}
		{#if onPlan && !controls.low}{@render planRow()}{/if}
		<div>
			<button class="btn" onclick={() => kitchen.toggleFavorite(r)} aria-pressed={r.favorite}><span class={{ liked: r.favorite }}><Heart on={r.favorite} /></span>Favoriet</button>
		</div>
		{#if bad && (bad.allergy.length || bad.avoid.length)}
			<p class="warn" role="note">{bad.allergy.length ? `Let op: ${allergyText(bad).charAt(0).toLowerCase()}${allergyText(bad).slice(1)}` : `Bevat ${bad.avoid.join(', ')}, dat eten jullie liever niet`}</p>
		{/if}
		{#if ings.length}<p class="sub" style="margin: 0">{contains.has.length ? `Bevat ${contains.has.map((a) => ALLERGENS.find((x) => x.id === a)?.name ?? a).join(', ')}${slots.length ? ' (standaardvariant)' : ''}.` : 'Geen allergenen bekend.'}{contains.unknown ? ` Bij ${contains.unknown} van de ${kitchen.ingredientsFor(r.id).length} ingrediënten is dit niet ingevuld.` : ''}</p>{/if}
		{#if traceHits.length}<p class="warn" role="note">Kan sporen bevatten van {traceHits.join(', ')} (allergie)</p>
		{:else if traces.length}<p class="sub" style="margin: 0">Kan sporen bevatten van {traces.map((a) => ALLERGENS.find((x) => x.id === a)?.name ?? a).join(', ')}.</p>{/if}
		{#if ns}
			<div class="ns"><Nutri grade={ns.grade} approx={ns.approx} size="md" /><span class="sub" style="margin: 0">{ns.approx ? 'Schatting op basis van de ingrediënten met een Nutri-Score' : 'Gemiddelde Nutri-Score van de ingrediënten'}</span></div>
		{/if}
		{#if food}
			<div class="food">
				<strong>Per portie</strong>
				<span>{[food.known ? `${food.known < food.total ? 'minstens ' : ''}${gram(food.fiber, 1)} g vezels` : '', food.known ? `${food.salt < 0.05 ? 'minder dan 0,1' : gram(food.salt, 1)} g zout` : '', food.veg ? `${gram(food.veg)} g groente en fruit` : ''].filter(Boolean).join(' · ')}</span>
				<span class="sub" style="margin: 0">{food.known ? `Vezels en zout zijn bekend van ${food.known} van de ${food.total} ingrediënten. Zout dat je zelf toevoegt telt niet mee.` : 'Vezels en zout zijn van deze ingrediënten nog niet bekend.'}</span>
			</div>
		{/if}
		<div class="stars" role="group" aria-label="Waardering">
			<span class="sub" style="margin: 0">{kitchen.members.length > 1 ? 'Jouw sterren' : 'Hoe lekker?'}</span>
			{#each [1, 2, 3, 4, 5] as n (n)}
				<button class={{ on: kitchen.starsFor(r) >= n }} onclick={() => rate(n)} aria-label={`${n} ${n > 1 ? 'sterren' : 'ster'}`} aria-pressed={kitchen.starsFor(r) === n}>★</button>
			{/each}
		</div>
		{#if kitchen.members.length > 1}
			<details class="others">
				<summary>Sterren van de anderen{r.rating ? ` · gemiddeld ${r.rating.toLocaleString('nl-NL')}` : ''}</summary>
				{#each kitchen.members.filter((m) => m.id !== auth.member?.id) as m (m.id)}
					<div class="stars" role="group" aria-label={`Waardering van ${m.name}`}>
						<span class="sub who">{m.name}</span>
						{#if m.user_id}
							<span>{kitchen.ratingOf(r.id, m.id) ? '★'.repeat(kitchen.ratingOf(r.id, m.id)) : 'nog geen'}</span>
						{:else}
							{#each [1, 2, 3, 4, 5] as n (n)}<button class={{ on: kitchen.ratingOf(r.id, m.id) >= n }} onclick={() => rate(n, m.id)} aria-label={`${m.name}: ${n} ${n > 1 ? 'sterren' : 'ster'}`} aria-pressed={kitchen.ratingOf(r.id, m.id) === n}>★</button>{/each}
						{/if}
					</div>
				{/each}
			</details>
		{/if}

		<section class="card">
			<div class="inghead">
				<h3>Ingrediënten</h3>
				<div class="step">
					<button class="pm" onclick={() => (persons = Math.max(step, persons - step))} disabled={persons <= step} aria-label={baking ? 'Eén keer minder' : 'Eén persoon minder'}>−</button>
					<output>{baking ? `${Math.round(persons / step)}×` : `${persons} pers.`}</output>
					<button class="pm" onclick={() => (persons = Math.min(baking ? step * 10 : 50, persons + step))} aria-label={baking ? 'Eén keer meer' : 'Eén persoon meer'}>+</button>
				</div>
			</div>
			{#if cost}<p class="sub" style="margin: 0 0 8px">{cost.complete ? '' : '± '}{fmtEuro(cost.cost * persons)} voor {baking ? `${Math.round(persons / step)}× ${kitchen.unitOf(r)}`.replace('× keer', '×') : `${persons} ${persons === 1 ? 'persoon' : 'personen'}`}{cost.save * persons >= 0.1 ? `, met ${fmtEuro(cost.save * persons)} voordeel door aanbiedingen` : ''}</p>{/if}
			{#if ings.length === 0}<p class="sub">Nog geen ingrediënten.</p>{/if}
			<ul class={["ings", !kitchen.stockOn && "nodot"]}>
				{#each rows as { i, look, prod, or, ok, gap, hits } (i.id)}
					<li class={{ alt: or }}>
						{#if kitchen.stockOn}<span class={['dot', ok === true && 'ok', ok === false && 'no']} aria-hidden="true"></span>{/if}
						<span class="q">{fmtIngredientQty(i.qty === null ? null : i.qty * factor, i.unit)}</span>
						<span class="n">{#if or}<strong class="or">of{' '}</strong>{/if}{i.name}{#if hits && hits.allergy.length}<span class="allergy">{' · '}allergie: {hits.allergy.join(', ')}</span>{/if}{#if prod}<span class="link">{' · '}{prod}</span>{/if}{#if look}<ProductMarks {look} />{/if}{#if offerOf(i.product_id)}<span class="deal">aanbieding {offerOf(i.product_id)}</span>{/if}{#if gap}{' '}<GapMark kind={gap === 'prijs' ? 'price' : 'link'} label={gap === 'prijs' ? 'nog geen prijs' : gap === 'maat' ? 'hoeveelheid past niet bij het product' : 'nog niet gekoppeld'} />{/if}{#if gap === 'maat'}<span class="fix">Telt nog niet mee: dit product telt in {{ st: 'stuks', g: 'gram', ml: 'ml' }[pantry.product(i.product_id!)!.unit]}. Vul de hoeveelheid zo in, of bijvoorbeeld als “2 pakken”.</span>{/if}</span>
						{#if kitchen.stockOn}<span class="sr-only">{ok === true ? 'in huis' : ok === false ? 'niet genoeg in huis' : 'niet gekoppeld'}</span>{/if}
					</li>
				{/each}
			</ul>
			<p class="legend">{#if kitchen.stockOn}<span class="dot ok"></span> in huis <span class="dot no"></span> te weinig{/if}{#if rows.some((x) => x.gap === 'los' || x.gap === 'maat')}<span class="key"><GapMark kind="link" label="" /> nog niet goed gekoppeld</span>{/if}{#if rows.some((x) => x.gap === 'prijs')}<span class="key"><GapMark kind="price" label="" /> nog geen prijs</span>{/if}</p>
		</section>

		{#if stepsList.length}
			<section class="card">
				<h3>Bereiding</h3>
				<ol class="steps">{#each stepsList as s, n (n)}<li>{plainStep(s)}{#if after(s)}<span class="sub"> · {after(s)}</span>{/if}</li>{/each}</ol>
			</section>
		{/if}
		{#if r.source_url}<a href={r.source_url} target="_blank" rel="noopener noreferrer" class="sub">Origineel recept bekijken ↗</a>{/if}

		<div class="row3">
			<button class="btn" onclick={() => (editing = true)}>Wijzigen</button>
			<button class="btn del" onclick={() => (confirmDelete = true)}>Verwijderen</button>
		</div>
		{#if onPlan && controls.low}<div class="savebar one">{@render planRow()}<button class="closes btn" onclick={onClose}>Sluiten</button></div>{/if}
	</div>
	<Confirm bind:open={confirmDelete} title={`${r.name} verwijderen?`} text={deleteText} confirmLabel="Verwijderen" danger onConfirm={async () => { await kitchen.archiveRecipe(r.id); onClose(); }} />
{/if}

<style>
	.del { color: var(--danger); }
	.liked { color: var(--green); }
	.inghead { display: flex; justify-content: space-between; align-items: center; gap: 10px; margin-bottom: 6px; }
	.inghead h3 { margin: 0; }
	.step { display: flex; align-items: center; gap: 6px; }
	.step output { min-width: 66px; text-align: center; font-weight: 600; }
	.deal { margin-left: 6px; font-size: 12px; font-weight: 700; background: #fdf0d2; color: #8a5300; padding: 2px 7px; border-radius: 999px; }
	.plan { display: grid; gap: 6px; }
	.pl { font-size: 14px; font-weight: 600; }
	.pl .sub { margin: 0 0 0 8px; font-weight: 400; }
	.days { display: grid; grid-auto-flow: column; grid-auto-columns: 1fr; gap: 8px; }
	.days .btn { padding: 0 4px; font-size: 15px; white-space: nowrap; color: var(--green-ink); }
	.days .btn:last-child { color: var(--ink); font-weight: 400; }
	.savebar.one { grid-template-columns: 1fr; }
	.row3 { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; }
	h3 { margin: 0 0 8px; font-size: 15px; }
	.ings { list-style: none; margin: 0; padding: 0; }
	.ings li { display: grid; grid-template-columns: 12px 72px 1fr; gap: 8px; align-items: baseline; padding: 6px 0; border-top: 1px solid var(--line); }
	.nodot li { grid-template-columns: 72px 1fr; }
	.ings li.alt { border-top: none; padding-top: 0; }
	.or { color: var(--green-ink); }
	.allergy { color: var(--danger); font-size: 13px; font-weight: 600; }
	.ings li:first-child { border-top: none; }
	.q { font-variant-numeric: tabular-nums; color: var(--muted); font-size: 14px; }
	.link { color: var(--muted); font-size: 13px; }
	.dot { display: inline-block; width: 10px; height: 10px; border-radius: 50%; background: var(--line); }
	.dot.ok { background: var(--green); }
	.dot.no { background: #e08a3c; }
	.fix { display: block; font-size: 13px; color: #8a5300; }
	@media (prefers-color-scheme: dark) { .fix { color: var(--yellow); } }
	.key { display: inline-flex; align-items: center; gap: 4px; }
	.legend { font-size: 12px; color: var(--muted); margin: 8px 0 0; display: flex; gap: 6px; align-items: center; flex-wrap: wrap; }
	.steps { margin: 0; padding-left: 20px; display: flex; flex-direction: column; gap: 8px; line-height: 1.5; }
	.warn { color: var(--danger) !important; }
	.stars { display: flex; align-items: center; gap: 2px; }
	.stars .sub { margin-right: 8px !important; }
	.who { flex: 1; margin: 0; }
	.others summary { min-height: 40px; display: flex; align-items: center; font-size: 14px; color: var(--muted); cursor: pointer; }
	.others .stars { min-height: 40px; }
	.food { display: grid; gap: 2px; font-size: 15px; }
	.stars button { width: 36px; height: 36px; border: none; background: none; font-size: 24px; color: var(--line); cursor: pointer; padding: 0; }
	.stars button.on { color: #e0a100; }
	.ns { display: flex; align-items: center; gap: 8px; }
	.warn { margin: 0; padding: 10px 12px; border-radius: 12px; background: #fdebd9; color: #8a5300; font-weight: 600; }
</style>
