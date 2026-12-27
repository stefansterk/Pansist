<script lang="ts">
	let { showTitle = true }: { showTitle?: boolean } = $props();
	import { auth, friendlyError } from '#lib/auth.svelte.js';
	import { kitchen } from '#lib/kitchen.svelte.js';
	import { toast } from '#lib/toast.svelte.js';
	import { pantry } from '#lib/pantry.svelte.js';
	import Sheet from './Sheet.svelte';
	import AllergenCheck from './AllergenCheck.svelte';

	$effect(() => {
		if (auth.member) {
			kitchen.load();
			pantry.load();
		}
	});
	const foods = $derived(pantry.products.filter((p) => p.category !== 'huishouden'));
	const missing = $derived(pantry.allergensMissing.length);
	let checkOpen = $state(false);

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
	let drafts = $state({ allergies: '', avoid: '' });
	const groups: { kind: 'allergies' | 'avoid'; label: string; ph: string }[] = [
		{ kind: 'allergies', label: 'Allergieën', ph: 'Bijv. pinda, noten, gluten' },
		{ kind: 'avoid', label: 'Eten we liever niet', ph: 'Bijv. koriander, spruitjes' }
	];
	function addWord(kind: 'allergies' | 'avoid', e: SubmitEvent) {
		e.preventDefault();
		const w = drafts[kind].trim().toLowerCase().slice(0, 40);
		if (!w || p[kind].includes(w)) return;
		set({ [kind]: [...p[kind], w] });
		drafts[kind] = '';
	}
	const COMMON = ['gluten', 'lactose', 'noten', 'pinda', 'ei', 'soja', 'vis', 'schaaldieren', 'sesam', 'selderij', 'mosterd'];
	const removeWord = (kind: 'allergies' | 'avoid', w: string) => set({ [kind]: p[kind].filter((x) => x !== w) });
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
		<div><div class="lbl">Niet herhalen binnen</div><div class="sub" style="margin: 0">Daarna mag een gerecht weer in de voorstellen. Eerder alleen als er niets anders is</div></div>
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
		<div><div class="lbl">Liever volkoren</div><div class="sub" style="margin: 0">Volkoren pasta, brood en zilvervliesrijst gaan voor</div></div>
		<input type="checkbox" class="toggle" checked={p.prefer_wholegrain} onchange={(e) => set({ prefer_wholegrain: e.currentTarget.checked })} disabled={busy} />
	</label>
	<label class="row">
		<div><div class="lbl">Week vullen kiest een kok</div><div class="sub" style="margin: 0">Eerlijk verdeeld. Wie meedoet, stel je in bij Huishouden</div></div>
		<input type="checkbox" class="toggle" checked={p.auto_cook} onchange={(e) => set({ auto_cook: e.currentTarget.checked })} disabled={busy} />
	</label>
	<div class="row">
		<div><div class="lbl">Restjes in de koelkast</div><div class="sub" style="margin: 0">Zo lang blijven ze goed; de vriezer is 90 dagen</div></div>
		<div class="step">
			<button class="btn" onclick={() => set({ fridge_days: Math.max(1, p.fridge_days - 1) })} disabled={busy} aria-label="Eén dag korter">−</button>
			<output>{p.fridge_days} d</output>
			<button class="btn" onclick={() => set({ fridge_days: Math.min(7, p.fridge_days + 1) })} disabled={busy} aria-label="Eén dag langer">+</button>
		</div>
	</div>
	<div class="row wk">
		<div><div class="lbl">Weekoverzicht</div></div>
		<div class="seg" role="group" aria-label="Weekoverzicht">
			<button class={{ on: p.week_start === 'vandaag' }} aria-pressed={p.week_start === 'vandaag'} onclick={() => set({ week_start: 'vandaag' })} disabled={busy}>Vanaf vandaag</button>
			<button class={{ on: p.week_start === 'maandag' }} aria-pressed={p.week_start === 'maandag'} onclick={() => set({ week_start: 'maandag' })} disabled={busy}>Ma t/m zo</button>
		</div>
	</div>
	<label class="row">
		<div><div class="lbl">Etenstijd</div><div class="sub" style="margin: 0">Voor de agenda</div></div>
		<input type="time" class="input time" value={p.dinner_time.slice(0, 5)} onchange={(e) => e.currentTarget.value && set({ dinner_time: e.currentTarget.value })} disabled={busy} />
	</label>
	<div class="row">
		<div><div class="lbl">Eten duurt</div><div class="sub" style="margin: 0">Zo lang staat het in de agenda</div></div>
		<div class="step">
			<button class="btn" onclick={() => set({ dinner_minutes: Math.max(15, p.dinner_minutes - 15) })} disabled={busy} aria-label="Een kwartier korter eten">−</button>
			<output>{p.dinner_minutes} min</output>
			<button class="btn" onclick={() => set({ dinner_minutes: Math.min(300, p.dinner_minutes + 15) })} disabled={busy} aria-label="Een kwartier langer eten">+</button>
		</div>
	</div>
</section>

<section class="card stack" aria-labelledby="allergie">
	<h2 id="allergie">Allergieën en niet eten</h2>
	<p class="sub" style="margin: 0">Geldt voor het hele huishouden. Gerechten met deze ingrediënten worden niet voorgesteld en krijgen een waarschuwing. Je eigen AI krijgt dit ook te zien.</p>
	{#each groups as { kind, label, ph } (kind)}
		<div class="words">
			<div class="lbl">{label}</div>
			<div class="tags">
				{#each p[kind] as w (w)}
					<button class={['tag', kind === 'allergies' && 'al']} onclick={() => removeWord(kind, w)} disabled={busy} aria-label={`${w} weghalen`}>{w} <span aria-hidden="true">×</span></button>
				{:else}
					<span class="sub" style="margin: 0">Nog niets</span>
				{/each}
			</div>
			{#if kind === 'allergies'}
				<div class="tags" role="group" aria-label="Veelvoorkomende allergieën">
					{#each COMMON.filter((w) => !p.allergies.includes(w)) as w (w)}<button class="tag" onclick={() => set({ allergies: [...p.allergies, w] })} disabled={busy} aria-label={`${w} toevoegen`}>+ {w}</button>{/each}
				</div>
			{/if}
			<form class="add" onsubmit={(e) => addWord(kind, e)}>
				<input class="input" placeholder={ph} bind:value={drafts[kind]} maxlength="40" aria-label={`${label} toevoegen`} />
				<button class="btn" disabled={busy}>Toevoegen</button>
			</form>
		</div>
	{/each}
	<label class="row">
		<div><div class="lbl">Sporen tellen mee</div><div class="sub" style="margin: 0">"Kan sporen bevatten van" geeft dan dezelfde waarschuwing als wanneer het erin zit</div></div>
		<input type="checkbox" class="toggle" checked={p.traces_count} onchange={(e) => set({ traces_count: e.currentTarget.checked })} disabled={busy} />
	</label>
	{#if foods.length}
		<div class="row">
			<div><div class="lbl">Allergenen van je producten</div><div class="sub" style="margin: 0">{missing ? `Bij ${missing} van de ${foods.length} nog niet ingevuld` : `Bij alle ${foods.length} ingevuld`}</div></div>
			{#if missing}<button class="btn" onclick={() => (checkOpen = true)}>Ophalen en nakijken</button>{/if}
		</div>
	{/if}
</section>

<Sheet bind:open={checkOpen} title="Allergenen nakijken">
	{#if checkOpen}<AllergenCheck onClose={() => (checkOpen = false)} />{/if}
</Sheet>

<style>
	.words { display: grid; gap: 8px; padding-top: 10px; border-top: 1px solid var(--line); }
	.tags { display: flex; flex-wrap: wrap; gap: 6px; }
	.tag { min-height: 32px; padding: 0 10px; border-radius: 999px; border: 1px solid var(--line); background: var(--bg); color: var(--ink); font: inherit; font-size: 14px; cursor: pointer; }
	.tag.al { background: #fdebd9; border-color: transparent; color: #8a5300; font-weight: 600; }
	.add { display: grid; grid-template-columns: 1fr auto; gap: 8px; }
	.row { display: flex; justify-content: space-between; align-items: center; gap: 12px; padding-top: 10px; border-top: 1px solid var(--line); }
	.row:first-of-type { border-top: none; padding-top: 0; }
	.lbl { font-weight: 600; }
	.step { display: grid; grid-template-columns: 40px minmax(44px, auto) 40px; align-items: center; gap: 4px; flex-shrink: 0; }
	.step .btn { min-height: 38px; padding: 0; font-size: 18px; }
	.step output { text-align: center; font-weight: 600; }
	.wk { flex-wrap: wrap; }
	.seg { display: grid; grid-template-columns: 1fr 1fr; gap: 3px; background: var(--bg); border: 1px solid var(--line); border-radius: 12px; padding: 3px; }
	.seg button { min-height: 38px; padding: 0 12px; border: none; border-radius: 9px; background: none; color: var(--ink); font-size: 14px; cursor: pointer; }
	.seg button.on { background: var(--green); color: #fff; font-weight: 600; }
	@media (prefers-color-scheme: dark) { .seg button.on { color: #0d1f16; } }
	.toggle { width: 22px; height: 22px; accent-color: var(--green); flex-shrink: 0; }
	.time { width: 130px; min-height: 42px; flex-shrink: 0; }
</style>
