<script lang="ts">
	import Grip from './Grip.svelte';
	import { sorter } from '#lib/sorter.svelte.js';
	import { kitchen } from '#lib/kitchen.svelte.js';
	import { pantry } from '#lib/pantry.svelte.js';
	import { friendlyError } from '#lib/auth.svelte.js';
	import { fmtQty, fmtStock, piecesIn } from '#lib/format.js';
	import { setName } from '#lib/sets.js';
	import { similarity } from '#lib/similar.js';
	import { organicFromName } from '#lib/categorize.js';
	import { catName, type Product } from '#lib/types.js';

	/** Producten die elkaar mogen vervangen, en de biologische variant. Met `search` zoek je in al je producten. */
	let { product: p, search = false, q = '', onSearch, onLinked }: { product: Product; search?: boolean; q?: string; onSearch?: () => void; onLinked?: () => void } = $props();

	const plain = (s: string) => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
	const members = $derived(pantry.groupOf(p));
	const others = $derived(pantry.products.filter((x) => x.id !== p.id && !members.some((m) => m.id === x.id)));
	const inStock = (x: Product) => Number(pantry.stockOf(x.id) > 0);
	const byName = (a: Product, b: Product) => inStock(b) - inStock(a) || a.name.localeCompare(b.name, 'nl');
	/** Wat erop lijkt, beste eerst; wat door dieet of allergie niet meetelt komt achteraan. */
	const ranked = $derived(
		others
			.map((x) => ({ x, s: similarity(p, x), no: Number(!!pantry.whyNot(p, x)) }))
			.filter((r) => r.s > 0)
			.sort((a, b) => a.no - b.no || b.s - a.s || byName(a.x, b.x))
	);
	const alike = $derived(ranked.map((r) => r.x));
	const sameKind = $derived(others.filter((x) => x.category === p.category && !alike.includes(x)).sort(byName));
	/** Suggesties: liefst van dezelfde soort; kokosmelk hoeft niet bij gewone melk te staan. */
	const close = $derived(ranked.filter((r) => r.s >= 0.9).map((r) => r.x));
	const tips = $derived((close.length ? close : alike.length ? alike : sameKind).slice(0, 4));
	const found = $derived(q.trim() ? others.filter((x) => plain(`${x.name} ${x.brand ?? ''}`).includes(plain(q.trim()))).sort(byName).slice(0, 30) : []);

	let busy = $state(false);
	let error = $state('');

	const isOrganic = (x: Product) => pantry.isBio(x) || organicFromName(x.name);
	/** Eén bio-variant per product, en geen bio-variant van een bio-variant. */
	const free = (x: Product) => !x.bio_of && !pantry.bioVariant(x);
	const asBio = (x: Product) => isOrganic(p) !== isOrganic(x) && free(p) && free(x);

	async function act(fn: () => Promise<void>) {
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
	/** Is precies één van de twee biologisch, dan wordt die de bio-variant van de ander. */
	const link = (x: Product) =>
		act(async () => {
			const bio = asBio(x);
			if (bio && isOrganic(p)) await pantry.linkSubs(x.id, p.id, true);
			else await pantry.linkSubs(p.id, x.id, bio);
			onLinked?.();
		});

	/** Producten die echt hetzelfde zijn, staan hier allemaal en in volgorde; bij gewone vervangers alleen de andere. */
	const sorted = $derived(pantry.setOf(p).length > 1);
	const rows = $derived(sorted ? sorter.order(pantry.setOf(p)) : members);

	const amount = (x: Product) => (x.unit !== 'st' && piecesIn(x) ? fmtStock(x, pantry.stockOf(x.id)) : fmtQty(x.unit, pantry.stockOf(x.id)));
	const stockText = (x: Product) => (!kitchen.stockOn ? '' : pantry.stockOf(x.id) > 0 ? `${amount(x)} in huis` : 'niet in huis');
	const sub = (x: Product) => [x.brand, stockText(x)].filter(Boolean).join(', ');
	const memberSub = (m: Product) => {
		const no = pantry.whyNot(p, m);
		const role = m.bio_of && (sorted || m.bio_of === p.id) ? 'bio-variant' : p.bio_of === m.id ? 'gewone variant' : null;
		return [role, m.brand, stockText(m), pantry.unitSay(m, pantry.pick(m.id)?.price), no && `telt niet mee: ${no}`].filter(Boolean).join(', ');
	};
</script>

{#snippet option(x: Product)}
	<button class="row tap" onclick={() => link(x)} disabled={busy} aria-label={`${x.name}${x.brand ? ` (${x.brand})` : ''} koppelen`}>
		<span class="t"><span class="nm">{x.name}{#if pantry.isBio(x)}<span class="bio">BIO</span>{/if}</span><span class="ex">{sub(x)}</span>{#if pantry.whyNot(p, x)}<span class="ex">Telt niet vanzelf mee: {pantry.whyNot(p, x)}</span>{/if}</span>
		<span class="plus" aria-hidden="true"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round"><path d="M12 5v14M5 12h14" /></svg></span>
	</button>
{/snippet}
{#snippet list(title: string, items: Product[])}
	<div>
		<h3>{title}</h3>
		<div class="rows">{#each items as x (x.id)}{@render option(x)}{/each}</div>
	</div>
{/snippet}

<section class="stack">
	{#if search}
		{#if q.trim()}
			{#if found.length}{@render list('Gevonden', found)}{:else}<p class="lead">Geen product gevonden met "{q.trim()}". Je kunt het toevoegen bij Voorraad.</p>{/if}
		{:else}
			{#if alike.length}{@render list('Lijkt erop', alike)}{/if}
			{#if sameKind.length}{@render list(alike.length ? `Ook ${catName(p.category).toLowerCase()}` : catName(p.category), sameKind)}{/if}
			{#if !alike.length && !sameKind.length}<p class="lead">Er lijkt niets op {p.name.toLowerCase()}. Zoek hieronder in al je producten.</p>{/if}
		{/if}
	{:else}
		{#if sorted}
			<label class="naming"><span>Naam van de groep</span><input class="input" maxlength="60" value={p.group_name ?? ''} placeholder={setName([p, ...members].map((x) => x.name))} enterkeyhint="done" onkeydown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); }} onchange={(e) => { const v = e.currentTarget.value; act(() => pantry.renameSet(p, v)); }} /></label>
		{/if}
		<p class="lead">{sorted ? 'Sleep je voorkeur bovenaan: die komt erbij met + en op de boodschappenlijst.' : members.length ? 'Ook goed als dit op is.' : 'Wat is ook goed als dit op is? Gerechten gebruiken dan wat er in huis is.'}</p>
		{#if members.length}
			<div class="rows" data-sortlist>
				{#each rows as m (m.id)}
					<div class={['row', sorter.dragging === m.id && 'lift']} data-sort={sorted ? m.id : undefined}>
						{#if sorted}<Grip set={rows} product={m} onError={(msg) => (error = msg)} />{/if}
						<span class="t"><span class="nm">{m.name}{#if pantry.isBio(m)}<span class="bio">BIO</span>{/if}</span><span class="ex">{memberSub(m)}</span>
							{#if asBio(m)}<button class="mark" onclick={() => link(m)} disabled={busy}>Instellen als bio-variant</button>{/if}
						</span>
						<button class="un" onclick={() => act(() => pantry.unlinkSub(m.id))} disabled={busy} aria-label={`${m.name} loskoppelen`}>Loskoppelen</button>
					</div>
				{/each}
			</div>
			<span class="sr-only" role="status">{sorter.said}</span>
			{#if members.some((m) => m.bio_of === p.id)}<p class="ex" style="margin: 0">Koop je biologisch, dan komt de bio-variant op de lijst.</p>{/if}
		{/if}
		{#if tips.length}{@render list('Suggesties', tips)}{/if}
		{#if others.length}<button class="btn add" onclick={() => onSearch?.()}>Ander product zoeken</button>
		{:else if !members.length}<p class="ex" style="margin: 0">Voeg eerst nog een product toe bij Voorraad.</p>{/if}
	{/if}
	{#if error}<div class="error" role="alert">{error}</div>{/if}
</section>

<style>
	.stack { gap: 18px; }
	h3 { margin: 0 0 8px; font-size: 15px; }
	.naming { display: grid; gap: 6px; font-size: 15px; font-weight: 600; }
	.naming input { font-weight: 400; }
	.lead { margin: 0; font-size: 16px; color: var(--muted); }
	.rows { background: var(--card); border: 1px solid var(--line); border-radius: 18px; padding: 0 16px; }
	.row { width: 100%; display: flex; justify-content: space-between; align-items: center; gap: 12px; min-height: 64px; padding: 8px 0; }
	.row + .row { border-top: 1px solid var(--line); }
	.lift { background: var(--green-soft); margin: 0 -16px; padding-left: 16px; padding-right: 16px; width: auto; border-radius: 14px; }
	.tap { border-width: 0; background: none; font: inherit; color: var(--ink); text-align: left; cursor: pointer; }
	.tap + .tap { border-width: 1px 0 0; border-style: solid; }
	.t { flex: 1; min-width: 0; }
	.nm { display: flex; align-items: center; flex-wrap: wrap; gap: 4px 8px; font-size: 16px; font-weight: 600; }
	.ex { display: block; margin-top: 2px; font-size: 14px; line-height: 1.45; color: var(--muted); }
	.plus { width: 36px; height: 36px; flex-shrink: 0; display: grid; place-items: center; border-radius: 50%; background: var(--green-soft); color: var(--green-ink); }
	.un, .mark { min-height: 44px; border: none; background: none; padding: 0; font: inherit; font-size: 15px; font-weight: 600; color: var(--muted); cursor: pointer; flex-shrink: 0; }
	.mark { color: var(--green-ink); }
	.add { min-height: 52px; border-radius: 16px; color: var(--green-ink); }
	.bio { font-size: 13px; font-weight: 600; background: #e3f1d8; color: #2f5c12; padding: 2px 8px; border-radius: 10px; }
</style>
