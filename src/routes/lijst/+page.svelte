<script lang="ts">
	import { auth } from '#lib/auth.svelte.js';
	import Empty from '#lib/components/Empty.svelte';
</script>

<svelte:head><title>Boodschappen · Pansist</title></svelte:head>

<main class="page stack">
	<div>
		<h1>Boodschappen</h1>
		<div class="sub">{auth.household?.name ?? 'Jouw huishouden'}</div>
	</div>
	<Empty title="Je lijst is leeg" text="Ontbrekende ingrediënten voor je weekmenu komen hier vanzelf op, per winkel." phase="Komt in fase 2" />
</main>
