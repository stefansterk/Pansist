<script lang="ts">
	import { friendlyError } from '#lib/auth.svelte.js';
	import { scanShare } from '#lib/scanShare.svelte.js';
	import { fmtDate, fmtEuro } from '#lib/format.js';

	/** Uitleg, schakelaar en wat je gedeeld hebt. */
	let { onDone }: { onDone: () => void } = $props();
	let busy = $state(false);
	let error = $state('');
	const run = async (fn: () => Promise<unknown>) => {
		busy = true;
		error = '';
		try { await fn(); } catch (e) { error = friendlyError(e); } finally { busy = false; }
	};
	$effect(() => { if (scanShare.on) scanShare.loadList().catch(() => {}); });
	const WHY = { prijs: 'Prijs verbeterd', product: 'Product gekozen', lezen: 'Niet te lezen' };
</script>

<div class="stack">
	<label class="sw">
		<span><strong>Help de scanner verbeteren</strong><span class="sub">Deel labels die misgaan met de maker van Pansist</span></span>
		<input type="checkbox" bind:checked={() => scanShare.on, (on) => { run(() => scanShare.set(on)); }} disabled={busy} />
	</label>
	<ul class="sub why">
		<li>Alleen als je de prijs of het product verbetert, of zelf invult.</li>
		<li>De foto van het label, wat de app las en wat het moest zijn.</li>
		<li>Na 90 dagen verwijderd. Zet je het uit, dan meteen.</li>
	</ul>
	{#if error}<div class="error" role="alert">{error}</div>{/if}
	{#if scanShare.on && scanShare.list.length}
		<h3>Gedeeld ({scanShare.list.length})</h3>
		<ul class="card list">
			{#each scanShare.list as s (s.id)}
				<li>
					<img src={`data:image/jpeg;base64,${s.photo}`} alt="Gedeeld label" loading="lazy" />
					<span class="t"><span>{s.truth.product ?? 'Label'}{s.truth.price ? `, ${fmtEuro(s.truth.price)}` : ''}</span><span class="sub">{WHY[s.kind]}, {fmtDate(s.created_at.slice(0, 10))}</span></span>
					<button class="x" onclick={() => run(() => scanShare.remove(s.id))} disabled={busy} aria-label={`Foto van ${s.truth.product ?? 'label'} verwijderen`}>×</button>
				</li>
			{/each}
		</ul>
	{/if}
	<button class="btn" onclick={onDone}>Terug naar scannen</button>
</div>

<style>
	.sw { display: flex; justify-content: space-between; align-items: center; gap: 14px; min-height: 48px; }
	.sw .sub { display: block; margin: 2px 0 0; }
	.sw input { width: 24px; height: 24px; flex-shrink: 0; accent-color: var(--green); }
	.why { margin: 0; padding-left: 20px; display: grid; gap: 4px; }
	h3 { font-size: 17px; margin: 0; }
	.list { list-style: none; margin: 0; padding: 0 14px; }
	.list li { display: flex; align-items: center; gap: 12px; padding: 10px 0; }
	.list li + li { border-top: 1px solid var(--line); }
	.x { width: 44px; height: 44px; flex-shrink: 0; border: none; background: none; color: var(--muted, inherit); font-size: 24px; line-height: 1; cursor: pointer; }
	img { width: 72px; height: 48px; object-fit: cover; border-radius: 8px; flex-shrink: 0; background: #000; }
	.t { flex: 1; min-width: 0; overflow-wrap: anywhere; }
	.t .sub { display: block; margin: 0; }
</style>
