<script lang="ts">
	import licht from '#lib/assets/logo-licht.svg';
	import donker from '#lib/assets/logo-donker.svg';
	import naamLicht from '#lib/assets/naam-licht.svg';
	import naamDonker from '#lib/assets/naam-donker.svg';
	let { height = 32, full = false }: { height?: number; full?: boolean } = $props();
</script>

<picture>
	<source srcset={full ? naamDonker : donker} media="(prefers-color-scheme: dark)" />
	<img src={full ? naamLicht : licht} alt="Pansist" style="height: {height}px; width: auto; display: block" />
</picture>
