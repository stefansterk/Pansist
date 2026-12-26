<script lang="ts">
	/** Winkelbolletje: hoofdkleur als ring, tweede huiskleur als vulling. Zonder tweede kleur één kleur. */
	let { color, color2 = null, size = 14 }: { color: string | null; color2?: string | null; size?: number } = $props();
</script>

<span class="dot" style="width: {size}px; height: {size}px; border-width: {Math.round(size * 0.29)}px; border-color: {color ?? 'var(--line)'}; background: {color2 ?? color ?? 'var(--line)'}" aria-hidden="true"></span>

<style>
	/* Dunne rand eromheen, zodat donkerblauw in het donkere thema en geel op wit zichtbaar blijven. */
	.dot { display: inline-block; box-sizing: border-box; border-radius: 50%; border-style: solid; flex-shrink: 0; box-shadow: 0 0 0 1px rgb(128 128 128 / 0.35); }
</style>
