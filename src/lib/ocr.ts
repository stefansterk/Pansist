/**
 * Tekst lezen uit een foto, op de telefoon zelf. Twee kleine modellen (PP-OCRv6 tiny, Apache-2.0):
 * het eerste vindt waar tekst staat, het tweede leest elk stukje. Los van de camera, zodat het te testen is.
 */
import { CHARS } from './ocrChars.ts';

export type Pic = { data: Uint8ClampedArray | Uint8Array; width: number; height: number };
/** x en y zijn het midden, h is de hoogte van de tekst, a de hoek in radialen. */
export type TextLine = { text: string; conf: number; x: number; y: number; w: number; h: number; a: number };
export type Model = 'det' | 'rec';
export type Run = (model: Model, data: Float32Array, dims: number[]) => Promise<{ data: Float32Array; dims: readonly number[] }>;
type Box = Omit<TextLine, 'text' | 'conf'>;
type P = [number, number];

const MEAN = [0.485, 0.456, 0.406];
const STD = [0.229, 0.224, 0.225];

/** Kleur op een plek tussen de beeldpunten in; volgorde blauw, groen, rood, zoals het model geleerd heeft. */
function sample(p: Pic, x: number, y: number, out: Float32Array, i: number, plane: number, mean: number[], std: number[]) {
	const cx = Math.min(p.width - 1, Math.max(0, x));
	const cy = Math.min(p.height - 1, Math.max(0, y));
	const x0 = Math.floor(cx);
	const y0 = Math.floor(cy);
	const x1 = Math.min(p.width - 1, x0 + 1);
	const y1 = Math.min(p.height - 1, y0 + 1);
	const fx = cx - x0;
	const fy = cy - y0;
	const a = (y0 * p.width + x0) * 4;
	const b = (y0 * p.width + x1) * 4;
	const c = (y1 * p.width + x0) * 4;
	const d = (y1 * p.width + x1) * 4;
	for (let k = 0; k < 3; k++) {
		const ch = 2 - k;
		const v = (p.data[a + ch] * (1 - fx) + p.data[b + ch] * fx) * (1 - fy) + (p.data[c + ch] * (1 - fx) + p.data[d + ch] * fx) * fy;
		out[i + k * plane] = (v / 255 - mean[k]) / std[k];
	}
}

function hull(pts: P[]): P[] {
	pts.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
	const cross = (o: P, a: P, b: P) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
	const half = (list: P[]) => {
		const h: P[] = [];
		for (const p of list) {
			while (h.length > 1 && cross(h[h.length - 2], h[h.length - 1], p) <= 0) h.pop();
			h.push(p);
		}
		h.pop();
		return h;
	};
	return pts.length < 3 ? pts : [...half(pts), ...half([...pts].reverse())];
}

/** De kleinste rechthoek om de punten, met de lange kant zo horizontaal mogelijk. */
function rect(pts: P[]): Box {
	const h = hull(pts);
	let best: Box | null = null;
	for (let i = 0; i < h.length; i++) {
		const [ax, ay] = h[i];
		const [bx, by] = h[(i + 1) % h.length];
		const t = Math.atan2(by - ay, bx - ax);
		const c = Math.cos(t);
		const s = Math.sin(t);
		let u0 = Infinity, u1 = -Infinity, v0 = Infinity, v1 = -Infinity;
		for (const [x, y] of h) {
			const u = x * c + y * s;
			const v = y * c - x * s;
			u0 = Math.min(u0, u); u1 = Math.max(u1, u); v0 = Math.min(v0, v); v1 = Math.max(v1, v);
		}
		const w = u1 - u0 + 1;
		const hh = v1 - v0 + 1;
		if (!best || w * hh < best.w * best.h) {
			const u = (u0 + u1) / 2;
			const v = (v0 + v1) / 2;
			best = { x: u * c - v * s, y: u * s + v * c, w, h: hh, a: t };
		}
	}
	let { w, h: hh, a } = best!;
	// Tekst staat rechtop: draai terug tot tussen -45 en 45 graden.
	while (a > Math.PI / 4) { a -= Math.PI / 2; [w, hh] = [hh, w]; }
	while (a < -Math.PI / 4) { a += Math.PI / 2; [w, hh] = [hh, w]; }
	return { ...best!, w, h: hh, a };
}

/** Waar staat tekst? */
export async function findText(pic: Pic, run: Run, side = 640): Promise<Box[]> {
	const scale = Math.min(1, side / Math.max(pic.width, pic.height));
	const W = Math.max(32, Math.round((pic.width * scale) / 32) * 32);
	const H = Math.max(32, Math.round((pic.height * scale) / 32) * 32);
	const sx = pic.width / W;
	const sy = pic.height / H;
	const input = new Float32Array(3 * W * H);
	for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) sample(pic, (x + 0.5) * sx - 0.5, (y + 0.5) * sy - 0.5, input, y * W + x, W * H, MEAN, STD);
	const { data: map } = await run('det', input, [1, 3, H, W]);
	const seen = new Uint8Array(W * H);
	const boxes: Box[] = [];
	const stack: number[] = [];
	for (let start = 0; start < W * H; start++) {
		if (seen[start] || map[start] <= 0.2) continue;
		stack.push(start);
		seen[start] = 1;
		const edge: P[] = [];
		let n = 0;
		let sum = 0;
		while (stack.length) {
			const i = stack.pop()!;
			const x = i % W;
			const y = (i - x) / W;
			n++;
			sum += map[i];
			let inside = 0;
			for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
				const nx = x + dx;
				const ny = y + dy;
				if ((!dx && !dy) || nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
				const j = ny * W + nx;
				if (map[j] <= 0.2) continue;
				inside++;
				if (!seen[j]) { seen[j] = 1; stack.push(j); }
			}
			if (inside < 8) edge.push([x, y]);
		}
		if (n < 12 || sum / n < 0.4 || edge.length < 3) continue;
		const r = rect(edge);
		if (Math.min(r.w, r.h) < 3) continue;
		// Het model tekent tekst smaller dan hij is: rondom ruimte erbij.
		const grow = (r.w * r.h * 1.4) / (2 * (r.w + r.h));
		const w = r.w + 2 * grow;
		const h = r.h + 2 * grow;
		boxes.push({ x: (r.x + 0.5) * sx, y: (r.y + 0.5) * sy, w: w * sx, h: h * sy, a: r.a });
	}
	return boxes.sort((a, b) => b.w * b.h - a.w * a.h).slice(0, 40);
}

/** Eén stukje tekst lezen. */
export async function readText(pic: Pic, b: Box, run: Run): Promise<TextLine | null> {
	const H = 48;
	const W = Math.min(960, Math.max(48, Math.ceil((b.w / b.h) * H / 8) * 8));
	const input = new Float32Array(3 * W * H);
	const c = Math.cos(b.a);
	const s = Math.sin(b.a);
	// Bij het verkleinen van grote cijfers het gemiddelde nemen, anders worden de randen rafelig.
	const n = Math.min(4, Math.max(1, Math.round(b.h / H)));
	const tmp = new Float32Array(3);
	for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
		let r0 = 0, r1 = 0, r2 = 0;
		for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
			const u = ((x + (i + 0.5) / n) / W - 0.5) * b.w;
			const v = ((y + (j + 0.5) / n) / H - 0.5) * b.h;
			sample(pic, b.x + u * c - v * s - 0.5, b.y + u * s + v * c - 0.5, tmp, 0, 1, [0.5, 0.5, 0.5], [0.5, 0.5, 0.5]);
			r0 += tmp[0]; r1 += tmp[1]; r2 += tmp[2];
		}
		const at = y * W + x;
		input[at] = r0 / (n * n);
		input[at + W * H] = r1 / (n * n);
		input[at + 2 * W * H] = r2 / (n * n);
	}
	const { data, dims } = await run('rec', input, [1, 3, H, W]);
	const [, steps, classes] = dims;
	let text = '';
	let conf = 0;
	let count = 0;
	let last = 0;
	for (let t = 0; t < steps; t++) {
		const o = t * classes;
		let k = 0;
		let v = data[o];
		let ch = '';
		for (const [i, char] of CHARS) if (data[o + i] > v) { v = data[o + i]; k = i; ch = char; }
		if (k && k !== last) { text += ch; conf += v; count++; }
		last = k;
	}
	text = text.replace(/\s+/g, ' ').trim();
	return text ? { ...b, text, conf: conf / count } : null;
}

/** Alle tekst in beeld, van boven naar beneden. */
export async function readAll(pic: Pic, run: Run, side = 640): Promise<TextLine[]> {
	const out: TextLine[] = [];
	for (const b of await findText(pic, run, side)) {
		const l = await readText(pic, b, run);
		if (l && l.conf > 0.5) out.push(l);
	}
	return out.sort((a, b) => a.y - b.y);
}
