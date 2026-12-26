<script lang="ts">
	import { auth, friendlyError } from '#lib/auth.svelte.js';
	import { TURNSTILE_KEY, canPasskey } from '#lib/options.js';
	import RobotCheck from './RobotCheck.svelte';

	let { allowNewAccount = false, onDone }: { allowNewAccount?: boolean; onDone?: () => void } = $props();

	let step = $state<'email' | 'code'>('email');
	let email = $state('');
	let code = $state('');
	let busy = $state(false);
	let error = $state('');
	let resendIn = $state(0);
	let robot = $state<RobotCheck>();
	let token = $state('');
	const waiting = $derived(!!TURNSTILE_KEY && !token);
	async function withPasskey() {
		busy = true;
		error = '';
		try {
			if (await auth.passkey(token)) onDone?.();
		} catch (err) {
			error = friendlyError(err);
		} finally {
			robot?.reset();
			busy = false;
		}
	}
	let timer: ReturnType<typeof setInterval> | undefined;

	function startCooldown() {
		resendIn = 60;
		clearInterval(timer);
		timer = setInterval(() => {
			resendIn -= 1;
			if (resendIn <= 0) clearInterval(timer);
		}, 1000);
	}

	async function send(e?: SubmitEvent) {
		e?.preventDefault();
		error = '';
		email = email.trim().toLowerCase();
		if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
			error = 'Vul een geldig e-mailadres in.';
			return;
		}
		busy = true;
		try {
			await auth.sendCode(email, allowNewAccount, token);
			step = 'code';
			code = '';
			lastLength = 0;
			startCooldown();
		} catch (err) {
			error = friendlyError(err);
		} finally {
			robot?.reset();
			busy = false;
		}
	}

	async function verify(e?: SubmitEvent) {
		e?.preventDefault();
		error = '';
		const digits = code.replace(/\D/g, '');
		if (digits.length < 6) {
			error = 'Vul de hele code uit de e-mail in.';
			return;
		}
		busy = true;
		try {
			await auth.verifyCode(email, digits);
			onDone?.();
		} catch (err) {
			error = friendlyError(err);
		} finally {
			busy = false;
		}
	}

	// De lengte van de code is een instelling in Supabase (6 tot 10 cijfers). Bij plakken of
	// automatisch invullen komt de hele code in één keer binnen: dan meteen controleren.
	let lastLength = 0;
	function onCodeInput() {
		code = code.replace(/\D/g, '').slice(0, 10);
		if (code.length >= 6 && code.length - lastLength > 1 && !busy) verify();
		lastLength = code.length;
	}
</script>

{#if step === 'email'}
	<form class="stack" onsubmit={send}>
		<div class="field">
			<label for="email">E-mailadres</label>
			<input id="email" class="input" type="email" autocomplete="email" inputmode="email" placeholder="naam@voorbeeld.nl" bind:value={email} required />
		</div>
		{#if error}<div class="error" role="alert">{error}</div>{/if}
		<button class="btn primary block" disabled={busy || waiting}>{busy ? 'Bezig…' : waiting ? 'Even geduld…' : 'Stuur mij een code'}</button>
		{#if canPasskey() && !allowNewAccount}<button type="button" class="btn block" onclick={withPasskey} disabled={busy || waiting}>Inloggen met vingerafdruk of gezicht</button>{/if}
		<p class="sub" style="margin: 0">Geen wachtwoord nodig. Je krijgt een inlogmail.</p>
	</form>
{:else}
	<form class="stack" onsubmit={verify}>
		<p style="margin: 0">We hebben een e-mail gestuurd naar <strong>{email}</strong>. Klik op de link in die mail, of vul hieronder de code in als de mail een code bevat.</p>
		<p class="sub" style="margin: 0">Open de link op dit apparaat, dan kom je vanzelf hier terug.</p>
		<div class="field">
			<label for="code">Code uit de e-mail</label>
			<input id="code" class="input code" type="text" inputmode="numeric" autocomplete="one-time-code" placeholder="Code" bind:value={code} oninput={onCodeInput} maxlength="10" />
		</div>
		{#if error}<div class="error" role="alert">{error}</div>{/if}
		<button class="btn primary block" disabled={busy || code.length < 6}>{busy ? 'Controleren…' : 'Inloggen'}</button>
		<div style="display: flex; justify-content: space-between; gap: 8px">
			<button type="button" class="btn link" onclick={() => { step = 'email'; error = ''; }}>Ander e-mailadres</button>
			<button type="button" class="btn link" disabled={resendIn > 0 || busy || waiting} onclick={() => send()}>
				{resendIn > 0 ? `Opnieuw sturen (${resendIn})` : 'Opnieuw sturen'}
			</button>
		</div>
	</form>
{/if}

{#if TURNSTILE_KEY}<RobotCheck bind:this={robot} bind:token />{/if}

<style>
	.code { font-size: 26px; letter-spacing: 0.4em; text-align: center; font-variant-numeric: tabular-nums; }
</style>
