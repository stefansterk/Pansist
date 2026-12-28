/// <reference lib="webworker" />
// Tekst op een schaplabel lezen, buiten de hoofdthread en zonder dat het beeld de telefoon verlaat.
import * as ort from 'onnxruntime-web/wasm';
import { readAll, type Model, type Pic } from './ocr';

const post = (m: unknown) => (self as unknown as Worker).postMessage(m);
/** Verhoog het nummer als een van de bestanden verandert; de service worker ruimt de oude op. */
const CACHE = 'pansist-lezen-1';
const sessions: Partial<Record<Model, ort.InferenceSession>> = {};

/** De bestanden één keer ophalen en bewaren, zodat het daarna ook zonder internet werkt. */
async function load(urls: { url: string; size: number }[]): Promise<Uint8Array[]> {
	const cache = await caches.open(CACHE).catch(() => null);
	const got = urls.map(() => 0);
	const total = urls.reduce((s, u) => s + u.size, 0);
	return Promise.all(
		urls.map(async ({ url, size }, i) => {
			const hit = await cache?.match(url);
			if (hit) { got[i] = size; return new Uint8Array(await hit.arrayBuffer()); }
			const res = await fetch(url);
			if (!res.ok || !res.body) throw new Error(`${url} ${res.status}`);
			const parts: Uint8Array[] = [];
			const reader = res.body.getReader();
			for (;;) {
				const { done, value } = await reader.read();
				if (done) break;
				parts.push(value);
				got[i] += value.length;
				post({ type: 'progress', part: Math.min(0.99, got.reduce((a, b) => a + b, 0) / total) });
			}
			const all = new Uint8Array(got[i]);
			let at = 0;
			for (const p of parts) { all.set(p, at); at += p.length; }
			await cache?.put(url, new Response(all)).catch(() => {});
			return all;
		})
	);
}

const run = async (model: Model, data: Float32Array, dims: number[]) => {
	const s = sessions[model]!;
	const input = new ort.Tensor('float32', data, dims);
	const out = (await s.run({ [s.inputNames[0]]: input }))[s.outputNames[0]];
	return { data: out.data as Float32Array, dims: out.dims };
};

self.onmessage = async (e: MessageEvent) => {
	const m = e.data as { type: 'init'; base: string } | { type: 'frame'; pic: Pic };
	if (m.type === 'init') {
		try {
			const [wasm, det, rec] = await load([
				{ url: `${m.base}ort-wasm-simd-threaded.wasm`, size: 11_058_146 },
				{ url: `${m.base}det.onnx`, size: 1_780_590 },
				{ url: `${m.base}rec.onnx`, size: 4_462_639 }
			]);
			ort.env.wasm.numThreads = 1;
			ort.env.wasm.wasmPaths = m.base;
			ort.env.wasm.wasmBinary = wasm.buffer as ArrayBuffer;
			sessions.det = await ort.InferenceSession.create(det, { executionProviders: ['wasm'] });
			sessions.rec = await ort.InferenceSession.create(rec, { executionProviders: ['wasm'] });
			post({ type: 'ready' });
		} catch (err) {
			post({ type: 'error', message: String(err) });
		}
		return;
	}
	try {
		post({ type: 'result', lines: await readAll(m.pic, run) });
	} catch {
		post({ type: 'result', lines: [] });
	}
};
