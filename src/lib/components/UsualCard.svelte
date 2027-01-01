<script lang="ts">
	import { auth, friendlyError } from '#lib/auth.svelte.js';
	import { kitchen } from '#lib/kitchen.svelte.js';
	import { pantry } from '#lib/pantry.svelte.js';
	import { shopping, type Line, type Usual } from '#lib/shopping.svelte.js';
	import { toast } from '#lib/toast.svelte.js';

	/** Vaste boodschappen die weer aan de beurt zijn. De app stelt alleen voor; jij zet het op de lijst. */
	let { lines, store }: { lines: Line[]; /** Winkel in beeld, 'alle' of 'geen'. */ store: string } = $props();

	const storeOf = (u: Usual) => u.store_id ?? pantry.product(u.product_id ?? '')?.store_id ?? null;
	const list = $derived(shopping.usual(lines).filter((u) => store === 'alle' || (storeOf(u) ?? 'geen') === store).slice(0, 4));
	let busy = $state('');

	const days = (n: number) => (n === 1 ? '1 dag' : `${n} dagen`);
	const rhythm = (u: Usual) => `meestal elke ${u.every === 7 ? 'week' : u.every % 7 === 0 && u.every <= 21 ? `${u.every / 7} weken` : u.every >= 28 && u.every <= 32 ? 'maand' : days(u.every)}, laatst ${days(u.ago)} geleden`;

	async function go(u: Usual, fn: () => Promise<void>) {
		busy = u.key;
		try {
			await fn();
		} catch (e) {
			toast.show(friendlyError(e), 'warn');
		} finally {
			busy = '';
		}
	}
	const undo = (fn: () => unknown) => ({ label: 'Ongedaan maken', run: async () => { try { await fn(); } catch (e) { toast.show(friendlyError(e), 'warn'); } } });
	const add = (u: Usual) => go(u, async () => {
		const id = await shopping.addManual(u.name, u.product_id, u.qty, u.store_id);
		toast.show(`${u.name} staat op je lijst`, 'ok', 6000, undo(() => shopping.removeManual(id)));
	});
	function later(u: Usual) {
		shopping.snooze(u);
		toast.show(`${u.name}: later weer`, 'ok', 6000, undo(() => shopping.snooze(u, null)));
	}
	/** Minimaal één verpakking in huis: dan regelt de lijst het voortaan zelf. */
	const always = (u: Usual) => go(u, async () => {
		const p = pantry.product(u.product_id!)!;
		await pantry.patchProduct(p.id, { min_qty: p.pack });
		toast.show(`${u.name} komt voortaan vanzelf op je lijst als het op is`, 'ok', 6000, undo(() => pantry.patchProduct(p.id, { min_qty: 0 })));
	});
</script>

{#if list.length}
	<section aria-labelledby="usual-h">
		<h2 id="usual-h">Weer nodig?</h2>
		<ul class="card">
			{#each list as u (u.key)}
				<li>
					<div class="t">
						<span class="nm">{u.name}</span>
						<span class="meta">{rhythm(u)}</span>
						{#if u.product_id && u.times >= 4 && auth.canEdit && kitchen.stockOn}<button class="always" onclick={() => always(u)} disabled={busy === u.key} aria-label={`${u.name} voortaan vanzelf op de lijst`}>Voortaan vanzelf</button>{/if}
					</div>
					<button class="no" onclick={() => later(u)} disabled={busy === u.key} aria-label={`${u.name} nu niet`}>Nu niet</button>
					<button class="pm" onclick={() => add(u)} disabled={busy === u.key} aria-label={`${u.name} op de lijst zetten`}>+</button>
				</li>
			{/each}
		</ul>
	</section>
{/if}

<style>
	h2 { font-size: 12px; font-weight: 700; letter-spacing: 0.06em; text-transform: uppercase; color: var(--muted); margin: 6px 0 8px; }
	ul { list-style: none; margin: 0; padding: 2px 14px; }
	li { display: flex; align-items: center; gap: 8px; padding: 8px 0; border-top: 1px solid var(--line); }
	li:first-child { border-top: none; }
	.t { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 2px; align-items: flex-start; }
	.nm { font-weight: 600; }
	.meta { font-size: 13px; color: var(--muted); }
	.no, .always { border: none; background: none; font: inherit; font-size: 14px; cursor: pointer; min-height: 44px; }
	.no { color: var(--muted); padding: 0 6px; white-space: nowrap; }
	.always { color: var(--green-ink); font-weight: 600; padding: 0; min-height: 36px; }
	.pm { color: var(--green); }
</style>
