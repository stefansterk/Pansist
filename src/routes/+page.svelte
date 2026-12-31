<script lang="ts">
	import { onMount } from 'svelte';
	import { goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { roundStore, startAt } from '#lib/round.js';
	onMount(() => goto(resolve('/') + startAt(new URLSearchParams(location.search).get('doe'), roundStore()).slice(1), { replaceState: true }));
</script>
