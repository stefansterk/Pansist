import { flushSync, mount, unmount, type Component } from 'svelte';
import type { TabHref } from './tabs.ts';

/**
 * Plaatjes van de pagina's ernaast, zodat je tijdens het vegen al ziet waar je heen gaat. Elke pagina wordt in een rustig
 * moment los van het scherm getekend; daarvan bewaren we alleen een kopie. Bij aankomst neemt de echte pagina het over.
 */
export const PEEK = 'pansist-voorbeeld';
const LOAD: Record<TabHref, () => Promise<{ default: Component }>> = {
	'/week': () => import('../routes/week/+page.svelte'),
	'/lijst': () => import('../routes/lijst/+page.svelte'),
	'/voorraad': () => import('../routes/voorraad/+page.svelte'),
	'/gerechten': () => import('../routes/gerechten/+page.svelte'),
	'/meer': () => import('../routes/meer/+page.svelte')
};
const kept = new Map<TabHref, { at: number; node: HTMLElement }>();
let now = 0;
let timer: ReturnType<typeof setTimeout> | undefined;
let touching = false;

/** Er is iets veranderd: wat er staat blijft bruikbaar, maar wordt straks ververst. */
export const outdated = () => void now++;
export const forget = () => { now++; kept.clear(); };

async function draw(href: TabHref) {
	const at = now;
	const page = (await LOAD[href]()).default;
	const box = document.createElement('div');
	const title = document.title;
	const view = mount(page, { target: box, context: new Map([[PEEK, true]]) });
	try {
		flushSync();
		const main = box.querySelector('main');
		if (!main) return;
		const node = main.cloneNode(true) as HTMLElement;
		for (const x of node.querySelectorAll('dialog, script')) x.remove();
		for (const x of node.querySelectorAll('[id]')) x.removeAttribute('id');
		if (at >= (kept.get(href)?.at ?? -1)) kept.set(href, { at, node });
	} finally {
		await unmount(view);
		document.title = title;
	}
}

const calm = (fn: () => void) => ('requestIdleCallback' in window ? requestIdleCallback(fn, { timeout: 1500 }) : setTimeout(fn, 60));
/** Klaarzetten: eerst wat ernaast ligt, dan de rest. Van de rest volstaat een oudere kopie. */
export function prepare(near: TabHref[], rest: TabHref[], wait = 700) {
	clearTimeout(timer);
	timer = setTimeout(() => {
		const todo = near.find((h) => kept.get(h)?.at !== now) ?? rest.find((h) => !kept.has(h));
		if (!todo) return;
		const busy = touching || document.visibilityState !== 'visible' || !!document.querySelector('dialog[open]') || !!document.activeElement?.matches('input, textarea, select');
		if (busy) return prepare(near, rest, 1000);
		calm(() => {
			if (touching) return prepare(near, rest, 500);
			draw(todo).then(() => prepare(near, rest, 120)).catch(() => {});
		});
	}, wait);
}
export function watchTouch(): () => void {
	const on = () => (touching = true);
	const off = () => (touching = false);
	window.addEventListener('touchstart', on, { passive: true });
	window.addEventListener('touchend', off);
	window.addEventListener('touchcancel', off);
	return () => {
		clearTimeout(timer);
		window.removeEventListener('touchstart', on);
		window.removeEventListener('touchend', off);
		window.removeEventListener('touchcancel', off);
	};
}

/** De pagina ernaast als laag over het hele scherm. Nog niet klaar? Dan de titel met lege kaarten. */
export function pane(href: TabHref, label: string): HTMLElement {
	const el = document.createElement('div');
	el.className = 'naast';
	el.setAttribute('aria-hidden', 'true');
	const hit = kept.get(href);
	if (hit) el.append(hit.node);
	else {
		const main = document.createElement('main');
		main.className = 'page stack';
		const h = document.createElement('h1');
		h.textContent = label;
		main.append(h, ...[84, 132, 132, 132].map((px) => { const c = document.createElement('div'); c.className = 'card leeg'; c.style.height = `${px}px`; return c; }));
		el.append(main);
	}
	return el;
}
