<script lang="ts">
	import DietMark from './DietMark.svelte';
	import StoreDot from './StoreDot.svelte';
	import Nutri from './Nutri.svelte';
	import { pantry } from '#lib/pantry.svelte.js';
	import { MARKS, searchOffWith, type Mark, lookupBarcode, matchStore, offSoldAt, contributeToOff, type OffProduct } from '#lib/off.js';
	import { supabase } from '#lib/supabase.js';
	import OffPhotos from './OffPhotos.svelte';
	import { fmtQty } from '#lib/format.js';
	import { matching } from '#lib/matchOrder.js';
	import { stick } from '#lib/stick.js';
	import { CATEGORIES, type Product } from '#lib/types.js';
	import ProductForm from './ProductForm.svelte';
	import QuickProduct from './QuickProduct.svelte';
	import { allergyNote, kindMatch, rankResults, refine, refineWords, type AllergyNote } from '#lib/searchRank.js';
	import Scanner from './Scanner.svelte';
	import WeighedScan from './WeighedScan.svelte';
	import { kitchen } from '#lib/kitchen.svelte.js';
	import { catalogLookup, catalogShare, shopKey, worthSharing, type Shared } from '#lib/catalog.js';
	import { readCode, type Weighed } from '#lib/barcode.js';
	import { toast } from '#lib/toast.svelte.js';
	import { friendlyError } from '#lib/auth.svelte.js';
	import { loadHaul, newStore, saveHaul, type Scanned } from '#lib/haul.js';

	/** onOpen: bestaand product openen; onDone: nieuw product opgeslagen. scan: alleen met haul, en als het gescand is */
	let { onOpen, onDone, askStock = true, haul = false, scanNow = false, query = '' }: { onOpen: (p: Product, scan?: Scanned) => void; onDone: (p: Product, scan?: Scanned) => void; askStock?: boolean; /** Bij het scannen vragen waar je het haalde. */ haul?: boolean; /** Meteen de camera openen. */ scanNow?: boolean; /** Meteen hierop zoeken. */ query?: string } = $props();

	let mode = $state<'search' | 'scan' | 'kaart' | 'form' | 'photos' | 'gewogen'>('search');
	let savedProduct = $state<Product | null>(null);
	let savedScan: Scanned | undefined;
	let sharing = $state<Promise<string>>(Promise.resolve('failed'));
	// svelte-ignore state_referenced_locally
	let q = $state(query);
	let offResults = $state<OffProduct[]>([]);
	/** Waar de resultaten bij horen; tijdens het typen verspringt de volgorde dan niet. */
	let searched = $state('');
	let offBusy = $state(false);
	let offError = $state('');
	let draft = $state<Partial<Product> & { name: string }>({ name: '' });
	let notice = $state('');
	let offUnknown = $state(false);
	let storeFilter = $state<string>('');
	/** Kenmerken blijven onthouden op dit apparaat. De winkel niet: daarmee mis je te makkelijk producten. */
	const REMEMBER = 'pansist-zoekfilters';
	const remembered = (): Mark[] => {
		try {
			const l = JSON.parse(localStorage.getItem(REMEMBER) ?? '[]');
			return MARKS.map((m) => m.id).filter((m) => Array.isArray(l) && l.includes(m));
		} catch {
			return [];
		}
	};
	let marks = $state<Mark[]>(remembered());
	let filtersOpen = $state(false);
	const filterCount = $derived(marks.length + (storeFilter ? 1 : 0));
	let limit = $state(10);
	const markNames = $derived(MARKS.filter((m) => marks.includes(m.id)).map((m) => m.name.toLowerCase().replace('nutri-score a of b', 'Nutri-Score A of B')).join(' en '));
	function toggleMark(m: Mark) {
		marks = marks.includes(m) ? marks.filter((x) => x !== m) : [...marks, m];
		try {
			localStorage.setItem(REMEMBER, JSON.stringify(marks));
		} catch {
			// geen opslag: dan gelden ze alleen nu
		}
		onInput();
	}
	/** Eigen producten: wat er zelf bij is ingevuld. */
	const ownFits = (p: Product) => marks.every((m) => (m === 'bio' ? pantry.isBio(p) : m === 'vegan' ? p.diet === 'vegan' : m === 'vega' ? p.diet === 'vegan' || p.diet === 'vega' : m === 'nutri' ? p.nutriscore === 'a' || p.nutriscore === 'b' : norm(p.name).includes(m) || (!!p.allergens && !p.allergens.includes(m === 'glutenvrij' ? 'gluten' : 'lactose'))));
	const filterStore = $derived(pantry.stores.find((s) => s.id === storeFilter));
	/** Waar de tas vandaan komt die je scant; '' = niet gekozen. */
	let from = $state('');
	function startScan() {
		from = haul ? loadHaul(pantry.stores.map((s) => s.id)) : '';
		mode = 'scan';
	}
	function pickFrom(id: string) {
		from = from === id ? '' : id;
		saveHaul(from);
	}
	/** Dit product komt van een scan, niet uit de zoekresultaten. */
	let viaScan = false;
	const scanned = (added: boolean, price = true): Scanned | undefined => (haul && viaScan ? { store: from, added, price } : undefined);
	// svelte-ignore state_referenced_locally
	if (scanNow) startScan();
	let ctrl: AbortController | null = null;
	let timer: ReturnType<typeof setTimeout> | undefined;

	const norm = (s: string) => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
	const own = $derived(q.trim().length < 1 ? [] : matching(pantry.products, q, (p) => p.name, (p) => p.brand ?? '').filter((p) => (!storeFilter || p.store_id === storeFilter) && ownFits(p)).slice(0, 8));
	// Winkelfilter: Open Food Facts kan niet op winkel zoeken, dus ruimer ophalen en hier filteren.
	const fits = $derived(rankResults(filterStore ? offResults.filter((o) => offSoldAt(o, filterStore.name)) : offResults, searched, (o) => !!matchStore(o, pantry.stores), kitchen.prefs.allergies));
	/** In één tik verder kiezen met woorden uit de resultaten, zoals halfvolle of haver. */
	let picks = $state<string[]>([]);
	const words = $derived(refineWords(fits, searched));
	const refined = $derived(refine(fits, picks));
	/** Past het nieuwe woord niet bij wat al gekozen is (volle en magere), dan vervangt het de keuze. */
	function pick(id: string) {
		picks = picks.includes(id) ? picks.filter((x) => x !== id) : refine(refined, [id]).length ? [...picks, id] : [id];
		limit = 10;
	}
	const shown = $derived(refined.slice(0, limit));
	const note = (o: OffProduct) => allergyNote(o, kitchen.prefs.allergies);

	function onInput() {
		clearTimeout(timer);
		offError = '';
		if (q.trim().length < 3) {
			offResults = [];
			return;
		}
		timer = setTimeout(async () => {
			ctrl?.abort();
			ctrl = new AbortController();
			offBusy = true;
			try {
				const text = q.trim();
				offResults = await searchOffWith(text, marks, ctrl.signal, filterStore?.name ?? null);
				if (text !== searched) picks = [];
				searched = text;
				limit = 10;
			} catch (e) {
				if ((e as Error).name !== 'AbortError') offError = (e as Error).message;
			} finally {
				offBusy = false;
			}
		}, 400);
	}

	// svelte-ignore state_referenced_locally
	if (query) onInput();

	function fromOff(o: OffProduct, chosen = '') {
		const existing = pantry.products.find((p) => p.barcode === o.code);
		if (existing) return onOpen(existing, scanned(false));
		offUnknown = false;
		const store = chosen
			? newStore({ brand: matchStore({ stores: [], brands: o.brands }, pantry.stores)?.id, chosen })
			: ((filterStore ?? matchStore(o, pantry.stores))?.id ?? null);
		draft = { name: o.name, brand: o.brand, barcode: o.code, off_code: o.code, unit: o.unit, pack: o.pack, pieces: o.pieces, category: o.category, diet: o.diet, image_url: o.image, store_id: store, nutriscore: o.nutriscore, organic: o.organic, ...(o.whole ? { whole_grain: true } : {}), allergens: o.allergens, traces: o.traces, nutrition: o.nutrition };
		notice = '';
		picked = { packKnown: o.packKnown, note: note(o) };
		start = 0;
		mode = 'kaart';
	}
	/** Wat er op de korte kaart bij moet: is de inhoud bekend, en iets over allergieën. */
	let picked = $state<{ packKnown: boolean; note: AllergyNote | null }>({ packKnown: true, note: null });
	/** Alles zelf nalopen; wat op de kaart al is ingevuld, gaat mee. */
	function adjust(d: Partial<Product> & { name: string }, packs: number) {
		draft = d;
		start = packs;
		mode = 'form';
	}

	// Gewogen product (kaas, vlees, losse groente): de code bevat de prijs van dat ene stuk.
	let weighed = $state<{ scan: Weighed; discount: number | null; product: Product | null } | null>(null);
	let kilo = $state<number | null>(null);
	let start = $state(0);
	// Wat een ander Pansist-huishouden bij deze code invulde
	let shared = $state<Shared | null>(null);
	const fromShared = (s: Shared) => ({ name: s.name, brand: s.brand, category: s.category, organic: s.organic, ...(s.shop ? { store_id: from || (pantry.stores.find((x) => shopKey(x.name) === s.shop)?.id ?? (storeFilter || null)) } : {}) });
	function newWeighed(grams: number, perKilo: number | null) {
		kilo = perKilo;
		start = askStock ? 1 : 0;
		const w = weighed!;
		draft = { name: '', barcode: w.scan.key, unit: 'g', pack: grams, store_id: from || storeFilter || null, ...(shared ? fromShared(shared) : {}) };
		notice = shared ? 'De naam komt van een ander Pansist-huishouden. Controleer of dit klopt.' : 'Geef het product een naam en kies de winkel. De volgende keer herkent de app het, ook bij een ander gewicht.';
		mode = 'form';
	}
	/** Hetzelfde winkelnummer kan bij een andere winkel iets anders zijn. */
	function otherWeighed() {
		draft = { name: '', unit: 'g', store_id: from || storeFilter || null };
		notice = 'Deze code hoort bij jullie al bij een ander product. Vul dit product zelf in; het krijgt geen barcode.';
		mode = 'form';
	}

	/** Open Food Facts kent de gescande code niet. */
	let unknown = false;
	async function saved(p: Product, share?: boolean) {
		if (kitchen.prefs.share_products && worthSharing(p, unknown)) catalogShare(p).catch(() => {});
		unknown = false;
		const perKilo = kilo;
		kilo = null;
		if (perKilo && p.unit === 'g') await pantry.saveKiloPrice(p, perKilo).catch((e) => toast.show(`De prijs is niet opgeslagen: ${friendlyError(e)}`, 'warn'));
		const scan = scanned(pantry.stockOf(p.id) > 0, !perKilo);
		if (share && supabase && p.barcode) {
			savedProduct = p;
			savedScan = scan;
			sharing = contributeToOff(supabase, { barcode: p.barcode, name: p.name, brand: p.brand, unit: p.unit, pack: p.pack, category: p.category, store: pantry.store(p.store_id)?.name ?? null }).then((r) => {
				if (r === 'added') pantry.patchProduct(p.id, { off_code: p.barcode }).catch(() => {});
				return r;
			});
			mode = 'photos';
			return;
		}
		onDone(p, scan);
	}

	function manual() {
		viaScan = false;
		offUnknown = false;
		draft = { name: q.trim(), store_id: storeFilter || null };
		notice = '';
		mode = 'form';
	}

	async function onCode(code: string, discount: number | null = null) {
		shared = null;
		viaScan = true;
		if (from) saveHaul(from); // het uur gaat opnieuw in
		const existing = pantry.byCode(code);
		const info = readCode(code);
		if (info.kind === 'gewogen' && (!existing || existing.unit === 'g')) {
			// Alleen kiezen, zonder voorraad (bij 'iets anders gekocht'): dan is het product zelf genoeg.
			if (existing && !askStock) return onOpen(existing);
			weighed = { scan: info, discount, product: existing };
			if (!existing) catalogLookup(code).then((s) => (shared = s)).catch(() => {});
			mode = 'gewogen';
			return;
		}
		if (existing) return onOpen(existing, scanned(false));
		// Zo'n code kan bij elke winkel iets anders zijn: wel opzoeken, niet delen.
		const own = info.kind === 'winkel';
		mode = 'form';
		offUnknown = false;
		draft = { name: '', barcode: code, store_id: from || storeFilter || null };
		notice = 'Zoeken bij Open Food Facts…';
		try {
			const o = await lookupBarcode(code);
			if (o) {
				fromOff(o, from);
				notice = own ? 'Let op: dit is een eigen code van een winkel. Bij een andere winkel kan het een ander product zijn. Controleer dus goed of dit klopt.' : 'Gevonden bij Open Food Facts. Controleer de gegevens.';
			} else {
				const s = await catalogLookup(code).catch(() => null);
				shared = s;
				unknown = true;
				offUnknown = !own;
				draft = { name: '', barcode: code, store_id: from || storeFilter || null, ...(s ? { ...fromShared(s), unit: s.unit, pack: s.pack } : {}) };
				notice = s ? 'Open Food Facts kent dit niet, maar een ander Pansist-huishouden wel. Controleer de gegevens.' : own ? 'Dit is een eigen code van de winkel. Vul het product zelf in, dan herken je het voortaan.' : 'Dit product is nog onbekend bij Open Food Facts. Vul het zelf in, en deel het als je wilt, dan herkent iedereen het voortaan.';
			}
		} catch {
			notice = 'Open Food Facts is even niet bereikbaar. Vul het zelf in.';
		}
	}
</script>

{#if mode === 'photos' && savedProduct}
	<OffPhotos product={savedProduct} shared={sharing} onDone={() => savedProduct && onDone(savedProduct, savedScan)} />
{:else if mode === 'scan'}
	<Scanner {onCode} onClose={() => (mode = 'search')}>
		{#if haul && pantry.stores.length}
			<div class="from">
				<span id="waar-gehaald">Waar gehaald?</span>
				<div class="chips" role="group" aria-labelledby="waar-gehaald">
					{#each pantry.stores as s (s.id)}<button class={{ on: from === s.id }} aria-pressed={from === s.id} onclick={() => pickFrom(s.id)}>{#if s.color}<StoreDot color={s.color} color2={s.color2} />{/if}{s.name}</button>{/each}
				</div>
			</div>
		{/if}
	</Scanner>
{:else if mode === 'gewogen' && weighed}
	<WeighedScan scan={weighed.scan} discount={weighed.discount} product={weighed.product} storeId={from || null} onOpen={(p) => onOpen(p, scanned(true, false))} onNew={newWeighed} onOther={otherWeighed}
		onStocked={(p, g) => { toast.show(`${fmtQty('g', g)} ${p.name} in je voorraad`); onOpen(p, scanned(true, false)); }} />
{:else if mode === 'kaart'}
	{#if notice}<div class="note" style="margin-bottom: 12px">{notice}</div>{/if}
	{#key draft}<QuickProduct {draft} packKnown={picked.packKnown} note={picked.note} {askStock} onSaved={saved} onAdjust={adjust} onBack={() => { notice = ''; mode = 'search'; }} />{/key}
{:else if mode === 'form'}
	{#if notice}<div class="note" style="margin-bottom: 12px">{notice}</div>{/if}
	{#key draft}
		<ProductForm initial={draft} isNew {offUnknown} {askStock} {start} askStore={kilo !== null || start > 0} onSaved={saved} onCancel={() => { kilo = null; start = 0; mode = 'search'; }} />
	{/key}
{:else}
	<div class="stack steady">
		<div class="row stick" {@attach stick}>
			<input class="input" type="search" placeholder="Zoek een product" bind:value={q} oninput={onInput} aria-label="Zoek een product" />
			<button class="btn scan" onclick={startScan} aria-label="Barcode scannen">
				<svg aria-hidden="true" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M3 7V5a2 2 0 0 1 2-2h2M17 3h2a2 2 0 0 1 2 2v2M21 17v2a2 2 0 0 1-2 2h-2M7 21H5a2 2 0 0 1-2-2v-2M7 8v8M11 8v8M14 8v8M17 8v8" /></svg>
			</button>
		</div>

		<div class="filters">
			<button class={['btn', 'small', filterCount && 'on']} onclick={() => (filtersOpen = !filtersOpen)} aria-expanded={filtersOpen}>
				<svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M4 7h16M7 12h10M10 17h4" /></svg>Filters{filterCount ? ` (${filterCount})` : ''}
			</button>
			{#if !filtersOpen}
				{#if filterStore}<button class="act" onclick={() => { storeFilter = ''; onInput(); }} aria-label={`Filter ${filterStore.name} weghalen`}>{filterStore.name} <span aria-hidden="true">✕</span></button>{/if}
				{#each MARKS.filter((m) => marks.includes(m.id)) as m (m.id)}<button class="act" onclick={() => toggleMark(m.id)} aria-label={`Filter ${m.name} weghalen`}>{m.name} <span aria-hidden="true">✕</span></button>{/each}
			{/if}
		</div>
		{#if filtersOpen}
			<div class="card panel">
				<div class="chips" role="group" aria-label="Alleen producten die zijn">
					{#each MARKS as m (m.id)}<button class={{ on: marks.includes(m.id) }} onclick={() => toggleMark(m.id)} aria-pressed={marks.includes(m.id)}>{#if m.id === 'vega' || m.id === 'vegan'}<DietMark diet={m.id} plain />{:else}{m.name}{/if}</button>{/each}
				</div>
				{#if pantry.stores.length}
					<div class="chips" role="group" aria-label="Winkel">
						<button class={{ on: !storeFilter }} onclick={() => { storeFilter = ''; onInput(); }}>Alle winkels</button>
						{#each pantry.stores as s (s.id)}
							<button class={{ on: storeFilter === s.id }} onclick={() => { storeFilter = s.id; onInput(); }}>
								{#if s.color}<StoreDot color={s.color} color2={s.color2} />{/if}{s.name}
							</button>
						{/each}
					</div>
				{/if}
			</div>
		{/if}

		{#if own.length}
			<div class="group">Al in je lijst</div>
			{#each own as p (p.id)}
				<button class="item" onclick={() => onOpen(p)}>
					<span class="name">{p.name}</span>
					<span class="meta">{p.brand ? `${p.brand} · ` : ''}{kitchen.stockOn ? `${fmtQty(p.unit, pantry.stockOf(p.id))} in huis` : fmtQty(p.unit, p.pack)}</span>
				</button>
			{/each}
		{/if}

		{#if q.trim().length >= 3}
			<div class="group">Open Food Facts {offBusy ? '· zoeken…' : ''}</div>
			{#if offError}<div class="error">{offError}</div>{/if}
			{#if words.length && !offError}
				<div class="chips fine" role="group" aria-label="Verfijnen">
					{#each words as w (w.id)}<button class={{ on: picks.includes(w.id) }} aria-pressed={picks.includes(w.id)} onclick={() => pick(w.id)}>{w.label}</button>{/each}
				</div>
			{/if}
			{#each shown as o (o.code)}
				{const al = $derived(note(o))}
				<button class="item" onclick={() => { viaScan = false; fromOff(o); }}>
					{#if o.image}<img src={o.image} alt="" loading="lazy" />{:else}<span class="ph" aria-hidden="true"></span>{/if}
					<span class="txt">
						<span class="name">{o.name}</span>
						<span class="meta">{#if o.nutriscore !== 'onbekend'}<span class="ns"><Nutri grade={o.nutriscore} /></span>{/if}{#if o.organic}<span class="bio">BIO</span>{' '}{/if}{[o.brand, o.packKnown ? fmtQty(o.unit, o.pack) : 'inhoud onbekend', !filterStore && matchStore(o, pantry.stores)?.name !== o.brand && matchStore(o, pantry.stores)?.name, kindMatch(searched, o) === 'ver' && CATEGORIES.find((c) => c.id === o.category)?.name.toLowerCase()].filter(Boolean).join(' · ')}</span>
						{#if al}<span class={['al', al.level]}>{al.text}</span>{/if}
					</span>
				</button>
			{:else}
				{#if !offBusy && !offError}
					{#if filterStore && offResults.length}
						<p class="sub" style="margin: 0">Niets gevonden bij {filterStore.name}. Open Food Facts weet niet van elk product waar het te koop is.</p>
						<button class="btn" onclick={() => { storeFilter = ''; onInput(); }}>Zoek bij alle winkels</button>
					{:else if marks.length}
						<p class="sub" style="margin: 0">Niets gevonden dat {markNames} is. Niet bij elk product is dat ingevuld.</p>
						<button class="btn" onclick={() => { marks = []; onInput(); }}>Zoek zonder deze filters</button>
					{:else}
						<p class="sub" style="margin: 0">Niets gevonden.</p>
					{/if}
				{/if}
			{/each}
			{#if refined.length > shown.length}<button class="btn" onclick={() => (limit += 10)}>Meer tonen ({refined.length - shown.length})</button>{/if}
		{/if}

		<button class="btn" onclick={manual}>{q.trim() ? `"${q.trim()}" zelf invullen` : 'Zelf invullen'}</button>
		<p class="sub" style="margin: 0; text-align: center">Productgegevens van <a href="https://world.openfoodfacts.org" rel="noopener" target="_blank">Open Food Facts</a>, een open database.</p>
	</div>
{/if}

<style>
	.from { display: grid; gap: 6px; }
	.from > span { font-size: 14px; font-weight: 600; }
	.filters { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; }
	.filters .btn { display: inline-flex; align-items: center; gap: 8px; }
	.filters .on { border-color: var(--green); color: var(--green-ink); }
	.act { min-height: 40px; padding: 0 12px; border: 1px solid var(--green); border-radius: 999px; background: var(--green-soft); color: var(--green-ink); font: inherit; font-size: 14px; font-weight: 600; cursor: pointer; }
	.panel { padding: 14px; display: flex; flex-direction: column; gap: 14px; }
	.al { margin-top: 2px; font-size: 13px; color: var(--muted); }
	.al.bevat { color: var(--danger); font-weight: 600; }
	.al.sporen { color: var(--amber); }
	.chips { display: flex; flex-wrap: wrap; gap: 8px; }
	.chips button { flex-shrink: 0; display: inline-flex; align-items: center; gap: 6px; min-height: 38px; padding: 0 12px; border-radius: 999px; border: 1px solid var(--line); background: var(--card); color: var(--ink); font-size: 14px; cursor: pointer; }
	.chips button.on { background: var(--green); border-color: var(--green); color: #fff; font-weight: 600; }
	@media (prefers-color-scheme: dark) { .chips button.on { color: #0d1f16; } }
	.fine { flex-wrap: nowrap; overflow-x: auto; scrollbar-width: none; margin: 0 -16px; padding: 2px 16px; }
	.fine::-webkit-scrollbar { display: none; }
	.row { display: grid; grid-template-columns: 1fr 50px; gap: 8px; }
	.scan { padding: 0; }
	.group { font-size: 12px; font-weight: 700; letter-spacing: 0.06em; text-transform: uppercase; color: var(--muted); margin-top: 4px; }
	.item { display: flex; align-items: center; gap: 12px; text-align: left; width: 100%; padding: 10px 12px; border-radius: 12px; border: 1px solid var(--line); background: var(--card); color: var(--ink); cursor: pointer; }
	.item img, .ph { width: 44px; height: 44px; object-fit: contain; border-radius: 8px; background: #fff; flex-shrink: 0; }
	.ph { background: var(--green-soft); }
	.txt { display: flex; flex-direction: column; min-width: 0; }
	.item > .name, .txt .name { font-weight: 600; }
	.item:not(:has(.txt)) { flex-direction: column; align-items: flex-start; gap: 2px; }
	.meta { font-size: 13px; color: var(--muted); }
	.ns { margin-right: 6px; }
	.bio { margin-right: 5px; font-size: 11px; font-weight: 700; background: #e3f1d8; color: #2f5c12; padding: 2px 7px; border-radius: 999px; }
</style>
