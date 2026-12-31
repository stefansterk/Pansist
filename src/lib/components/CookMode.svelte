<script lang="ts">
	import { kitchen } from '#lib/kitchen.svelte.js';
	import { pantry } from '#lib/pantry.svelte.js';
	import { fmtIngredientQty, inProductUnit } from '#lib/ingredients.js';
	import type { Choices } from '#lib/types.js';
	import SpareTip from './SpareTip.svelte';

	/** Tijdens het koken: ingrediënten klaarzetten en stappen afvinken. Het scherm blijft aan. */
	let { rid, portions, choices, spare = [], allIn = [], onAll, onBack, onCooked, onStop }: { rid: string; portions: number; choices: Choices; /** Wat er overblijft en daarna niet meer opgaat. */ spare?: ReturnType<typeof kitchen.finishUp>; allIn?: string[]; onAll?: (id: string) => void; onBack: () => void; onCooked: () => void; onStop: () => void } = $props();

	const recipe = $derived(kitchen.recipe(rid));
	const factor = $derived(portions / (recipe?.servings || 1));
	const rows = $derived(
		kitchen.ingredientsFor(rid, choices).map((i) => {
			const p = i.product_id ? pantry.product(i.product_id) : undefined;
			const need = p && i.qty !== null ? inProductUnit(i.qty * factor, i.unit, p) : null;
			return { i, q: i.qty === null ? '' : fmtIngredientQty(i.qty * factor, i.unit), short: !!p && need !== null && !pantry.covered(p.id, need) };
		})
	);
	/** Staat een product er twee keer in, dan hoort de tip bij de eerste. */
	const tipsOf = (id: string, pid: string | null) => (rows.find((r) => r.i.product_id === pid)?.i.id === id ? spare.filter((s) => s.need_id === pid) : []);
	const steps = $derived((recipe?.steps ?? '').split('\n').map((s) => s.trim()).filter(Boolean));
	let gotI = $state<string[]>([]);
	let doneS = $state<number[]>([]);

	$effect(() => {
		let lock: WakeLockSentinel | null = null;
		let gone = false;
		const ask = () => {
			if (document.visibilityState !== 'visible' || !('wakeLock' in navigator)) return;
			navigator.wakeLock.request('screen').then((l) => { if (gone) l.release(); else lock = l; }).catch(() => {});
		};
		ask();
		document.addEventListener('visibilitychange', ask);
		return () => {
			gone = true;
			document.removeEventListener('visibilitychange', ask);
			lock?.release().catch(() => {});
		};
	});
</script>

<div class="stack">
	<p class="sub" style="margin: 0">Voor {portions} {portions === 1 ? 'portie' : 'porties'} · {gotI.length} van {rows.length} klaargezet</p>
	<ul class="card list">
		{#each rows as { i, q, short } (i.id)}
			<li><label class={{ done: gotI.includes(i.id) }}>
				<input type="checkbox" checked={gotI.includes(i.id)} onchange={() => (gotI = gotI.includes(i.id) ? gotI.filter((x) => x !== i.id) : [...gotI, i.id])} />
				<span class="t"><strong>{q}</strong> {i.name}{#if short}<span class="short">niet genoeg in huis</span>{/if}</span>
			</label>
			{#each tipsOf(i.id, i.product_id) as s (s.product_id)}<div class="tip"><SpareTip {s} on={allIn.includes(s.product_id)} other={s.product_id !== i.product_id} onToggle={() => onAll?.(s.product_id)} /></div>{/each}</li>
		{:else}
			<li class="sub">Dit gerecht heeft nog geen ingrediënten.</li>
		{/each}
	</ul>
	{#if steps.length}
		<h3>Bereiding</h3>
		<ol class="card list">
			{#each steps as s, n (n)}
				<li><label class={{ done: doneS.includes(n) }}>
					<input type="checkbox" checked={doneS.includes(n)} onchange={() => (doneS = doneS.includes(n) ? doneS.filter((x) => x !== n) : [...doneS, n])} />
					<span class="t">{s}</span>
				</label></li>
			{/each}
		</ol>
	{/if}
	<div class="two">
		<button class="btn" onclick={onBack}>Terug</button>
		<button class="btn primary" onclick={onCooked}>Gekookt</button>
	</div>
	<button class="btn link" onclick={onStop}>Toch niet koken</button>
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
	.two { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; }
</style>
