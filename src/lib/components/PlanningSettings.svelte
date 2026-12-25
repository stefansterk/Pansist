<script lang="ts">
	let { showTitle = true }: { showTitle?: boolean } = $props();
	import { auth, friendlyError } from '#lib/auth.svelte.js';
	import { kitchen } from '#lib/kitchen.svelte.js';
	import { toast } from '#lib/toast.svelte.js';

	$effect(() => {
		if (auth.member) kitchen.load();
	});

	let busy = $state(false);
	async function set(patch: Parameters<typeof kitchen.saveSettings>[0]) {
		busy = true;
		try {
			await kitchen.saveSettings(patch);
		} catch (e) {
			toast.show(friendlyError(e), 'warn');
		} finally {
			busy = false;
		}
	}
	const p = $derived(kitchen.prefs);
</script>

<section class="card stack" aria-labelledby="planning">
	<h2 id="planning" class={{ "sr-only": !showTitle }}>Koken en planning</h2>
	<div class="row">
		<div><div class="lbl">Vega-dagen per week</div><div class="sub" style="margin: 0">Voorstellen houden hier rekening mee</div></div>
		<div class="step">
			<button class="btn" onclick={() => set({ veg_target: Math.max(0, p.veg_target - 1) })} disabled={busy} aria-label="Eén vega-dag minder">−</button>
			<output>{p.veg_target}</output>
			<button class="btn" onclick={() => set({ veg_target: Math.min(7, p.veg_target + 1) })} disabled={busy} aria-label="Eén vega-dag meer">+</button>
		</div>
	</div>
	<div class="row">
		<div><div class="lbl">Niet herhalen binnen</div><div class="sub" style="margin: 0">Hetzelfde gerecht niet vaker voorstellen</div></div>
		<div class="step">
			<button class="btn" onclick={() => set({ no_repeat_days: Math.max(0, p.no_repeat_days - 1) })} disabled={busy} aria-label="Eén dag minder">−</button>
			<output>{p.no_repeat_days} d</output>
			<button class="btn" onclick={() => set({ no_repeat_days: Math.min(60, p.no_repeat_days + 1) })} disabled={busy} aria-label="Eén dag meer">+</button>
		</div>
	</div>
	<label class="row">
		<div><div class="lbl">Doordeweeks liever snel</div><div class="sub" style="margin: 0">Ma t/m do gerechten tot 30 minuten voorstellen</div></div>
		<input type="checkbox" class="toggle" checked={p.quick_weekdays} onchange={(e) => set({ quick_weekdays: e.currentTarget.checked })} disabled={busy} />
	</label>
	<label class="row">
		<div><div class="lbl">Etenstijd</div><div class="sub" style="margin: 0">Voor de agenda</div></div>
		<input type="time" class="input time" value={p.dinner_time.slice(0, 5)} onchange={(e) => e.currentTarget.value && set({ dinner_time: e.currentTarget.value })} disabled={busy} />
	</label>
</section>

<style>
	.row { display: flex; justify-content: space-between; align-items: center; gap: 12px; padding-top: 10px; border-top: 1px solid var(--line); }
	.row:first-of-type { border-top: none; padding-top: 0; }
	.lbl { font-weight: 600; }
	.step { display: grid; grid-template-columns: 40px 44px 40px; align-items: center; gap: 4px; flex-shrink: 0; }
	.step .btn { min-height: 38px; padding: 0; font-size: 18px; }
	.step output { text-align: center; font-weight: 600; }
	.toggle { width: 22px; height: 22px; accent-color: var(--green); flex-shrink: 0; }
	.time { width: 130px; min-height: 42px; flex-shrink: 0; }
</style>
