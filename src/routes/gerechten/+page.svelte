<script lang="ts">
	import { auth } from '#lib/auth.svelte.js';
	import Empty from '#lib/components/Empty.svelte';
</script>

<svelte:head><title>Gerechten · Pansist</title></svelte:head>

<main class="page stack">
	<div>
		<h1>Gerechten</h1>
		<div class="sub">{auth.household?.name ?? 'Jouw huishouden'}</div>
	</div>
	<Empty title="Nog geen gerechten" text="Voeg je eigen gerechten toe of importeer ze vanaf een receptsite." phase="Komt in fase 4" />
</main>
