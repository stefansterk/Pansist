<script lang="ts">
	import { resolve } from '$app/paths';
	import { kitchen } from '#lib/kitchen.svelte.js';
	import { shopping } from '#lib/shopping.svelte.js';
	import { fmtDate } from '#lib/format.js';

	/** Bezorgwinkels die nu aandacht vragen. */
	const left = (d: Date) => {
		const h = (d.getTime() - Date.now()) / 3600000;
		return h < 1 ? `nog ${Math.max(1, Math.round(h * 60))} min` : `nog ${Math.floor(h)} uur`;
	};
</script>

{#each shopping.deliveryAlerts as a (a.store.id + a.kind + a.date)}
	<a class="alert" href={`${resolve('/lijst')}?winkel=${a.store.id}`}>
		<span class="t">
			{#if a.kind === 'bezorgd'}
				<strong>{a.store.name}: bezorgd?</strong> {kitchen.stockOn ? `Zet de bestelling van ${fmtDate(a.date)} in je voorraad.` : `Vink de bestelling van ${fmtDate(a.date)} af.`}
			{:else if a.kind === 'voorbij'}
				<strong>{a.store.name}: deadline voorbij.</strong> Heb je de bestelling voor {fmtDate(a.date)} toch geplaatst?
			{:else}
				<strong>{a.store.name}: {left(a.deadline!)} om te bestellen</strong> voor {fmtDate(a.date)}.
				{a.open ? `${a.open} ${a.open === 1 ? 'product zit' : 'producten zitten'} nog niet in je mandje.` : 'Vergeet niet af te ronden bij de winkel zelf.'}
			{/if}
		</span>
		<span aria-hidden="true">›</span>
	</a>
{/each}

<style>
	.alert { display: flex; justify-content: space-between; align-items: center; gap: 10px; padding: 12px 14px; border-radius: 14px; background: #fdf0d2; color: #6b4300; text-decoration: none; font-size: 14px; line-height: 1.45; }
	@media (prefers-color-scheme: dark) { .alert { background: #3d3214; color: var(--yellow); } }
	.t { min-width: 0; }
</style>
