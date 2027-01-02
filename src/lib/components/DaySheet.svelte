<script lang="ts">
	import { controls } from '#lib/controls.svelte.js';
	import { kitchen, AWAY, awayName, EXTRAS, MEAL_NAMES, type Need } from '#lib/kitchen.svelte.js';
	import CookMode from './CookMode.svelte';
	import { timers } from '#lib/timers.svelte.js';
	import SpareTip from './SpareTip.svelte';
	import RecipeForm from './RecipeForm.svelte';
	import { stick, toTop } from '#lib/stick.js';
	import { inProductUnit } from '#lib/ingredients.js';
	import { flushSync, untrack } from 'svelte';
	import { bareName, sharedName } from '#lib/variants.js';
	import ProductMarks from './ProductMarks.svelte';
	import Ago from './Ago.svelte';
	import DietMark from './DietMark.svelte';
	import Heart from './Heart.svelte';
	import DishFacts from './DishFacts.svelte';
	import Avatar from './Avatar.svelte';
	import { toast } from '#lib/toast.svelte.js';
	import { pantry } from '#lib/pantry.svelte.js';
	import { auth, friendlyError } from '#lib/auth.svelte.js';
	import LeftoverForm from './LeftoverForm.svelte';
	import { addDaysISO, fmtDate, fmtEuro, inText, nameNextTo, fmtAmount, todayISO } from '#lib/format.js';
	import { COURSES, isCourse, type Choices, type Diet, type Meal, type MealKind, type MealPlan, type Recipe } from '#lib/types.js';

	let { date, meal = 'diner', planId = null, presetRecipe = null, cook = false, start = false, onDone, onMeal }: { date: string; meal?: Meal; planId?: string | null; presetRecipe?: string | null; cook?: boolean; start?: boolean; onDone: () => void; onMeal?: (m: Meal, id?: string) => void } = $props();

	// svelte-ignore state_referenced_locally
	const existing = meal === 'diner' ? kitchen.plan(date) : kitchen.plans.find((p) => p.id === planId);
	// svelte-ignore state_referenced_locally
	const dinner = meal === 'diner';
	/** Een gang volgt het avondeten van die dag: dezelfde mensen eten mee. */
	const lead = $derived(kitchen.dinnerOf({ meal, date }));
	// svelte-ignore state_referenced_locally
	const preset = presetRecipe;
	let kind = $state<MealKind>(preset ? 'recept' : (existing?.kind ?? 'recept'));
	let recipeId = $state<string | null>(preset ?? existing?.recipe_id ?? null);
	let cooks = $state<string[]>(existing?.cooks ?? []);
	let eaters = $state<string[]>(existing ? kitchen.eatersOf(existing) : kitchen.members.map((m) => m.id));
	let guests = $state(existing?.guests ?? 0);
	// "Uit eten" als notitie bij uit eten voegt niets toe; dat stond er vroeger bij.
	let note = $state(existing?.kind === 'uit' && existing.note === 'Uit eten' ? '' : (existing?.note ?? ''));
	let q = $state('');
	let picking = $state(!(preset ?? existing?.recipe_id) && (preset ? 'recept' : (existing?.kind ?? 'recept')) === 'recept');
	let busy = $state(false);
	let error = $state('');
	// svelte-ignore state_referenced_locally
	let cookStep = $state(cook && !!existing?.recipe_id && !existing.cooked_at);
	// svelte-ignore state_referenced_locally
	let cooking = $state(start && !cook && !!existing?.recipe_id && !existing.cooked_at);
	let making = $state(false);
	let moving = $state(false);
	let extra = $state(existing?.extra_portions ?? 0);
	let bio = $state<boolean | null>(existing?.bio ?? null);
	// Bakken gaat per keer: 1x het hele recept.
	let times = $state(existing?.servings ? Math.max(1, Math.round(existing.servings / (kitchen.recipe(existing.recipe_id)?.servings || 1))) : 1);
	// svelte-ignore state_referenced_locally
	let leftoverId = $state<string | null>(existing?.leftover_id ?? null);
	let addingRest = $state(false);
	/** Wat er al getypt is bij nieuwe restjes, maar nog niet toegevoegd. */
	let restName = $state('');
	let leftPortions = $state(0);
	let leftIn = $state<'koelkast' | 'vriezer'>('koelkast');
	const freeLeftovers = $derived(kitchen.freeLeftovers(date).concat(kitchen.leftovers.filter((l) => l.id === existing?.leftover_id)));
	$effect(() => {
		if (cookStep) leftPortions = extra;
	});

	const norm = (s: string) => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
	let want = $state<'vega' | 'vegan' | null>(null);
	const fits = (r: Recipe) => !want || kitchen.canBe(r, want);
	const options = $derived(
		kitchen.recipes
			.filter((r) => fits(r) && (q.trim() ? norm(r.name).includes(norm(q.trim())) : (r.meal_type ?? 'diner') === meal))
			.sort((a, b) => Number(b.favorite) - Number(a.favorite) || (kitchen.lastCooked(a.id) ?? '').localeCompare(kitchen.lastCooked(b.id) ?? '') || a.name.localeCompare(b.name, 'nl'))
			.slice(0, 30)
	);
	/** Rest van de regel, met een punt ertussen als er al iets voor staat. */
	const after = (lead: boolean, list: (string | null)[]) => list.filter(Boolean).map((t, i) => (lead || i ? ` · ${t}` : t)).join('');
	const suggested = $derived(q.trim() || !dinner ? [] : kitchen.suggestions(date, [], { fits }).map((x) => { const choices = want ? kitchen.choicesFor(x.r.id, date, want) : x.choices; return { ...x, choices, diet: kitchen.dietOf(x.r, choices) }; }));
	/** Staat dit gerecht binnenkort al op een andere dag? */
	const alreadyOn = (rid: string) => kitchen.live.find((p) => p.recipe_id === rid && p.meal === meal && p.date !== date && p.date >= todayISO())?.date;
	const priceOf = (rid: string, c?: Choices) => { const x = kitchen.costPerPortion(rid, c, bio); const r = kitchen.recipe(rid); return x ? `${x.complete ? '' : '± '}${fmtEuro(x.cost * (meal === 'bakken' ? (r?.servings ?? 1) : portionsNow))}${meal === 'bakken' ? ` per ${kitchen.unitOf(r)}` : ''}` : null; };
	const portionsNow = $derived(lead ? kitchen.portions(lead) : Math.max(1, eaters.length + guests));
	function choose(rid: string) {
		recipeId = rid;
		// Met een filter aan hoort ook de variant daarbij.
		picked = want ? kitchen.choicesFor(rid, date, want) : {};
		openSlot = '';
		allSlots = false;
		picking = false;
	}
	const fair = $derived(kitchen.fairCook());
	const recipe = $derived(kitchen.recipe(recipeId));
	const portions = $derived(meal === 'bakken' ? (recipe?.servings ?? 1) * times : portionsNow);
	const cookN = $derived(portions + extra);
	// Varianten: wat al gekozen was, anders het voorstel voor deze dag; aantikken wijzigt het.
	const slots = $derived(recipeId ? kitchen.choicesOf(recipeId) : []);
	let picked = $state<Choices>({});
	const baseChoices = $derived(!recipeId ? {} : existing?.recipe_id === recipeId ? kitchen.resolve(recipeId, existing.choices) : kitchen.autoChoices(recipeId, date));
	const choices = $derived(recipeId ? kitchen.resolve(recipeId, { ...baseChoices, ...picked }) : {});
	const slotRows = $derived(
		slots.map((s) => {
			// Prijsverschil alleen als van elke variant de prijs bekend is.
			const costs = s.options.map((o) => (o.product_id && pantry.pick(o.product_id) ? kitchen.costPerPortion(recipeId!, { ...choices, [s.id]: o.label }, bio)?.cost : undefined)).filter((c) => c !== undefined);
			const low = costs.length === s.options.length ? Math.min(...costs) : null;
			const same = sharedName(s.options);
			const look = kitchen.looksOf(s.options);
			const on = kitchen.optionOf(s, choices, bio);
			return {
				id: s.id,
				ask: same ? `Welke ${same.charAt(0).toLowerCase()}${same.slice(1)}?` : 'Welke variant?',
				options: s.options.map((o, i) => {
					const p = o.product_id ? pantry.product(o.product_id) : undefined;
					const need = p && o.qty !== null ? inProductUnit(o.qty * (cookN / (recipe?.servings || 1)), o.unit, p) : null;
					const more = low === null ? 0 : (costs[i] - low) * cookN;
					return { o, look: look[i], on: o.id === on.id, hits: kitchen.optionHits(o), diet: p?.diet ?? null, stock: !p || need === null || !kitchen.stockOn ? '' : pantry.covered(p.id, need, s.set) ? 'in huis' : 'nog halen', more: more >= 0.01 ? `+ ${fmtEuro(more)}` : '', unit: p ? pantry.unitSay(p, pantry.pick(p.id, undefined, bio)?.price) : '' };
				})
			};
		})
	);
	/** Welke keuze openstaat; na het kiezen klapt hij weer dicht. */
	let openSlot = $state('');
	/** Bij meer keuzes staan ze samen onder één regel; true = die is open. */
	let allSlots = $state(false);
	function pickOption(id: string, label: string) {
		picked = { ...picked, [id]: label };
		openSlot = '';
		flushSync();
		document.querySelector<HTMLElement>(`[data-slot="${CSS.escape(id)}"]`)?.focus();
	}
	const slotAllergy = $derived(slotRows.flatMap((s) => s.options.filter((x) => x.on).flatMap((x) => x.hits.allergy)));
	const variant = $derived(kitchen.variantOf(recipeId, choices));
	const needs = $derived(recipeId ? kitchen.needs(recipeId, cookN, choices) : { needs: [], unknown: [] });
	// Biologisch voor dit gerecht: alleen te kiezen als er bio-varianten of bio-prijzen zijn
	const bioAsk = $derived(recipeId ? kitchen.bioAsk(recipeId, choices, bio) : null);
	const bioDiff = $derived((bioAsk?.extra ?? 0) * cookN);
	const bioText = $derived.by(() => {
		if (!bioAsk || Math.abs(bioDiff) < 0.01) return '';
		const sum = fmtEuro(Math.abs(bioDiff));
		if (bioAsk.on) return `zonder bio ${bioDiff > 0 ? 'scheelt het' : 'is het duurder:'} ${sum}`;
		return bioDiff > 0 ? `kost ${sum} meer` : `scheelt ${sum}`;
	});
	/** Zet ook de varianten hierboven om, zodat je ziet wat er verandert. */
	function setBio(on: boolean) {
		const to = kitchen.withBio(recipeId!, choices, on);
		picked = { ...picked, ...Object.fromEntries(slots.map((s) => [s.id, to[s.id] ?? ''])) };
		bio = on;
	}
	const isPast = $derived(date <= todayISO());
	const allIds = $derived(kitchen.members.map((m) => m.id));
	/** Wat je echt gaat halen, met de naam van het product zelf. */
	const need = (n: Need) => {
		const p = pantry.product(n.product_id);
		const b = p && (n.exact ? p : pantry.buyChoice(p, bio));
		return b ? `${inText(bareName(b.name, pantry.isBio(b)))}${pantry.isBio(b) ? ' (bio)' : ''}` : '';
	};
	const short = $derived(needs.needs.filter((n) => !pantry.covered(n.product_id, n.qty, n.exact)));
	// Gangen die bij dit avondeten gemaakt zijn, boek je in één keer mee af.
	const open = $derived(dinner ? kitchen.openCourses(date).filter((p) => p.recipe_id) : []);
	let without = $state<string[]>([]);
	const made = $derived(open.filter((p) => !without.includes(p.id)).map((p) => ({ p, use: kitchen.needs(p.recipe_id!, portions + (p.extra_portions ?? 0), p.choices).needs })));
	const allUse = $derived(kitchen.addNeeds([...needs.needs, ...made.flatMap((m) => m.use)]));
	const deductRows = $derived(
		kitchen.deduction(allUse).map((n, i, all) => ({ ...n, p: pantry.product(n.product_id), uses: n.uses.map((u) => ({ u, q: pantry.product(u.product_id)!, /** Een product kan bij meer regels staan; wat er extra bij gaat hoort bij de eerste. */ first: all.slice(0, i).every((x) => x.uses.every((y) => y.product_id !== u.product_id)) })) }))
	);

	// Vandaag aan het koken: wat blijft er over dat daarna niet meer opgaat?
	const spare = $derived(date === todayISO() && recipeId && (cooking || cookStep) ? kitchen.finishUp(allUse, [...(existing ? [existing.id] : []), ...made.map((m) => m.p.id)]) : []);
	/** Producten waarvan de rest er ook in gaat. */
	let allIn = $state<string[]>([]);
	const extraOf = (id: string) => (allIn.includes(id) ? (spare.find((s) => s.product_id === id)?.rest ?? 0) : 0);

	const toggle = (list: string[], id: string) => (list.includes(id) ? list.filter((x) => x !== id) : [...list, id]);

	const row = () => {
		const everyone = eaters.length === allIds.length && allIds.every((id) => eaters.includes(id));
		const same = !!existing && existing.recipe_id === recipeId && existing.kind === kind;
		return {
				id: existing?.id,
				date,
				meal,
				kind,
				recipe_id: kind === 'recept' ? recipeId : null,
				choices: kind === 'recept' && Object.keys(choices).length ? choices : null,
				cooks: kind === 'recept' || kind === 'restjes' ? cooks : [],
				eaters: everyone || lead ? null : eaters,
				guests: lead ? 0 : guests,
				extra_portions: kind === 'recept' && meal !== 'bakken' ? extra : 0,
				bio: kind === 'recept' ? bio : null,
				servings: meal === 'bakken' && recipe ? recipe.servings * times : null,
				note: note.trim() || null,
				leftover_id: kind === 'restjes' ? leftoverId : null,
				cooked_at: same ? existing.cooked_at : null,
				used: same ? (existing.used ?? null) : null,
				skipped: same ? (existing.skipped ?? false) : false,
				cooking_at: same ? (existing.cooking_at ?? null) : null
		};
	};
	const before = JSON.stringify(row());
	/** Wat er van dit venster al bewaard is: een nieuwe poging na een fout gaat dan over dezelfde maaltijd. */
	let stored: MealPlan | null = null;
	/** Bewaart de dag. Een ander gerecht op een dag die al gekookt was, is zelf nog niet gekookt; dat geldt alleen de eerste keer. */
	async function store(r: ReturnType<typeof row> = row()): Promise<MealPlan> {
		const other = !stored && !!existing?.cooked_at && !r.cooked_at;
		return (stored = await kitchen.savePlan({ ...r, id: r.id ?? stored?.id }, other ? { cooked_at: null, used: null } : undefined));
	}

	/** Begonnen met koken: je huisgenoten zien het in de week. */
	async function startCooking() {
		cooking = true;
		if (!cooks.length && auth.member) cooks = [auth.member.id];
		try {
			await store({ ...row(), cooking_at: existing?.cooking_at ?? new Date().toISOString() });
		} catch (e) {
			error = friendlyError(e);
		}
	}
	// Rechtstreeks uit de week gestart: ook dan zien je huisgenoten dat je bezig bent.
	$effect(() => untrack(() => { if (cooking && !existing?.cooking_at) void startCooking(); }));
	// Heeft een ander het intussen afgeboekt, dan is er hier niets meer te volgen.
	$effect(() => {
		if (!cooking || cookStep || busy || !existing || existing.cooked_at || !kitchen.plans.find((p) => p.id === existing.id)?.cooked_at) return;
		toast.show('Een huisgenoot heeft dit als gekookt afgeboekt');
		onDone();
	});
	const stopCooking = () => act(() => { if (recipe) timers.clear(recipe.id); const p = dinner ? kitchen.plan(date) : existing; return p ? kitchen.savePlan({ ...p, cooking_at: null }) : Promise.resolve(); });

	/** Naar ontbijt, lunch of bakken op dezelfde dag; wat je hier al koos blijft bewaard. */
	async function toMeal(m: Meal, id?: string) {
		error = '';
		if (dinner && (kind !== 'recept' || recipeId) && JSON.stringify(row()) !== before) {
			busy = true;
			try {
				await store();
			} catch (e) {
				error = friendlyError(e);
				return;
			} finally {
				busy = false;
			}
		}
		onMeal?.(m, id);
	}

	// Verplaatsen: avondeten wisselt met een andere dag, al het andere verhuist gewoon.
	const targets = $derived(
		Array.from({ length: 14 }, (_, i) => addDaysISO(todayISO(), i))
			.filter((d) => d !== date && (!dinner || kitchen.movable(d)))
			.map((d) => ({ d, text: dinner || isCourse(meal) ? planName(kitchen.plan(d)) : kitchen.extras(d).filter((p) => p.meal === meal).map((p) => planName(p)).join(', ') }))
	);
	const canMove = $derived(!!existing && (dinner ? kitchen.movable(date) : date >= todayISO() && !existing.cooked_at && !existing.skipped));
	/** Wat er nog meer op deze dag staat en mee kan: gangen standaard wel, lunch en bakken niet. */
	const mates = $derived(dinner ? [...kitchen.openCourses(date), ...kitchen.extras(date).filter((p) => !p.cooked_at && !p.skipped)] : []);
	let flipped = $state<string[]>([]);
	const goes = (p: MealPlan) => isCourse(p.meal) !== flipped.includes(p.id);
	const dayName = (d: string) => new Date(d + 'T12:00:00').toLocaleDateString('nl-NL', { weekday: 'long', day: 'numeric', month: 'short' });
	const planName = (p: MealPlan | undefined) => (!p ? '' : p.kind === 'recept' ? (kitchen.recipe(p.recipe_id)?.name ?? 'Gerecht') : p.kind === 'restjes' ? 'Restjes' : p.kind === 'uit' ? awayName(p) : 'Geen avondeten');
	async function moveTo(d: string) {
		busy = true;
		error = '';
		try {
			const other = dinner ? kitchen.plan(d) : undefined;
			const back = await kitchen.move(dinner ? kitchen.swapMoves(date, d, mates.filter(goes).map((p) => p.id)) : { [existing!.id]: d });
			const late = kitchen.lateLeftover([date, d]);
			toast.show(late ? `Let op: de restjes op ${dayName(late.date)} zijn dan over datum` : other ? `Gewisseld met ${dayName(d)}` : `Verplaatst naar ${dayName(d)}`, late ? 'warn' : 'ok', 7000, {
				label: 'Ongedaan',
				run: () => kitchen.move(back).catch((e) => toast.show(friendlyError(e), 'warn'))
			});
			onDone();
		} catch (e) {
			error = friendlyError(e);
		} finally {
			busy = false;
		}
	}
	async function act(fn: () => Promise<unknown>) {
		busy = true;
		error = '';
		try {
			await fn();
			onDone();
		} catch (e) {
			error = friendlyError(e);
		} finally {
			busy = false;
		}
	}
	const extras = $derived(kitchen.extras(date));
	const courses = $derived(kitchen.courses(date));

	async function save() {
		error = '';
		if (kind === 'recept' && !recipeId) return (error = dinner ? 'Kies een gerecht, of kies Restjes, Uit eten of Geen.' : 'Kies een gerecht.');
		if (kind === 'restjes' && restName.trim()) return (error = `Tik eerst op Toevoegen bij ${restName.trim()}.`);
		const r = row();
		// De naam van de restjes staat als notitie bij de dag; een eigen notitie blijft staan.
		if (!r.note || kitchen.leftovers.some((l) => l.name === r.note)) r.note = kind === 'restjes' ? (kitchen.leftovers.find((l) => l.id === leftoverId)?.name ?? null) : existing?.kind === 'restjes' ? null : r.note;
		busy = true;
		try {
			await store(r);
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
		// Vastzetten wat op het scherm staat: tijdens het opslaan mag het voorstel niet meer veranderen.
		const use = needs.needs;
		const also = made;
		const rest = spare.filter((s) => allIn.includes(s.product_id)).map((s) => ({ product_id: s.product_id, qty: s.rest }));
		const left = recipe && variant ? `${recipe.name} (${variant})` : (recipe?.name ?? '');
		try {
			const plan = await store({ ...row(), cooks: cooks.length || !cooking || !auth.member ? cooks : [auth.member.id] });
			await kitchen.cook([{ plan, use, extra: rest }, ...also.map((m) => ({ plan: m.p, use: m.use }))]);
			if (recipe) timers.clear(recipe.id);
			if (leftPortions > 0 && recipe) await kitchen.addLeftover(left, recipe.id, leftPortions, leftIn);
			onDone();
		} catch (e) {
			error = friendlyError(e);
		} finally {
			busy = false;
		}
	}
</script>

<!-- Dieet, in huis of niet, en het prijsverschil. -->
{#snippet facts(x: (typeof slotRows)[number]['options'][number])}
	{const text = $derived([x.stock, x.more, x.unit].filter(Boolean).join(' · '))}
	{#if x.diet}<DishFacts minutes={null} diets={[x.diet]} />{/if}{text ? `${x.diet ? ' ' : ''}${text}` : ''}
{/snippet}
{#snippet more()}
	<span>Extra porties<br /><span class="sub" style="margin: 0">voor restjes</span></span>
	<button class="pm" onclick={() => (extra = Math.max(0, extra - 1))} aria-label="Eén extra portie minder">−</button>
	<output>{extra}</output>
	<button class="pm" onclick={() => (extra = Math.min(20, extra + 1))} aria-label="Eén extra portie meer">+</button>
{/snippet}

{#if moving && existing}
	<div class="stack" {@attach toTop}>
		{#if mates.length}
			<fieldset>
				<legend>Wat gaat mee?</legend>
				<div class="people">
					{#each mates as p (p.id)}<button role="checkbox" aria-checked={goes(p)} class={{ on: goes(p) }} onclick={() => (flipped = toggle(flipped, p.id))}>{goes(p) ? '✓ ' : ''}{planName(p)}</button>{/each}
				</div>
			</fieldset>
		{/if}
		{#if dinner}<p class="sub" style="margin: 0">Staat er al iets, dan wisselen de dagen.</p>{/if}
		<ul class="card plain">
			{#each targets as { d, text } (d)}
				<li><button class="target" onclick={() => moveTo(d)} disabled={busy}><span class="name">{dayName(d)}</span><span class="sub" style="margin: 0">{text}</span></button></li>
			{/each}
		</ul>
		{#if error}<div class="error" role="alert">{error}</div>{/if}
		<button class="btn" onclick={() => (moving = false)}>Terug</button>
	</div>
{:else if cooking && !cookStep && recipe}
	<CookMode rid={recipe.id} portions={cookN} {choices} {spare} {allIn} onAll={(id) => (allIn = toggle(allIn, id))} onStop={stopCooking} onBack={() => (cooking = false)} onCooked={() => (cookStep = true)} />
{:else if cookStep && recipe}
	<div class="stack" {@attach toTop}>
		{#if open.length}
			<fieldset>
				<legend>Ook gemaakt?</legend>
				<div class="people">
					{#each open as p (p.id)}{const on = $derived(!without.includes(p.id))}<button role="checkbox" aria-checked={on} class={{ on }} onclick={() => (without = toggle(without, p.id))}>{on ? '✓ ' : ''}{planName(p)}</button>{/each}
				</div>
			</fieldset>
		{/if}
		{#if kitchen.stockOn}<p style="margin: 0">Dit gaat van de voorraad af voor <strong>{cookN} {cookN === 1 ? 'portie' : 'porties'}</strong>:</p>
		<ul class="card plain">
			{#each deductRows as { product_id, exact, p, uses, short } (`${product_id}|${exact}`)}
				{#each uses as { u, q, first } (u.product_id)}
					<li><span>{q.id !== p?.id ? nameNextTo(q, p) : q.name}{#if q.id !== p?.id}<br /><span class="sub" style="margin: 0">in plaats van {p ? nameNextTo(p, q) : ''}</span>{/if}</span><span class="sub">{fmtAmount(q, u.qty + (first ? extraOf(u.product_id) : 0))}{short ? ' (alles wat er was)' : ''}</span></li>
					{#each first ? spare.filter((s) => s.product_id === u.product_id) : [] as s (s.product_id)}<li class="tip"><SpareTip {s} on={allIn.includes(s.product_id)} after onToggle={() => (allIn = toggle(allIn, s.product_id))} /></li>{/each}
				{:else}
					<li><span>{p?.name}</span><span class="sub">niet in huis</span></li>
				{/each}
			{:else}
				<li class="sub">Geen gekoppelde ingrediënten; de voorraad blijft zoals hij is.</li>
			{/each}
		</ul>{/if}
		<div class="leftover">
			<span><strong>Restjes over?</strong></span>
			<div class="lstep">
				<button class="pm" onclick={() => (leftPortions = Math.max(0, leftPortions - 1))} aria-label="Eén portie minder">−</button>
				<output>{leftPortions} {leftPortions === 1 ? 'portie' : 'porties'}</output>
				<button class="pm" onclick={() => (leftPortions = Math.min(20, leftPortions + 1))} aria-label="Eén portie meer">+</button>
			</div>
		</div>
		{#if leftPortions > 0}
			<div class="seg half" role="radiogroup" aria-label="Waar bewaar je de restjes?">
				{#each ['koelkast', 'vriezer'] as const as k (k)}<button role="radio" aria-checked={leftIn === k} class={{ on: leftIn === k }} onclick={() => (leftIn = k)}>{k === 'koelkast' ? 'Koelkast' : 'Vriezer'}</button>{/each}
			</div>
			<p class="sub" style="margin: 0">Goed t/m {fmtDate(addDaysISO(todayISO(), leftIn === 'vriezer' ? 90 : kitchen.prefs.fridge_days))}</p>
		{/if}
		<div class="savebar">
			{#if error}<div class="error" role="alert">{error}</div>{/if}
			<button class="btn" onclick={() => (cookStep = false)} disabled={busy}>Terug</button>
			<button class="btn primary" onclick={cooked} disabled={busy}>{busy ? 'Bezig…' : kitchen.stockOn ? 'Klopt, afboeken' : dinner ? 'Gekookt' : 'Gemaakt'}</button>
		</div>
	</div>
{:else if making}
	<RecipeForm initial={{ name: q.trim(), meal_type: meal }} onSaved={(r) => { making = false; choose(r.id); }} onCancel={() => (making = false)} />
{:else}
	<div class="stack">
		{#if !dinner && !existing}
			<div class={['seg', isCourse(meal) && 'three']} role="radiogroup" aria-label="Soort">
				{#each isCourse(meal) ? COURSES : EXTRAS as m (m)}<button role="radio" aria-checked={meal === m} class={{ on: meal === m }} onclick={() => m !== meal && onMeal?.(m)}>{MEAL_NAMES[m]}</button>{/each}
			</div>
		{/if}
		{#if existing?.skipped}
			<div class="note warnnote askrow"><span>Stond gepland, maar is niet {dinner ? 'gekookt' : 'gemaakt'}.</span><button class="btn link" onclick={() => act(() => kitchen.savePlan({ ...existing, skipped: false }))} disabled={busy}>Toch wel</button></div>
		{/if}
		{#if dinner}
		<div class="seg" role="radiogroup" aria-label="Wat eten jullie?">
			{#each [['recept', 'Gerecht'], ['restjes', 'Restjes'], ['uit', 'Uit eten'], ['geen', 'Geen']] as [k, label] (k)}
				<button role="radio" aria-checked={kind === k} class={{ on: kind === k }} onclick={() => { if (kind === 'uit' && k !== 'uit' && AWAY.includes(note)) note = ''; kind = k as MealKind; if (k === 'recept' && !recipeId) picking = true; }}>{label}</button>
			{/each}
		</div>
		{/if}

		{#if kind === 'recept'}
			{#if picking || !recipe}
				<div class="people" role="group" aria-label="Dieet">
					{#each [[null, 'Alles'], ['vega', 'Vegetarisch'], ['vegan', 'Plantaardig']] as [k, label] (k ?? '')}
						<button class={{ on: want === k }} aria-pressed={want === k} onclick={() => (want = k as typeof want)}>{#if k}<DietMark diet={k as Diet} plain />{:else}{label}{/if}</button>
					{/each}
				</div>
				{#if suggested.length}
					<div class="sugtitle">Voorstellen voor deze dag</div>
					<ul class="card plain pick">
						{#each suggested as x (x.r.id)}
							<li><button onclick={() => choose(x.r.id)}>
								<span class="name">✨ {x.r.name}{kitchen.variantOf(x.r.id, x.choices) ? ` · ${kitchen.variantOf(x.r.id, x.choices)}` : ''}</span>
								<span class="sub" style="margin: 0"><DishFacts minutes={x.r.prep_minutes} diets={x.diet ? [x.diet] : []} />{#if x.gap.ago !== null}{x.r.prep_minutes || x.diet ? ' · ' : ''}<Ago days={x.gap.ago} soon={x.gap.ago < kitchen.prefs.no_repeat_days} />{/if}{after(!!(x.r.prep_minutes || x.diet || x.gap.ago !== null), [priceOf(x.r.id, x.choices), ...x.reasons.slice(0, 2)])}</span>
							</button></li>
						{/each}
					</ul>
				{/if}
				<div class="stick" {@attach stick}><input class="input" type="search" placeholder="Zoek een gerecht" bind:value={q} aria-label="Zoek een gerecht" /></div>
				<ul class="card plain pick">
					{#each options as r (r.id)}
						<li><button onclick={() => choose(r.id)}>
							<span class="name">{r.name}{#if r.favorite}{' '}<Heart on size={15} /><span class="sr-only">favoriet</span>{/if}</span>
							<span class="sub" style="margin: 0"><DishFacts minutes={r.prep_minutes} diets={kitchen.dietsOf(r)} />{after(!!(r.prep_minutes || kitchen.dietsOf(r).length), [priceOf(r.id), alreadyOn(r.id) ? `al op ${new Date(alreadyOn(r.id)! + 'T12:00:00').toLocaleDateString('nl-NL', { weekday: 'long' })}` : null])}{#if !alreadyOn(r.id) && kitchen.gapFor(r.id, date).ago !== null}{' · '}<Ago days={kitchen.gapFor(r.id, date).ago!} soon={kitchen.gapFor(r.id, date).ago! < kitchen.prefs.no_repeat_days} />{/if}</span>
						</button></li>
					{:else}
						<li class="sub">{q.trim() ? 'Niets gevonden.' : dinner ? 'Nog geen gerechten.' : `Nog geen recepten voor ${MEAL_NAMES[meal].toLowerCase()}.`}</li>
					{/each}
				</ul>
				<button class="btn" onclick={() => (making = true)}>+ Nieuw recept voor {MEAL_NAMES[meal].toLowerCase()}</button>
			{:else}
				<div class="card dish">
				<div class="chosen">
					<div>
						<div class="name">{recipe.name}</div>
						<div class="sub" style="margin: 0"><DishFacts minutes={recipe.prep_minutes} diets={[kitchen.dietOf(recipe, choices)].filter((d) => d !== null)} /></div>
					</div>
					<button class="btn link" onclick={() => (picking = true)}>Ander gerecht</button>
				</div>
				{#if slotRows.length}
					<!-- Per keuze één regel met wat er gekozen is. Tikken klapt de andere mogelijkheden open. -->
					<div class="slots">
						{#if slotRows.length > 1}
							<!-- Meer keuzes: samen onder één regel. -->
							<div class="slot">
								<button class="slotrow all" aria-expanded={allSlots} onclick={() => { allSlots = !allSlots; openSlot = ''; }}>
									<span class="now">{slotAllergy.length ? '⚠ ' : ''}{slotRows.length} varianten {#if !allSlots}<span class="names">{#each slotRows.flatMap((s) => s.options.filter((x) => x.on)) as x, i (x.o.id)}{i ? ' · ' : ''}{x.look.name}<ProductMarks look={x.look} short />{/each}</span>{/if}</span>
									<svg class={{ up: allSlots }} aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M6 9l6 6 6-6" /></svg>
								</button>
							</div>
						{/if}
						{#each slotRows.length === 1 || allSlots ? slotRows : [] as s (s.id)}
							{const now = $derived(s.options.find((x) => x.on))}
							{const isOpen = $derived(openSlot === s.id)}
							<div class="slot">
								<button class="slotrow" data-slot={s.id} aria-expanded={isOpen} aria-label={`${s.ask} ${now ? `Nu ${now.o.label}.` : ''}`} onclick={() => (openSlot = isOpen ? '' : s.id)}>
									<span class="now one">{now?.hits.allergy.length ? '⚠ ' : ''}{#if now}<span class="nm">{now.look.name}</span><span class="mk"><ProductMarks look={now.look} short /></span>{:else}{s.ask}{/if}</span>
									{#if now}<span class="brief">{#if now.diet}<DishFacts minutes={null} diets={[now.diet]} />{/if}{now.more}</span>{/if}
									<svg class={{ up: isOpen }} aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M6 9l6 6 6-6" /></svg>
								</button>
								{#if isOpen}
									<div class="variants" role="radiogroup" aria-label={s.ask}>
										{#each s.options as x (x.o.id)}
											<button role="radio" aria-checked={x.on} class={{ on: x.on }} onclick={() => pickOption(s.id, x.o.label)}>
												<span class="ring" aria-hidden="true"></span>
												<span class="opt">{x.hits.allergy.length ? '⚠ ' : ''}{x.look.name}<ProductMarks look={x.look} />{#if x.diet || x.stock || x.more}<span class="facts">{@render facts(x)}</span>{/if}</span>
											</button>
										{/each}
									</div>
								{/if}
							</div>
						{/each}
					</div>
				{/if}
				</div>
				{#if slotAllergy.length}<div class="note warnnote" role="alert">Let op: allergie voor {slotAllergy.join(', ')}</div>{/if}
				{#if bioAsk}
					<label class="biorow"><span><strong>Biologisch</strong>{#if bioText}<br /><span class="sub" style="margin: 0">{bioText}</span>{/if}</span><input type="checkbox" checked={bioAsk.on} onchange={(e) => { setBio(e.currentTarget.checked); flushSync(); if (bioAsk) e.currentTarget.checked = bioAsk.on; }} /></label>
				{/if}
				{#if needs.needs.length && kitchen.stockOn}
					{#if short.length}
						<p class="getline"><b>Nog {short.length} halen</b> · {short.map(need).filter(Boolean).join(', ')}</p>
					{:else}
						<p class="getline"><b class="good">Alles in huis</b></p>
					{/if}
				{/if}
			{/if}
		{/if}

		{#if kind === 'uit'}
			<div class="people" role="group" aria-label="Of liever">
				{#each AWAY as x (x)}<button class={{ on: note === x }} aria-pressed={note === x} onclick={() => (note = note === x ? '' : x)}>{x}</button>{/each}
			</div>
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
			{/if}
			{#if auth.canEdit}
				{#if addingRest || !freeLeftovers.length}
					<div class="card newrest"><LeftoverForm bind:name={restName} onSaved={(l) => { leftoverId = l.id; addingRest = false; restName = ''; error = ''; }} onCancel={freeLeftovers.length ? () => { addingRest = false; restName = ''; error = ''; } : undefined} /></div>
				{:else}
					<button class="btn" onclick={() => (addingRest = true)}>Andere restjes toevoegen</button>
				{/if}
			{/if}
		{/if}

		{#if dinner && onMeal && (courses.length || (date >= todayISO() && ((kind === 'recept' && recipe && !picking) || kind === 'restjes')))}
			<fieldset>
				<legend>Meer gangen</legend>
				<div class="people">
					{#each courses as p (p.id)}<button class="on" onclick={() => toMeal(p.meal, p.id)} disabled={busy}>{MEAL_NAMES[p.meal]}: {kitchen.recipe(p.recipe_id)?.name ?? 'gepland'}</button>{/each}
					{#if date >= todayISO()}{#each COURSES as m (m)}<button onclick={() => toMeal(m)} disabled={busy}>+ {MEAL_NAMES[m]}</button>{/each}{/if}
				</div>
			</fieldset>
		{/if}
		{#if dinner && (kind === 'recept' || kind === 'restjes')}
			<fieldset>
				<legend>Wie kookt?{#if fair && cooks.length === 0}<button class="btn link fairbtn" onclick={() => (cooks = [fair.id])}>Voorstel: {fair.name} (kookte minst vaak)</button>{/if}</legend>
				<div class="people">
					{#each kitchen.members as m (m.id)}
						<button role="checkbox" aria-checked={cooks.includes(m.id)} class={{ on: cooks.includes(m.id) }} onclick={() => (cooks = toggle(cooks, m.id))}><Avatar id={m.id} size={22} />{m.name}{m.id === auth.member?.id ? ' (ik)' : ''}</button>
					{/each}
				</div>
			</fieldset>
		{/if}

		{#if meal === 'bakken'}
			<div class="guests">
				<span>Hoe vaak{#if recipe}<span class="sub"> ({recipe.yield_label ? `per keer ${recipe.yield_label}` : `${portions} ${portions === 1 ? 'portie' : 'porties'}`})</span>{/if}</span>
				<button class="pm" onclick={() => (times = Math.max(1, times - 1))} aria-label="Eén keer minder">−</button>
				<output>{times}×</output>
				<button class="pm" onclick={() => (times = Math.min(10, times + 1))} aria-label="Eén keer meer">+</button>
			</div>
		{:else if lead}
			{#if recipe && !picking}<div class="guests">{@render more()}</div>{/if}
		{:else if kind !== 'geen'}
			<fieldset>
				<legend>Wie eet mee?{#if kind !== 'uit'}{' '}<span class="sub">({portions} {portions === 1 ? 'portie' : 'porties'})</span>{/if}</legend>
				<div class="people">
					{#each kitchen.members as m (m.id)}
						<button role="checkbox" aria-checked={eaters.includes(m.id)} class={{ on: eaters.includes(m.id) }} onclick={() => (eaters = toggle(eaters, m.id))}><Avatar id={m.id} size={22} />{m.name}</button>
					{/each}
				</div>
				<div class="guests">
					<span>Gasten</span>
					<button class="pm" onclick={() => (guests = Math.max(0, guests - 1))} aria-label="Eén gast minder">−</button>
					<output>{guests}</output>
					<button class="pm" onclick={() => (guests = Math.min(30, guests + 1))} aria-label="Eén gast meer">+</button>
				</div>
				{#if kind === 'recept'}<div class="guests">{@render more()}</div>{/if}
			</fieldset>
		{/if}

		{#if kind !== 'uit' || awayName({ note }) === 'Uit eten'}<input class="input" placeholder="Notitie (optioneel)" bind:value={note} maxlength="200" aria-label="Notitie" />{/if}

		{#if kind === 'restjes' && existing && existing.kind === 'restjes' && isPast && !existing.cooked_at}
			<button class="btn" onclick={async () => { busy = true; try { await kitchen.eatLeftover(existing); onDone(); } catch (e) { error = friendlyError(e); } finally { busy = false; } }} disabled={busy}>Opgegeten</button>
		{/if}
		{#if kind === 'recept' && recipe && isPast}
			{#if existing?.cooked_at}
				<button class="btn" onclick={() => act(() => kitchen.undoCooked(existing!))} disabled={busy}>{dinner ? 'Gekookt' : 'Gemaakt'} ✓ · ongedaan maken</button>
				{#if existing.used?.length}<p class="sub" style="margin: 0">De ingrediënten gaan dan terug in je voorraad.</p>{/if}
			{:else}
				{#if date === todayISO()}<button class="btn" onclick={startCooking} disabled={busy}>{existing?.cooking_at ? 'Verder koken' : 'Start koken'}</button>{/if}
				<button class="btn" onclick={() => (cookStep = true)} disabled={busy}>{dinner ? 'Gekookt' : 'Gemaakt'}{kitchen.stockOn ? ': ingrediënten afboeken' : ''}</button>
			{/if}
		{/if}
		{#if canMove}<button class="btn" onclick={() => (moving = true)} disabled={busy}>Verplaatsen naar een andere dag</button>{/if}
		{#if dinner && onMeal}
			<fieldset class="also">
				<legend>Ook op deze dag</legend>
				<div class="people">
					{#each extras as p (p.id)}<button class="on" onclick={() => toMeal(p.meal, p.id)} disabled={busy}>{MEAL_NAMES[p.meal]}: {kitchen.recipe(p.recipe_id)?.name ?? 'gepland'}</button>{/each}
					{#if !extras.length || date >= todayISO()}{#each EXTRAS as m (m)}<button onclick={() => toMeal(m)} disabled={busy}>+ {MEAL_NAMES[m]}</button>{/each}{/if}
				</div>
			</fieldset>
		{/if}
		<div class={['savebar', controls.low && existing && 'three']}>
			{#if error}<div class="error" role="alert">{error}</div>{/if}
			{#if controls.low && existing}<button class="closes btn shut" onclick={(e) => e.currentTarget.closest('dialog')?.close()} aria-label="Venster sluiten"><svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M6 6l12 12M18 6L6 18" /></svg></button>{/if}
			<button class="btn" onclick={clear} disabled={busy}>{existing ? 'Leegmaken' : 'Annuleren'}</button>
			<button class="btn primary" onclick={save} disabled={busy}>{busy ? 'Opslaan…' : 'Opslaan'}</button>
		</div>
	</div>
{/if}

<style>
	.plain li.tip { display: block; border-top: none; padding-top: 0; }
	.three { grid-template-columns: 50px 1fr 1.4fr; }
	:global(.left) .three { grid-template-columns: 1.4fr 1fr 50px; }
	:global(.left) .three .shut { order: 1; }
	.shut { padding: 0; }
	.target { width: 100%; display: flex; justify-content: space-between; gap: 12px; align-items: center; min-height: 40px; border: none; background: none; color: var(--ink); text-align: left; cursor: pointer; padding: 0; }
	.biorow { display: flex; justify-content: space-between; align-items: center; gap: 12px; }
	.biorow input { width: 24px; height: 24px; accent-color: var(--green); flex-shrink: 0; }
	.askrow { display: flex; justify-content: space-between; align-items: center; gap: 10px; }
	.also { border-top: 1px solid var(--line); padding-top: 12px; }
	.seg { display: grid; grid-template-columns: repeat(4, 1fr); background: var(--card); border: 1px solid var(--line); border-radius: 12px; padding: 3px; gap: 3px; }
	.seg.half { grid-template-columns: 1fr 1fr; }
	.seg.three { grid-template-columns: repeat(3, 1fr); }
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
	.newrest { padding: 14px; }
	.lstep { display: grid; grid-template-columns: 44px 78px 44px; align-items: center; gap: 4px; flex-shrink: 0; }
	.lstep output { text-align: center; font-weight: 600; font-size: 14px; }
	.sugtitle { font-size: 12px; font-weight: 700; letter-spacing: 0.06em; text-transform: uppercase; color: var(--muted); }
	.fairbtn { min-height: 28px; font-size: 13px; padding: 0 0 0 8px; }
	.chosen { display: flex; justify-content: space-between; align-items: center; gap: 10px; }
	.warnnote { background: #fdf0d2; color: #8a5300; }
	@media (prefers-color-scheme: dark) { .warnnote { background: #3d3214; color: var(--yellow); } }
	fieldset { border: none; padding: 0; margin: 0; display: flex; flex-direction: column; gap: 8px; }
	legend { font-size: 14px; font-weight: 600; padding: 0; margin-bottom: 8px; }
	.slots { margin: 10px 0 -8px; }
	.slot { border-top: 1px solid var(--line); }
	.slotrow { width: 100%; min-height: 44px; padding: 0; display: flex; align-items: center; gap: 8px; border: none; background: none; color: var(--ink); font-size: 15px; font-weight: 600; text-align: left; cursor: pointer; }
	.now { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
	.names { margin-left: 4px; font-size: 13.5px; font-weight: 400; color: var(--muted); }
	/* De naam mag inkorten, de labels erachter niet. */
	.one { display: flex; align-items: center; }
	.one .nm { min-width: 0; overflow: hidden; text-overflow: ellipsis; }
	.one .mk { flex: none; display: inline-flex; align-items: center; gap: 4px; margin-left: 5px; }
	.one .mk:empty { margin: 0; }
	.brief { flex-shrink: 0; display: inline-flex; align-items: center; gap: 5px; font-size: 13.5px; font-weight: 400; color: var(--muted); }
	.slotrow svg { flex-shrink: 0; color: var(--muted); transition: transform 0.15s; }
	.slotrow svg.up { transform: rotate(180deg); }
	@media (prefers-reduced-motion: reduce) { .slotrow svg { transition: none; } }
	.slot .variants { padding-bottom: 14px; }
	.variants { display: grid; gap: 8px; }
	.variants button { display: flex; align-items: center; gap: 12px; min-height: 52px; padding: 8px 14px; border-radius: 14px; border: 1px solid var(--line); background: var(--bg); color: var(--ink); font-size: 15px; text-align: left; cursor: pointer; }
	.variants button.on { background: var(--green-soft); border-color: var(--green); font-weight: 600; }
	.ring { flex-shrink: 0; width: 20px; height: 20px; border-radius: 50%; border: 2px solid var(--muted); }
	.on > .ring { border: 6px solid var(--green); background: var(--card); }
	.opt { min-width: 0; overflow-wrap: anywhere; }
	.facts { display: block; margin-top: 2px; color: var(--muted); font-size: 13.5px; font-weight: 400; }
	.people { display: flex; flex-wrap: wrap; gap: 8px; }
	.people button { display: inline-flex; align-items: center; gap: 7px; min-height: 44px; padding: 0 14px; border-radius: 999px; border: 1px solid var(--line); background: var(--card); color: var(--ink); font-size: 15px; cursor: pointer; }
	.people button.on { background: var(--green-soft); border-color: var(--green); color: var(--green-ink); font-weight: 600; }
	.guests { display: grid; grid-template-columns: 1fr 44px 40px 44px; align-items: center; gap: 6px; }
	.guests output { text-align: center; font-weight: 600; }
</style>
