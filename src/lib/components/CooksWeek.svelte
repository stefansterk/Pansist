<script lang="ts">
	import { kitchen } from '#lib/kitchen.svelte.js';
	import { friendlyError } from '#lib/auth.svelte.js';
	import { cap, todayISO } from '#lib/format.js';
	import type { MealPlan } from '#lib/types.js';
	import Avatar from './Avatar.svelte';

	/** Wie kookt wanneer, voor de hele week in één overzicht. */
	let { dates, onClose }: { dates: string[]; onClose: () => void } = $props();

	const days = $derived(dates.filter((d) => d >= todayISO()).map((d) => kitchen.plan(d)).filter((p): p is MealPlan => !!p && !p.cooked_at && !p.skipped && (p.kind === 'recept' || p.kind === 'restjes')));
	const empty = $derived(days.filter((p) => !p.cooks.length));
	let busy = $state(false);
	let error = $state('');
	const label = (d: string) => new Date(d + 'T12:00:00').toLocaleDateString('nl-NL', { weekday: 'long', day: 'numeric' });

	async function run(fn: () => Promise<unknown>) {
		busy = true;
		error = '';
		try {
			await fn();
		} catch (e) {
			error = friendlyError(e);
		} finally {
			busy = false;
		}
	}
	const toggle = (p: MealPlan, id: string) => run(() => kitchen.savePlan({ ...p, cooks: p.cooks.includes(id) ? p.cooks.filter((x) => x !== id) : [...p.cooks, id] }));
	const fair = () =>
		run(async () => {
			const picks = kitchen.fairCooks(days.map((p) => p.date));
			for (const p of [...days]) {
				const id = picks.get(p.date);
				if (id) await kitchen.savePlan({ ...p, cooks: [id] });
			}
		});
</script>

<div class="stack">
	{#if days.length}
		<ul class="card list">
			{#each days as p (p.id)}
				<li>
					<div><strong>{cap(label(p.date))}</strong><div class="sub" style="margin: 0">{p.kind === 'restjes' ? 'Restjes' : (kitchen.recipe(p.recipe_id)?.name ?? '')}</div></div>
					<div class="who">
						{#each kitchen.members as m (m.id)}
							<button role="checkbox" aria-checked={p.cooks.includes(m.id)} aria-label={`${m.name} kookt ${label(p.date)}`} class={{ on: p.cooks.includes(m.id) }} onclick={() => toggle(p, m.id)} disabled={busy}><Avatar id={m.id} size={22} />{m.name}</button>
						{/each}
					</div>
				</li>
			{/each}
		</ul>
	{:else}
		<p style="margin: 0">Er staat nog niets gepland. Kies eerst gerechten, dan kun je de koks verdelen.</p>
	{/if}
	{#if error}<div class="error" role="alert">{error}</div>{/if}
	{#if empty.length && kitchen.members.length > 1 && kitchen.helpers.length}<button class="btn" onclick={fair} disabled={busy}>{busy ? 'Bezig…' : 'Lege dagen eerlijk verdelen'}</button>{/if}
	<button class="closes btn primary" onclick={onClose}>Klaar</button>
</div>

<style>
	.list { list-style: none; margin: 0; padding: 2px 14px; }
	li { display: flex; justify-content: space-between; align-items: center; gap: 10px; flex-wrap: wrap; padding: 10px 0; border-top: 1px solid var(--line); }
	li:first-child { border-top: none; }
	.who { display: flex; gap: 6px; flex-wrap: wrap; }
	.who button { display: inline-flex; align-items: center; gap: 7px; min-height: 44px; padding: 0 14px 0 9px; border-radius: 999px; border: 1px solid var(--line); background: var(--card); color: var(--ink); font-size: 14px; cursor: pointer; }
	.who button.on { background: var(--green-soft); border-color: var(--green); color: var(--green-ink); font-weight: 600; }
</style>
