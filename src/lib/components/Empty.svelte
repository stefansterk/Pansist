<script lang="ts">
	let { title, text, phase }: { title: string; text: string; phase?: string } = $props();
</script>

<div class="card empty">
	<h2>{title}</h2>
	<p>{text}</p>
	{#if phase}<span class="tag">{phase}</span>{/if}
</div>

<style>
	.empty { text-align: center; padding: 28px 20px; }
	.empty p { color: var(--muted); margin: 8px 0 14px; }
	.tag { display: inline-block; font-size: 12px; font-weight: 600; color: var(--green-ink); background: var(--green-soft); border-radius: 999px; padding: 4px 10px; }
</style>
