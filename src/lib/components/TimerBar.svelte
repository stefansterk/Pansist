<script lang="ts">
	import { onMount } from 'svelte';
	import { timers } from '#lib/timers.svelte.js';
	import { active, atTime, beginOf, clock, endOf, inOrder, leftOf, overdue, planned, type Timer } from '#lib/timers.js';
	import { toast } from '#lib/toast.svelte.js';
	import { controls } from '#lib/controls.svelte.js';

	/**
	 * De lopende timers als rij klokjes, altijd in beeld. Tik je er een aan, dan komt er één regel boven te staan met de schuif.
	 * In de kookstand onderaan het venster, op de andere pagina's als smalle strook boven de tabbalk.
	 */
	let { sheet = false, onPick }: { /** In de kookstand. */ sheet?: boolean; /** Een klok aangetikt: laat de stap erbij zien. */ onPick?: (t: Timer) => void } = $props();

	/** In de kookstand ligt de balk van de pagina eronder; die doet dan niets. */
	const mine = $derived(sheet || !timers.sheets);
	const now = $derived(timers.now);
	const list = $derived(inOrder(timers.list, now));
	const open = $derived(timers.list.find((t) => t.id === timers.open));
	/** Waar de schuif nu staat, zolang je vasthoudt. */
	let drag = $state(0);
	let holding = $state(false);
	let row: HTMLDivElement | undefined = $state();

	const long = $derived(!!open && open.total > 3600);
	const reach = $derived(long ? 60 : 15);
	const late = $derived(!!open && overdue(open, now));
	/** Wat het wordt als je nu loslaat. */
	const becomes = $derived.by(() => {
		if (!open) return 0;
		const left = leftOf(open, now);
		return left <= 0 ? Math.max(left, drag * 60_000) : Math.max(0, left + drag * 60_000);
	});
	function release() {
		const by = drag;
		drag = 0;
		holding = false;
		if (open && by) timers.shift(open.id, by * 60);
		touch++;
	}

	// De regel met de schuif klapt na een paar tellen vanzelf weer in, maar niet terwijl je hem vasthoudt.
	let touch = $state(0);
	$effect(() => {
		void touch;
		if (!mine || !timers.open || holding) return;
		const t = setTimeout(() => (timers.open = null), 8000);
		return () => clearTimeout(t);
	});
	$effect(() => {
		void timers.open;
		drag = 0;
		holding = false;
	});

	// Is er een klaar, of net gestart, dan schuift die in beeld.
	const look = $derived(timers.open ?? list.find((t) => overdue(t, now))?.id ?? null);
	$effect(() => {
		const el = look && row?.querySelector<HTMLElement>(`[data-id="${CSS.escape(look)}"]`);
		if (el && row) row.scrollTo({ left: el.offsetLeft - (row.clientWidth - el.clientWidth) / 2, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
	});

	const begins = (t: Timer) => Math.max(0, beginOf(timers.list, t, now) - now);
	const parent = (t: Timer) => timers.list.find((x) => x.id === t.after)?.name ?? '';
	const due = (t: Timer) => planned(t) && begins(t) <= 0;
	const face = (t: Timer) => (active(t) ? clock(leftOf(t, now), true) : due(t) ? 'Nu' : planned(t) ? clock(begins(t), true) : clock(t.total * 1000, true));
	const say = (t: Timer) =>
		overdue(t, now) ? `${t.name}: tijd is om` : t.left !== null ? `${t.name}: gepauzeerd op ${clock(leftOf(t, now))}` : active(t) ? `${t.name}: nog ${clock(leftOf(t, now))}` : due(t) ? `${t.name}: nu beginnen` : planned(t) ? `${t.name}: begin over ${clock(begins(t))}` : `${t.name}: begint na ${parent(t)}`;
	const AROUND = 2 * Math.PI * 24;
	const part = (t: Timer) => (active(t) ? Math.max(0, Math.min(1, leftOf(t, now) / (t.total * 1000))) : 0);
	/** Voor wie het scherm laat voorlezen: alleen melden wat er klaar is, niet elke tel. */
	const news = $derived(list.filter((t) => overdue(t, now) || due(t)).map(say).join('. '));

	// Ligt er een ander venster over de balk, dan komt er een melding in dat venster.
	const ended = $derived(list.filter((t) => overdue(t, now)));
	let told: string[] = [];
	$effect(() => {
		const fresh = ended.find((t) => !told.includes(t.id));
		told = ended.map((t) => t.id);
		if (!fresh || sheet || !mine || !document.querySelector('dialog:modal')) return;
		toast.show(`${fresh.name}: tijd is om`, 'ok', 20_000, { label: 'Klaar', run: () => timers.stop(fresh.id) });
	});

	// Op de andere pagina's: ruimte onderaan vrijhouden.
	const shown = $derived(mine && (sheet || list.length > 0 || !!timers.undo));
	$effect(() => {
		if (sheet || !shown) return;
		document.documentElement.classList.add('timing');
		return () => document.documentElement.classList.remove('timing');
	});
	onMount(() => {
		timers.tick();
		if (!sheet) return;
		timers.sheets++;
		return () => timers.sheets--;
	});
</script>

{#if shown}
	<div class={['tb', sheet ? 'savebar' : 'page', controls.left && 'left']} role="group" aria-label="Timers">
		<p class="sr-only" role="status">{news}</p>
		<div class="in">
		{#if timers.undo}
			<div class="undo"><span>{timers.undo.text}</span><button onclick={() => { timers.back(); touch++; }}>Ongedaan maken</button></div>
		{/if}
		{#if open}
			<div class="panel" role="group" aria-label={open.name}>
				<div class="top">
					{#if active(open)}
						<strong class={{ late }}>{clock(holding && drag ? becomes : leftOf(open, now))}</strong>
						<span class="what"><b>{open.name}</b><small>{holding && drag ? `${drag > 0 ? '+' : '−'}${Math.abs(drag)} min` : late ? 'tijd is om' : open.left !== null ? 'gepauzeerd' : `klaar om ${atTime(endOf(timers.list, open, now))}`}</small></span>
						{#if !late}<button class="rb" onclick={() => { timers.pause(open.id); touch++; }} aria-label={open.left !== null ? 'Verder' : 'Pauze'}>
							<svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="currentColor">{#if open.left !== null}<path d="M8 5v14l11-7z" />{:else}<path d="M7 5h3.5v14H7zM13.5 5H17v14h-3.5z" />{/if}</svg>
						</button>{/if}
						<button class="rb ok" onclick={() => timers.stop(open.id)} aria-label="{open.name} klaar">
							<svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12.5l4.5 4.5L19 7.5" /></svg>
						</button>
					{:else}
						<span class="what wide"><b>{open.name}, {clock(open.total * 1000)}</b><small>{due(open) ? 'Nu beginnen' : planned(open) ? `Begin over ${clock(begins(open))}, om ${atTime(now + begins(open))}` : `Begint vanzelf na ${parent(open)}`}</small></span>
						<button class="tx" onclick={() => timers.stop(open.id)}>Weg</button>
						<button class="tx go" onclick={() => { timers.begin(open.id); touch++; }}>Nu starten</button>
					{/if}
				</div>
				{#if active(open)}
					<div class="slide">
						<span aria-hidden="true">−{reach}</span>
						<div class="track">
							<i class="mid"></i><i class="fill" style="left: {50 + Math.min(0, drag / reach) * 50}%; width: {(Math.abs(drag) / reach) * 50}%"></i>
							<input type="range" min={-reach} max={reach} step={long ? 5 : 1} bind:value={drag} oninput={() => (holding = true)} onchange={release} onpointerdown={() => (holding = true)} onpointerup={() => { if (!drag) release(); }} onpointercancel={() => { drag = 0; release(); }} aria-label="Tijd erbij of eraf" aria-valuetext="{drag > 0 ? '+' : ''}{drag} minuten, wordt {clock(becomes)}" />
						</div>
						<span aria-hidden="true">+{reach}</span>
					</div>
				{/if}
			</div>
		{/if}
		{#if sheet || list.length}<div class="base">
			<div class="row" bind:this={row}>
				{#each list as t (t.id)}
					<button class={['clock', overdue(t, now) && 'late', t.left !== null && 'paused', !active(t) && 'later', due(t) && 'due', timers.open === t.id && 'on']} data-id={t.id} aria-label={say(t)} aria-expanded={timers.open === t.id} onclick={() => { timers.tap(t.id); if (timers.open) onPick?.(t); }}>
						<span class="ring"><svg aria-hidden="true" viewBox="0 0 54 54"><circle cx="27" cy="27" r="24" class="bg" />{#if active(t) && !overdue(t, now)}<circle cx="27" cy="27" r="24" class="fg" stroke-dasharray="{part(t) * AROUND} {AROUND}" transform="rotate(-90 27 27)" />{/if}</svg><span class="num">{face(t)}</span></span>
						<span class="nm">{t.name}</span>
					</button>
				{:else}
					{#if sheet}<p class="none">Tik bij een stap op de tijd, of zet zelf een timer.</p>{/if}
				{/each}
			</div>
			{#if sheet}
				<button class="clock plus" onclick={() => timers.own()} aria-label="Eigen timer van 5 minuten">
					<span class="ring"><svg aria-hidden="true" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><path d="M12 5v14M5 12h14" /></svg></span>
					<span class="nm">Timer</span>
				</button>
			{/if}
		</div>{/if}
		</div>
	</div>
{/if}

<style>
	.tb { display: block; padding-top: 8px; padding-bottom: calc(env(safe-area-inset-bottom) + 10px); z-index: 5; }
	.page { position: fixed; left: 0; right: 0; bottom: calc(var(--tabbar) + var(--dock) + env(safe-area-inset-bottom)); z-index: 9; padding: 5px max(12px, env(safe-area-inset-right)) 5px max(12px, env(safe-area-inset-left)); background: var(--bg); border-top: 1px solid var(--line); }
	:global(.typing) .page { display: none; }
	.in { max-width: 536px; margin: 0 auto; }
	.base { display: flex; align-items: flex-start; gap: 4px; }
	.left .base { flex-direction: row-reverse; }
	.row { position: relative; flex: 1; min-width: 0; display: flex; gap: 4px; overflow-x: auto; scrollbar-width: none; overscroll-behavior-x: contain; }
	.row::-webkit-scrollbar { display: none; }
	.none { margin: 0; align-self: center; font-size: 14px; line-height: 1.4; color: var(--muted); }

	.clock { flex: 0 0 62px; display: grid; justify-items: center; gap: 3px; padding: 0; border: none; background: none; color: var(--ink); cursor: pointer; }
	.ring { position: relative; width: 54px; height: 54px; display: grid; place-items: center; border-radius: 50%; }
	.ring svg { grid-area: 1 / 1; }
	.num { grid-area: 1 / 1; font-size: 14px; font-weight: 700; font-variant-numeric: tabular-nums; letter-spacing: -0.02em; }
	.nm { max-width: 62px; font-size: 12px; line-height: 1.2; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
	circle { fill: none; stroke-width: 4; }
	.bg { stroke: var(--line); }
	.fg { stroke: var(--green); stroke-linecap: round; }
	.on .ring { background: var(--green-soft); }
	.on .nm { font-weight: 700; }
	.paused .fg { stroke: var(--muted); }
	.paused .num { opacity: 0.6; }
	.later .bg { stroke: var(--muted); stroke-width: 2; stroke-dasharray: 4 4.4; }
	.later .num, .later .nm { color: var(--muted); }
	.due .bg { stroke: var(--green); stroke-width: 3; }
	.due .num, .due .nm { color: var(--green-ink); font-weight: 700; }
	.late .ring { background: var(--yellow); }
	.late .bg { stroke: var(--yellow); }
	.late .num { color: #13251d; }
	.late .nm { font-weight: 700; }
	.late.on .ring { box-shadow: inset 0 0 0 3px #13251d; }
	.plus .ring { border: 1px solid var(--line); background: var(--card); }

	.undo { display: flex; align-items: center; justify-content: space-between; gap: 12px; min-height: 40px; margin-bottom: 6px; padding: 0 6px 0 14px; border-radius: 12px; background: var(--ink); color: var(--bg); font-size: 14px; }
	.undo button { min-height: 40px; padding: 0 8px; border: none; background: none; color: inherit; font-weight: 700; text-decoration: underline; cursor: pointer; flex-shrink: 0; }

	.panel { margin-bottom: 8px; }
	.top { display: flex; align-items: center; gap: 10px; min-height: 48px; }
	.top strong { font-size: 30px; line-height: 1; font-variant-numeric: tabular-nums; letter-spacing: -0.03em; }
	.top strong.late { padding: 4px 8px; margin: 0 0 0 -2px; border-radius: 10px; background: var(--yellow); color: #13251d; }
	.what { flex: 1; min-width: 0; display: grid; line-height: 1.3; }
	.what b { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
	.what small { font-size: 13px; color: var(--muted); font-variant-numeric: tabular-nums; }
	.rb { width: 46px; height: 46px; flex-shrink: 0; display: grid; place-items: center; padding: 0; border: 1px solid var(--line); border-radius: 50%; background: var(--card); color: var(--ink); cursor: pointer; }
	.rb.ok { background: var(--green); border-color: var(--green); color: #fff; }
	.tx { min-height: 46px; padding: 0 14px; flex-shrink: 0; border: 1px solid var(--line); border-radius: 12px; background: var(--card); color: var(--ink); font-weight: 600; cursor: pointer; }
	.tx.go { background: var(--green); border-color: var(--green); color: #fff; }
	@media (prefers-color-scheme: dark) { .rb.ok, .tx.go { color: #0d1f16; } }

	.slide { display: flex; align-items: center; gap: 8px; }
	.slide span { width: 28px; font-size: 13px; color: var(--muted); text-align: center; font-variant-numeric: tabular-nums; }
	.track { position: relative; flex: 1; height: 44px; }
	.track::before { content: ''; position: absolute; left: 0; right: 0; top: 19px; height: 6px; border-radius: 3px; background: var(--line); }
	.mid { position: absolute; left: calc(50% - 1px); top: 12px; width: 2px; height: 20px; background: var(--muted); }
	.fill { position: absolute; top: 19px; height: 6px; background: var(--green); }
	.track input { position: absolute; inset: 0 -14px; width: calc(100% + 28px); height: 44px; margin: 0; appearance: none; background: none; cursor: pointer; touch-action: none; }
	.track input::-webkit-slider-thumb { appearance: none; width: 28px; height: 28px; border-radius: 50%; border: 3px solid var(--card); background: var(--green); box-shadow: 0 1px 5px rgb(0 0 0 / 0.35); }
	.track input::-moz-range-thumb { width: 22px; height: 22px; border-radius: 50%; border: 3px solid var(--card); background: var(--green); box-shadow: 0 1px 5px rgb(0 0 0 / 0.35); }

	/* Op de andere pagina's: naam en tijd op één regel. */
	.page .clock { flex: 0 0 auto; display: flex; align-items: center; gap: 6px; min-height: 44px; padding: 0 12px; border: 1px solid var(--line); border-radius: 22px; background: var(--card); }
	.page .ring { width: auto; height: auto; background: none; order: 2; box-shadow: none; }
	.page .ring svg { display: none; }
	.page .nm { font-size: 14px; max-width: 110px; }
	.page .on { border-color: var(--green); background: var(--green-soft); }
	.page .late, .page .late.on { background: var(--yellow); border-color: var(--yellow); color: #13251d; }
	.page .later { border-style: dashed; }
	.page .due { border-color: var(--green); }
	/* Telefoon gekanteld: weinig hoogte, dus ook daar op één regel. */
	@media (max-height: 480px) {
		.tb { padding-top: 5px; padding-bottom: calc(env(safe-area-inset-bottom) + 5px); }
		.savebar .in { max-width: none; }
		.savebar .clock { flex: 0 0 auto; display: flex; align-items: center; gap: 6px; min-height: 40px; padding: 0 12px; border: 1px solid var(--line); border-radius: 20px; background: var(--card); }
		.savebar .ring { width: auto; height: auto; background: none; border: none; order: 2; box-shadow: none; }
		.savebar .clock:not(.plus) .ring svg { display: none; }
		.savebar .on { border-color: var(--green); background: var(--green-soft); }
		.savebar .late, .savebar .late.on { background: var(--yellow); border-color: var(--yellow); color: #13251d; }
		.savebar .later { border-style: dashed; }
		.panel { display: flex; align-items: center; gap: 16px; margin-bottom: 2px; }
		.top { flex: 1; min-width: 0; }
		.slide { flex: 1; }
	}
</style>
