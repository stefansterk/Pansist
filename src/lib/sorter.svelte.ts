import { pantry } from './pantry.svelte';
import { friendlyError } from './auth.svelte';
import type { Product } from './types';

/** Producten van een groep op volgorde slepen. Eén tegelijk; opslaan gebeurt bij loslaten. */
class Sorter {
	private key = '';
	private box: Element | null = null;
	private stop: AbortController | null = null;
	private ids = $state<string[] | null>(null);
	dragging = $state('');
	busy = $state(false);
	/** Voor schermlezers: wat er net verplaatst is. */
	said = $state('');

	/** De volgorde zoals die er nu op het scherm uitziet, ook midden in het slepen. */
	order(set: Product[]): Product[] {
		const ids = this.ids;
		if (!ids || ids.length !== set.length || !set.every((p) => ids.includes(p.id))) return set;
		return [...set].sort((a, b) => ids.indexOf(a.id) - ids.indexOf(b.id));
	}
	private swap(i: number, d: number) {
		const next = [...this.ids!];
		[next[i], next[i + d]] = [next[i + d], next[i]];
		this.ids = next;
	}
	grab(e: PointerEvent, set: Product[], id: string, onError: (msg: string) => void) {
		if (this.busy || this.dragging || e.button) return;
		this.box = (e.currentTarget as HTMLElement).closest('[data-sortlist]');
		// Luisteren op het hele venster: het handvat zelf verhuist onder je vinger mee in de lijst.
		this.stop = new AbortController();
		const { signal } = this.stop;
		const mine = (fn: (ev: PointerEvent) => void) => (ev: PointerEvent) => { if (ev.pointerId === e.pointerId) fn(ev); };
		addEventListener('pointermove', mine((ev) => this.drag(ev)), { signal });
		addEventListener('pointerup', mine(() => this.drop(onError)), { signal });
		addEventListener('pointercancel', mine(() => this.cancel()), { signal });
		this.ids = set.map((p) => p.id);
		this.key = this.ids.join();
		this.dragging = id;
	}
	private drag(e: PointerEvent) {
		const ids = this.ids;
		if (!this.dragging || !ids) return;
		const mid = (id: string) => {
			const r = this.box?.querySelector(`[data-sort="${id}"]`)?.getBoundingClientRect();
			return r ? r.top + r.height / 2 : NaN;
		};
		const i = ids.indexOf(this.dragging);
		if (i > 0 && e.clientY < mid(ids[i - 1])) this.swap(i, -1);
		else if (i < ids.length - 1 && e.clientY > mid(ids[i + 1])) this.swap(i, 1);
	}
	private async drop(onError: (msg: string) => void) {
		this.stop?.abort();
		const id = this.dragging;
		this.dragging = '';
		if (id && this.ids && this.ids.join() !== this.key) await this.save(id, onError);
		this.ids = null;
	}
	private cancel() {
		this.stop?.abort();
		this.dragging = '';
		this.ids = null;
	}
	/** Zonder slepen: met de pijltjestoetsen of een schermlezer. */
	async step(set: Product[], id: string, d: 1 | -1, onError: (msg: string) => void) {
		const i = set.findIndex((p) => p.id === id);
		if (this.busy || !set[i + d]) return;
		this.ids = set.map((p) => p.id);
		this.swap(i, d);
		await this.save(id, onError);
		this.ids = null;
	}
	private async save(id: string, onError: (msg: string) => void) {
		this.busy = true;
		try {
			await pantry.sortSet(this.ids!);
			this.said = `${pantry.product(id)?.name} staat nu op plaats ${this.ids!.indexOf(id) + 1}`;
		} catch (e) {
			onError(friendlyError(e));
		} finally {
			this.busy = false;
		}
	}
}
export const sorter = new Sorter();
