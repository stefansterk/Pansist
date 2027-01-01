<script lang="ts">
	import { resolve } from '$app/paths';
	import { friendlyError } from '#lib/auth.svelte.js';
	import { kitchen } from '#lib/kitchen.svelte.js';
	import { isAH, pantry } from '#lib/pantry.svelte.js';
	import { toast } from '#lib/toast.svelte.js';

	/** De paar instellingen die je bij de week of de lijst het meest aanpast. Alles staat ook gewoon in Meer. */
	let { kind }: { kind: 'week' | 'lijst' } = $props();

	let busy = $state(false);
	const p = $derived(kitchen.prefs);
	const ah = $derived(pantry.stores.find((s) => isAH(s)));
	async function run(fn: () => Promise<unknown>) {
		busy = true;
		try {
			await fn();
		} catch (e) {
			toast.show(friendlyError(e), 'warn');
		} finally {
			busy = false;
		}
	}
	const set = (patch: Parameters<typeof kitchen.saveSettings>[0]) => run(() => kitchen.saveSettings(patch));
	const days = (n: number) => `${n} ${n === 1 ? 'dag' : 'dagen'}`;
	const BIO = [['niet', 'Niet'], ['vers', 'Groente en zuivel'], ['altijd', 'Waar mogelijk']] as const;
</script>

{#snippet stepper(label: string, value: string, less: () => void, more: () => void)}
	<div class="row">
		<span class="lbl">{label}</span>
		<div class="step">
			<button class="pm" onclick={less} disabled={busy} aria-label={`${label}: minder`}>−</button>
			<output>{value}</output>
			<button class="pm" onclick={more} disabled={busy} aria-label={`${label}: meer`}>+</button>
		</div>
	</div>
{/snippet}
{#snippet toggle(label: string, sub: string, on: boolean, change: (v: boolean) => void)}
	<label class="row"><span><span class="lbl">{label}</span>{#if sub}<span class="sub">{sub}</span>{/if}</span><input type="checkbox" checked={on} onchange={(e) => change(e.currentTarget.checked)} disabled={busy} /></label>
{/snippet}

<div class="stack">
	<div class="card rows">
		{#if kind === 'week'}
			{@render stepper('Vega-dagen per week', `${p.veg_target}`, () => set({ veg_target: Math.max(0, p.veg_target - 1) }), () => set({ veg_target: Math.min(7, p.veg_target + 1) }))}
			{@render stepper('Niet herhalen binnen', days(p.no_repeat_days), () => set({ no_repeat_days: Math.max(0, p.no_repeat_days - 1) }), () => set({ no_repeat_days: Math.min(60, p.no_repeat_days + 1) }))}
			{@render toggle('Doordeweeks liever snel', 'Ma t/m do, tot 30 minuten', p.quick_weekdays, (v) => set({ quick_weekdays: v }))}
			<div class="row col">
				<span class="lbl">Weekoverzicht</span>
				<div class="seg" role="group" aria-label="Weekoverzicht">
					<button class={{ on: p.week_start === 'vandaag' }} aria-pressed={p.week_start === 'vandaag'} onclick={() => set({ week_start: 'vandaag' })} disabled={busy}>Vanaf vandaag</button>
					<button class={{ on: p.week_start === 'maandag' }} aria-pressed={p.week_start === 'maandag'} onclick={() => set({ week_start: 'maandag' })} disabled={busy}>Ma t/m zo</button>
				</div>
			</div>
		{:else}
			{@render stepper('Boodschappen voor', days(p.horizon_days), () => set({ horizon_days: Math.max(1, p.horizon_days - 1) }), () => set({ horizon_days: Math.min(14, p.horizon_days + 1) }))}
			<div class="row col">
				<span class="lbl">Biologisch kopen</span>
				<div class="seg" role="group" aria-label="Biologisch kopen">
					{#each BIO as [id, label] (id)}<button class={{ on: p.bio_mode === id }} aria-pressed={p.bio_mode === id} onclick={() => set({ bio_mode: id })} disabled={busy}>{label}</button>{/each}
				</div>
			</div>
			{#if kitchen.pricesOn}{@render toggle('Prijs vragen bij afvinken', '', p.price_on_check, (v) => set({ price_on_check: v }))}{/if}
			{#if ah && kitchen.pricesOn}{@render toggle('Mijn AH Premium', '10% korting op biologisch en AH Terra', (ah.bio_discount ?? 0) > 0, (v) => run(() => pantry.saveStore({ ...ah, bio_discount: v ? 10 : 0 })))}{/if}
		{/if}
	</div>
	<nav class="card rows" aria-label="Meer instellingen">
		{#if kind === 'week'}
			<a class="row" href={resolve('/meer/planning')}>Alles over koken en allergieën <span aria-hidden="true">›</span></a>
		{:else}
			<a class="row" href={resolve('/meer/winkels')}>Winkels en bezorging <span aria-hidden="true">›</span></a>
			{#if kitchen.pricesOn}<a class="row" href={resolve('/meer/aanbiedingen')}>Aanbiedingen <span aria-hidden="true">›</span></a>{/if}
		{/if}
	</nav>
	<p class="sub" style="margin: 0">Geldt voor het hele huishouden.</p>
</div>

<style>
	.rows { padding: 0 14px; }
	.row { min-height: 60px; padding: 8px 0; display: flex; align-items: center; justify-content: space-between; gap: 12px; }
	.row + .row { border-top: 1px solid var(--line); }
	.row.col { flex-direction: column; align-items: stretch; gap: 8px; padding-bottom: 12px; }
	.lbl { font-weight: 600; }
	.sub { display: block; margin: 0; }
	a.row { min-height: 52px; color: var(--green-ink); font-weight: 600; text-decoration: none; }
	a.row span { color: var(--muted); }
	.step { display: grid; grid-template-columns: 44px minmax(56px, auto) 44px; align-items: center; gap: 4px; flex-shrink: 0; }
	.step output { text-align: center; font-weight: 600; white-space: nowrap; }
	input { width: 24px; height: 24px; accent-color: var(--green); flex-shrink: 0; }
	.seg { display: grid; grid-auto-flow: column; grid-auto-columns: 1fr; gap: 3px; background: var(--bg); border: 1px solid var(--line); border-radius: 12px; padding: 3px; }
	.seg button { min-height: 44px; padding: 0 6px; border: none; border-radius: 9px; background: none; color: var(--ink); font: inherit; font-size: 14px; line-height: 1.2; cursor: pointer; }
	.seg button.on { background: var(--green); color: #fff; font-weight: 600; }
	@media (prefers-color-scheme: dark) { .seg button.on { color: #0d1f16; } }
</style>
