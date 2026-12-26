<script lang="ts">
	import { onMount } from 'svelte';
	import { TURNSTILE_KEY } from '#lib/options.js';

	/** Controle van Cloudflare dat er geen robot codes aanvraagt. Meestal zie je er niets van. */
	let { token = $bindable('') }: { token?: string } = $props();
	type Turnstile = { render: (el: HTMLElement, o: Record<string, unknown>) => string; reset: (id: string) => void; remove: (id: string) => void };
	const SRC = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
	let box: HTMLDivElement | undefined = $state();
	let failed = $state(false);
	let id = '';
	const api = () => (window as unknown as { turnstile?: Turnstile }).turnstile;

	/** Een code geldt één keer; na gebruik een nieuwe ophalen. */
	export function reset() {
		token = '';
		if (id) api()?.reset(id);
	}

	onMount(() => {
		let gone = false;
		const draw = () => {
			if (gone || !box || !api()) return;
			id = api()!.render(box, {
				sitekey: TURNSTILE_KEY,
				appearance: 'interaction-only',
				language: 'nl',
				callback: (t: string) => { token = t; failed = false; },
				'expired-callback': () => (token = ''),
				'error-callback': () => { token = ''; failed = true; }
			});
		};
		if (api()) draw();
		else {
			let s = document.querySelector<HTMLScriptElement>(`script[src="${SRC}"]`);
			if (!s) {
				s = document.createElement('script');
				s.src = SRC;
				s.async = true;
				document.head.append(s);
			}
			s.addEventListener('load', draw);
			s.addEventListener('error', () => (failed = true));
		}
		return () => {
			gone = true;
			if (id) api()?.remove(id);
		};
	});
</script>

<div bind:this={box}></div>
{#if failed}<div class="error" role="alert">De controle tegen robots kon niet laden. Zet een eventuele advertentieblokker even uit en herlaad de pagina.</div>{/if}
