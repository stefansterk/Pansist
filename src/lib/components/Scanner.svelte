<script lang="ts">
	import { onMount, type Snippet } from 'svelte';
	import { asset } from '$app/paths';
	import { parseScan, type Scan } from '#lib/barcode.js';

	let { onCode, onClose, children }: { onCode: (code: string, discount: number | null) => void; onClose: () => void; /** Iets om vooraf te kiezen, onder het camerabeeld. */ children?: Snippet } = $props();

	let video: HTMLVideoElement | undefined = $state();
	let error = $state('');
	let starting = $state(true);
	let torchAvailable = $state(false);
	let torchOn = $state(false);
	let manual = $state('');

	let stream: MediaStream | null = null;
	let worker: Worker | null = null;
	let stopped = false;
	let busy = false;
	let ready = false;

	onMount(() => {
		// Herkenner en camera tegelijk opstarten.
		worker = new Worker(new URL('../scanner.worker.ts', import.meta.url), { type: 'module' });
		worker.onmessage = (e) => {
			const m = e.data;
			if (m.type === 'ready') {
				ready = true;
				return;
			}
			if (m.type === 'result') {
				busy = false;
				// De herkenner controleert het controlecijfer, dus één goede lezing is genoeg.
				if (m.scan) found(m.scan);
			}
		};
		worker.postMessage({ type: 'init', wasmUrl: new URL(asset('zxing/zxing_reader.wasm' as Parameters<typeof asset>[0]), location.href).href });
		startCamera();
		return stop;
	});

	function stop() {
		stopped = true;
		stream?.getTracks().forEach((t) => t.stop());
		worker?.terminate();
		worker = null;
	}

	function found(s: Scan) {
		if (stopped) return;
		navigator.vibrate?.(60);
		stop();
		onCode(s.code, s.discount);
	}

	async function startCamera() {
		try {
			stream = await navigator.mediaDevices.getUserMedia({
				audio: false,
				video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: 30 } }
			});
			if (stopped) return stop();
			const track = stream.getVideoTracks()[0];
			const caps = (track.getCapabilities?.() ?? {}) as MediaTrackCapabilities & { focusMode?: string[]; torch?: boolean };
			if (caps.focusMode?.includes('continuous')) track.applyConstraints({ advanced: [{ focusMode: 'continuous' } as MediaTrackConstraintSet] }).catch(() => {});
			torchAvailable = !!caps.torch;
			if (!video) return;
			video.srcObject = stream;
			await video.play();
			starting = false;
			loop();
		} catch (e) {
			starting = false;
			const name = e instanceof Error ? e.name : '';
			error =
				name === 'NotAllowedError'
					? 'Geen toegang tot de camera. Sta de camera toe in de instellingen van je browser, of typ de barcode in.'
					: name === 'NotFoundError'
						? 'Geen camera gevonden. Typ de barcode in.'
						: 'Scannen lukt hier niet. Typ de barcode in.';
		}
	}

	function schedule() {
		if (stopped || !video) return;
		const v = video as HTMLVideoElement & { requestVideoFrameCallback?: (cb: () => void) => number };
		if (v.requestVideoFrameCallback) v.requestVideoFrameCallback(loop);
		else requestAnimationFrame(loop);
	}

	async function loop() {
		if (stopped || !video || !worker) return;
		if (ready && !busy && video.videoWidth) {
			busy = true;
			try {
				// Alleen het kader in het midden doorgeven, verkleind: veel minder werk per beeld.
				const vw = video.videoWidth;
				const vh = video.videoHeight;
				const sw = Math.round(vw * 0.8);
				const sh = Math.round(vh * 0.45);
				const sx = Math.round((vw - sw) / 2);
				const sy = Math.round((vh - sh) / 2);
				const scale = Math.min(1, 800 / sw);
				const bitmap = await createImageBitmap(video, sx, sy, sw, sh, { resizeWidth: Math.round(sw * scale), resizeHeight: Math.round(sh * scale), resizeQuality: 'medium' });
				worker.postMessage({ type: 'frame', bitmap }, [bitmap]);
			} catch {
				busy = false;
			}
		}
		schedule();
	}

	async function toggleTorch() {
		const track = stream?.getVideoTracks()[0];
		if (!track) return;
		torchOn = !torchOn;
		await track.applyConstraints({ advanced: [{ torch: torchOn } as MediaTrackConstraintSet] }).catch(() => (torchOn = false));
	}
</script>

<div class="stack">
	{#if error}
		<div class="error" role="alert">{error}</div>
	{:else}
		<div class="frame">
			<!-- svelte-ignore a11y_media_has_caption -->
			<video bind:this={video} playsinline muted autoplay></video>
			<div class="aim" aria-hidden="true"><span class="line"></span></div>
			{#if starting}<div class="hint">Camera starten…</div>{/if}
			{#if torchAvailable}
				<button class="torch" onclick={toggleTorch} aria-pressed={torchOn} aria-label={torchOn ? 'Lamp uit' : 'Lamp aan'}>
					<svg aria-hidden="true" width="22" height="22" viewBox="0 0 24 24" fill={torchOn ? 'currentColor' : 'none'} stroke="currentColor" stroke-width="2" stroke-linejoin="round"><path d="M13 2 4 14h7l-1 8 9-12h-7z" /></svg>
				</button>
			{/if}
		</div>
		<p class="sub" style="margin: 0; text-align: center">Houd de barcode in het kader, op zo'n 10 tot 20 cm afstand.</p>
	{/if}
	{@render children?.()}
	<form class="row" onsubmit={(e) => { e.preventDefault(); const c = manual.replace(/\D/g, ''); if (c.length >= 8) found(parseScan(c) ?? { code: c, discount: null }); }}>
		<input class="input" inputmode="numeric" placeholder="Of typ de barcode" bind:value={manual} aria-label="Barcode" />
		<button class="btn" disabled={manual.replace(/\D/g, '').length < 8}>Zoek</button>
	</form>
	<button class="btn" onclick={() => { stop(); onClose(); }}>Stoppen met scannen</button>
</div>

<style>
	.frame { position: relative; border-radius: 16px; overflow: hidden; background: #000; aspect-ratio: 4 / 3; }
	video { width: 100%; height: 100%; object-fit: cover; display: block; transform: translateZ(0); }
	.aim { position: absolute; left: 10%; right: 10%; top: 27.5%; bottom: 27.5%; border: 3px solid var(--yellow); border-radius: 12px; box-shadow: 0 0 0 999px rgba(0, 0, 0, 0.35); overflow: hidden; }
	.line { position: absolute; left: 8%; right: 8%; top: 50%; height: 2px; background: rgba(254, 189, 4, 0.85); animation: scan 1.6s ease-in-out infinite alternate; }
	@keyframes scan { from { transform: translateY(-28px); } to { transform: translateY(28px); } }
	@media (prefers-reduced-motion: reduce) { .line { animation: none; } }
	.hint { position: absolute; inset: 0; display: grid; place-items: center; color: #fff; font-weight: 600; }
	.torch { position: absolute; right: 12px; bottom: 12px; width: 46px; height: 46px; border-radius: 50%; border: none; background: rgba(0, 0, 0, 0.55); color: #fff; display: grid; place-items: center; cursor: pointer; }
	.row { display: grid; grid-template-columns: 1fr auto; gap: 8px; }
</style>
