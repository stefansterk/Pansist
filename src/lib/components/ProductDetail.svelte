<script lang="ts" module>
	/** Schermen van het productvenster; 'hoofd' is het eerste. */
	export type View = 'hoofd' | 'datum' | 'prijs' | 'vervanger' | 'zoeken' | 'wijzigen';
	/** Waar de terugknop naartoe gaat; null = venster sluiten. */
	export const backOf = (v: View): View | null => (v === 'hoofd' ? null : v === 'zoeken' ? 'vervanger' : 'hoofd');
</script>

<script lang="ts">
	import { onMount, tick } from 'svelte';
	import { gradeOf } from '#lib/nutri.js';
	import { pantry } from '#lib/pantry.svelte.js';
	import { friendlyError } from '#lib/auth.svelte.js';
	import { fmtQty, fmtDate, fmtEuro, fmtPack, daysUntil, addDaysISO, todayISO, piecesIn, nameNextTo } from '#lib/format.js';
	import { isLoose, packsIn, packText, type Part } from '#lib/packs.js';
	import { catName, type Product } from '#lib/types.js';
	import ProductForm from './ProductForm.svelte';
	import Confirm from './Confirm.svelte';
	import { controls } from '#lib/controls.svelte.js';
	import SubsCard from './SubsCard.svelte';
	import PriceCard from './PriceCard.svelte';
	import ScanPrice from './ScanPrice.svelte';
	import { onlyElsewhere } from '#lib/listPlan.js';
	import { toast } from '#lib/toast.svelte.js';
	import { kitchen } from '#lib/kitchen.svelte.js';
	import { piecesText } from '#lib/weighed.js';
	import type { Scanned } from '#lib/haul.js';
	import type { WalkTo } from './Pager.svelte';

	let { productId, view = $bindable('hoofd'), scan = null, newPiece = false, walkTo = null, onClose, onNext }: { productId: string; view?: View; /** Net gescand: winkel en prijs aanvullen, en door naar het volgende product. */ scan?: Scanned | null; /** Meteen een nieuw gewogen stuk invullen. */ newPiece?: boolean; /** Naar het vorige en volgende product in de lijst. */ walkTo?: WalkTo | null; onClose: () => void; onNext?: () => void } = $props();

	const TITLES: Record<View, string> = { hoofd: '', datum: 'Houdbaar tot', prijs: 'Prijs', vervanger: 'Groep', zoeken: 'Product kiezen', wijzigen: 'Wijzigen' };
	const FRACTIONS: { label: string; f: number; say: string; text: string }[] = [
		{ label: 'Leeg', f: 0, say: 'leeg', text: '' },
		{ label: 'Bodempje', f: 1 / 8, say: 'een bodempje', text: 'bodempje' },
		{ label: '¼', f: 1 / 4, say: 'een kwart', text: '¼ vol' },
		{ label: '⅓', f: 1 / 3, say: 'een derde', text: '⅓ vol' },
		{ label: '½', f: 1 / 2, say: 'half vol', text: '½ vol' },
		{ label: '⅔', f: 2 / 3, say: 'twee derde', text: '⅔ vol' },
		{ label: '¾', f: 3 / 4, say: 'drie kwart', text: '¾ vol' },
		{ label: 'Bijna vol', f: 7 / 8, say: 'bijna vol', text: 'bijna vol' }
	];
	const nl = (n: number, max = 2) => n.toLocaleString('nl-NL', { maximumFractionDigits: max });
	const stuks = (n: number) => `${nl(n, 1)} ${Math.abs(n - 1) < 0.05 ? 'stuk' : 'stuks'}`;

	const p = $derived(pantry.product(productId));
	const stock = $derived(pantry.stockOf(productId));
	const parts = $derived(p ? pantry.partsOf(p) : []);
	const open = $derived(parts.find((x) => x.open));
	const exp = $derived(pantry.nextExpiry(productId));
	const expired = $derived(parts.filter((x) => x.expires_on && daysUntil(x.expires_on) < 0));
	const pieces = $derived(p ? piecesIn(p) : null);
	const single = $derived(!!p && p.pack === 1); // los geteld of gewogen: geen pakken
	const weighed = $derived(!!p && pantry.isWeighed(p)); // elk stuk een eigen gewicht
	const chips = $derived(pieces && pieces <= 24 ? pieces : null);
	const fractions = $derived(!!p && !weighed && !chips && !isLoose(p) && !(p.unit === 'st' && p.pack > 1));
	const exact = $derived(!!p && !(p.unit === 'st' && chips));

	let q = $state('');
	let openPack = $state(false);
	let openMin = $state(false);
	let why = $state(false);
	let error = $state('');
	let confirmDelete = $state(false);
	let menu: HTMLDialogElement | undefined = $state();

	// ---------- net gescand: winkel, prijs en door naar het volgende ----------
	let noStore = $state(false);
	const from = $derived(scan?.store ? pantry.store(scan.store) : undefined);
	const offerStore = $derived(p && from && !p.store_id && !noStore && !onlyElsewhere(p, from.name) ? from : undefined);
	// svelte-ignore state_referenced_locally
	const before = pantry.stockOf(productId);
	const added = $derived(!!scan?.added || stock > before + 1e-9);
	let priceBox: { flush: () => Promise<boolean> } | undefined = $state();
	/** Een ingevulde prijs gaat mee; klopt die niet, dan blijf je hier. */
	const next = (pr: Product, more: boolean) =>
		act(async () => {
			if (priceBox && !(await priceBox.flush())) return;
			if (more) {
				const undo = await pantry.undoable(pr, () => pantry.add(pr.id, pr.pack, pantry.defaultExpiry(pr)));
				toast.show(`${pr.name}: ${single ? 'één' : 'één pak'} erbij`, 'ok', 5000, { label: 'Ongedaan maken', run: () => { undo().catch((e) => toast.show(friendlyError(e), 'warn')); } });
			}
			onNext?.();
		});
	async function keepStore(name: string) {
		await pantry.patchProduct(productId, { store_id: scan!.store });
		tell({ text: `${name} is nu de vaste winkel`, undo: () => pantry.patchProduct(productId, { store_id: null }) });
	}

	// ---------- meldingen met ongedaan maken ----------
	let note = $state<{ text: string; date?: string; undo: () => Promise<void> } | null>(null);
	let timer: ReturnType<typeof setTimeout> | undefined;
	function tell(n: typeof note) {
		clearTimeout(timer);
		note = n;
		if (n) timer = setTimeout(() => (note = null), 7000);
	}
	$effect(() => () => clearTimeout(timer));

	// Eén voor één afhandelen, zodat snel achter elkaar tikken allemaal meetelt.
	let queue: Promise<void> = Promise.resolve();
	function act(fn: () => Promise<unknown>) {
		queue = queue.then(async () => {
			error = '';
			try {
				await fn();
			} catch (e) {
				error = friendlyError(e);
			}
		});
		return queue;
	}
	const go = (v: View) => {
		tell(null);
		error = '';
		view = v;
	};

	// ---------- gewogen stukken ----------
	let fresh = $state('');
	let freshEl: HTMLInputElement | undefined = $state();
	const grams = (s: string) => { const n = Number(s.replace(',', '.').trim()); return s.trim() && Number.isFinite(n) && n >= 0 && n <= 50000 ? n : null; };
	function askPiece() {
		openPack = true;
		tell(null);
		tick().then(() => freshEl?.focus());
	}
	const addPiece = (pr: Product) =>
		act(async () => {
			const n = grams(fresh);
			if (!n) throw new Error('Vul het gewicht in gram in.');
			const until = pantry.defaultExpiry(pr);
			const undo = await pantry.undoable(pr, () => pantry.add(pr.id, n, until, 'los'));
			fresh = '';
			tell(until ? { text: `${fmtQty('g', n)} erbij, goed t/m`, date: until, undo } : { text: `${fmtQty('g', n)} erbij`, undo });
		});
	const setPiece = (pr: Product, x: Part, el: HTMLInputElement) =>
		act(async () => {
			const n = grams(el.value);
			if (n === null) {
				el.value = nl(x.qty, 1);
				throw new Error('Vul het gewicht in gram in.');
			}
			if (Math.abs(n - x.qty) < 0.01) return;
			const undo = await pantry.undoable(pr, () => pantry.setPiece(pr, x.batch, n));
			tell({ text: n ? `Nog ${fmtQty('g', n)}` : 'Stuk op', undo });
		});
	onMount(() => { if (newPiece && weighed) askPiece(); });

	const plus = (pr: Product) =>
		weighed ? askPiece() : act(async () => {
			const until = pantry.defaultExpiry(pr);
			const undo = await pantry.undoable(pr, () => pantry.add(pr.id, pr.pack, until));
			tell(until ? { text: 'Goed t/m', date: until, undo } : { text: 'Erbij, lang houdbaar', undo });
		});
	const minus = (pr: Product) =>
		act(async () => {
			if (pantry.stockOf(pr.id) <= 0) return;
			const first = weighed ? parts[0]?.qty : 0;
			let what = 'vol' as 'open' | 'vol';
			const undo = await pantry.undoable(pr, async () => (what = await pantry.takeOne(pr)));
			const left = pantry.stockOf(pr.id) > 0;
			tell({ text: !left ? 'Alles op' : first ? `Stuk van ${fmtQty('g', first)} op` : pr.pack === 1 ? 'Eén eraf' : what === 'open' ? 'Open pak op' : 'Eén pak op', undo });
		});
	const toss = (pr: Product, fn: () => Promise<unknown>) =>
		act(async () => tell({ text: 'Weggegooid', undo: await pantry.undoable(pr, fn, true) }));
	const stillGood = (pr: Product) =>
		act(async () => {
			const undo = await pantry.undoable(pr, () => pantry.extendExpiry(pr.id, 2));
			tell({ text: 'Goed t/m', date: addDaysISO(todayISO(), 2), undo });
		});
	const setOpen = (pr: Product, qty: number) =>
		act(async () => {
			tell(null);
			await pantry.setOpen(pr, qty);
		});
	function typed(pr: Product, el: HTMLInputElement) {
		const n = Number(el.value.replace(',', '.').trim());
		if (!Number.isFinite(n) || n < 0) {
			error = 'Vul een getal in.';
			return;
		}
		act(async () => {
			tell(null);
			if (isLoose(pr)) await pantry.setStock(pr, n);
			else if (single) {
				// Hele stuks tellen, en hooguit één aangesneden.
				const { full, rest } = packsIn(pr, n);
				await pantry.setOpen(pr, 0);
				await pantry.setStock(pr, full + (rest ? 1 : 0));
				if (rest) await pantry.setOpen(pr, rest);
			}
			else await pantry.setOpen(pr, n);
			el.value = exactValue;
		});
	}
	const setMin = (pr: Product, dir: 1 | -1) =>
		act(async () => {
			const now = pantry.product(pr.id)?.min_qty ?? 0;
			const step = isLoose(pr) || weighed ? 100 : pr.pack;
			const k = now / step;
			const next = (dir > 0 ? Math.floor(k + 1e-6) + 1 : Math.ceil(k - 1e-6) - 1) * step;
			await pantry.patchProduct(pr.id, { min_qty: Math.max(0, next) });
		});

	// ---------- datum per pak ----------
	// Tijdens het kiezen kan een pak een eigen partij krijgen; onthoud daarom om welk pak het ging.
	let picking: Part | null = null;
	function pickDate(e: MouseEvent & { currentTarget: HTMLInputElement }, x: Part) {
		picking = x;
		try {
			e.currentTarget.showPicker?.();
		} catch {
			/* de browser opent de kalender zelf al */
		}
	}
	const setDate = (x: Part, until: string | null) =>
		act(async () => {
			tell(null);
			const batch = await pantry.setPartExpiry(x, until);
			if (picking && picking.batch === x.batch && picking.open === x.open) picking = { ...x, batch, expires_on: until };
		});
	const later = (x: Part, days: number) => {
		const from = x.expires_on && x.expires_on > todayISO() ? x.expires_on : todayISO();
		return setDate(x, addDaysISO(from, days));
	};

	// ---------- teksten ----------
	const big = $derived(!p || stock <= 0 ? 'Op' : p.unit === 'st' ? stuks(stock) : pieces ? stuks((stock / p.pack) * pieces) : fmtQty(p.unit, stock));
	const inPieces = (pr: Product, qty: number) => {
		const n = pieces ? (qty / pr.pack) * pieces : 0;
		return pieces && Math.abs(n - Math.round(n)) < 0.05 ? stuks(n) : fmtQty(pr.unit, qty);
	};
	const openText = $derived.by(() => {
		if (!p) return '';
		if (weighed) return stock > 0 ? 'Gewicht per stuk' : 'Gewicht invullen';
		if (isLoose(p)) return 'Hoeveel precies?';
		if (!open) return single ? 'Eén aangesneden?' : 'Pak al open?';
		const hit = fractions ? FRACTIONS.find((x) => x.f && same(open.qty / p.pack, x.f)) : undefined;
		if (single) return `Aangesneden: ${hit ? hit.label.toLowerCase() : nl(open.qty)}`;
		return `Open pak: ${hit?.text ?? inPieces(p, open.qty)}`;
	});
	const same = (a: number, b: number) => Math.abs(a - b) < 0.006;
	/** Of het open pak voor dit deel gevuld is; 0 = geen open pak. */
	const isOpen = (f: number) => (open && p ? same(open.qty / p.pack, f) : f === 0);
	const exactValue = $derived(!p ? '' : single ? (stock > 0 ? String(Math.round(stock * 100) / 100).replace('.', ',') : '') : open ? String(Math.round(open.qty * 10) / 10).replace('.', ',') : '');
	const minText = $derived.by(() => {
		if (!p || p.min_qty <= 0) return 'Geen';
		if (isLoose(p) || weighed) return fmtQty(p.unit, p.min_qty);
		if (single) return stuks(p.min_qty);
		const n = p.min_qty / p.pack;
		return `${nl(n, 1)} ${n === 1 ? 'pak' : 'pakken'}`;
	});
	const priceText = $derived.by(() => {
		const pr = pantry.pick(productId);
		if (!pr) return '';
		const st = pantry.store(pr.store_id)?.name;
		return `${pr.seen ? '± ' : ''}${p ? pantry.priceSay(p, pr.price) : ''}${st ? ` bij ${st}` : ''}`;
	});
	const subsText = $derived.by(() => {
		const g = p ? pantry.groupOf(p) : [];
		if (!p || !g.length) return '';
		return 'met ' + nameNextTo(g[0], p) + (g.length > 1 ? ` en ${g.length - 1} meer` : '');
	});
	const partName = (x: Part) => {
		if (!p) return '';
		if (isLoose(p) || weighed) return fmtQty(p.unit, x.qty);
		if (x.open) return single ? 'Aangesneden' : 'Open pak';
		if (single) return stuks(x.packs);
		return x.packs === 1 ? 'Vol pak' : `${x.packs} volle pakken`;
	};
	const left = (iso: string | null) => {
		if (!iso) return 'lang houdbaar';
		const n = daysUntil(iso);
		if (n < 0) return n === -1 ? 'gisteren verlopen' : `${-n} dagen over datum`;
		return n === 0 ? 'vandaag de laatste dag' : `nog ${n} ${n === 1 ? 'dag' : 'dagen'}`;
	};
	const tone = (iso: string | null) => (!iso ? '' : daysUntil(iso) < 0 ? 'over' : daysUntil(iso) <= 2 ? 'soon' : '');
	const tossed = $derived(p ? pantry.wasteOf(p.id) : null);
	const tossedCost = $derived(p && tossed ? pantry.wasteCost(p, tossed) : null);
	const expiredText = $derived.by(() => {
		if (!p || !expired.length) return '';
		if (weighed) return `${expired.length > 1 ? piecesText(expired.length) : 'Eén stuk'} over datum`;
		if (expired.length === 1 && expired[0].open && !single) return 'Het open pak is over datum';
		if (expired.length === 1 && expired[0].packs === 1 && !single) return 'Eén pak is over datum';
		return `${inPieces(p, expired.reduce((s, x) => s + x.qty, 0))} over datum`;
	});
</script>

{#snippet minusIcon(size: number)}<svg aria-hidden="true" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round"><path d="M5 12h14" /></svg>{/snippet}
{#snippet plusIcon(size: number)}<svg aria-hidden="true" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><path d="M12 5v14M5 12h14" /></svg>{/snippet}
{#snippet chevron(kind: 'right' | 'down', up = false)}<svg class={['chev', up && 'up']} aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d={kind === 'right' ? 'M9 5l7 7-7 7' : 'M5 9l7 7 7-7'} /></svg>{/snippet}
{#snippet step(dir: -1 | 1)}
	{#if walkTo}
		{const to = $derived(pantry.product((dir === 1 ? walkTo.next : walkTo.prev) ?? ''))}
		<button class="step" data-step={dir} disabled={!to} onclick={() => walkTo?.go(dir)} title={to ? `${to.name} (${dir === 1 ? '→' : '←'})` : undefined} aria-label={`${dir === 1 ? 'Volgend' : 'Vorig'} product${to ? `: ${to.name}` : ''}`}><svg aria-hidden="true" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d={dir === 1 ? 'M9 5l7 7-7 7' : 'M15 5l-7 7 7 7'} /></svg></button>
	{/if}
{/snippet}
{#snippet row(label: string, value: string, to: View, cls = '')}
	<button class="row" onclick={() => go(to)}><span class="lab">{label}</span><span class={['val', cls]}>{value || 'Toevoegen'}</span>{@render chevron('right')}</button>
{/snippet}
{#snippet melding()}
	{#if note}
		<div class="note-bar" role="status">
			<span>{note.text}{#if note.date}{' '}<button class="date" onclick={() => go('datum')} aria-label={`${fmtDate(note.date)}, datum aanpassen`}>{fmtDate(note.date)}</button>{/if}</span>
			<button class="undo" onclick={() => { const n = note; tell(null); if (n) act(n.undo); }}>Ongedaan maken</button>
		</div>
	{/if}
{/snippet}
{#snippet closeBtn()}
	<button class="close" onclick={onClose} aria-label="Sluiten"><svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M6 6l12 12M18 6L6 18" /></svg></button>
{/snippet}

{#if !p}
	<div class="head"><p class="gone">Dit product bestaat niet meer.</p>{@render closeBtn()}</div>
{:else if view === 'hoofd'}
	<div class="head">
		<div class="who">
			<!-- Na een scan begint het venster bij de naam: anders springt bij het prijsveld meteen het toetsenbord open. -->
			<!-- svelte-ignore a11y_autofocus, a11y_no_noninteractive_tabindex -->
			<h2 tabindex={scan ? -1 : undefined} autofocus={!!scan}>{p.name}</h2>
			<div class="meta">
				<span>{p.brand || catName(p.category)}</span>
				{#if pantry.isBio(p)}<span class="bio">BIO</span>{/if}
				{#if gradeOf(p)}<button class="ns" onclick={() => (why = !why)} aria-expanded={why}>Nutri-Score {gradeOf(p)!.toUpperCase()}</button>{/if}
			</div>
		</div>
		{#if !controls.low}<button class="more" onclick={() => menu?.showModal()} aria-label="Wijzigen of verwijderen"><svg aria-hidden="true" width="22" height="22" viewBox="0 0 24 24" fill="currentColor"><circle cx="5" cy="12" r="2" /><circle cx="12" cy="12" r="2" /><circle cx="19" cy="12" r="2" /></svg></button>
		{@render closeBtn()}{/if}
	</div>

	<div class="body">
		{#if why && gradeOf(p)}<p class="why">Via Open Food Facts, berekend met de nieuwste rekenmethode (2023) uit de voedingswaarden op de verpakking. Op het pak kan nog een letter volgens de oude methode staan.</p>{/if}

		{#if expired.length}
			<div class="overdue">
				<div><strong>{expiredText}</strong>{#if expired[0].expires_on}{' '}<span class="nowrap">sinds {fmtDate(expired[0].expires_on)}</span>{/if}</div>
				<div class="two">
					<button class="toss" onclick={() => toss(p, () => pantry.discardExpired(p.id))}>Weggegooid</button>
					<button class="ok" onclick={() => stillGood(p)}>Nog goed</button>
				</div>
			</div>
		{/if}

		{#if tossed && !expired.length && kitchen.stockOn}<p class="tossed"><strong>{tossed.times}× deels of helemaal weggegooid</strong> in 3 maanden, samen {fmtQty(p.unit, tossed.qty)}{tossedCost ? ` (± ${fmtEuro(tossedCost)})` : ''}. {kitchen.wasteTip(p)}</p>{/if}

		{#if offerStore}
			<div class="offer">
				<div>Dit product heeft nog geen vaste winkel. Zet je het op {offerStore.name}?</div>
				<div class="two"><button onclick={() => (noStore = true)}>Nee</button><button class="ok" onclick={() => act(() => keepStore(offerStore.name))}>Ja, {offerStore.name}</button></div>
			</div>
		{/if}
		{#if from && scan?.price && kitchen.pricesOn}<ScanPrice bind:this={priceBox} product={p} storeId={from.id} />{/if}

		<div class="rows">
			{#if stock > 0}{@render row('Houdbaar tot', exp ? fmtDate(exp) : 'lang houdbaar', 'datum', tone(exp))}{/if}
			{#if kitchen.stockOn}<div class="minrow">
				<button class="row" onclick={() => (openMin = !openMin)} aria-expanded={openMin}><span class="lab">Altijd in huis</span><span class="val">{minText}</span>{@render chevron('down', openMin)}</button>
				{#if openMin}
					<div class="minbox">
						<div class="ministep">
							<button onclick={() => setMin(p, -1)} disabled={p.min_qty <= 0} aria-label="Minimum verlagen">{@render minusIcon(20)}</button>
							<output aria-label="Minimaal in huis">{minText}</output>
							<button onclick={() => setMin(p, 1)} aria-label="Minimum verhogen">{@render plusIcon(20)}</button>
						</div>
						<p>{p.min_qty > 0 ? 'Heb je minder, dan komt het vanzelf op je lijst.' : 'Komt alleen op je lijst als een gerecht het nodig heeft.'}</p>
					</div>
				{/if}
			</div>{/if}
			{#if kitchen.pricesOn}{@render row('Prijs', priceText, 'prijs')}{/if}
			{@render row('Groep', subsText, 'vervanger')}
		</div>

		{#if stock > 0}
			<label class="use"><span><strong>Moet op</strong><span class="hint">Stel gerechten hiermee voor</span></span><input type="checkbox" role="switch" aria-label="Moet op" checked={!!p.use_up} onchange={(e) => { const on = e.currentTarget.checked; act(() => pantry.patchProduct(p.id, { use_up: on })); }} /></label>
		{/if}
		{#if error}<div class="error" role="alert">{error}</div>{/if}
	</div>

	<div class={['dock', scan && 'scan']}>
		{@render melding()}
		{#if kitchen.stockOn}<div class="foldrow">{#if !controls.low}{@render step(-1)}{/if}<button class="fold" onclick={() => { openPack = !openPack; tell(null); }} aria-expanded={openPack}>{openText}{@render chevron('down', openPack)}</button>{#if !controls.low}{@render step(1)}{/if}</div>
		{#if openPack}
			<div class="open">
				{#if weighed}
					{#each parts as x (x.batch)}
						<label class="exact piece"><span class={tone(x.expires_on)}>{x.expires_on ? `Tot ${fmtDate(x.expires_on)}` : 'Lang houdbaar'}</span><input value={nl(x.qty, 1)} inputmode="decimal" enterkeyhint="done" aria-label={`Gewicht van het stuk van ${fmtQty('g', x.qty)}`} onchange={(e) => setPiece(p, x, e.currentTarget)} onkeydown={(e) => e.key === 'Enter' && e.currentTarget.blur()} /><span>g</span></label>
					{/each}
					<form class="exact piece" onsubmit={(e) => { e.preventDefault(); addPiece(p); }}>
						<label for="pd-stuk">Nieuw stuk</label><input id="pd-stuk" bind:this={freshEl} bind:value={fresh} inputmode="decimal" enterkeyhint="done" autocomplete="off" /><span>g</span>
						<button disabled={!fresh.trim()}>Erbij</button>
					</form>
				{/if}
				{#if chips}
					<div class="grid" style:--cols={chips > 12 ? 6 : 4} role="group" aria-label="Stuks in het open pak">
						{#each Array.from({ length: chips }, (_, i) => i) as n (n)}
							<button class={['chip', isOpen(n / chips) && 'on']} onclick={() => setOpen(p, (n * p.pack) / chips)} aria-pressed={isOpen(n / chips)} aria-label={n === 0 ? 'Geen' : stuks(n)}>{n === 0 ? 'Geen' : n}</button>
						{/each}
					</div>
				{:else if fractions}
					<div class="grid" style:--cols={4} role="group" aria-label={single ? 'Wat is er over van wat is aangesneden' : 'Wat zit er nog in het open pak'}>
						{#each FRACTIONS as x (x.f)}
							<button class={['chip', isOpen(x.f) && 'on']} onclick={() => setOpen(p, x.f * p.pack)} aria-pressed={isOpen(x.f)} aria-label={single && !x.f ? 'geen' : x.say}><span class={{ word: x.label.length > 2 }}>{single && !x.f ? 'Geen' : x.label}</span><span class="gauge" aria-hidden="true"><i style:width={`${x.f * 100}%`}></i></span></button>
						{/each}
					</div>
				{/if}
				{#if exact && !weighed}
					<label class="exact"><span>{single ? 'In totaal' : 'In het open pak zit nog'}</span><input value={exactValue} inputmode="decimal" enterkeyhint="done" onchange={(e) => typed(p, e.currentTarget)} onkeydown={(e) => e.key === 'Enter' && e.currentTarget.blur()} /><span>{p.unit === 'st' ? 'stuks' : p.unit}</span></label>
				{/if}
			</div>
		{/if}
		<div class="amount">
			<button class="round" onclick={() => minus(p)} disabled={stock <= 0} aria-label={weighed ? 'Eén stuk op' : single ? 'Eén minder' : 'Eén pak minder'}>{@render minusIcon(26)}</button>
			<div class="now" aria-live="polite"><div class={['big', big.length > 6 && 'long']}>{big}</div><div class="small">{packText(p, parts)}</div></div>
			<button class="round add" onclick={() => plus(p)} aria-label={weighed ? 'Nieuw stuk erbij' : single ? 'Eén erbij' : 'Eén pak erbij'}>{@render plusIcon(26)}</button>
		</div>
		{:else if !controls.low && walkTo}<div class="foldrow">{@render step(-1)}<span></span>{@render step(1)}</div>{/if}
		{#if scan && onNext}
			<div class={['next', added && 'one']}>
				<button onclick={() => next(p, false)} class={{ go: added }}>Volgende scannen</button>
				{#if !added && !weighed && kitchen.stockOn}<button class="go" onclick={() => next(p, true)} aria-label={`${single ? 'Eén' : 'Eén pak'} erbij en volgende scannen`}>+1 en volgende</button>{/if}
			</div>
		{/if}
		{#if controls.low}<div class="lowrow">{@render step(-1)}<div class="low"><button onclick={() => menu?.showModal()} aria-label="Wijzigen of verwijderen">Wijzigen</button><button onclick={onClose}>Sluiten</button></div>{@render step(1)}</div>{/if}
	</div>
{:else}
	<div class="head sub-head">
		<button class={['back', controls.low && view !== 'wijzigen' && 'hide']} onclick={() => go(backOf(view) ?? 'hoofd')} aria-label="Terug"><svg aria-hidden="true" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M15 5l-7 7 7 7" /></svg></button>
		<div class="who"><h2>{TITLES[view]}</h2><div class="meta">{p.name}{view === 'prijs' && !pantry.isWeighed(p) ? `, ${fmtPack(p)}` : ''}</div></div>
	</div>
	<div class="body">
		{#if view === 'datum'}
			{#each parts as x, i (i)}
				<div class="part">
					<div class="parthead">
						<div><strong>{partName(x)}</strong><div class={['hint', tone(x.expires_on)]}>{x.open && !single ? `${inPieces(p, x.qty)}, ` : ''}{left(x.expires_on)}</div></div>
						<span class="datebtn">
							<span>{x.expires_on ? fmtDate(x.expires_on) : 'Datum kiezen'}</span>
							<svg aria-hidden="true" width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M4 7a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v11a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2zM4 10h16M8 3v4M16 3v4" /></svg>
							<input type="date" value={x.expires_on ?? ''} aria-label={`Houdbaar tot, ${partName(x).toLowerCase()}`} onclick={(e) => pickDate(e, x)} onchange={(e) => setDate(picking ?? x, e.currentTarget.value || null)} onblur={() => (picking = null)} />
						</span>
					</div>
					<div class="partacts">
						{#if x.expires_on}
							<button onclick={() => later(x, 1)}>+1 dag</button>
							<button onclick={() => later(x, 3)}>+3 dagen</button>
						{/if}
						<button class="red" onclick={() => toss(p, () => pantry.discardPart(p, x))}>Weggegooid</button>
					</div>
				</div>
			{/each}
			{#if !parts.length}<p class="hint" style="margin: 0">Niets in huis.</p>{/if}
		{:else if view === 'prijs'}
			<PriceCard product={p} />
		{:else if view === 'vervanger'}
			<SubsCard product={p} onSearch={() => { q = ''; go('zoeken'); }} />
		{:else if view === 'zoeken'}
			<div class="tall"><SubsCard product={p} search {q} onLinked={() => go('vervanger')} /></div>
		{:else}
			<ProductForm initial={p} isNew={false} onSaved={() => go('hoofd')} onCancel={() => go('hoofd')} />
		{/if}
		{#if error}<div class="error" role="alert">{error}</div>{/if}
	</div>
	{#if view === 'zoeken'}
		<div class={['dock', 'plain', controls.low && 'withback']}>
			{#if controls.low}<button class="back" onclick={() => go('vervanger')} aria-label="Terug"><svg aria-hidden="true" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M15 5l-7 7 7 7" /></svg></button>{/if}
			<label class="find"><svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M11 4a7 7 0 1 0 0 14a7 7 0 1 0 0-14M20 20l-4-4" /></svg><input type="search" bind:value={q} placeholder="Zoek in al je producten" aria-label="Zoek in al je producten" enterkeyhint="search" /></label>
		</div>
	{:else if view !== 'wijzigen'}
		<div class="dock plain">
			{@render melding()}
			<div class="lowrow end">{@render step(-1)}<button class="done" onclick={() => go('hoofd')}>Klaar</button>{@render step(1)}</div>
		</div>
	{/if}
{/if}

{#if p}
	<dialog bind:this={menu} class="menu" aria-label={`${p.name}: wijzigen of verwijderen`} onclick={(e) => e.target === menu && menu?.close()}>
		<div class="acts">
			<button onclick={() => { menu?.close(); go('wijzigen'); }}>Wijzigen<span>Naam, merk, soort, winkel, bio, volkoren en barcode</span></button>
			<button class="red" onclick={() => { menu?.close(); confirmDelete = true; }}>Verwijderen</button>
		</div>
		<button class="cancel" onclick={() => menu?.close()}>Annuleren</button>
	</dialog>
	<Confirm
		bind:open={confirmDelete}
		title={`${p.name} verwijderen?`}
		text="Het product en de voorraad ervan verdwijnen uit je huishouden. Dit kan niet ongedaan worden gemaakt."
		confirmLabel="Verwijderen"
		danger
		onConfirm={async () => { await pantry.deleteProduct(p.id); onClose(); }}
	/>
{/if}

<style>
	button { font: inherit; color: inherit; cursor: pointer; }
	button:disabled { cursor: default; }
	.head { position: sticky; top: 0; z-index: 2; display: flex; align-items: flex-start; gap: 6px; padding: 18px 20px 12px; background: var(--bg); }
	.sub-head { align-items: center; }
	.who { flex: 1; min-width: 0; }
	.who h2 { font-size: 22px; line-height: 1.25; letter-spacing: -0.01em; overflow-wrap: anywhere; }
	.meta { display: flex; flex-wrap: wrap; align-items: center; column-gap: 8px; min-height: 24px; margin-top: 3px; font-size: 15px; color: var(--muted); }
	.gone { flex: 1; margin: 8px 0; }
	.bio { font-size: 13px; font-weight: 600; color: #2f5c12; background: #e3f1d8; border-radius: 10px; padding: 2px 8px; }
	.ns { position: relative; border: none; background: none; padding: 0; font-size: 13px; color: var(--muted); }
	.ns::after { content: ''; position: absolute; inset: -12px -6px; }
	.more, .close, .back { width: 44px; height: 44px; flex-shrink: 0; display: grid; place-items: center; padding: 0; border: none; border-radius: 50%; background: none; }
	.more { color: var(--muted); }
	.close { background: var(--card); }
	.back { margin-left: -10px; }
	.hide { display: none; }
	.withback { display: flex; align-items: center; gap: 6px; }
	.withback .find { flex: 1; min-width: 0; }
	:global(.left) .withback { flex-direction: row; }
	h2:focus { outline: none; }
	/* Typ je de prijs, dan schuift de onderbalk mee; anders blijft er boven het toetsenbord te weinig over. */
	:global(.typing) .dock.scan { position: static; }
	.next { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; margin-top: 12px; }
	.next.one { grid-template-columns: 1fr; }
	.next button { min-height: 50px; padding: 0 8px; border: 1px solid var(--line); border-radius: 14px; background: var(--card); font-size: 15px; font-weight: 600; }
	.next .go { border-color: var(--green); background: var(--green); color: #fff; }
	:global(.left) .next .go { order: -1; }
	.low { flex: 1; display: grid; grid-template-columns: 1fr 1fr; gap: 8px; }
	.lowrow { display: flex; align-items: center; gap: 8px; margin-top: 12px; }
	.lowrow.end { margin-top: 0; }
	.step { width: 46px; height: 46px; flex-shrink: 0; display: grid; place-items: center; padding: 0; border: 1px solid var(--line); border-radius: 14px; background: var(--card); color: var(--ink); }
	.step:disabled { opacity: 0.35; }
	.foldrow { display: flex; align-items: center; margin-bottom: 10px; }
	.low button { min-height: 46px; border: 1px solid var(--line); border-radius: 14px; background: var(--card); font-size: 15px; font-weight: 600; }
	:global(.left) .low button:last-child { order: -1; }
	.body { flex: 1; display: flex; flex-direction: column; gap: 18px; padding: 6px 20px 18px; }
	.why { margin: 0; font-size: 14px; color: var(--muted); }
	.nowrap { white-space: nowrap; }

	.offer { display: grid; gap: 12px; background: var(--card); border: 1px solid var(--line); border-radius: 18px; padding: 14px 16px; font-size: 15px; line-height: 1.45; }
	.offer .ok { border-color: var(--green); color: var(--green-ink); background: var(--green-soft); }
	.overdue { display: grid; gap: 12px; background: var(--danger-soft); border-radius: 18px; padding: 14px 16px; font-size: 15px; line-height: 1.45; }
	.overdue strong { color: var(--danger); }
	.two { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; }
	.two button { min-height: 44px; border-radius: 12px; font-size: 15px; font-weight: 600; border: 1px solid var(--line); background: var(--card); }
	.two .toss { background: var(--danger); border-color: var(--danger); color: #fff; }

	.rows { background: var(--card); border: 1px solid var(--line); border-radius: 18px; padding: 0 16px; }
	.rows > :not(:first-child) { border-top: 1px solid var(--line); }
	.row { width: 100%; display: flex; align-items: center; gap: 10px; min-height: 57px; padding: 0; border: none; background: none; font-size: 16px; text-align: left; }
	.lab { flex: 1 0 auto; }
	.val { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--muted); }
	.soon { color: #8a5300 !important; font-weight: 600; }
	.over { color: var(--danger) !important; font-weight: 600; }
	.chev { flex-shrink: 0; color: var(--muted); transition: transform 0.15s; }
	.chev.up { transform: rotate(180deg); }
	.minbox { padding: 0 0 16px; text-align: center; }
	.minbox p { margin: 10px 0 0; font-size: 14px; color: var(--muted); }
	.ministep { display: flex; align-items: center; justify-content: center; gap: 16px; }
	.ministep output { min-width: 96px; font-size: 20px; font-weight: 700; }
	.ministep button { width: 48px; height: 48px; border-radius: 50%; border: 1px solid var(--line); background: var(--card); display: grid; place-items: center; padding: 0; }
	.ministep button:disabled { opacity: 0.4; }

	.use { display: flex; align-items: center; justify-content: space-between; gap: 12px; min-height: 70px; padding: 0 16px; background: var(--card); border: 1px solid var(--line); border-radius: 18px; cursor: pointer; }
	.use strong { display: block; font-size: 16px; }
	.hint { font-size: 14px; color: var(--muted); line-height: 1.45; }
	.use input { appearance: none; position: relative; flex-shrink: 0; width: 54px; height: 32px; margin: 0; border-radius: 16px; background: #858f87; cursor: pointer; transition: background 0.15s; }
	.use input::before { content: ''; position: absolute; top: 3px; left: 3px; width: 26px; height: 26px; border-radius: 50%; background: #fff; transition: transform 0.15s; }
	.use input:checked { background: var(--green); }
	.use input:checked::before { transform: translateX(22px); }

	.dock { position: sticky; bottom: 0; z-index: 2; padding: 8px 20px calc(env(safe-area-inset-bottom) + 20px); background: var(--bg); border-top: 1px solid var(--line); }
	.dock.plain { border-top: none; padding-top: 6px; }
	.fold { display: flex; align-items: center; gap: 6px; min-height: 44px; margin: 0 auto; padding: 0 12px; border: none; background: none; font-size: 15px; font-weight: 600; color: var(--green-ink); }
	.fold .chev, .fold :global(.chev) { color: inherit; }
	.open { display: grid; gap: 8px; padding-bottom: 12px; }
	.grid { display: grid; grid-template-columns: repeat(var(--cols), minmax(0, 1fr)); gap: 8px; }
	.chip { display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 6px; min-height: 54px; padding: 0; border-radius: 14px; border: 1px solid var(--line); background: var(--card); font-size: 18px; font-weight: 600; line-height: 20px; }
	.chip.on { border-color: var(--green); background: var(--green-soft); color: var(--green-ink); }
	.chip .word { font-size: 14px; }
	.gauge { width: 48px; height: 4px; border-radius: 2px; background: var(--line); overflow: hidden; }
	.gauge i { display: block; height: 100%; background: var(--green); }
	.exact { display: flex; align-items: center; justify-content: center; gap: 8px; min-height: 48px; font-size: 15px; color: var(--muted); }
	.tossed { margin: 0; padding: 12px 14px; border: 1px solid var(--line); border-radius: 14px; font-size: 15px; line-height: 1.45; }
	.piece { justify-content: flex-start; min-height: 46px; }
	.piece > :first-child { flex: 1; text-align: left; }
	.piece button { min-height: 44px; padding: 0 14px; border: 1px solid var(--green); border-radius: 10px; background: var(--green-soft); color: var(--green-ink); font: inherit; font-weight: 600; cursor: pointer; }
	.piece button:disabled { opacity: 0.45; }
	.exact input { width: 80px; height: 44px; padding: 0 10px; border: 1px solid var(--line); border-radius: 10px; background: var(--card); color: var(--ink); font-size: 16px; font-weight: 600; text-align: right; }
	.amount { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
	.now { min-width: 0; text-align: center; }
	.big { font-size: 50px; line-height: 1.1; font-weight: 700; letter-spacing: -0.03em; }
	.big.long { font-size: 34px; letter-spacing: -0.02em; }
	.small { margin-top: 4px; font-size: 15px; color: var(--muted); }
	.round { width: 64px; height: 64px; flex-shrink: 0; display: grid; place-items: center; padding: 0; border-radius: 50%; border: 1px solid var(--line); background: var(--card); touch-action: pan-x pan-y; }
	.round.add { border-color: var(--green); background: var(--green); color: #fff; }
	.round:disabled { opacity: 0.4; }
	.tall { min-height: 40dvh; }
	.find { display: flex; align-items: center; gap: 10px; min-height: 52px; padding: 0 16px; background: var(--card); border: 1px solid var(--line); border-radius: 16px; color: var(--muted); }
	.find:focus-within { border-color: var(--green); }
	.find input { flex: 1; min-width: 0; height: 50px; border: none; outline: none; background: none; font-size: 16px; color: var(--ink); }
	.done { width: 100%; min-height: 56px; border: none; border-radius: 16px; background: var(--green); color: #fff; font-size: 17px; font-weight: 600; }

	.note-bar { position: absolute; left: 20px; right: 20px; bottom: calc(100% + 12px); display: flex; align-items: center; justify-content: space-between; gap: 6px; padding: 8px 6px 8px 16px; border-radius: 16px; background: #13251d; color: #f6f5f0; font-size: 15px; box-shadow: 0 6px 24px rgba(0, 0, 0, 0.2); }
	.note-bar button { min-height: 44px; border: none; background: none; }
	.note-bar .date { padding: 0; text-decoration: underline; text-underline-offset: 3px; }
	.note-bar .undo { padding: 0 10px; font-weight: 600; color: #9fe0ba; white-space: nowrap; }

	.part { display: grid; gap: 14px; padding: 16px; background: var(--card); border: 1px solid var(--line); border-radius: 18px; }
	.parthead { display: flex; align-items: center; justify-content: space-between; gap: 12px; }
	.datebtn { position: relative; display: flex; align-items: center; gap: 10px; flex-shrink: 0; min-height: 44px; padding: 0 12px; border: 1px solid var(--line); border-radius: 12px; font-weight: 600; }
	.datebtn svg { color: var(--muted); }
	.datebtn input { position: absolute; inset: 0; width: 100%; height: 100%; opacity: 0; border: none; padding: 0; cursor: pointer; font-size: 16px; }
	.datebtn:focus-within { outline: 3px solid color-mix(in srgb, var(--green) 55%, transparent); outline-offset: 2px; }
	.partacts { display: flex; gap: 8px; }
	.partacts button { flex: 1; min-height: 44px; border: none; border-radius: 12px; background: var(--bg); font-size: 15px; font-weight: 600; }
	.partacts .red { flex: 1.3; background: none; }
	.red { color: var(--danger) !important; }

	.menu { border: none; padding: 0; margin: auto auto calc(env(safe-area-inset-bottom) + 16px); width: calc(100% - 24px); max-width: 536px; background: none; color: var(--ink); }
	.menu::backdrop { background: rgba(19, 37, 29, 0.5); }
	.acts { background: var(--card); border-radius: 20px; overflow: hidden; }
	.acts button { display: block; width: 100%; min-height: 60px; padding: 10px 20px; border: none; background: none; font-size: 17px; font-weight: 600; text-align: left; }
	.acts button + button { border-top: 1px solid var(--line); }
	.acts span { display: block; margin-top: 2px; font-size: 14px; font-weight: 400; color: var(--muted); }
	.cancel { width: 100%; min-height: 58px; margin-top: 10px; border: none; border-radius: 20px; background: var(--card); font-size: 17px; font-weight: 600; }
	@media (min-width: 640px) { .menu { margin: auto; } }
	@media (prefers-color-scheme: dark) {
		.soon { color: var(--yellow) !important; }
		.round.add, .done, .next .go { color: #0d1f16; }
		.two .toss { color: #3a0d09; }
		.note-bar { background: #eef2ee; color: #13251d; }
		.note-bar .undo { color: #075c2e; }
	}
</style>
