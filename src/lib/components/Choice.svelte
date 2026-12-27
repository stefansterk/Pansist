<script lang="ts" generics="T extends string | null">
	import { tick } from 'svelte';
	import { matching } from '#lib/matchOrder.js';
	import { stick } from '#lib/stick.js';
	import Sheet from './Sheet.svelte';
	import StoreDot from './StoreDot.svelte';

	/** Keuzelijst in de stijl van de app: een veld dat een lijst opent, met een vinkje bij de keuze. */
	type Option = { id: T; name: string; hint?: string | null; color?: string | null; color2?: string | null; dot?: boolean };
	let {
		id,
		label,
		value = $bindable(),
		options,
		placeholder = 'Kies',
		small = false,
		disabled = false,
		onchange
	}: { id?: string; label: string; value: T; options: Option[]; placeholder?: string; small?: boolean; disabled?: boolean; onchange?: (v: T) => void } = $props();

	let open = $state(false);
	let q = $state('');
	let btn: HTMLButtonElement | undefined = $state();
	const cur = $derived(options.find((o) => o.id === value));
	const searchable = $derived(options.length > 12);
	const shown = $derived(matching(options, q, (o) => o.name, (o) => o.hint ?? ''));

	function show() {
		q = '';
		open = true;
	}
	async function choose(o: Option) {
		const changed = o.id !== value;
		value = o.id;
		open = false;
		if (changed) onchange?.(o.id);
		await tick();
		btn?.focus();
	}
	/** Een lange lijst opent bij de huidige keuze. */
	function current(on: boolean) {
		return (el: HTMLElement) => {
			if (on) requestAnimationFrame(() => el.scrollIntoView({ block: 'center' }));
		};
	}
</script>

<button bind:this={btn} {id} type="button" class={['input', 'pick', small && 'small']} {disabled} onclick={show} aria-haspopup="dialog" aria-label={`${label}: ${cur?.name ?? placeholder}`}>
	{#if cur?.dot}<StoreDot color={cur.color ?? null} color2={cur.color2 ?? null} />{/if}
	<span class={['txt', !cur && 'none']}>{cur?.name ?? placeholder}</span>
	<svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M5 9l7 7 7-7" /></svg>
</button>

{#if open}
	<Sheet bind:open title={label}>
		<div class={['choice', searchable && 'steady']}>
			{#if searchable}<div class="stick" {@attach stick}><input class="input find" type="search" placeholder="Zoeken" bind:value={q} aria-label="Zoeken in de lijst" onkeydown={(e) => e.key === 'Enter' && e.preventDefault()} /></div>{/if}
			{#if shown.length}
				<div class="rows">
					{#each shown as o (o.id ?? '')}
						<button type="button" class={['opt', o.id === value && 'on']} data-value={o.id ?? ''} aria-pressed={o.id === value} onclick={() => choose(o)} {@attach current(o.id === value)}>
							{#if o.dot}<StoreDot color={o.color ?? null} color2={o.color2 ?? null} />{/if}
							<span class="t"><span class="nm">{o.name}</span>{#if o.hint}<span class="hint">{o.hint}</span>{/if}</span>
							{#if o.id === value}<svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12.5l5 5L19 7" /></svg>{/if}
						</button>
					{/each}
				</div>
			{:else}
				<p class="hint" style="margin: 0">Niets gevonden.</p>
			{/if}
		</div>
	</Sheet>
{/if}

<style>
	.pick { display: flex; align-items: center; gap: 8px; text-align: left; color: var(--ink); cursor: pointer; min-width: 0; }
	.pick:disabled { opacity: 0.55; cursor: default; }
	.pick.small { min-height: 44px; font-size: 15px; padding: 0 10px; }
	.pick .txt { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
	.pick .none { color: var(--muted); }
	.pick svg { flex-shrink: 0; color: var(--muted); }
	.choice { display: grid; gap: 14px; padding: 2px 4px 0; }
	.choice .stick { margin: -10px -20px; padding: 10px 20px; }
	.rows { background: var(--card); border: 1px solid var(--line); border-radius: 18px; padding: 0 16px; }
	.opt { width: 100%; display: flex; align-items: center; gap: 12px; min-height: 56px; padding: 6px 0; border: none; background: none; font: inherit; font-size: 16px; color: var(--ink); text-align: left; cursor: pointer; }
	.opt + .opt { border-top: 1px solid var(--line); }
	.opt.on { font-weight: 600; }
	.opt svg { flex-shrink: 0; color: var(--green); }
	.t { flex: 1; min-width: 0; }
	.nm, .hint { display: block; }
	.hint { font-size: 14px; font-weight: 400; color: var(--muted); }
</style>
