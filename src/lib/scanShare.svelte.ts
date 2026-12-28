import { supabase } from './supabase';
import { auth } from './auth.svelte';
import type { TextLine } from './ocr';

export type SharedScan = { id: string; created_at: string; kind: 'prijs' | 'product' | 'lezen'; store: string | null; photo: string; truth: { price?: number; product?: string } };

/** Labels die misgaan delen om de scanner te verbeteren. Staat uit tot je het zelf aanzet. */
class ScanShare {
	on = $state(false);
	list = $state<SharedScan[]>([]);

	async load() {
		if (!supabase || !auth.session) return;
		const { data } = await supabase.from('scan_sharing').select('since').limit(1);
		this.on = !!data?.length;
	}
	async loadList() {
		const { data, error } = await supabase!.from('scan_photos').select('id, created_at, kind, store, photo, truth').order('created_at', { ascending: false }).limit(200);
		if (error) throw error;
		this.list = data as SharedScan[];
	}
	async set(on: boolean) {
		const { error } = await supabase!.rpc('set_scan_sharing', { p_on: on });
		if (error) throw error;
		this.on = on;
		if (!on) this.list = [];
	}
	async remove(id: string) {
		const { error } = await supabase!.from('scan_photos').delete().eq('id', id);
		if (error) throw error;
		this.list = this.list.filter((x) => x.id !== id);
	}
	/** Op de achtergrond; lukt het niet, dan merk je er niets van. */
	async send(kind: SharedScan['kind'], store: string, photo: string, lines: TextLine[], read: object, truth: object): Promise<boolean> {
		if (!this.on || !supabase) return false;
		const small = await crop(photo, lines).catch(() => '');
		if (!small) return false;
		const r = (n: number) => Math.round(n * 100) / 100;
		const { error } = await supabase.rpc('share_scan', {
			p_kind: kind, p_store: store, p_photo: small, p_read: read, p_truth: truth,
			p_lines: lines.map((l) => ({ text: l.text.slice(0, 120), conf: r(l.conf), x: Math.round(l.x), y: Math.round(l.y), w: Math.round(l.w), h: Math.round(l.h), a: r(l.a) }))
		});
		return !error;
	}
}
export const scanShare = new ScanShare();

/** Alleen het label met een rand eromheen, hooguit 800 breed. Kleur en scheve hoek blijven: daar gaat het vaak om. */
async function crop(photo: string, lines: TextLine[]): Promise<string> {
	const img = new Image();
	img.src = photo;
	await img.decode();
	let [x0, y0, x1, y1] = [0, 0, img.naturalWidth, img.naturalHeight];
	if (lines.length > 1) {
		const half = (l: TextLine) => [(Math.abs(Math.cos(l.a)) * l.w + Math.abs(Math.sin(l.a)) * l.h) / 2, (Math.abs(Math.sin(l.a)) * l.w + Math.abs(Math.cos(l.a)) * l.h) / 2];
		const l0 = Math.min(...lines.map((l) => l.x - half(l)[0]));
		const l1 = Math.max(...lines.map((l) => l.x + half(l)[0]));
		const t0 = Math.min(...lines.map((l) => l.y - half(l)[1]));
		const t1 = Math.max(...lines.map((l) => l.y + half(l)[1]));
		const m = Math.max(30, (l1 - l0) * 0.12);
		[x0, y0, x1, y1] = [Math.max(x0, l0 - m), Math.max(y0, t0 - m), Math.min(x1, l1 + m), Math.min(y1, t1 + m)];
	}
	const k = Math.min(1, 800 / (x1 - x0));
	const c = document.createElement('canvas');
	c.width = Math.round((x1 - x0) * k);
	c.height = Math.round((y1 - y0) * k);
	const ctx = c.getContext('2d')!;
	ctx.imageSmoothingQuality = 'high';
	ctx.drawImage(img, x0, y0, x1 - x0, y1 - y0, 0, 0, c.width, c.height);
	for (const q of [0.75, 0.5, 0.3]) {
		const s = c.toDataURL('image/jpeg', q).split(',')[1] ?? '';
		if (s.startsWith('/9j/') && s.length <= 200000) return s;
	}
	return '';
}
