<script lang="ts" module>
	/** Wat er voor en na dit product in de lijst staat, en hoe je er komt. */
	export type WalkTo = { prev: string | null; next: string | null; go: (dir: -1 | 1) => void };
</script>

<script lang="ts">
	import { tick, type Snippet } from 'svelte';
	import type { Attachment } from 'svelte/attachments';
	import { EDGE, outcome, ownMove } from '#lib/swipe.js';

	/**
	 * Door een lijst bladeren zonder het venster te sluiten: vegen, pijltjestoetsen of de knoppen in het venster zelf.
	 * De volgende staat er tijdens het vegen echt al naast. still = nu niet bladeren, bijvoorbeeld tijdens het invullen.
	 */
	let { ids, id, still = false, onGo, page }: { ids: string[]; id: string; still?: boolean; onGo: (id: string) => void; page: Snippet<[id: string, walkTo: WalkTo | null, copy: boolean]> } = $props();

	const at = $derived(ids.indexOf(id));
	const around = (i: number): WalkTo | null => (i < 0 || ids.length < 2 ? null : { prev: ids[i - 1] ?? null, next: ids[i + 1] ?? null, go: step });
	const walkTo = $derived(around(at));

	let root: HTMLElement | undefined = $state();
	let slide: HTMLElement | undefined = $state();
	let ghost: HTMLElement | undefined = $state();
	/** Het venster wordt tijdens het bladeren niet lager: dan blijven de knoppen op hun plek. */
	let tall = $state(0);
	/** Het product dat ernaast klaarstaat. */
	let side = $state<{ id: string; dir: -1 | 1; top: number; high: number } | null>(null);
	let busy = false;
	let again: -1 | 1 | 0 = 0;
	const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
	const only = () => !!root?.isConnected && document.querySelectorAll('dialog[open]').length === 1;

	function ready(dir: -1 | 1) {
		const to = dir === 1 ? walkTo?.next : walkTo?.prev;
		const box = root?.closest('dialog');
		if (!to || !box) return (side = null);
		if (side?.id !== to) side = { id: to, dir, top: box.scrollTop, high: box.clientHeight };
		return side;
	}
	const place = (px: number) => {
		if (slide) slide.style.transform = px ? `translate3d(${px}px, 0, 0)` : '';
		if (ghost && side && root) ghost.style.transform = `translate3d(${px + side.dir * root.clientWidth}px, 0, 0)`;
	};
	async function glide(a: number, b: number, ms: number) {
		if (calm() || a === b || !root) return;
		const w = root.clientWidth;
		const run = (el: HTMLElement | undefined, off: number) => el?.animate([{ transform: `translate3d(${a + off}px, 0, 0)` }, { transform: `translate3d(${b + off}px, 0, 0)` }], { duration: ms, easing: 'cubic-bezier(0.22, 0.8, 0.3, 1)', fill: 'forwards' });
		const all = [run(slide, 0), run(ghost, (side?.dir ?? 0) * w)].filter((x) => !!x);
		await Promise.all(all.map((x) => x.finished.catch(() => {})));
		place(b);
		all.forEach((x) => x.cancel());
	}
	async function arrive(dir: -1 | 1, a: number) {
		const to = ready(dir);
		if (!to || !root) return;
		busy = true;
		try {
			const box = root.closest('dialog');
			tall = Math.min(Math.max(tall, root.offsetHeight), box?.clientHeight ?? 0);
			await tick();
			place(a);
			await glide(a, -dir * root.clientWidth, a ? Math.min(260, Math.max(140, 260 - Math.abs(a) / 3)) : 240);
			onGo(to.id);
			side = null;
			place(0);
			await tick();
			if (box) box.scrollTop = 0;
		} finally {
			busy = false;
		}
		const more = again;
		again = 0;
		if (more) step(more);
	}
	function step(dir: -1 | 1) {
		if (busy) return void (again = dir);
		if (still) return;
		// Met de knop blijf je op dezelfde knop staan, zodat Enter nog een keer werkt.
		const keep = document.activeElement?.matches('[data-step]');
		arrive(dir, 0).then(() => {
			if (!keep) return;
			const btn = (d: number) => root?.querySelector<HTMLButtonElement>(`.here [data-step="${d}"]:not(:disabled)`);
			(btn(dir) ?? btn(-dir))?.focus({ preventScroll: true });
		});
	}
	function key(e: KeyboardEvent) {
		if ((e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') || !walkTo || still || !only()) return;
		if (e.defaultPrevented || e.repeat || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
		if (e.target instanceof Element && e.target.closest('input:not([type=checkbox]), textarea, select, [contenteditable], [role=slider]')) return;
		e.preventDefault();
		step(e.key === 'ArrowRight' ? 1 : -1);
	}

	const drag: Attachment<HTMLElement> = (el) => {
		let x = 0, y = 0, t0 = 0, dx = 0, on = false, sideways = false, speed = 0, lastX = 0, lastAt = 0;
		const back = async () => {
			on = false;
			if (!sideways) return;
			sideways = false;
			busy = true;
			await glide(side ? dx : dx / 5, 0, 180);
			place(0);
			side = null;
			busy = false;
		};
		const start = (e: TouchEvent) => {
			if (e.touches.length > 1) return void back();
			const t = e.touches[0];
			if (busy || still || !walkTo || !only() || t.clientX < EDGE || t.clientX > innerWidth - EDGE || ownMove(e.target as Element)) return;
			[x, y, t0, dx, on, sideways, speed, lastX, lastAt] = [t.clientX, t.clientY, e.timeStamp, 0, true, false, 0, t.clientX, e.timeStamp];
		};
		const move = (e: TouchEvent) => {
			if (!on) return;
			const t = e.touches[0];
			dx = t.clientX - x;
			if (!sideways) {
				const dy = Math.abs(t.clientY - y);
				if (Math.abs(dx) < 10 && dy < 10) return;
				if (Math.abs(dx) < dy * 1.5) return void (on = false);
				sideways = true;
				x += Math.sign(dx) * 10;
				dx = t.clientX - x;
			}
			if (e.cancelable) e.preventDefault();
			const dt = e.timeStamp - lastAt;
			if (dt > 0) speed = 0.6 * ((t.clientX - lastX) / dt) + 0.4 * speed;
			[lastX, lastAt] = [t.clientX, e.timeStamp];
			if (calm()) return;
			const had = side;
			ready(dx < 0 ? 1 : -1);
			// Staat hij er net, dan wordt hij pas zo meteen getekend.
			if (side && side !== had) tick().then(() => on && place(dx));
			place(side ? dx : dx / 5);
		};
		const end = (e: TouchEvent) => {
			if (!on) return;
			const undone = Math.abs(speed) > 0.3 && Math.sign(speed) !== Math.sign(dx);
			const to = sideways && !undone ? outcome(dx, e.timeStamp - t0, !!walkTo?.prev, !!walkTo?.next) : 0;
			if (!to) return void back();
			on = sideways = false;
			void arrive(to, calm() ? 0 : dx);
		};
		const drop = () => void back();
		el.addEventListener('touchstart', start, { passive: true });
		el.addEventListener('touchmove', move, { passive: false });
		el.addEventListener('touchend', end);
		el.addEventListener('touchcancel', drop);
		return () => {
			el.removeEventListener('touchstart', start);
			el.removeEventListener('touchmove', move);
			el.removeEventListener('touchend', end);
			el.removeEventListener('touchcancel', drop);
		};
	};
</script>

<svelte:window onkeydown={key} />

<div class="pager" bind:this={root} {@attach drag} style:--tall={`${tall}px`}>
	<div class="here" bind:this={slide}>{#key id}{@render page(id, still ? null : walkTo, false)}{/key}</div>
	{#if side}
		{#key side.id}<div class="ghost" bind:this={ghost} inert aria-hidden="true" style:top={`${side.top}px`} style:height={`${side.high}px`} style:transform={`translate3d(${side.dir * 100}%, 0, 0)`}>{@render page(side.id, around(ids.indexOf(side.id)), true)}</div>{/key}
	{/if}
	{#if walkTo}<span class="sr-only" role="status">{at + 1} van {ids.length}</span>{/if}
</div>

<style>
	.pager { position: relative; overflow-x: clip; }
	.here { display: flex; flex-direction: column; min-height: var(--tall); }
	.ghost { position: absolute; left: 0; width: 100%; display: flex; flex-direction: column; overflow: hidden; background: var(--bg); }
	/* In de kopie schuift niets: wat niet past, valt achter de onderbalk weg. */
	.ghost :global(.body) { min-height: 0; overflow: hidden; }
	.ghost :global(.head), .ghost :global(.dock) { flex-shrink: 0; }
</style>
