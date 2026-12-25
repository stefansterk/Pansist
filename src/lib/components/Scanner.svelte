<script lang="ts">
	import { onMount } from 'svelte';
	import { asset } from '$app/paths';

	let { onCode, onClose }: { onCode: (code: string) => void; onClose: () => void } = $props();

	let video: HTMLVideoElement | undefined = $state();
	let error = $state('');
	let stream: MediaStream | null = null;
	let stopped = false;

	onMount(() => {
		start();
		return stop;
	});

	function stop() {
		stopped = true;
		stream?.getTracks().forEach((t) => t.stop());
	}

	async function start() {
		try {
			const { BarcodeDetector, prepareZXingModule } = await import('barcode-detector/ponyfill');
			prepareZXingModule({
				overrides: { locateFile: (path: string, prefix: string) => (path.endsWith('.wasm') ? asset('/zxing/zxing_reader.wasm' as Parameters<typeof asset>[0]) : prefix + path) }
			});
			const detector = new BarcodeDetector({ formats: ['ean_13', 'ean_8', 'upc_a', 'upc_e'] });
			stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' } }, audio: false });
			if (!video || stopped) return stop();
			video.srcObject = stream;
			await video.play();
			const tick = async () => {
				if (stopped || !video) return;
				try {
					const codes = await detector.detect(video);
					const hit = codes.find((c) => /^\d{8,14}$/.test(c.rawValue));
					if (hit) {
						navigator.vibrate?.(60);
						stop();
						onCode(hit.rawValue);
						return;
					}
				} catch {
					/* frame nog niet klaar */
				}
				setTimeout(tick, 180);
			};
			tick();
		} catch (e) {
			const name = e instanceof Error ? e.name : '';
			error =
				name === 'NotAllowedError'
					? 'Geen toegang tot de camera. Sta de camera toe in de instellingen van je browser, of typ de barcode in.'
					: name === 'NotFoundError'
						? 'Geen camera gevonden. Typ de barcode in.'
						: 'Scannen lukt hier niet. Typ de barcode in.';
		}
	}

	let manual = $state('');
</script>

<div class="stack">
	{#if error}
		<div class="error" role="alert">{error}</div>
	{:else}
		<div class="frame">
			<!-- svelte-ignore a11y_media_has_caption -->
			<video bind:this={video} playsinline muted></video>
			<div class="aim" aria-hidden="true"></div>
		</div>
		<p class="sub" style="margin: 0; text-align: center">Houd de barcode in het kader.</p>
	{/if}
	<form class="row" onsubmit={(e) => { e.preventDefault(); const c = manual.replace(/\D/g, ''); if (c.length >= 8) { stop(); onCode(c); } }}>
		<input class="input" inputmode="numeric" placeholder="Of typ de barcode" bind:value={manual} aria-label="Barcode" />
		<button class="btn" disabled={manual.replace(/\D/g, '').length < 8}>Zoek</button>
	</form>
	<button class="btn" onclick={() => { stop(); onClose(); }}>Stoppen met scannen</button>
</div>

<style>
	.frame { position: relative; border-radius: 16px; overflow: hidden; background: #000; aspect-ratio: 4 / 3; }
	video { width: 100%; height: 100%; object-fit: cover; display: block; }
	.aim { position: absolute; inset: 30% 12%; border: 3px solid var(--yellow); border-radius: 12px; box-shadow: 0 0 0 999px rgba(0, 0, 0, 0.35); }
	.row { display: grid; grid-template-columns: 1fr auto; gap: 8px; }
</style>
