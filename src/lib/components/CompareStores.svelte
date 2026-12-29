<script lang="ts">
	import { auth, friendlyError } from '#lib/auth.svelte.js';
	import { compareStores } from '#lib/compareStores.js';
	import { CHEAPEST, planSum } from '#lib/listPlan.js';
	import { fmtEuro } from '#lib/format.js';
	import { pantry } from '#lib/pantry.svelte.js';
	import { shopping, type Line } from '#lib/shopping.svelte.js';
	import { toast } from '#lib/toast.svelte.js';
	import StoreDot from './StoreDot.svelte';

	/** Wat kost de hele lijst per winkel, en wat kun je beter ergens anders halen? */
	let { lines }: { lines: Line[] } = $props();

	const name = (id: string) => pantry.store(id)?.name ?? 'Winkel';
	const rows = $derived(lines.filter((l) => l.product_id && l.qty).map((l) => {
		const at: Record<string, number> = {};
		for (const s of pantry.stores) {
			const c = pantry.costIn(l.product_id!, l.qty!, s.id, l.bio);
			if (c !== null) at[s.id] = c;
		}
		return { key: l.key, store: l.store_id, at };
	}));
	const cmp = $derived(compareStores(rows, pantry.stores.map((s) => s.id)));
	const missing = $derived(lines.length - cmp.rows);
	const lineOf = (key: string) => lines.find((l) => l.key === key);
	// Alleen verplaatsen naar een winkel waar je zelf heen gaat; bij een bezorging gelden dagen en een minimum.
	const savings = $derived(cmp.savings.flatMap((s) => { const l = lineOf(s.key); return l && pantry.store(s.to)?.kind === 'winkel' && !l.plan && pantry.store(l.store_id)?.kind !== 'bezorg' ? [{ ...s, l }] : []; }));
	const total = $derived(savings.reduce((n, s) => n + s.save, 0));

	// ---------- keuze voor de hele lijst ----------
	const plan = $derived(shopping.listPlan);
	const idOf = (l: Line) => l.product_id ?? l.manual?.id ?? '';
	const shops = $derived(pantry.stores.filter((s) => s.kind === 'winkel'));
	const products = (n: number) => `${n} ${n === 1 ? 'product' : 'producten'}`;
	const options = $derived([...shops.map((st) => ({ to: st.id, label: `Alles bij ${st.name}`, st })), ...(shops.length > 1 ? [{ to: CHEAPEST, label: 'Zo goedkoop mogelijk', st: undefined }] : [])].map((o) => {
		// Bij de keuze die nu geldt tellen ook de losse uitzonderingen mee.
		const rows = shopping.preview(plan?.to === o.to ? plan : { to: o.to });
		const sum = planSum(rows);
		const own = rows.filter((r) => r.own).length;
		const text = o.to === CHEAPEST
			? sum.moved ? `${products(sum.moved)} naar een andere winkel` : 'met de prijzen die we kennen staat alles al goed'
			: sum.moved ? `${products(sum.moved)} erbij${own ? `, ${own} huismerk blijft` : ''}` : own ? `${products(own)} van een ander huismerk` : 'alles staat al hier';
		return { ...o, sum, own, text };
	}));
	const nowSum = $derived(shopping.preview({ to: '' }).reduce((n, r) => n + (r.from.product_id && r.from.qty ? (pantry.costOf(r.from.product_id, r.from.qty, r.from.store_id, r.from.bio) ?? 0) : 0), 0));
	const stays = $derived(plan ? shopping.preview(plan).filter((r) => r.own).map((r) => r.from) : []);
	async function change(fn: () => Promise<unknown>) {
		busy = 'keuze';
		try {
			await fn();
		} catch (e) {
			toast.show(friendlyError(e), 'warn');
		} finally {
			busy = '';
		}
	}
	const choose = (to: string | null) => (to === (plan?.to ?? null) ? undefined : change(() => shopping.setListPlan(to ? { to } : null)));
	const also = (ids: string[]) => change(() => shopping.setListPlan({ ...plan!, also: [...new Set([...plan!.also, ...ids])] }));

	let busy = $state('');
	/** Alleen voor deze keer: de vaste winkel van het product blijft zoals hij is. */
	async function move(l: Line, to: string) {
		busy = l.key;
		try {
			const from = l.store_id;
			let undo: () => Promise<unknown>;
			if (l.manual) {
				const id = l.manual.id;
				const was = l.manual.store_id;
				await shopping.moveManual(id, to);
				undo = () => shopping.moveManual(id, was);
			} else {
				const id = await shopping.addManual(l.name, l.product_id, l.qty, to);
				undo = () => shopping.removeManual(id);
			}
			await shopping.accept(from, l.product_id);
			toast.show(`${l.name} staat nu bij ${name(to)}`, 'ok', 6000, { label: 'Ongedaan maken', run: () => { undo().catch((e) => toast.show(friendlyError(e), 'warn')); } });
		} catch (e) {
			toast.show(friendlyError(e), 'warn');
		} finally {
			busy = '';
		}
	}
</script>

{#snippet diff(d: number | null, sure: boolean)}
	{#if d === null}<span class="sub">verschil onbekend</span>
	{:else if Math.abs(d) < 0.005}<span class="sub">{sure ? 'even duur' : 'geen verschil bekend'}</span>
	{:else}<strong class={['sum', d < 0 && 'best']}>{sure ? '' : '± '}{fmtEuro(Math.abs(d))} {d < 0 ? 'goedkoper' : 'duurder'}</strong>{/if}
{/snippet}

<div class="stack">
	{#if auth.canEdit}
		<p class="sub lead0">Geldt alleen voor deze keer. Je vaste winkels blijven staan.</p>
		<div class="card opts" role="radiogroup" aria-label="Waar haal je de lijst?">
			<button role="radio" aria-checked={!plan} onclick={() => choose(null)} disabled={!!busy}>
				<span class="dot"></span><span class="t"><span class="nm">Zoals altijd</span><span class="sub">ieder product bij zijn eigen winkel</span></span><strong class="sum">{nowSum ? `± ${fmtEuro(nowSum)}` : ''}</strong>
			</button>
			{#each options as o (o.to)}
				<button role="radio" aria-checked={plan?.to === o.to} onclick={() => choose(o.to)} disabled={!!busy || (!o.sum.moved && !o.own && plan?.to !== o.to)}>
					<span class="dot"></span>
					<span class="t"><span class="nm">{#if o.st}<StoreDot color={o.st.color} color2={o.st.color2 ?? null} />{/if}<span>{o.label}</span></span><span class="sub">{o.text}</span></span>
					{#if o.sum.moved}{@render diff(o.sum.diff, o.sum.known === o.sum.moved)}{/if}
				</button>
			{/each}
		</div>
		{#if options.some((o) => o.sum.moved > o.sum.known)}<p class="sub foot">Van niet elk product kennen we de prijs bij beide winkels. Het verschil telt alleen wat we zeker weten.</p>{/if}

		{#if plan && stays.length}
			<section>
				<h3>Blijft bij de eigen winkel</h3>
				<p class="sub lead">Dit is een huismerk. Neem je het mee, dan zoek je bij {name(plan.to)} iets soortgelijks.</p>
				<ul class="card">
					{#each stays as l (l.key)}
						<li><span class="t"><span class="nm">{l.name}</span><span class="sub">{l.store_id ? name(l.store_id) : 'Geen winkel'}</span></span><button class="btn small" onclick={() => also([idOf(l)])} disabled={!!busy} aria-label={`${l.name} ook bij ${name(plan.to)}`}>Meenemen</button></li>
					{/each}
				</ul>
				{#if stays.length > 1}<button class="btn all" onclick={() => also(stays.map(idOf))} disabled={!!busy}>Alles meenemen</button>{/if}
			</section>
		{/if}
	{/if}

	{#if !auth.canEdit && !savings.length}<p class="sub lead0">Met de prijzen die we kennen is niets op je lijst ergens anders goedkoper.</p>{/if}
	{#if !plan && savings.length}
		<section>
			<h3>Goedkoper bij een andere winkel</h3>
			<p class="sub lead">{savings.length === 1 ? 'Scheelt' : 'Samen scheelt dit'} {fmtEuro(total)}. Halen bij een andere winkel geldt alleen voor deze keer.</p>
			<ul class="card">
				{#each savings as s (s.key)}
					<li><span class="t"><span class="nm">{s.l.name}</span><span class="sub">{fmtEuro(s.save)} goedkoper dan bij {name(s.l.store_id!)}</span></span><button class="btn small" onclick={() => move(s.l, s.to)} disabled={!!busy} aria-label={`${s.l.name} halen bij ${name(s.to)}`}>Naar {name(s.to)}</button></li>
				{/each}
			</ul>
		</section>
	{/if}

	{#if missing > 0 || pantry.sharing}<p class="sub foot">
		{#if missing > 0}{missing === 1 ? '1 ding op je lijst heeft' : `${missing} dingen op je lijst hebben`} nog geen prijs. Vul die in via ⋯ op je lijst, met een schaplabel of een kassabon.{/if}
		{#if pantry.sharing} Prijzen van andere huishoudens tellen ook mee.{/if}
	</p>{/if}
</div>

<style>
	ul { list-style: none; margin: 0; padding: 2px 14px; }
	li { display: flex; align-items: center; gap: 10px; min-height: 56px; padding: 8px 0; border-top: 1px solid var(--line); }
	li:first-child { border-top: none; }
	.t { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 1px; }
	.t .sub { margin: 0; font-size: 13px; }
	.nm { font-weight: 600; }
	.sum { white-space: nowrap; }
	.best { color: var(--green-ink); }
	h3 { margin: 6px 0 2px; font-size: 16px; }
	.lead { margin: 0 0 10px; }
	.foot { margin: 0; }
	.lead0 { margin: 0; }
	.opts .nm { display: flex; align-items: center; gap: 6px; }
	.opts { padding: 2px 14px; }
	.opts button { width: 100%; display: flex; align-items: center; gap: 10px; min-height: 60px; padding: 8px 0; border: none; border-top: 1px solid var(--line); background: none; color: var(--ink); font: inherit; font-size: 15px; text-align: left; }
	.opts button:first-child { border-top: none; }
	.opts button:disabled { opacity: 0.6; }
	.opts button > .sub { margin: 0; font-size: 13px; text-align: right; }
	.dot { flex: none; width: 20px; height: 20px; border-radius: 50%; border: 2px solid var(--muted); }
	[aria-checked='true'] .dot { border: 6px solid var(--green); }
	.all { width: 100%; margin-top: 10px; }
	.btn { white-space: nowrap; }
</style>
