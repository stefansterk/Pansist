<script lang="ts">
	import StoreDot from './StoreDot.svelte';
	import { STORE_GROUPS } from '#lib/storeList.js';
	import { kitchen } from '#lib/kitchen.svelte.js';
	let { showTitle = true }: { showTitle?: boolean } = $props();
	import { auth, friendlyError } from '#lib/auth.svelte.js';
	import { isAH, isTerra, pantry } from '#lib/pantry.svelte.js';
	import { CATEGORIES, type Store } from '#lib/types.js';
	import Confirm from './Confirm.svelte';
	import { convert } from '#lib/substitutes.js';
	import { addDaysISO, fmtEuro, todayISO } from '#lib/format.js';


	$effect(() => {
		if (auth.member) {
			pantry.load();
			kitchen.load();
		}
	});

	/** Biologisch (en bij Albert Heijn ook AH Terra) bij deze winkel in de planning van de komende 7 dagen, zonder korting en zonder aanbiedingen. */
	function bioWeek(s: Store): number {
		let sum = 0;
		for (const p of kitchen.live) {
			if (!p.recipe_id || p.date < todayISO() || p.date >= addDaysISO(todayISO(), 7)) continue;
			for (const n of kitchen.needs(p.recipe_id, kitchen.cookPortions(p), p.choices).needs) {
				const want = pantry.product(n.product_id);
				if (!want) continue;
				const b = pantry.buyChoice(want, p.bio);
				const pr = pantry.pick(b.id, undefined, p.bio);
				if (!pr || pr.store_id !== s.id || pr.is_offer || !(pr.organic || pantry.isBio(b) || (isAH(s) && isTerra(b)))) continue;
				sum += (pr.price * (convert(n.qty, want, b) ?? 0)) / b.pack / (1 - (s.bio_discount ?? 0) / 100);
			}
		}
		return sum;
	}

	let name = $state('');
	let busy = $state(false);
	let error = $state('');
	let removing = $state<Store | null>(null);
	let confirmOpen = $state(false);

	const plain = (x: string) => x.toLowerCase().normalize('NFD').replace(/[^a-z0-9]/g, '');
	// Het tekstveld zoekt in de lijst; staat de winkel er niet bij, dan voeg je hem met dezelfde tekst zelf toe.
	const groups = $derived(
		STORE_GROUPS.map((g) => ({
			title: g.title,
			stores: g.stores.filter((s) => !pantry.stores.some((x) => plain(x.name) === plain(s.name)) && plain(s.name).includes(plain(name)))
		})).filter((g) => g.stores.length)
	);
	const typed = $derived(STORE_GROUPS.flatMap((g) => g.stores).find((s) => plain(s.name) === plain(name)));
	const exists = $derived(!!name.trim() && pantry.stores.some((x) => plain(x.name) === plain(name)));

	async function add(s: { name: string; kind?: Store['kind']; color?: string | null; color2?: string | null; delivers?: Store['delivers'] }) {
		if (!s.name.trim()) return;
		busy = true;
		error = '';
		try {
			await pantry.saveStore({ name: s.name, kind: s.kind ?? 'winkel', color: s.color ?? null, color2: s.color2 ?? null, ...(s.delivers ? { delivers: s.delivers } : {}) });
			name = '';
		} catch (e) {
			error = friendlyError(e);
		} finally {
			busy = false;
		}
	}

	let editId = $state<string | null>(null);
	const DAYS = [[1, 'ma'], [2, 'di'], [3, 'wo'], [4, 'do'], [5, 'vr'], [6, 'za'], [0, 'zo']] as const;
	async function patch(st: Store, fields: Partial<Store>) {
		busy = true;
		error = '';
		try {
			await pantry.saveStore({ ...st, ...fields });
		} catch (e) {
			error = friendlyError(e);
		} finally {
			busy = false;
		}
	}
	const toggleDay = (st: Store, d: number) => {
		const days = st.delivery_days ?? [];
		patch(st, { delivery_days: days.includes(d) ? days.filter((x) => x !== d) : [...days, d].sort() });
	};

	const usedBy = (id: string) => pantry.products.filter((p) => p.store_id === id).length;
	const setBio = (bio_mode: 'niet' | 'vers' | 'altijd') => setPrefs({ bio_mode });
	async function setPrefs(patch: Parameters<typeof kitchen.saveSettings>[0]) {
		busy = true;
		try {
			await kitchen.saveSettings(patch);
		} catch (err) {
			error = friendlyError(err);
		} finally {
			busy = false;
		}
	}
</script>

<section class="card stack" aria-labelledby="winkels">
	<h2 id="winkels" class={{ "sr-only": !showTitle }}>Winkels</h2>
	{#if pantry.stores.length}
		<ul class="list">
			{#each pantry.stores as s (s.id)}
				<li class="st">
					<div class="line">
						<StoreDot color={s.color} color2={s.color2} size={18} />
						<button class="nm" onclick={() => (editId = editId === s.id ? null : s.id)} aria-expanded={editId === s.id}>
							{s.name}{#if s.kind === 'bezorg'}<span class="tag">bezorgt{s.delivery_days?.length ? ` ${DAYS.filter(([d]) => s.delivery_days?.includes(d)).map(([, l]) => l).join(' ')}` : ''}</span>{/if}
							<span class="chev" aria-hidden="true">{editId === s.id ? '▾' : '▸'}</span>
						</button>
						<button class="btn link warn" onclick={() => { removing = s; confirmOpen = true; }} disabled={busy}>Verwijder</button>
					</div>
					{#if editId === s.id}
						<div class="edit">
							<div class="cols">
								<label><input type="color" value={s.color ?? '#888888'} onchange={(e) => patch(s, { color: e.currentTarget.value })} disabled={busy} /> Hoofdkleur (ring)</label>
								<label><input type="color" value={s.color2 ?? s.color ?? '#888888'} onchange={(e) => patch(s, { color2: e.currentTarget.value })} disabled={busy} /> Tweede kleur (vulling)</label>
								{#if s.color2}<button class="btn link" onclick={() => patch(s, { color2: null })} disabled={busy}>Eén kleur gebruiken</button>{/if}
							</div>
							{#if isAH(s)}
								<label class="opt"><input type="checkbox" checked={(s.bio_discount ?? 0) > 0} onchange={(e) => patch(s, { bio_discount: e.currentTarget.checked ? 10 : 0 })} disabled={busy} /> Mijn AH Premium: 10% korting op biologisch en AH Terra</label>
								<p class="sub" style="margin: 0">{bioWeek(s) > 0 ? `De komende 7 dagen staat er ± ${fmtEuro(bioWeek(s))} aan biologisch en AH Terra van deze winkel gepland. Premium scheelt daarop ± ${fmtEuro(bioWeek(s) * 0.1)} per week, ± ${fmtEuro(bioWeek(s) * 5.2)} per jaar.` : 'Kies biologisch of AH Terra bij producten met een prijs, dan rekent Pansist uit wat Premium je oplevert.'} Het abonnement kost € 17,99 per jaar (december 2026).</p>
							{/if}
							<label class="lbl" for={`bio-${s.id}`}>Korting op biologisch{isAH(s) ? ' en AH Terra' : ''} (%)</label>
							<input id={`bio-${s.id}`} class="input" inputmode="decimal" value={s.bio_discount || ''} placeholder="Geen, bijv. 10 met Mijn AH Premium" onchange={(e) => { const v = Number(e.currentTarget.value.replace(',', '.').replace('%', '').trim() || 0); patch(s, { bio_discount: Math.min(50, Math.max(0, v || 0)) }); }} />
							<label class="opt"><input type="checkbox" checked={s.kind === 'bezorg'} onchange={(e) => patch(s, { kind: e.currentTarget.checked ? 'bezorg' : 'winkel' })} disabled={busy} /> Bezorgt aan huis</label>
							{#if s.kind === 'bezorg'}
								<div class="lbl">Bezorgdagen</div>
								<div class="days">
									{#each DAYS as [d, l] (d)}
										<button class={{ on: s.delivery_days?.includes(d) }} onclick={() => toggleDay(s, d)} disabled={busy} aria-pressed={s.delivery_days?.includes(d) ?? false}>{l}</button>
									{/each}
								</div>
								<div class="lbl">Bestellen tot … uur voor de bezorgdag</div>
								<div class="stepper">
									<button class="btn" onclick={() => patch(s, { order_cutoff_hours: Math.max(0, (s.order_cutoff_hours ?? 24) - 1) })} disabled={busy} aria-label="Eén uur minder">−</button>
									<output>{s.order_cutoff_hours ?? 24} uur{(s.order_cutoff_hours ?? 24) <= 24 ? ` (${String(24 - (s.order_cutoff_hours ?? 24)).padStart(2, '0')}:00 de dag ervoor)` : ''}</output>
									<button class="btn" onclick={() => patch(s, { order_cutoff_hours: Math.min(168, (s.order_cutoff_hours ?? 24) + 1) })} disabled={busy} aria-label="Eén uur meer">+</button>
								</div>
								<label class="opt"><input type="checkbox" checked={!s.delivers} onchange={(e) => patch(s, { delivers: e.currentTarget.checked ? null : CATEGORIES.map((c) => c.id) })} disabled={busy} /> Levert alle afdelingen</label>
								{#if s.delivers}
									<div class="cats" role="group" aria-label="Wat levert deze winkel?">
										{#each CATEGORIES as c (c.id)}<button class={{ on: s.delivers.includes(c.id) }} aria-pressed={s.delivers.includes(c.id)} onclick={() => patch(s, { delivers: s.delivers!.includes(c.id) ? s.delivers!.filter((x) => x !== c.id) : [...s.delivers!, c.id] })} disabled={busy}>{c.name}</button>{/each}
									</div>
								{/if}
								<label class="lbl" for={`min-${s.id}`}>Minimum bestelbedrag (€)</label>
								<input id={`min-${s.id}`} class="input" inputmode="decimal" value={s.min_order ?? ''} placeholder="Geen" onchange={(e) => { const v = e.currentTarget.value.replace(',', '.').trim(); patch(s, { min_order: v ? Number(v) : null }); }} />
							{/if}
						</div>
					{/if}
				</li>
			{/each}
		</ul>
	{:else}
		<p class="sub" style="margin: 0">Waar doen jullie boodschappen? Kies hieronder of typ een eigen winkel.</p>
	{/if}

	<div class="addbox">
		<div class="lbl" id="winkel-erbij">Winkel toevoegen</div>
		<form class="row" onsubmit={(e) => { e.preventDefault(); add(typed ?? { name }); }}>
			<input class="input" placeholder="Zoek, of typ een andere winkel" bind:value={name} maxlength="40" aria-label="Naam van de winkel" />
			<button class="btn" disabled={busy || !name.trim() || exists}>Toevoegen</button>
		</form>
		{#if exists}<p class="sub" style="margin: 0">Deze winkel heb je al.</p>{/if}
		{#each groups as g (g.title)}
			<div class="gt">{g.title}</div>
			<div class="chips">
				{#each g.stores as s (s.name)}
					<button onclick={() => add(s)} disabled={busy} aria-label={`+ ${s.name}`}><StoreDot color={s.color} color2={s.color2} /> {s.name}</button>
				{/each}
			</div>
		{:else}
			{#if name.trim() && !exists}<p class="sub" style="margin: 0">Niet in de lijst. Tik op Toevoegen om "{name.trim()}" zelf toe te voegen.</p>{/if}
		{/each}
	</div>
	{#if error}<div class="error" role="alert">{error}</div>{/if}
	<div class="setrow">
		<div><div class="lbl">Boodschappen voor</div><p class="sub" style="margin: 0">Zoveel dagen vooruit kijkt je lijst</p></div>
		<div class="stepper">
			<button class="btn" onclick={() => setPrefs({ horizon_days: Math.max(1, kitchen.prefs.horizon_days - 1) })} disabled={busy} aria-label="Eén dag korter vooruit">−</button>
			<output>{kitchen.prefs.horizon_days} {kitchen.prefs.horizon_days === 1 ? 'dag' : 'dagen'}</output>
			<button class="btn" onclick={() => setPrefs({ horizon_days: Math.min(14, kitchen.prefs.horizon_days + 1) })} disabled={busy} aria-label="Eén dag verder vooruit">+</button>
		</div>
	</div>
	<label class="setrow"><span><span class="lbl">Prijs vragen bij afvinken</span><br /><span class="sub" style="margin: 0">Zo weet Pansist wat boodschappen kosten</span></span><input type="checkbox" checked={kitchen.prefs.price_on_check} onchange={(e) => setPrefs({ price_on_check: e.currentTarget.checked })} disabled={busy} /></label>
	<div class="bioset">
		<div class="lbl">Biologisch kopen</div>
		<div class="seg" role="group" aria-label="Biologisch kopen">
			{#each [['niet', 'Niet'], ['vers', 'Groente en zuivel'], ['altijd', 'Waar mogelijk']] as [id, label] (id)}
				<button class={{ on: kitchen.prefs.bio_mode === id }} onclick={() => setBio(id as 'niet' | 'vers' | 'altijd')} disabled={busy} aria-pressed={kitchen.prefs.bio_mode === id}>{label}</button>
			{/each}
		</div>
		<p class="sub" style="margin: 0">Alleen voor producten met een bio-prijs. Per product kun je het anders instellen.</p>
	</div>
</section>

<Confirm
	bind:open={confirmOpen}
	title={`${removing?.name ?? ''} verwijderen?`}
	text={removing && usedBy(removing.id) ? `${usedBy(removing.id)} product(en) hebben deze winkel als vaste winkel. Die krijgen dan geen vaste winkel meer.` : 'De winkel verdwijnt uit je lijst.'}
	confirmLabel="Verwijderen"
	danger
	onConfirm={async () => { if (removing) await pantry.deleteStore(removing.id); }}
/>

<style>
	.setrow { display: flex; justify-content: space-between; align-items: center; gap: 12px; min-height: 48px; }
	.setrow > :first-child { flex: 1; min-width: 0; }
	.setrow input { width: 24px; height: 24px; accent-color: var(--green); flex-shrink: 0; }
	.list { list-style: none; margin: 0; padding: 0; }
	.list li { border-top: 1px solid var(--line); }
	.list li:first-child { border-top: none; }
	.line { display: flex; align-items: center; gap: 10px; min-height: 44px; }
	.nm { flex: 1; display: flex; gap: 8px; align-items: center; border: none; background: none; color: var(--ink); font-size: 16px; text-align: left; padding: 0; cursor: pointer; min-height: 44px; }
	.chev { color: var(--muted); font-size: 12px; }
	.edit { display: flex; flex-direction: column; gap: 8px; padding: 0 0 12px 24px; }
	.opt { display: flex; gap: 10px; align-items: center; }
	.opt input { width: 20px; height: 20px; accent-color: var(--green); }
	.lbl { font-size: 13px; font-weight: 600; color: var(--muted); }
	.days { display: flex; gap: 6px; flex-wrap: wrap; }
	.days button { width: 42px; min-height: 36px; border-radius: 10px; border: 1px solid var(--line); background: var(--bg); color: var(--ink); cursor: pointer; }
	.days button.on { background: var(--green); border-color: var(--green); color: #fff; font-weight: 600; }
	.cats { display: flex; flex-wrap: wrap; gap: 6px; }
	.cats button { min-height: 40px; padding: 0 12px; border-radius: 999px; border: 1px solid var(--line); background: var(--bg); color: var(--ink); font: inherit; font-size: 14px; cursor: pointer; }
	.cats button.on { background: var(--green-soft); border-color: var(--green); color: var(--green-ink); font-weight: 600; }
	.stepper { display: grid; grid-template-columns: 40px 1fr 40px; gap: 6px; align-items: center; }
	.stepper .btn { min-height: 38px; padding: 0; }
	.stepper output { text-align: center; font-size: 14px; }
	.tag { font-size: 11px; font-weight: 600; color: var(--green-ink); background: var(--green-soft); border-radius: 999px; padding: 2px 7px; }
	.chips { display: flex; flex-wrap: wrap; gap: 8px; }
	.chips button { min-height: 36px; padding: 0 12px; border-radius: 999px; border: 1px solid var(--line); background: var(--bg); color: var(--ink); font-size: 14px; cursor: pointer; }
	.row { display: grid; grid-template-columns: 1fr auto; gap: 8px; }
	.warn { color: var(--danger) !important; }
	.bioset { display: grid; gap: 8px; border-top: 1px solid var(--line); padding-top: 12px; }
	.seg { display: flex; background: var(--line); border-radius: 12px; padding: 3px; gap: 3px; }
	.seg button { flex: 1; min-height: 36px; border: none; border-radius: 9px; background: none; font: inherit; font-size: 13px; color: var(--ink); cursor: pointer; }
	.seg button.on { background: var(--surface, #fff); font-weight: 600; }
	.cols { display: grid; gap: 8px; justify-items: start; }
	.cols label { display: flex; align-items: center; gap: 10px; font-size: 15px; }
	.cols input { width: 44px; height: 36px; padding: 2px; border: 1px solid var(--line); border-radius: 10px; background: var(--bg); cursor: pointer; }
	.addbox { display: grid; gap: 8px; border-top: 1px solid var(--line); padding-top: 12px; }
	.gt { font-size: 13px; color: var(--muted); margin-top: 4px; }
	.chips button { display: inline-flex; align-items: center; gap: 7px; }
</style>
