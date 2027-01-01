<script lang="ts">
	import { page } from '$app/state';
	import { heading, slide } from '#lib/swipe.svelte.js';
	import { tabsFor, type TabHref } from '#lib/tabs.js';
	import { resolve } from '$app/paths';
	import { shopping } from '#lib/shopping.svelte.js';
	import { pantry } from '#lib/pantry.svelte.js';
	import { kitchen } from '#lib/kitchen.svelte.js';
	import { auth } from '#lib/auth.svelte.js';
	const listCount = $derived(pantry.loaded && kitchen.loaded && shopping.loaded ? shopping.lines.filter((l) => !l.later).length : 0);

	const tabs = $derived(tabsFor(auth.canEdit, kitchen.mode));
	const isActive = (href: TabHref) => heading.to ? heading.to === href : page.url.pathname.startsWith(resolve(href)) || (href === '/meer' && [resolve('/statistieken'), resolve('/beheer'), ...(kitchen.stockOn ? [] : [resolve('/voorraad')])].some((x) => page.url.pathname.startsWith(x)));

	const markAt = $derived(tabs.findIndex((t) => page.url.pathname.startsWith(resolve(t.href)) || (!heading.to && isActive(t.href))));
	function tap(e: MouseEvent, href: TabHref) {
		if (e.button || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
		const same = page.url.pathname.replace(/\/$/, '') === resolve(href) && !page.url.search;
		if (same && !heading.to) {
			// Je bent er al: naar het begin van de pagina.
			e.preventDefault();
			window.scrollTo({ top: 0, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
		} else if (slide.to(href)) e.preventDefault();
	}
</script>

<nav aria-label="Hoofdmenu" style={`grid-template-columns: repeat(${tabs.length}, 1fr)`}>
	{#if markAt >= 0}<span class="mark" aria-hidden="true" style:width={`${100 / tabs.length}%`} style:--tab={markAt}></span>{/if}
	{#each tabs as t (t.href)}
		<a href={resolve(t.href)} onclick={(e) => tap(e, t.href)} aria-current={isActive(t.href) ? 'page' : undefined} class={{ active: isActive(t.href) }}>
			<svg aria-hidden="true" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d={t.icon} /></svg>
			<span>{t.label}</span>
			{#if t.href === '/lijst' && listCount > 0}<span class="badge" aria-label={`${listCount} op de lijst`}>{listCount}</span>{/if}
		</a>
	{/each}
</nav>

<style>
	nav {
		position: fixed; left: 0; right: 0; bottom: 0; z-index: 10;
		display: grid;
		height: calc(var(--tabbar) + env(safe-area-inset-bottom));
		padding-bottom: env(safe-area-inset-bottom);
		background: color-mix(in srgb, var(--card) 92%, transparent);
		backdrop-filter: blur(12px);
		border-top: 1px solid var(--line);
	}
	a {
		display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 3px;
		color: var(--muted); text-decoration: none; font-size: 12px; font-weight: 500;
	}
	/* Streepje boven de tab waar je bent; schuift mee met je vinger. */
	.mark { position: absolute; top: -1px; left: 0; height: 3px; display: flex; justify-content: center; transform: translate3d(calc(var(--tab) * 100%), 0, 0); will-change: transform; pointer-events: none; }
	.mark::after { content: ''; width: 34px; border-radius: 0 0 3px 3px; background: var(--green); }
	a.active { color: var(--green); font-weight: 600; }
	a { position: relative; }
	.badge { position: absolute; top: 6px; left: calc(50% + 6px); min-width: 18px; height: 18px; padding: 0 5px; border-radius: 9px; background: #e08a3c; color: #fff; font-size: 11px; font-weight: 700; display: grid; place-items: center; }
</style>
