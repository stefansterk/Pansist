import type { Product } from './types';

export type Grade = 'a' | 'b' | 'c' | 'd' | 'e';
const POINTS: Record<Grade, number> = { a: 1, b: 2, c: 3, d: 4, e: 5 };
const GRADES: Grade[] = ['a', 'b', 'c', 'd', 'e'];

export const isGrade = (g: unknown): g is Grade => typeof g === 'string' && (GRADES as string[]).includes(g);

export function gradeOf(p: Pick<Product, 'nutriscore'> | undefined): Grade | null {
	return p && isGrade(p.nutriscore) ? p.nutriscore : null;
}

/** Gewogen gemiddelde van Nutri-Scores. Geeft een letter en hoeveel van het gewicht een score had. */
export function average(items: { grade: Grade | null; weight: number }[]): { grade: Grade; coverage: number } | null {
	const total = items.reduce((s, i) => s + i.weight, 0);
	const known = items.filter((i) => i.grade);
	const w = known.reduce((s, i) => s + i.weight, 0);
	if (!known.length || w <= 0 || total <= 0) return null;
	const pts = known.reduce((s, i) => s + POINTS[i.grade!] * i.weight, 0) / w;
	return { grade: GRADES[Math.min(4, Math.max(0, Math.round(pts) - 1))], coverage: w / total };
}

export const gradeLabel = (g: Grade) => g.toUpperCase();
