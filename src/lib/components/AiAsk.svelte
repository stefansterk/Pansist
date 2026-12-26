<script lang="ts">
	import { resolve } from '$app/paths';
	import { ai, AI_APPS, askUrl, withPansist } from '#lib/ai.svelte.js';
	import { toast } from '#lib/toast.svelte.js';

	/** Kant-en-klare vragen plus een eigen vraag, die in de AI-app van de gebruiker opengaan. */
	let { prompts, placeholder, onAsked }: { prompts: { label: string; q: string }[]; placeholder: string; onAsked: () => void } = $props();

	let own = $state('');
	let box: HTMLDivElement | undefined = $state();
	const appName = $derived(ai.app === 'anders' ? 'je AI-app' : AI_APPS.find((a) => a.id === ai.app)!.name);

	$effect(() => {
		ai.check();
	});

	// Meteen kopiëren in de tik zelf: daarna gaat de andere app open en mag het niet meer.
	function copy(text: string): boolean {
		const t = document.createElement('textarea');
		t.value = text;
		t.readOnly = true;
		t.style.cssText = 'position:fixed;top:0;opacity:0';
		(box ?? document.body).appendChild(t);
		t.select();
		let ok = false;
		try {
			ok = document.execCommand('copy');
		} catch {
			/* dan via het klembord hieronder */
		}
		t.remove();
		if (!ok) navigator.clipboard?.writeText(text).catch(() => {});
		return ok || !!navigator.clipboard;
	}

	function ask(q: string) {
		const ok = copy(q);
		ai.asked = true;
		const url = askUrl(ai.app, q);
		if (url) window.open(url, '_blank', 'noopener');
		toast.show(!ok ? 'Kopiëren lukte niet' : url ? `Staat je vraag niet klaar in ${appName}? Plak hem dan, hij is gekopieerd` : 'Vraag gekopieerd. Plak hem in je AI-app', ok ? 'ok' : 'warn', 8000);
		onAsked();
	}
</script>

<div class="stack" bind:this={box}>
	{#if ai.linked === false}
		<p style="margin: 0">Koppel eerst je eigen AI, bijvoorbeeld Claude of ChatGPT. Die kan dan in jullie voorraad en weekmenu kijken en gerechten inplannen.</p>
		<a class="btn primary block" href={resolve('/meer/ai')}>Eigen AI koppelen</a>
		<p class="sub" style="margin: 0">Geen AI nodig? Daar kun je deze knop ook uitzetten.</p>
	{:else}
		<div class="qs">
			{#each prompts as p (p.label)}
				<button class="q" onclick={() => ask(withPansist(p.q))}><span>{p.label}</span><span aria-hidden="true">↗</span></button>
			{/each}
		</div>
		<form class="own" onsubmit={(e) => { e.preventDefault(); if (own.trim()) ask(withPansist(own)); }}>
			<textarea class="input" rows="2" maxlength="1000" bind:value={own} {placeholder} aria-label="Je eigen vraag"></textarea>
			<button class="btn primary" disabled={!own.trim()}>{ai.app === 'anders' ? 'Vraag kopiëren' : `Vraag aan ${appName}`}</button>
		</form>
		<p class="sub" style="margin: 0">{ai.app === 'anders' ? 'Je vraag wordt gekopieerd; plak hem in je AI-app.' : `Het gesprek gaat verder in ${appName}. Je vraag wordt ook gekopieerd.`} <a href={resolve('/meer/ai')}>Instellen</a></p>
	{/if}
</div>

<style>
	.qs { display: grid; gap: 8px; }
	.q { display: flex; justify-content: space-between; align-items: center; gap: 12px; min-height: 50px; padding: 10px 14px; border-radius: 14px; border: 1px solid var(--line); background: var(--card); color: var(--ink); font-size: 16px; font-weight: 600; text-align: left; cursor: pointer; }
	.q span:last-child { color: var(--muted); }
	.own { display: grid; gap: 8px; }
	textarea { min-height: 64px; padding: 12px 14px; resize: vertical; line-height: 1.4; }
</style>
