<script lang="ts">
	import { flip } from 'svelte/animate';
	import { plainStep, sayNumbers, stepLines } from '#lib/stepMarks.js';
	import { stepNeeds } from '#lib/stepOrder.js';

	/** Per stap zien en kiezen waar hij op wacht, en stappen verplaatsen. De tekst van de bereiding blijft de bron. */
	let { text, ingredients, onWait, onMove }: { text: string; ingredients: string[]; /** null: de app kijkt zelf. */ onWait: (at: number, needs: number[] | null) => void; onMove: (at: number, by: -1 | 1) => void } = $props();

	const lines = $derived(stepLines(text));
	const order = $derived(stepNeeds(lines, ingredients));
	let show = $state(false);
	let open = $state<number | null>(null);
	const own = $derived(order.filter((o) => o.own).length);
	const say = (n: number) => (order[n].needs.length ? `Na stap ${sayNumbers(order[n].needs)}` : 'Kan meteen');
	/** Alleen eerdere stappen: op iets wachten wat later komt, los je op door te verplaatsen. */
	function flipNeed(n: number, x: number) {
		const has = order[n].own ? order[n].needs : [];
		const next = has.includes(x) ? has.filter((y) => y !== x) : [...has, x].sort((a, b) => a - b);
		onWait(n, next.length ? next : null);
	}
	function move(n: number, by: -1 | 1) {
		onMove(n, by);
		if (open === n) open = n + by;
		else if (open === n + by) open = n;
	}
	// Vaste sleutels bij dezelfde tekst, zodat een verplaatste regel zichtbaar schuift.
	const keys = $derived(lines.map((l, i) => `${plainStep(l)}|${lines.slice(0, i).filter((x) => plainStep(x) === plainStep(l)).length}`));
	const calm = typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches;
</script>

{#if lines.length > 1}
	<button type="button" class="line" onclick={() => (show = !show)} aria-expanded={show}>
		<span class="n">Volgorde<span class="hint">{own ? `${own} ${own === 1 ? 'stap' : 'stappen'} zelf gekozen` : 'De app kijkt zelf welke stap moet wachten'}</span></span>
		<svg class={{ up: show }} aria-hidden="true" width="14" height="14" viewBox="0 0 14 14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 5l4 4 4-4" /></svg>
	</button>
	{#if show}
		<ol>
			{#each lines as l, n (keys[n])}
				<li animate:flip={{ duration: calm ? 0 : 200 }}>
					<div class="row">
						<button type="button" class="pick" onclick={() => (open = open === n ? null : n)} aria-expanded={open === n}>
							<span class="t">{n + 1}. {plainStep(l)}</span>
							<span class={['hint', order[n].own && 'own']}>{say(n)}</span>
						</button>
						<button type="button" class="mv" onclick={() => move(n, -1)} disabled={!n} aria-label="Stap {n + 1} omhoog"><svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M6 15l6-6 6 6" /></svg></button>
						<button type="button" class="mv" onclick={() => move(n, 1)} disabled={n === lines.length - 1} aria-label="Stap {n + 1} omlaag"><svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M6 9l6 6 6-6" /></svg></button>
					</div>
					{#if open === n}
						<div class="opts" role="group" aria-label="Waar stap {n + 1} op wacht">
							<button type="button" class={{ on: !order[n].own }} aria-pressed={!order[n].own} onclick={() => onWait(n, null)}>Vanzelf</button>
							<button type="button" class={{ on: order[n].own && !order[n].needs.length }} aria-pressed={order[n].own && !order[n].needs.length} onclick={() => onWait(n, [])}>Kan meteen</button>
							{#each { length: n } as _, x (x)}
								{const on = $derived(order[n].own && order[n].needs.includes(x))}
								<button type="button" class={{ on }} aria-pressed={on} onclick={() => flipNeed(n, x)}>Na {x + 1}</button>
							{/each}
						</div>
					{/if}
				</li>
			{/each}
		</ol>
	{/if}
{/if}

<style>
	.line { display: flex; align-items: center; justify-content: space-between; gap: 12px; width: 100%; min-height: 52px; margin-top: 8px; padding: 6px 0 0; border: none; border-top: 1px solid var(--line); background: none; color: var(--ink); font: inherit; text-align: left; cursor: pointer; }
	.n { font-weight: 600; }
	.hint { display: block; font-size: 14px; font-weight: 400; color: var(--muted); }
	.hint.own { color: var(--green-ink); font-weight: 600; }
	svg { flex-shrink: 0; }
	.up { transform: rotate(180deg); }
	ol { list-style: none; margin: 0; padding: 0; }
	li { border-top: 1px solid var(--line); }
	.row { display: flex; align-items: center; }
	.pick { flex: 1; min-width: 0; min-height: 56px; padding: 8px 4px 8px 0; border: none; background: none; color: var(--ink); font: inherit; text-align: left; cursor: pointer; }
	.t { display: block; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
	.pick[aria-expanded='true'] .t { white-space: normal; }
	.mv { display: grid; place-items: center; width: 44px; height: 44px; flex-shrink: 0; border: none; background: none; color: var(--ink); cursor: pointer; }
	.mv:disabled { color: var(--line); cursor: default; }
	.opts { display: flex; flex-wrap: wrap; gap: 8px; padding: 0 0 12px; }
	.opts button { min-height: 44px; padding: 0 14px; border: 1px solid var(--line); border-radius: 12px; background: var(--card); color: var(--ink); font: inherit; font-size: 15px; cursor: pointer; }
	.opts button.on { border-color: var(--green); background: var(--green-soft); color: var(--green-ink); font-weight: 600; }
</style>
