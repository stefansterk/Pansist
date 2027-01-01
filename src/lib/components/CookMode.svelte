<script lang="ts">
	import { kitchen } from '#lib/kitchen.svelte.js';
	import { pantry } from '#lib/pantry.svelte.js';
	import { fmtIngredientQty, inProductUnit } from '#lib/ingredients.js';
	import type { Choices } from '#lib/types.js';
	import SpareTip from './SpareTip.svelte';
	import { stayAwake } from '#lib/awake.js';
	import { cookTimes, sayTime, type CookTime } from '#lib/cookTimes.js';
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
	const steps = $derived((recipe?.steps ?? '').split('\n').map((s) => s.trim()).filter(Boolean));
	// Afgevinkt blijft afgevinkt als je even iets anders doet in de app.
	const gotI = $derived(timers.marksOf(rid).got.filter((id) => rows.some((r) => r.i.id === id)));
	const doneS = $derived(timers.marksOf(rid).done);

	const times = $derived(cookTimes(steps, rows.map((r) => r.i.name)));
	const now = $derived(timers.now);
	const begins = (t: Timer) => Math.max(0, beginOf(timers.list, t, now) - now);
	/** De timer waar deze tijd achteraan kan: die van de tijd ervoor in het recept, zolang die nog loopt. */
	function before(t: CookTime) {
		const p = times[times.indexOf(t) - 1];
		const x = p && timers.get(timers.idOf(rid, p));
		return x && active(x) && !overdue(x, now) ? x : null;
	}
	let list: HTMLOListElement | undefined = $state();
	function show(t: Timer) {
		if (t.rid !== rid || t.step === null) return;
		list?.children[t.step]?.scrollIntoView({ block: 'center', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
	}

	$effect(() => stayAwake());
</script>

<div class="stack">
	<p class="sub" style="margin: 0">Voor {portions} {portions === 1 ? 'portie' : 'porties'} · {gotI.length} van {rows.length} klaargezet</p>
	<ul class="card list">
		{#each rows as { i, q, short } (i.id)}
			<li><label class={{ done: gotI.includes(i.id) }}>
				<input type="checkbox" checked={gotI.includes(i.id)} onchange={() => timers.got(rid, i.id)} />
				<span class="t"><strong>{q}</strong> {i.name}{#if short}<span class="short">niet genoeg in huis</span>{/if}</span>
			</label>
			{#each tipsOf(i.id, i.product_id) as s (s.product_id)}<div class="tip"><SpareTip {s} on={allIn.includes(s.product_id)} other={s.product_id !== i.product_id} onToggle={() => onAll?.(s.product_id)} /></div>{/each}</li>
		{:else}
			<li class="sub">Dit gerecht heeft nog geen ingrediënten.</li>
		{/each}
	</ul>
	{#if steps.length}
		<h3>Bereiding</h3>
		<CookPlan />
		<ol class="card list" bind:this={list}>
			{#each steps as s, n (n)}
				<li><label class={{ done: doneS.includes(n) }}>
					<input type="checkbox" checked={doneS.includes(n)} onchange={() => timers.done(rid, n)} />
					<span class="t">{s}</span>
				</label>
				{#each times.filter((t) => t.step === n) as t (t.n)}
					{const id = $derived(timers.idOf(rid, t))}
					{const on = $derived(timers.get(id))}
					{const twice = $derived(times.filter((x) => x.step === n).length > 1)}
					{#if on}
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
					{:else if !doneS.includes(n)}
						{const goal = $derived(timers.goal(rid, times, t))}
						{const prev = $derived(before(t))}
						<div class="tm">
							<button class="tb go" onclick={() => timers.start(rid, times, t)}>Start {twice && !/^Stap /.test(t.name) ? `${t.name} ` : ''}{sayTime(t)}</button>
							{#if goal}<button class="tb" onclick={() => timers.plan(rid, times, t, goal.id)}>Tegelijk klaar met {goal.name}</button>{/if}
							{#if prev}<button class="tb" onclick={() => timers.follow(rid, times, t, prev.id)}>Na {prev.name}</button>{/if}
						</div>
					{/if}
				{/each}</li>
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
	.list { list-style: none; margin: 0; padding: 2px 14px; }
	li { border-top: 1px solid var(--line); }
	li:first-child { border-top: none; }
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
