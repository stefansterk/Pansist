<script lang="ts">
	import { onMount } from 'svelte';
	import { auth, friendlyError } from '#lib/auth.svelte.js';
	import { pantry } from '#lib/pantry.svelte.js';
	import { toast } from '#lib/toast.svelte.js';
	import { dayOf, daysUntil, fmtEuro, todayISO } from '#lib/format.js';
	import { offerTerms } from '#lib/offers.js';
	import { tracksOf, type Track } from '#lib/priceHistory.js';
	import type { Price, Product } from '#lib/types.js';

	/** Hoe de prijs liep: per winkel een lijn, allemaal op dezelfde schaal, en daaronder elke prijs die is ingevuld. */
	let { product }: { product: Product } = $props();

	onMount(() => { pantry.loadOlder(product.id).catch(() => {}); });

	const today = todayISO();
	const all = $derived(pantry.historyOf(product.id));
	const weighed = $derived(pantry.isWeighed(product));
	const say = (n: number) => (weighed ? fmtEuro((n / product.pack) * 1000) : fmtEuro(n));
	const nameOf = (id: string | null) => pantry.store(id)?.name ?? 'Onbekende winkel';
	const label = (day: string) => (day === today ? 'vandaag' : new Date(day + 'T12:00:00').toLocaleDateString('nl-NL', { day: 'numeric', month: 'short', year: daysUntil(day) < -300 ? 'numeric' : undefined }));

	/** Vaste winkel eerst, daarna waar de meeste prijzen van zijn. Wat nog moet beginnen, staat er niet in. */
	const tracks = $derived(
		tracksOf(all)
			.map((t) => ({ ...t, deals: t.deals.filter((d) => d.from <= today) }))
			.filter((t) => t.points.length + t.deals.length > 0)
			.sort((a, b) => Number(b.store_id === product.store_id) - Number(a.store_id === product.store_id) || b.points.length + b.deals.length - a.points.length - a.deals.length)
	);
	const days = $derived([...new Set(tracks.flatMap((t) => [...t.points.map((x) => x.day), ...t.deals.map((x) => x.from)]))].sort());
	const first = $derived(days[0] ?? today);

	// ---------- tekenen ----------
	const H = 52;
	const PAD = 8;
	let w = $state(300);
	const no = (day: string) => Date.parse(day + 'T12:00:00Z') / 86400000;
	const x = (day: string) => PAD + ((no(day > today ? today : day) - no(first)) / Math.max(1, no(today) - no(first))) * (w - 2 * PAD);
	const range = $derived.by(() => {
		const l = tracks.flatMap((t) => [...t.points, ...t.deals].map((p) => p.price));
		const [lo, hi] = [Math.min(...l), Math.max(...l)];
		// Een paar cent verschil moet er niet uitzien als een sprong.
		const room = Math.max(hi - lo, hi * 0.12);
		return { lo: (hi + lo - room) / 2, room };
	});
	const y = (n: number) => H - PAD - ((n - range.lo) / range.room) * (H - 2 * PAD);
	const line = (t: Track) => t.points.map((p, i) => (i ? `H${x(p.day)}V${y(p.price)}` : `M${x(p.day)} ${y(p.price)}`)).join('');

	const rest = (t: Track) => { const end = t.points.at(-1); return end ? `M${x(end.day)} ${y(end.price)}H${w - PAD}` : ''; };

	/** Van wat naar wat, in woorden. */
	function summary(t: Track) {
		const l = t.points.map((p) => p.price);
		if (!l.length) return '';
		const [lo, hi] = [Math.min(...l), Math.max(...l)];
		if (hi - lo < 0.005) return l.length > 1 ? `steeds ${say(lo)}` : say(lo);
		return `${say(lo)} tot ${say(hi)}`;
	}
	const cheapest = (t: Track) => (t.deals.length ? t.deals.reduce((a, b) => (b.price <= a.price ? b : a)) : null);

	// ---------- aanwijzen ----------
	let picked = $state<{ track: Track; day: string; text: string; price: number } | null>(null);
	function point(e: PointerEvent & { currentTarget: Element }, t: Track) {
		const px = e.clientX - e.currentTarget.getBoundingClientRect().left;
		const marks = [
			...t.points.map((p) => ({ day: p.day, price: p.price, text: 'gewone prijs' })),
			...t.deals.map((d) => ({ day: d.from, price: d.price, text: offerTerms(d.pr, d.from) }))
		];
		const hit = marks.reduce((a, b) => (Math.abs(x(b.day) - px) < Math.abs(x(a.day) - px) ? b : a));
		picked = { track: t, ...hit };
	}

	// ---------- alle prijzen ----------
	let open = $state(false);
	let error = $state('');
	async function remove(pr: Price) {
		error = '';
		picked = null;
		try {
			const undo = await pantry.removePrice(pr);
			toast.show(`Prijs van ${say(pr.price)} weggehaald`, 'ok', 6000, { label: 'Ongedaan maken', run: () => { undo().catch((e) => toast.show(friendlyError(e), 'warn')); } });
		} catch (e) {
			error = friendlyError(e);
		}
	}
</script>

{#if all.length}
	<div class="hist">
		<h3>Prijsverloop{weighed ? ' per kilo' : ''}</h3>
		{#if days.length > 1}
			<div class="box" data-geen-veeg>
				{#each tracks as t (`${t.store_id}|${t.organic}`)}
					{const low = $derived(cheapest(t))}
					{const on = $derived(picked && picked.track.store_id === t.store_id && picked.track.organic === t.organic ? picked : null)}
					<div class="track">
						<div class="cap"><span class="nm">{nameOf(t.store_id)}{#if t.organic}<span class="bio">bio</span>{/if}</span><span class="say">{on ? `${label(on.day)}: ${say(on.price)}` : summary(t)}</span></div>
						<!-- svelte-ignore a11y_no_static_element_interactions -->
						<div class="plot" bind:clientWidth={w} onpointerdown={(e) => point(e, t)} onpointermove={(e) => (e.pointerType === 'mouse' || e.buttons) && point(e, t)} onpointerleave={(e) => { if (e.pointerType === 'mouse') picked = null; }}>
							<svg width={w} height={H} viewBox={`0 0 ${w} ${H}`} role="img" aria-label={`${nameOf(t.store_id)}${t.organic ? ' biologisch' : ''}: ${summary(t) || 'alleen aanbiedingen'}${low ? `, laagste aanbieding ${say(low.price)}` : ''}`}>
								{#if on}<line class="hair" x1={x(on.day)} x2={x(on.day)} y1="0" y2={H} />{/if}
								{#if t.points.length}
									<!-- Na de laatste keer kijken weten we het niet zeker: gestreept. -->
									<path class="guess" d={rest(t)} />
									<path class="line" d={line(t)} />
									{#each t.points as p (p.id)}<circle class="pt" cx={x(p.day)} cy={y(p.price)} r="3" />{/each}
								{/if}
								{#each t.deals as d (d.id)}<line class="deal" x1={x(d.from)} x2={Math.max(x(d.until), x(d.from) + 0.01)} y1={y(d.price)} y2={y(d.price)} />{/each}
							</svg>
						</div>
						<div class="low">{on ? on.text : low ? `laagste aanbieding ${say(low.price)}, ${label(low.from)}` : ''}</div>
					</div>
				{/each}
				<div class="axis"><span>{label(first)}</span><span>vandaag</span></div>
				{#if tracks.some((t) => t.deals.length)}<div class="key"><span><i class="k1"></i>gewone prijs</span><span><i class="k2"></i>aanbieding</span></div>{/if}
			</div>
		{:else}
			<p class="ex">Vanaf de tweede keer dat je een prijs invult, zie je hier hoe hij liep.</p>
		{/if}
		<button class="toggle" onclick={() => (open = !open)} aria-expanded={open}>{open ? 'Verberg' : all.length === 1 ? 'Ingevulde prijs' : `Alle ${all.length} ingevulde prijzen`}<svg class={{ up: open }} aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M5 9l7 7 7-7" /></svg></button>
		{#if open}
			<ul>
				{#each all as pr (pr.id)}
					<li>
						<span class="t"><span>{label(pr.is_offer && pr.offer_from ? pr.offer_from : dayOf(pr.recorded_at))} · {nameOf(pr.store_id)}{pr.organic ? ' · bio' : ''}</span>{#if pr.is_offer}<span class="ex">{offerTerms(pr, today)}</span>{/if}</span>
						<strong>{say(pr.price)}</strong>
						{#if auth.canEdit}<button onclick={() => remove(pr)} aria-label={`Prijs van ${say(pr.price)} van ${label(dayOf(pr.recorded_at))} weghalen`}><svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M6 6l12 12M18 6L6 18" /></svg></button>{/if}
					</li>
				{/each}
			</ul>
			<p class="ex">Klopt er een niet, haal hem dan weg. De prijs daarvoor geldt dan weer.</p>
		{/if}
		{#if error}<div class="error" role="alert">{error}</div>{/if}
	</div>
{/if}

<style>
	h3 { margin: 0 0 10px; font-size: 16px; }
	.box { padding: 14px 16px; background: var(--card); border: 1px solid var(--line); border-radius: 18px; }
	.track + .track { margin-top: 12px; padding-top: 12px; border-top: 1px solid var(--line); }
	.cap { display: flex; justify-content: space-between; align-items: baseline; gap: 10px; font-size: 15px; }
	.nm { display: flex; align-items: center; gap: 8px; min-width: 0; }
	.say { flex-shrink: 0; font-weight: 600; }
	.bio { font-size: 13px; font-weight: 600; background: #e3f1d8; color: #2f5c12; padding: 2px 8px; border-radius: 10px; }
	.plot { height: 52px; margin: 4px -8px 0; touch-action: pan-y; }
	svg { display: block; }
	.line { fill: none; stroke: var(--green); stroke-width: 2; stroke-linejoin: round; }
	.guess { fill: none; stroke: var(--green); stroke-width: 2; stroke-dasharray: 2 5; stroke-linecap: round; opacity: 0.55; }
	.pt { fill: var(--green); stroke: var(--card); stroke-width: 1.5; }
	.deal { stroke: var(--amber); stroke-width: 8; stroke-linecap: round; }
	.hair { stroke: var(--muted); stroke-width: 1; }
	.low { min-height: 20px; font-size: 14px; color: var(--muted); }
	.axis { display: flex; justify-content: space-between; margin-top: 4px; font-size: 13px; color: var(--muted); }
	.key { display: flex; gap: 16px; margin-top: 10px; font-size: 13px; color: var(--muted); }
	.key span { display: flex; align-items: center; gap: 6px; }
	.key i { display: block; width: 16px; height: 2px; background: var(--green); }
	.key .k2 { width: 12px; height: 8px; border-radius: 4px; background: var(--amber); }
	.toggle { display: flex; align-items: center; gap: 6px; min-height: 44px; margin: 4px 0 0; padding: 0; border: none; background: none; font: inherit; font-size: 15px; font-weight: 600; color: var(--green-ink); cursor: pointer; }
	.toggle svg { transition: transform 0.15s; }
	.toggle .up { transform: rotate(180deg); }
	ul { list-style: none; margin: 0 0 10px; padding: 0 4px 0 16px; background: var(--card); border: 1px solid var(--line); border-radius: 18px; }
	li { display: flex; align-items: center; gap: 8px; min-height: 52px; font-size: 15px; }
	li + li { border-top: 1px solid var(--line); }
	.t { flex: 1; min-width: 0; }
	li button { width: 44px; height: 44px; flex-shrink: 0; display: grid; place-items: center; padding: 0; border: none; background: none; color: var(--muted); cursor: pointer; }
	.ex { display: block; margin: 0; font-size: 14px; color: var(--muted); line-height: 1.45; }
</style>
