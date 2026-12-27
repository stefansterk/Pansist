<script lang="ts">
	import { page } from '$app/state';
	import { resolve } from '$app/paths';
	import { shopping } from '#lib/shopping.svelte.js';
	import { pantry } from '#lib/pantry.svelte.js';
	import { kitchen } from '#lib/kitchen.svelte.js';
	import { auth } from '#lib/auth.svelte.js';
	const listCount = $derived(pantry.loaded && kitchen.loaded && shopping.loaded ? shopping.lines.filter((l) => !l.later).length : 0);

	const all = [
		{ href: '/week', label: 'Week', icon: 'M4 7h16M4 7v12a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1V7M4 7V6a1 1 0 0 1 1-1h14a1 1 0 0 1 1 1v1M8 3v4M16 3v4' },
		{ href: '/lijst', label: 'Lijst', icon: 'M3 5h2l2.5 11h11L21 8H7M10 20h.01M18 20h.01' },
		{ href: '/voorraad', label: 'Voorraad', icon: 'M4 4h16v16H4zM4 12h16M10 8h4M10 16h4' },
		{ href: '/gerechten', label: 'Gerechten', icon: 'M5 4h11a3 3 0 0 1 3 3v13H8a3 3 0 0 1-3-3zM5 17a3 3 0 0 1 3-3h11' },
		{ href: '/meer', label: 'Meer', icon: 'M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM2 21a7 7 0 0 1 14 0M16 3.5a4 4 0 0 1 0 7.5M22 21a7 7 0 0 0-4-6.3' }
	] as const;
	const tabs = $derived(auth.canEdit ? all : all.filter((t) => t.href === '/lijst' || t.href === '/meer'));
	const isActive = (href: (typeof all)[number]['href']) => page.url.pathname.startsWith(resolve(href)) || (href === '/meer' && [resolve('/statistieken'), resolve('/beheer')].some((x) => page.url.pathname.startsWith(x)));
</script>

<nav aria-label="Hoofdmenu" style={`grid-template-columns: repeat(${tabs.length}, 1fr)`}>
	{#each tabs as t (t.href)}
		<a href={resolve(t.href)} aria-current={isActive(t.href) ? 'page' : undefined} class={{ active: isActive(t.href) }}>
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
	a.active { color: var(--green); font-weight: 600; }
	a { position: relative; }
	.badge { position: absolute; top: 6px; left: calc(50% + 6px); min-width: 18px; height: 18px; padding: 0 5px; border-radius: 9px; background: #e08a3c; color: #fff; font-size: 11px; font-weight: 700; display: grid; place-items: center; }
</style>
