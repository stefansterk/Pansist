<script lang="ts">
	import { friendlyError } from '#lib/auth.svelte.js';
	/** Bevestigingsvenster. Met `typeWord` moet de gebruiker eerst een woord typen (voor onomkeerbare stappen). */
	let {
		open = $bindable(false),
		title,
		text,
		confirmLabel,
		cancelLabel = 'Annuleren',
		danger = false,
		typeWord = '',
		onConfirm
	}: {
		open?: boolean;
		title: string;
		cancelLabel?: string;
		text: string;
		confirmLabel: string;
		danger?: boolean;
		typeWord?: string;
		onConfirm: () => Promise<void> | void;
	} = $props();

	let typed = $state('');
	let busy = $state(false);
	let error = $state('');
	let dialog: HTMLDialogElement | undefined = $state();

	$effect(() => {
		if (!dialog) return;
		if (open && !dialog.open) {
			typed = '';
			error = '';
			dialog.showModal();
		} else if (!open && dialog.open) dialog.close();
	});

	async function go() {
		busy = true;
		error = '';
		try {
			await onConfirm();
			open = false;
		} catch (e) {
			error = friendlyError(e);
		} finally {
			busy = false;
		}
	}
</script>

<dialog bind:this={dialog} onclose={() => (open = false)} aria-labelledby="confirm-title">
	<div class="stack">
		<h2 id="confirm-title">{title}</h2>
		<p style="margin: 0">{text}</p>
		{#if typeWord}
			<div class="field">
				<label for="confirm-word">Typ <strong>{typeWord}</strong> om te bevestigen</label>
				<input id="confirm-word" class="input" bind:value={typed} autocomplete="off" autocapitalize="none" />
			</div>
		{/if}
		{#if error}<div class="error" role="alert">{error}</div>{/if}
		<div class="row">
			<button class="btn" onclick={() => (open = false)} disabled={busy}>{cancelLabel}</button>
			<button class={['btn', danger ? 'danger' : 'primary']} onclick={go} disabled={busy || (!!typeWord && typed.trim().toLowerCase() !== typeWord)}>
				{busy ? 'Bezig…' : confirmLabel}
			</button>
		</div>
	</div>
</dialog>

<style>
	dialog { border: none; border-radius: 20px; padding: 22px; width: min(92vw, 420px); background: var(--card); color: var(--ink); }
	dialog::backdrop { background: rgba(0, 0, 0, 0.45); }
	:global(.low) dialog { margin: auto auto calc(max(env(safe-area-inset-bottom), var(--kb, 0px)) + 16px); }
	.row { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; }
	.danger { background: var(--danger); border-color: var(--danger); color: #fff; }
</style>
