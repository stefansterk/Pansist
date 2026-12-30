import { flushSync, mount, unmount, type Component } from 'svelte';
import { places } from './places.ts';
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
/** Per pagina de laag met de kopie. De buren hangen alvast naast het scherm, zodat een veeg meteen kan beginnen. */
const kept = new Map<TabHref, { at: number; el: HTMLElement }>();
let now = 0;
let timer: ReturnType<typeof setTimeout> | undefined;
let touching = false;

/** Er is iets veranderd: wat er staat blijft bruikbaar, maar wordt straks ververst. Met href alleen die ene pagina. */
export function outdated(href?: TabHref) {
	if (!href) now++;
	else if (kept.has(href)) kept.get(href)!.at = -1;
}
export function forget() {
	now++;
	for (const { el } of kept.values()) el.remove();
	kept.clear();
}
const moving = (el: HTMLElement) => el.classList.contains('mee');
function wrap(main: HTMLElement): HTMLElement {
	const el = document.createElement('div');
	el.className = 'naast';
	el.setAttribute('aria-hidden', 'true');
	el.inert = true;
	el.append(main);
	return el;
}
/** De kopie op de plek waar je gebleven was. */
function settle(href: TabHref, el: HTMLElement) {
	const main = el.firstElementChild as HTMLElement;
	const y = places.scroll[href] ?? 0;
	const top = y ? Math.max(0, Math.min(y, main.offsetHeight - innerHeight)) : 0;
	const px = top ? `${-Math.round(top)}px` : '';
	if (main.style.marginTop !== px) main.style.marginTop = px;
}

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
		const old = kept.get(href)?.el;
		if (old && moving(old)) return;
		const el = wrap(node);
		if (old?.isConnected) {
			old.replaceWith(el);
			settle(href, el);
		}
		kept.set(href, { at, el });
	} finally {
		await unmount(view);
		document.title = title;
	}
}

const calm = (fn: () => void) => ('requestIdleCallback' in window ? requestIdleCallback(fn, { timeout: 1500 }) : setTimeout(fn, 60));
const still = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
/** Klaarzetten: eerst wat ernaast ligt, dan de rest. Eén ding per keer, op een rustig moment. */
export function prepare(near: TabHref[], rest: TabHref[], wait = 300) {
	clearTimeout(timer);
	if (still()) return;
	timer = setTimeout(() => {
		const stale = (h: TabHref) => kept.get(h)?.at !== now;
		const hang = near.find((h) => kept.has(h) && !kept.get(h)!.el.isConnected);
		const todo = near.find(stale) ?? rest.find(stale);
		const extra = [...kept].filter(([h, k]) => !near.includes(h) && k.el.isConnected && !moving(k.el));
		for (const [, k] of extra) k.el.remove();
		if (!hang && !todo) return;
		const busy = touching || document.visibilityState !== 'visible' || !!document.querySelector('dialog[open], .naast.mee') || !!document.activeElement?.matches('input, textarea, select');
		if (busy) return prepare(near, rest, 700);
		calm(() => {
			if (touching) return prepare(near, rest, 400);
			if (hang) {
				const { el } = kept.get(hang)!;
				document.body.append(el);
				settle(hang, el);
				prepare(near, rest, 60);
			} else draw(todo!).then(() => prepare(near, rest, 120)).catch(() => {});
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

/** De pagina als laag over het hele scherm. Nog niet klaar? Dan de titel met lege kaarten. */
export function pane(href: TabHref, label: string): HTMLElement {
	const hit = kept.get(href);
	if (hit) {
		if (!hit.el.isConnected) document.body.append(hit.el);
		settle(href, hit.el);
		return hit.el;
	}
	const main = document.createElement('main');
	main.className = 'page stack';
	const h = document.createElement('h1');
	h.textContent = label;
	main.append(h, ...[84, 132, 132, 132].map((px) => { const c = document.createElement('div'); c.className = 'card leeg'; c.style.height = `${px}px`; return c; }));
	const el = wrap(main);
	el.classList.add('los');
	return el;
}
