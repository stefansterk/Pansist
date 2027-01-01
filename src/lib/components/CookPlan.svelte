<script lang="ts">
	import { timers } from '#lib/timers.svelte.js';
	import { active, allDone, atTime, beginOf, clock, endOf, inOrder, overdue, planned } from '#lib/timers.js';

	/** Wanneer alles klaar is. Staat er iets gepland, dan met een tijdbalk per timer; die klapt in tot alleen de eindtijd. */
	const now = $derived(timers.now);
	const end = $derived(allDone(timers.list, now));
	const more = $derived(timers.list.some((t) => !active(t)));
	let shut = $state(false);
	const rows = $derived.by(() => {
		if (!more || shut || end === null) return [];
		const all = Math.max(1, end - now);
		return inOrder(timers.list, now).map((t) => {
			const to = endOf(timers.list, t, now);
			const from = active(t) ? now : Math.max(now, planned(t) ? beginOf(timers.list, t, now) : to - t.total * 1000);
			return { t, left: ((from - now) / all) * 100, width: Math.max(1.5, ((to - from) / all) * 100), text: overdue(t, now) ? 'tijd is om' : active(t) ? `tot ${atTime(to)}` : !planned(t) ? `na ${timers.get(t.after ?? '')?.name}` : from <= now ? 'nu beginnen' : `om ${atTime(from)}` };
		});
	});
	const next = $derived(timers.list.filter((t) => planned(t)).sort((a, b) => beginOf(timers.list, a, now) - beginOf(timers.list, b, now))[0]);
	const wait = $derived(next ? beginOf(timers.list, next, now) - now : 0);
</script>

{#if end !== null && timers.list.length > 1}
	<div class="card plan">
		{#if more}
			<button class="head" onclick={() => (shut = !shut)} aria-expanded={!shut}>
				<span><strong>Alles op tafel om {atTime(end)}</strong>{#if next}<small>{wait <= 0 ? `${next.name}: nu beginnen` : `Over ${clock(wait)} beginnen met ${next.name}`}</small>{/if}</span>
				<svg aria-hidden="true" class={{ shut }} width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M6 15l6-6 6 6" /></svg>
			</button>
		{:else}
			<p><strong>Alles klaar om {atTime(end)}</strong></p>
		{/if}
		{#if rows.length}
			<ul>
				{#each rows as { t, left, width, text } (t.id)}
					<li><span class="nm">{t.name}</span><span class="line"><i class={{ now: active(t), late: overdue(t, now) }} style="left: {left}%; width: {width}%"></i></span><span class="at">{text}</span></li>
				{/each}
			</ul>
		{/if}
	</div>
{/if}

<style>
	.plan { padding: 4px 14px; }
	p { margin: 8px 0; }
	.head { width: 100%; min-height: 48px; display: flex; align-items: center; justify-content: space-between; gap: 12px; padding: 4px 0; border: none; background: none; text-align: left; cursor: pointer; }
	.head span { display: grid; gap: 1px; }
	small { font-size: 13px; color: var(--muted); font-variant-numeric: tabular-nums; }
	.head svg { flex-shrink: 0; color: var(--muted); }
	.shut { transform: rotate(180deg); }
	ul { list-style: none; margin: 0 0 8px; padding: 0; display: grid; gap: 7px; }
	li { display: grid; grid-template-columns: 76px 1fr 82px; align-items: center; gap: 8px; font-size: 13px; }
	.nm { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
	.at { color: var(--muted); text-align: right; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-variant-numeric: tabular-nums; }
	.line { position: relative; height: 10px; border-radius: 5px; background: var(--line); overflow: hidden; }
	i { position: absolute; top: 0; bottom: 0; border-radius: 5px; background: color-mix(in srgb, var(--green) 45%, var(--card)); }
	i.now { background: var(--green); }
	i.late { background: var(--yellow); }
</style>
