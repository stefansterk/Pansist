<script lang="ts">
	import { auth } from '#lib/auth.svelte.js';
	import Empty from '#lib/components/Empty.svelte';
</script>

<svelte:head><title>Voorraad · Pansist</title></svelte:head>

<main class="page stack">
	<div>
		<h1>Voorraad</h1>
		<div class="sub">{auth.household?.name ?? 'Jouw huishouden'}</div>
	</div>
	<Empty title="Nog geen producten" text="Houd bij wat je in huis hebt, met houdbaarheid en wat bijna op is." phase="Komt in fase 2" />
</main>
