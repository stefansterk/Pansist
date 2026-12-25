<script lang="ts">
	import { auth } from '#lib/auth.svelte.js';
	import Empty from '#lib/components/Empty.svelte';
</script>

<svelte:head><title>Komende 7 dagen · Pansist</title></svelte:head>

<main class="page stack">
	<div>
		<h1>Komende 7 dagen</h1>
		<div class="sub">{auth.household?.name ?? 'Jouw huishouden'}</div>
	</div>
	<Empty title="Nog niets gepland" text="Hier plan je straks per dag wat er gegeten wordt, wie kookt en wie mee-eet." phase="Komt in fase 4" />
</main>
