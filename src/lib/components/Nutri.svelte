<script lang="ts">
	import type { Grade } from '#lib/nutri.js';
	let { grade, approx = false, size = 'sm' }: { grade: Grade; approx?: boolean; size?: 'sm' | 'md' } = $props();
</script>

<span class={['nutri', grade, size]} aria-label={`Nutri-Score ${approx ? 'ongeveer ' : ''}${grade.toUpperCase()}`} title={approx ? 'Schatting: niet van alle ingrediënten is de Nutri-Score bekend' : 'Nutri-Score'}>
	{approx ? '±' : ''}{grade.toUpperCase()}
</span>

<style>
	.nutri { display: inline-flex; align-items: center; justify-content: center; min-width: 20px; height: 20px; padding: 0 5px; border-radius: 6px; font-size: 12px; font-weight: 700; color: #fff; line-height: 1; }
	.md { min-width: 28px; height: 28px; font-size: 16px; border-radius: 8px; }
	.a { background: #038141; }
	.b { background: #85bb2f; }
	.c { background: #fecb02; color: #3a2f00; }
	.d { background: #ee8100; }
	.e { background: #e63e11; }
</style>
