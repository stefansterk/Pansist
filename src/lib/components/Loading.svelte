<script lang="ts">
	import { kitchen } from '#lib/kitchen.svelte.js';
	import { pantry } from '#lib/pantry.svelte.js';
	import { shopping } from '#lib/shopping.svelte.js';

	/** Nog niets om te laten zien: bezig met laden, of het lukte niet. */
	const failed = $derived([pantry, kitchen, shopping].filter((s) => !s.loaded && s.error));
</script>

{#if failed.length}
	<div class="error" role="alert">Je gegevens konden niet worden opgehaald. Controleer je verbinding.</div>
	<button class="btn" onclick={() => failed.forEach((s) => s.load())}>Opnieuw proberen</button>
{:else}
	<p class="sub">Laden…</p>
{/if}
