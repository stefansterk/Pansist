<script lang="ts">
	import { onMount } from 'svelte';
	import { asset } from '$app/paths';
	import type { TextLine } from '#lib/ocr.js';
	import { isSure, matchLabel, readLabel, tokens, type Label, type Match } from '#lib/shelfLabel.js';
	import { friendlyError } from '#lib/auth.svelte.js';
	import { matching } from '#lib/matchOrder.js';
	import { pantry } from '#lib/pantry.svelte.js';
	import { shopping, type Line, type ShoppingItem } from '#lib/shopping.svelte.js';
	import { packsFor } from '#lib/offers.js';
	import type { Scan } from '#lib/barcode.js';
	import { scanShare } from '#lib/scanShare.svelte.js';
	import ScanHelp from './ScanHelp.svelte';
	import { addDaysISO, fmtDate, fmtEuro, fmtPack, todayISO } from '#lib/format.js';

	/** Schaplabels scannen bij één winkel: prijs lezen, product op de lijst zoeken, en na een tik afvinken. */
	let { store, lines, onCheck }: { store: { id: string; name: string }; lines: Line[]; onCheck: (l: Line) => Promise<ShoppingItem | null> } = $props();

	let video = $state<HTMLVideoElement>();
	let error = $state('');
	let camera = $state(false);
	let part = $state(0);
	let ready = $state(false);
	let slow = $state(false);
	let torchAvailable = $state(false);
	let torchOn = $state(false);

	let stream: MediaStream | null = null;
	let reader: Worker | null = null;
	let codes: Worker | null = null;
	let codesReady = false;
	let codeBusy = false;
	let reading = false;
	let stopped = false;
	let timer: ReturnType<typeof setTimeout> | undefined;
	const canvas = typeof document === 'undefined' ? null : document.createElement('canvas');

	// ---------- wat er gelezen is ----------
	type Hit = { label: Label; photo: string; matches: Match[]; product: string | null; byCode: boolean; lines: TextLine[]; found: string | null; manual: boolean };
	let hit = $state<Hit | null>(null);
	let previous: Label[] = [];
	let code = '';
	let price = $state('');
	let offer = $state(false);
	let until = $state('');
	let busy = $state(false);
	let saveError = $state('');
	let search = $state('');
	let choosing = $state(false);
	let last = $state('');
	let help = $state(false);
	let latest: TextLine[] = [];

	// ---------- eerder zelf gekozen producten onthouden, op deze telefoon ----------
	const KEY = 'pansist-schaplabels';
	const nameKey = (l: Label) => `${store.id}|${[...new Set(l.words)].sort().join(' ')}|${l.size ? `${l.size.n}${l.size.unit}` : ''}`;
	function remembered(): Record<string, string> {
		try { return JSON.parse(localStorage.getItem(KEY) ?? '{}'); } catch { return {}; }
	}
	function remember(l: Label, id: string) {
		if (!l.words.length) return;
		try {
			const all = Object.entries({ ...remembered(), [nameKey(l)]: id });
			localStorage.setItem(KEY, JSON.stringify(Object.fromEntries(all.slice(-300))));
		} catch { /* dan niet */ }
	}

	onMount(() => {
		scanShare.load();
		const base = new URL(asset('ocr/det.onnx' as Parameters<typeof asset>[0]), location.href).href.replace(/det\.onnx.*$/, '');
		reader = new Worker(new URL('../ocr.worker.ts', import.meta.url), { type: 'module' });
		reader.onmessage = (e) => {
			const m = e.data;
			if (m.type === 'progress') part = m.part;
			else if (m.type === 'ready') { ready = true; waiting(); }
			else if (m.type === 'error') { console.warn('lezer', m.message); error = navigator.onLine ? 'Het lezen van labels lukt niet op deze telefoon. Vul de prijs zelf in via ⋯ bij het product.' : 'Voor de eerste keer is internet nodig om de lezer op te halen.'; }
			else if (m.type === 'result') { reading = false; if (!hit && !help) { latest = m.lines; look(m.lines); } }
		};
		reader.onerror = () => (error = 'Het lezen van labels lukt niet op deze telefoon. Vul de prijs zelf in via ⋯ bij het product.');
		reader.postMessage({ type: 'init', base });
		// Een barcode in beeld, op het label of op het pak zelf, wijst het product zeker aan.
		codes = new Worker(new URL('../scanner.worker.ts', import.meta.url), { type: 'module' });
		codes.onmessage = (e) => {
			if (e.data.type === 'ready') codesReady = true;
			if (e.data.type === 'result') { codeBusy = false; const s = e.data.scan as Scan | null; if (s && pantry.byCode(s.code)) code = s.code; }
		};
		codes.postMessage({ type: 'init', wasmUrl: new URL(asset('zxing/zxing_reader.wasm' as Parameters<typeof asset>[0]), location.href).href });
		start();
		return () => {
			stopped = true;
			clearTimeout(timer);
			stream?.getTracks().forEach((t) => t.stop());
			reader?.terminate();
			codes?.terminate();
		};
	});

	async function start() {
		try {
			stream = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: { ideal: 'environment' }, width: { ideal: 1920 }, height: { ideal: 1080 } } });
			if (stopped) return stream.getTracks().forEach((t) => t.stop());
			const track = stream.getVideoTracks()[0];
			const caps = (track.getCapabilities?.() ?? {}) as MediaTrackCapabilities & { focusMode?: string[]; torch?: boolean };
			if (caps.focusMode?.includes('continuous')) track.applyConstraints({ advanced: [{ focusMode: 'continuous' } as MediaTrackConstraintSet] }).catch(() => {});
			torchAvailable = !!caps.torch;
			if (!video) return;
			video.srcObject = stream;
			await video.play();
			camera = true;
			waiting();
			loop();
		} catch (e) {
			error = e instanceof Error && e.name === 'NotAllowedError' ? 'Geen toegang tot de camera. Sta de camera toe in de instellingen van je browser.' : 'De camera start niet. Vul de prijs zelf in via ⋯ bij het product.';
		}
	}

	/** Lukt het lezen een tijdje niet, geef dan een tip. */
	function waiting() {
		slow = false;
		clearTimeout(timer);
		if (camera && ready) timer = setTimeout(() => (slow = true), 7000);
	}

	function loop() {
		if (stopped) return;
		if (camera && !hit && !help && video?.videoWidth && canvas && ((ready && !reading) || (codesReady && !codeBusy))) {
			// Precies het stuk dat je in beeld ziet.
			const vw = video.videoWidth;
			const vh = video.videoHeight;
			const sw = Math.min(vw, Math.round((vh * 4) / 3));
			const sh = Math.min(vh, Math.round((vw * 3) / 4));
			const w = Math.min(1080, sw);
			const h = Math.round((w * sh) / sw);
			canvas.width = w;
			canvas.height = h;
			const c = canvas.getContext('2d', { willReadFrequently: true })!;
			c.drawImage(video, (vw - sw) / 2, (vh - sh) / 2, sw, sh, 0, 0, w, h);
			if (codesReady && !codeBusy) {
				codeBusy = true;
				createImageBitmap(canvas).then((bitmap) => codes?.postMessage({ type: 'frame', bitmap }, [bitmap])).catch(() => (codeBusy = false));
			}
			if (ready && !reading) {
				reading = true;
				const d = c.getImageData(0, 0, w, h);
				shot = canvas.toDataURL('image/jpeg', 0.85);
				reader?.postMessage({ type: 'frame', pic: { data: d.data, width: w, height: h } }, [d.data.buffer]);
			}
		}
		setTimeout(loop, 60);
	}
	let shot = '';

	const items = () => pantry.products.map((p) => ({ id: p.id, name: p.name, brand: p.brand, pack: p.pack, unit: p.unit, listed: lines.some((l) => l.product_id === p.id) }));

	function look(found: TextLine[]) {
		const label = readLabel(found, todayISO());
		if (label.price === null || (!label.words.length && !code)) return;
		// Klopt de prijs met de kiloprijs, dan is één keer lezen genoeg. Anders moet hij twee keer hetzelfde zijn.
		const same = previous.some((p) => p.price === label.price && p.minQty === label.minQty);
		previous = [...previous.slice(-2), label];
		if (!label.checked && !same) return;
		// Woorden en datum die de ene keer wel en de andere keer niet te lezen waren.
		const others = previous.filter((p) => p.price === label.price);
		const full: Label = { ...label, words: [...new Set(others.flatMap((p) => p.words))], size: label.size ?? others.find((p) => p.size)?.size ?? null, until: label.until ?? others.find((p) => p.until)?.until ?? null };
		const byCode = code ? pantry.byCode(code) : null;
		const known = pantry.product(remembered()[nameKey(full)] ?? '');
		const matches = matchLabel(full, items());
		const sure = known?.id ?? (isSure(matches) ? matches[0].id : null);
		// Wijst een barcode in beeld iets anders aan dan de tekst, dan is het misschien het pak ernaast: laat kiezen.
		const product = byCode && sure && byCode.id !== sure ? null : (byCode?.id ?? sure);
		if (byCode && !matches.some((m) => m.id === byCode.id)) matches.unshift({ id: byCode.id, score: 1 });
		hit = { label: full, photo: shot, matches, product, byCode: !!byCode && product === byCode.id, lines: found, found: product, manual: false };
		price = full.price!.toFixed(2).replace('.', ',');
		offer = full.offer;
		until = full.until ?? addDaysISO(todayISO(), 6);
		choosing = !product;
		search = '';
		saveError = '';
		clearTimeout(timer);
		navigator.vibrate?.(60);
	}

	/** De app kan er niets van maken: zelf product en prijs invullen, met de foto erbij. */
	function byHand() {
		const label = readLabel(latest, todayISO());
		hit = { label: { ...label, price: null, single: null, minQty: 1, offerText: null }, photo: shot, matches: matchLabel(label, items()), product: null, byCode: false, lines: latest, found: null, manual: true };
		price = '';
		offer = false;
		until = addDaysISO(todayISO(), 6);
		choosing = true;
		search = '';
		saveError = '';
		clearTimeout(timer);
	}
	const again = () => { hit = null; previous = []; code = ''; waiting(); };

	const product = $derived(hit?.product ? pantry.product(hit.product) : undefined);
	const line = $derived(product ? lines.find((l) => l.product_id === product.id) : undefined);
	const known = $derived(product ? pantry.priceAt(product.id, store.id) : null);
	const usual = $derived(known && !known.seen && !known.is_offer ? pantry.shelfPrice(known) : null);
	/** De keuzes: wat op het label lijkt, en daarna wat hier nog op de lijst staat. */
	const choices = $derived.by(() => {
		if (!hit) return [];
		if (search.trim().length > 1) return matching(pantry.products, search, (p) => p.name, (p) => p.brand ?? '').slice(0, 6);
		const ids = [...hit.matches.slice(0, 4).map((m) => m.id), ...lines.map((l) => l.product_id)].filter((x): x is string => !!x);
		return [...new Set(ids)].map((id) => pantry.product(id)).filter((p) => !!p).slice(0, 6);
	});

	async function save(tick: boolean) {
		if (!hit || !product) return;
		const n = Number(price.replace(',', '.').replace('€', '').trim());
		if (!price.trim() || !(n > 0)) return (saveError = 'Vul een prijs in, bijvoorbeeld 1,29.');
		if (offer && until < todayISO()) return (saveError = 'De einddatum is al voorbij.');
		const { label } = hit;
		const p = product;
		const l = line;
		busy = true;
		saveError = '';
		try {
			const terms = offer ? { offer_text: label.offerText, offer_min_qty: label.minQty, offer_card: label.card } : {};
			const item = tick && l ? await onCheck(l) : null;
			if (shopping.online) {
				// Bij "vanaf 2 stuks" staat de gewone prijs er meestal ook op: die bewaren we ook.
				if (offer && label.single) await pantry.addPrice(p.id, store.id, label.single);
				await pantry.addPrice(p.id, store.id, n, offer, offer ? until : null, false, null, terms);
				if (item?.qty) {
					const packs = packsFor(item.qty, p.pack);
					const each = offer ? (packs >= label.minQty ? n : (label.single ?? n)) : n * (1 - pantry.discountAt(p.id, store.id, false) / 100);
					await shopping.notePaid(item, Math.round(each * (item.qty / p.pack) * 100) / 100);
				}
			}
			if (!hit.byCode) remember(label, p.id);
			// Alleen als er iets te leren valt, en alleen als je dat hebt aangezet.
			const wrong = hit.manual ? 'lezen' : label.price === null || Math.abs(n - label.price) > 0.005 || offer !== label.offer || (offer && !!label.until && until !== label.until) ? 'prijs' : hit.found !== p.id ? 'product' : null;
			if (wrong && scanShare.on && shopping.online) {
				const { price: rp, offer: ro, offerText, minQty, until: ru, size, words, checked } = label;
				scanShare.send(wrong, store.name, hit.photo, hit.lines, { price: rp, offer: ro, offerText, minQty, until: ru, size, words, checked, product: pantry.product(hit.found ?? '')?.name ?? null }, { price: n, offer, until: offer ? until : null, product: p.name, brand: p.brand ?? null, pack: p.pack, unit: p.unit });
			}
			last = `${p.name} ${tick && l ? 'afgevinkt' : 'opgeslagen'}, ${shopping.online ? fmtEuro(n) : 'prijs niet bewaard zonder internet'}`;
			again();
		} catch (e) {
			saveError = friendlyError(e);
		} finally {
			busy = false;
		}
	}

	async function toggleTorch() {
		const track = stream?.getVideoTracks()[0];
		if (!track) return;
		torchOn = !torchOn;
		await track.applyConstraints({ advanced: [{ torch: torchOn } as MediaTrackConstraintSet] }).catch(() => (torchOn = false));
	}
	const pick = (id: string) => { if (hit) hit = { ...hit, product: id, byCode: false }; choosing = false; search = ''; };
	const sizeOff = $derived(!!hit?.label.size && !!product && hit.label.size.unit !== 'st' && product.unit === hit.label.size.unit && product.pack > 1 && Math.abs(hit.label.size.n / product.pack - 1) > 0.03);
	const text = $derived(hit ? tokens(hit.label.words.join(' ')).join(' ') : '');
</script>

{#if help}<ScanHelp onDone={() => { help = false; waiting(); }} />{/if}
<div class="stack" hidden={help}>
	{#if error}<div class="error" role="alert">{error}</div>{/if}
	{#if !error || hit}
		<div class={['frame', hit && 'small']}>
			<!-- svelte-ignore a11y_media_has_caption -->
			<video bind:this={video} playsinline muted autoplay hidden={!!hit}></video>
			{#if hit}<img src={hit.photo} alt="Het gescande label" />{/if}
			{#if !hit}
				<div class="aim" aria-hidden="true"></div>
				{#if !camera}<div class="hint">Camera starten…</div>
				{:else if !ready}<div class="hint low">Lezer klaarzetten{part > 0 && part < 1 ? ` ${Math.round(part * 100)}%` : '…'}</div>{/if}
				{#if torchAvailable}
					<button class="torch" onclick={toggleTorch} aria-pressed={torchOn} aria-label={torchOn ? 'Lamp uit' : 'Lamp aan'}>
						<svg aria-hidden="true" width="22" height="22" viewBox="0 0 24 24" fill={torchOn ? 'currentColor' : 'none'} stroke="currentColor" stroke-width="2" stroke-linejoin="round"><path d="M13 2 4 14h7l-1 8 9-12h-7z" /></svg>
					</button>
				{/if}
			{/if}
		</div>
	{/if}

	{#if !hit && !error}
		{#if last}<div class="done" role="status">✓ {last}</div>{/if}
		<p class="sub" style="margin: 0; text-align: center">
			{#if part > 0 && !ready}De eerste keer haalt de app de lezer op, hooguit 17 MB.
			{:else if slow}Lukt het niet? Kom iets dichterbij, houd de telefoon recht en voorkom glans.
			{:else}Houd het label in het kader, met naam en prijs.{/if}
		</p>
		{#if slow && ready}<button class="btn" onclick={byHand}>Zelf invullen</button>{/if}
		<button class="btn link helpbtn" onclick={() => (help = true)}>{scanShare.on ? 'Je deelt labels die misgaan' : 'Help de scanner verbeteren'}</button>
	{/if}

	{#if hit}
		{#if choosing}
			<div class="stack">
				<h3>Welk product is dit?</h3>
				{#if text}<p class="sub" style="margin: 0">Gelezen: {text}</p>{/if}
				<input class="input" placeholder="Zoek in je producten" bind:value={search} aria-label="Zoek in je producten" />
				{#if choices.length}
					<ul class="card pick">
						{#each choices as p (p.id)}
							<li><button onclick={() => pick(p.id)}><span>{p.name}</span><span class="sub">{fmtPack(p)}{lines.some((l) => l.product_id === p.id) ? ', op je lijst' : ''}</span></button></li>
						{/each}
					</ul>
				{:else if search.trim().length > 1}<p class="sub" style="margin: 0">Geen product gevonden.</p>{/if}
				<button class="btn" onclick={again}>Ander label scannen</button>
			</div>
		{:else if product}
			<form class="stack" onsubmit={(e) => { e.preventDefault(); save(!!line); }}>
				<div class="what">
					<div><strong>{product.name}</strong><div class="sub" style="margin: 0">{fmtPack(product)}, {line ? 'op je lijst' : 'staat hier niet op je lijst'}</div></div>
					<button type="button" class="btn link" onclick={() => (choosing = true)}>Ander product</button>
				</div>
				{#if sizeOff}<p class="note" style="margin: 0">Op het label staat {hit.label.size!.n} {hit.label.size!.unit}, in Pansist {fmtPack(product)}.</p>{/if}
				<label class="price"><span>Prijs{offer && hit.label.minQty > 1 ? ' per stuk' : ''}</span><input class="input" inputmode="decimal" bind:value={price} aria-label="Prijs per verpakking" /></label>
				{#if usual !== null && !offer && Math.abs(usual - Number(price.replace(',', '.'))) > 0.005}<p class="sub" style="margin: 0">Was {fmtEuro(usual)}</p>{/if}
				<label class="chk"><input type="checkbox" bind:checked={offer} /> Aanbieding</label>
				{#if offer}
					{#if hit.label.offerText}<p class="note" style="margin: 0">{hit.label.offerText}{hit.label.minQty > 1 ? `, vanaf ${hit.label.minQty} stuks${hit.label.single ? `. Los ${fmtEuro(hit.label.single)}` : ''}` : ''}</p>{/if}
					<label class="chk">Geldig t/m <input class="input" type="date" bind:value={until} style="max-width: 180px" /></label>
					{#if !hit.label.until}<p class="sub" style="margin: 0">De einddatum was niet te lezen; {fmtDate(until)} is een schatting.</p>{/if}
				{/if}
				{#if saveError}<div class="error" role="alert">{saveError}</div>{/if}
				<button class="btn primary" disabled={busy}>{busy ? 'Opslaan…' : line ? 'Afvinken en prijs opslaan' : 'Prijs opslaan'}</button>
				<div class="two">
					<button type="button" class="btn" onclick={again} disabled={busy}>Opnieuw</button>
					{#if line}<button type="button" class="btn" onclick={() => save(false)} disabled={busy}>Alleen prijs</button>{/if}
				</div>
			</form>
		{/if}
	{/if}
</div>

<style>
	.frame { position: relative; border-radius: 16px; overflow: hidden; background: #000; aspect-ratio: 4 / 3; }
	.frame.small { aspect-ratio: 16 / 9; }
	video, img { width: 100%; height: 100%; object-fit: cover; display: block; }
	video[hidden] { display: none; }
	.aim { position: absolute; inset: 9% 5%; border: 3px solid var(--yellow); border-radius: 12px; box-shadow: 0 0 0 999px rgba(0, 0, 0, 0.3); }
	.hint { position: absolute; inset: 0; display: grid; place-items: center; color: #fff; font-weight: 600; }
	.hint.low { inset: auto 0 14px; }
	.hint.low { width: max-content; margin: 0 auto; padding: 8px 14px; border-radius: 999px; background: rgba(0, 0, 0, 0.6); font-size: 15px; }
	.torch { position: absolute; right: 12px; bottom: 12px; width: 46px; height: 46px; border-radius: 50%; border: none; background: rgba(0, 0, 0, 0.55); color: #fff; display: grid; place-items: center; cursor: pointer; }
	.stack[hidden] { display: none; }
	.helpbtn { justify-self: center; align-self: center; }
	.done { padding: 10px 14px; border-radius: 12px; background: var(--green-soft); color: var(--green-ink); font-weight: 600; font-size: 15px; }
	h3 { font-size: 17px; margin: 0; }
	.what { display: flex; justify-content: space-between; align-items: center; gap: 10px; }
	.what strong { font-size: 17px; }
	.price { display: grid; grid-template-columns: 1fr 140px; align-items: center; gap: 12px; font-weight: 600; font-size: 16px; }
	.price .input { font-size: 22px; font-weight: 700; text-align: right; }
	.chk { display: flex; align-items: center; gap: 10px; min-height: 44px; font-size: 16px; }
	.chk input[type='checkbox'] { width: 22px; height: 22px; accent-color: var(--green); }
	.two { display: flex; gap: 10px; }
	.two .btn { flex: 1; }
	.pick { list-style: none; margin: 0; padding: 0 14px; }
	.pick li + li { border-top: 1px solid var(--line); }
	.pick button { width: 100%; min-height: 48px; padding: 8px 0; display: flex; justify-content: space-between; align-items: center; gap: 12px; border: none; background: none; color: var(--ink); font: inherit; font-size: 16px; text-align: left; cursor: pointer; }
	.pick .sub { flex-shrink: 0; }
</style>
