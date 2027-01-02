<script lang="ts">
	import { kitchen } from '#lib/kitchen.svelte.js';
	import { pantry } from '#lib/pantry.svelte.js';
	import { fmtIngredientQty, inProductUnit } from '#lib/ingredients.js';
	import type { Choices } from '#lib/types.js';
	import SpareTip from './SpareTip.svelte';
	import { stayAwake } from '#lib/awake.js';
	import { cookTimes, sayTime, type CookTime } from '#lib/cookTimes.js';
	import { onDestroy, tick, untrack } from 'svelte';
	import { flip } from 'svelte/animate';
	import { plainStep, sayNumbers, shortStep, stepLines } from '#lib/stepMarks.js';
	import { stepNeeds, waitsFor, type Wait } from '#lib/stepOrder.js';
	import { timers } from '#lib/timers.svelte.js';
	import { active, beginOf, clock, leftOf, overdue, planned, type Timer } from '#lib/timers.js';
	import TimerBar from './TimerBar.svelte';
	import CookPlan from './CookPlan.svelte';

	/** Tijdens het koken: ingrediënten klaarzetten, stappen afvinken en de tijden uit de stappen als timer starten. Het scherm blijft aan. */
	let { rid, portions, choices, spare = [], allIn = [], onAll, onBack, onCooked, onStop }: { rid: string; portions: number; choices: Choices; /** Wat er overblijft en daarna niet meer opgaat. */ spare?: ReturnType<typeof kitchen.finishUp>; allIn?: string[]; onAll?: (id: string) => void; onBack: () => void; onCooked: () => void; onStop: () => void } = $props();

	const recipe = $derived(kitchen.recipe(rid));
	const factor = $derived(portions / (recipe?.servings || 1));
	const rows = $derived(
		kitchen.ingredientsFor(rid, choices).map((i) => {
			const p = i.product_id ? pantry.product(i.product_id) : undefined;
			const need = p && i.qty !== null ? inProductUnit(i.qty * factor, i.unit, p) : null;
			return { i, q: i.qty === null ? '' : fmtIngredientQty(i.qty * factor, i.unit), short: kitchen.stockOn && !!p && need !== null && !pantry.covered(p.id, need, kitchen.isExact(rid, i, choices)) };
		})
	);
	/** Staat een product er twee keer in, dan hoort de tip bij de eerste. */
	const tipsOf = (id: string, pid: string | null) => (rows.find((r) => r.i.product_id === pid)?.i.id === id ? spare.filter((s) => s.need_id === pid) : []);
	const steps = $derived(stepLines(recipe?.steps));
	// Afgevinkt blijft afgevinkt als je even iets anders doet in de app.
	const gotI = $derived(timers.marksOf(rid).got.filter((id) => rows.some((r) => r.i.id === id)));
	const doneS = $derived(timers.marksOf(rid).done);

	const names = $derived(rows.map((r) => r.i.name));
	const times = $derived(cookTimes(steps, names));
	const now = $derived(timers.now);

	/** Wie op wie wacht, en waar elke stap nu staat: kan nu, straks of gedaan. */
	const order = $derived(stepNeeds(steps, names));
	const waits = $derived(steps.map((_, n) => waitsFor(n, order, times, timers.list, (t) => timers.idOf(rid, t), { done: doneS, ran: timers.marksOf(rid).ran ?? [] }, now)));
	const ready = $derived(steps.map((_, n) => n).filter((n) => !doneS.includes(n) && !waits[n].length));
	const later = $derived(steps.map((_, n) => n).filter((n) => !doneS.includes(n) && waits[n].length));
	const past = $derived(steps.map((_, n) => n).filter((n) => doneS.includes(n)));
	type Layout = { ready: number[]; later: number[]; past: number[]; why: string[] };
	/** Net na het afvinken blijft alles even staan, zodat de lijst niet onder je vinger wegschuift. */
	let held = $state.raw<Layout | null>(null);
	let holding: ReturnType<typeof setTimeout> | undefined;
	const HOLD = 2500;
	function hold() {
		held ??= { ready, later, past, why: steps.map((_, n) => why(n)) };
		clearTimeout(holding);
		holding = setTimeout(settle, HOLD);
	}
	async function settle() {
		await fold();
		const at = document.activeElement?.closest('[data-step]')?.getAttribute('data-step');
		held = null;
		await tick();
		// Wie met het toetsenbord werkt, blijft op zijn vinkje staan, of komt op Gedaan als dat is ingeklapt.
		if (at) (list?.querySelector<HTMLElement>(`[data-step="${at}"] input`) ?? list?.querySelector<HTMLElement>('.fold'))?.focus({ preventScroll: true });
	}
	onDestroy(() => clearTimeout(holding));
	const shown = $derived(held ?? { ready, later, past });
	let pastOpen = $state(false);

	/** De ingrediënten klappen in zodra het koken begint. Wat je zelf open- of dichtklapt, blijft zo. */
	const begun = $derived(doneS.length > 0 || timers.list.some((t) => t.rid === rid));
	// svelte-ignore state_referenced_locally
	let gather = $state(!begun || !steps.length);
	let own = false;
	async function fold() {
		if (own || !gather || !begun) return;
		const box = list?.closest<HTMLElement>('.inner')?.parentElement;
		const was = list?.getBoundingClientRect().top ?? 0;
		gather = false;
		own = true;
		await tick();
		// De stappen blijven op dezelfde plek in beeld.
		for (let el: HTMLElement | null | undefined = box; el; el = el.parentElement) if (el.scrollTop > 0) { el.scrollTop += (list?.getBoundingClientRect().top ?? was) - was; break; }
	}

	type Entry = { key: string; n: number | null; text: string; first: boolean; last: boolean };
	/** Eén lijst met kopjes ertussen, zodat een stap die verschuift dezelfde regel blijft. */
	const entries = $derived(
		[{ text: 'Kan nu', list: shown.ready }, { text: 'Straks', list: shown.later }, { text: 'Gedaan', list: shown.past }].flatMap(({ text, list }): Entry[] =>
			list.length || (text === 'Kan nu' && shown.later.length) ? [{ key: text, n: null, text, first: false, last: false }, ...(text === 'Gedaan' && !pastOpen ? [] : list).map((n, i) => ({ key: `${n}`, n, text: plainStep(steps[n]), first: !i, last: i === list.length - 1 }))] : []
		)
	);
	/** Wanneer je weer verder kunt als er nu niets te doen is. */
	const pauseFor = $derived(Math.min(...later.map((n) => Math.max(...waits[n].map((w) => (w.timer?.end ? w.timer.end - now : Infinity))))));
	/** Eén regel over het wachten: "Wacht op Eieren, nog 5:12" of "Na: Kook de eieren". Is het gewoon de stap ervoor, dan hoeft er niets bij. */
	function why(n: number): string {
		const going = waits[n].filter((w): w is Wait & { timer: Timer } => !!w.timer && active(w.timer));
		const rest = waits[n].filter((w) => !w.timer || !active(w.timer)).map((w) => w.step);
		if (going.length) {
			// Wat het langst duurt telt; de rest is tegen die tijd al klaar.
			const t = going.map((w) => w.timer).sort((a, b) => leftOf(b, now) - leftOf(a, now))[0];
			const auto = timers.list.some((x) => x.rid === rid && x.step === n && x.after === t.id);
			return `${auto ? 'Start vanzelf na' : 'Wacht op'} ${t.name}, ${t.left !== null ? 'gepauzeerd' : `nog ${clock(leftOf(t, now))}`}`;
		}
		if (!rest.length || (rest.length === 1 && rest[0] === n - 1)) return '';
		return rest.length === 1 ? `Na: ${shortStep(steps[rest[0]], 30)}` : `Na stap ${sayNumbers(rest)}`;
	}
	function check(n: number) {
		hold();
		timers.done(rid, n);
		menu = null;
	}
	function begin(t: CookTime) {
		hold();
		menu = null;
		timers.start(rid, times, t);
	}
	/** Van welke stap de andere keuzes openstaan. */
	let menu = $state<number | null>(null);
	const calm = typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches;
	const begins = (t: Timer) => Math.max(0, beginOf(timers.list, t, now) - now);
	/** De timer waar deze tijd achteraan kan: die van de tijd ervoor in het recept, zolang die nog loopt. */
	function before(t: CookTime) {
		const p = times[times.indexOf(t) - 1];
		const x = waits[t.step].find((w) => w.timer)?.timer ?? (p && timers.get(timers.idOf(rid, p)));
		return x && active(x) && !overdue(x, now) ? x : null;
	}
	let list: HTMLOListElement | undefined = $state();
	async function show(t: Timer) {
		if (t.rid !== rid || t.step === null) return;
		if (shown.past.includes(t.step) && !pastOpen) {
			pastOpen = true;
			await tick();
		}
		list?.querySelector(`[data-step="${t.step}"]`)?.scrollIntoView({ block: 'center', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
	}

	$effect(() => stayAwake());
	// Vinkt een ander iets af, dan blijft de lijst hier ook even staan: anders schuift hij net onder je vinger weg.
	$effect(() => untrack(() => {
		timers.join(rid);
		timers.onRemote = hold;
		return () => (timers.onRemote = () => {});
	}));
</script>

{#snippet arrow(up: boolean)}
	<svg class={{ up }} aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M6 9l6 6 6-6" /></svg>
{/snippet}

<div class="stack">
	{#if steps.length}
		<button class="fold" onclick={() => { gather = !gather; own = true; }} aria-expanded={gather}>
			<span><strong>Ingrediënten</strong><small>Voor {portions} {portions === 1 ? 'portie' : 'porties'} · {gotI.length} van {rows.length} klaargezet</small></span>
			{@render arrow(gather)}
		</button>
	{:else}
		<p class="sub" style="margin: 0">Voor {portions} {portions === 1 ? 'portie' : 'porties'} · {gotI.length} van {rows.length} klaargezet</p>
	{/if}
	{#if gather}<ul class="card list">
		{#each rows as { i, q, short } (i.id)}
			<li><label class={{ done: gotI.includes(i.id) }}>
				<input type="checkbox" checked={gotI.includes(i.id)} onchange={() => timers.got(rid, i.id)} />
				<span class="t"><strong>{q}</strong> {i.name}{#if short}<span class="short">niet genoeg in huis</span>{/if}</span>
			</label>
			{#each tipsOf(i.id, i.product_id) as s (s.product_id)}<div class="tip"><SpareTip {s} on={allIn.includes(s.product_id)} other={s.product_id !== i.product_id} onToggle={() => onAll?.(s.product_id)} /></div>{/each}</li>
		{:else}
			<li class="sub">Dit gerecht heeft nog geen ingrediënten.</li>
		{/each}
	</ul>{/if}
	{#if steps.length}
		<h3>Bereiding</h3>
		<CookPlan />
		<ol class="steps" bind:this={list}>
			{#each entries as { key, n, text, first, last } (key)}
				<li class={[n === null ? 'head' : 'step', { first, last, wait: n !== null && shown.later.includes(n) }]} data-step={n} animate:flip={{ duration: calm ? 0 : 220 }}>
				{#if n === null}
					{#if text === 'Gedaan'}<button class="fold" onclick={() => (pastOpen = !pastOpen)} aria-expanded={pastOpen}><span>Gedaan ({shown.past.length})</span>{@render arrow(pastOpen)}</button>{:else}<h4>{text}</h4>{/if}
					{#if text === 'Kan nu' && !shown.ready.length}<p class="sub">Even niets te doen{Number.isFinite(pauseFor) ? `, over ${clock(pauseFor)} kun je verder` : ''}.</p>{/if}
				{:else}
				{const blocked = $derived(shown.later.includes(n))}
				{const reason = $derived(blocked ? why(n) || (held?.why[n] ?? '') : '')}
				{const mine = $derived(times.filter((t) => t.step === n))}
				{const other = $derived(!doneS.includes(n) && mine.some((t) => !timers.get(timers.idOf(rid, t)) && (blocked || timers.goal(rid, times, t) || before(t))))}
				<div class="top"><label class={{ done: doneS.includes(n) }}>
					<input type="checkbox" checked={doneS.includes(n)} onchange={() => check(n)} />
					<span class="t"><span class="no">{n + 1}.</span> {text}{#if reason}<span class="why">{reason}</span>{/if}</span>
				</label>{#if other}<button class="dots" onclick={() => (menu = menu === n ? null : n)} aria-expanded={menu === n} aria-label="Meer keuzes voor stap {n + 1}"><svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="currentColor"><circle cx="5" cy="12" r="2" /><circle cx="12" cy="12" r="2" /><circle cx="19" cy="12" r="2" /></svg></button>{/if}</div>
				{#each mine as t (t.n)}
					{const id = $derived(timers.idOf(rid, t))}
					{const on = $derived(timers.get(id))}
					{const twice = $derived(mine.length > 1)}
					{#if on && !active(on) && !planned(on) && blocked}
						<!-- Dat hij vanzelf begint, staat al bij het wachten. -->
					{:else if on}
						<div class="tm">
							{#if active(on)}
								<button class={['tb', 'run', overdue(on, now) && 'late']} onclick={() => timers.tap(id)}>{on.name} {clock(leftOf(on, now))}{on.left !== null ? ', gepauzeerd' : ''}</button>
							{:else if planned(on)}
								<button class="tb go" onclick={() => timers.begin(id)}>Nu starten</button>
								<button class={['tb', 'text', begins(on) <= 0 && 'due']} onclick={() => timers.tap(id)}>{begins(on) <= 0 ? 'Tijd om te beginnen' : `Begin over ${clock(begins(on))}`}</button>
							{:else}
								<button class="tb text" onclick={() => timers.tap(id)}>{sayTime(t)}, begint vanzelf na {timers.get(on.after ?? '')?.name}</button>
							{/if}
						</div>
					{:else if !blocked || menu === n}
						{const goal = $derived(waits[n].length ? null : timers.goal(rid, times, t))}
						{const prev = $derived(before(t))}
						{const what = $derived(`${twice && !/^Stap /.test(t.name) ? `${t.name} ` : ''}${sayTime(t)}`)}
						<!-- Net afgevinkt: de ruimte blijft nog even staan, anders schuift de rest omhoog. -->
						{#if !doneS.includes(n) || shown.ready.includes(n)}<div class={["tm", doneS.includes(n) && "gone"]}>
							<button class={['tb', !blocked && 'go']} onclick={() => begin(t)}>{blocked ? 'Toch nu starten, ' : 'Start '}{what}</button>
							{#if menu === n}
								{#if goal}<button class="tb" onclick={() => { menu = null; timers.plan(rid, times, t, goal.id); }}>Tegelijk klaar met {goal.name}</button>{/if}
								{#if prev}<button class="tb" onclick={() => { menu = null; timers.follow(rid, times, t, prev.id); }}>Start vanzelf na {prev.name}</button>{/if}
							{/if}
						</div>{/if}
					{/if}
				{/each}
				{/if}</li>
			{/each}
		</ol>
	{/if}
	<div class="two">
		<button class="btn" onclick={onBack}>Terug</button>
		<button class="btn primary" onclick={onCooked}>Gekookt</button>
	</div>
	<button class="btn link" onclick={onStop}>Toch niet koken</button>
	<TimerBar sheet onPick={show} />
</div>

<style>
	h3 { margin: 4px 0 0; font-size: 15px; }
	.fold { display: flex; align-items: center; justify-content: space-between; gap: 12px; width: 100%; min-height: 48px; padding: 4px 2px; border: none; background: none; color: var(--ink); font: inherit; text-align: left; cursor: pointer; }
	.fold span { display: grid; gap: 1px; }
	.fold small { font-size: 14px; color: var(--muted); }
	.fold svg { flex-shrink: 0; color: var(--muted); }
	.up { transform: rotate(180deg); }
	.head .fold { font-size: 14px; font-weight: 600; color: var(--muted); }
	.top { display: flex; align-items: flex-start; }
	.top label { flex: 1; min-width: 0; }
	.dots { display: grid; place-items: center; width: 44px; height: 48px; margin-right: -12px; flex-shrink: 0; border: none; background: none; color: var(--muted); cursor: pointer; }
	.gone { visibility: hidden; }
	.list { list-style: none; margin: 0; padding: 2px 14px; }
	.list li, .step { border-top: 1px solid var(--line); }
	.list li:first-child { border-top: none; }
	.steps { list-style: none; margin: 0; padding: 0; }
	.head { padding: 14px 2px 6px; }
	.head:first-child { padding-top: 0; }
	.head .sub { margin: 4px 0 0; font-variant-numeric: tabular-nums; }
	h4 { margin: 0; font-size: 14px; font-weight: 600; color: var(--muted); }
	.head:first-child h4 { color: var(--green-ink); }
	.step { padding: 0 14px; background: var(--card); border-inline: 1px solid var(--line); }
	.step.first { border-top: 1px solid var(--line); border-radius: var(--radius) var(--radius) 0 0; }
	.step.last { border-bottom: 1px solid var(--line); border-radius: 0 0 var(--radius) var(--radius); }
	.step.first.last { border-radius: var(--radius); }
	.no { color: var(--muted); font-variant-numeric: tabular-nums; }
	.wait .t { color: var(--muted); }
	.why { display: block; margin-top: 2px; font-size: 14px; font-weight: 600; font-variant-numeric: tabular-nums; }
	label { display: flex; gap: 12px; align-items: flex-start; padding: 12px 0; line-height: 1.45; cursor: pointer; }
	input { width: 24px; height: 24px; accent-color: var(--green); flex-shrink: 0; margin: 0; }
	.t { flex: 1; min-width: 0; }
	.tip { padding: 0 0 12px 36px; }
	.done .t { color: var(--muted); text-decoration: line-through; }
	.short { display: block; font-size: 13px; font-weight: 600; color: #b06a00; }
	@media (prefers-color-scheme: dark) { .short { color: var(--yellow); } }
	.tm { display: flex; flex-wrap: wrap; gap: 8px; padding: 0 0 12px 36px; }
	.tb { min-height: 44px; padding: 0 14px; border: 1px solid var(--line); border-radius: 12px; background: var(--card); color: var(--ink); font-size: 15px; font-weight: 600; font-variant-numeric: tabular-nums; cursor: pointer; }
	.tb.go { border-color: var(--green); color: var(--green-ink); background: var(--green-soft); }
	.tb.run { border-color: var(--green); }
	.tb.late { border-color: var(--yellow); background: var(--yellow); color: #13251d; }
	.tb.text { border-color: transparent; padding: 0 4px; color: var(--muted); font-weight: 500; text-align: left; }
	.tb.text.due { color: var(--green-ink); font-weight: 700; }
	.two { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; }
</style>
