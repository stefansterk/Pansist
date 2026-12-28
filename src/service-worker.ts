/// <reference types="@sveltejs/kit" />
/// <reference no-default-lib="true"/>
/// <reference lib="esnext" />
/// <reference lib="webworker" />
// Houdt de app zelf (niet de gegevens) in de cache, zodat Pansist ook zonder internet opent.
import { immutable, assets } from '$app/manifest';
import { version } from '$app/env';

const sw = self as unknown as ServiceWorkerGlobalScope;
const CACHE = `pansist-${version}`;
const BASE = new URL(sw.registration.scope).pathname.replace(/\/$/, ''); // bijvoorbeeld /Pansist
const withBase = (p: string) => `${BASE}/${p.replace(/^\//, '')}`;
const SHELL = `${BASE}/`;
// De lezer voor schaplabels is groot. Die haalt ocr.worker.ts pas op als je hem gebruikt, en bewaart hem dan zelf.
const READER = 'pansist-lezen-1';
const ASSETS = [...immutable.map((f) => withBase(f.path)), ...assets.map((f) => withBase(f.path)).filter((p) => !p.includes('/email/'))].filter((p) => !/\/ocr\/.*\.(wasm|onnx|md)$/.test(p) && !p.includes('ort-wasm')).concat(SHELL);

sw.addEventListener('install', (event) => {
	event.waitUntil(caches.open(CACHE).then((c) => c.addAll(ASSETS)).then(() => sw.skipWaiting()));
});

sw.addEventListener('activate', (event) => {
	event.waitUntil(
		caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE && k !== READER).map((k) => caches.delete(k)))).then(() => sw.clients.claim())
	);
});

sw.addEventListener('fetch', (event) => {
	const req = event.request;
	if (req.method !== 'GET') return;
	const url = new URL(req.url);
	if (url.origin !== location.origin) return; // Supabase en Open Food Facts altijd live
	if (req.mode === 'navigate') {
		// Eerst online proberen (nieuwste versie), anders de app uit de cache.
		event.respondWith(fetch(req).catch(async () => (await caches.match(SHELL)) ?? Response.error()));
		return;
	}
	if (ASSETS.includes(url.pathname)) {
		event.respondWith(caches.match(req).then((hit) => hit ?? fetch(req)));
	}
});
