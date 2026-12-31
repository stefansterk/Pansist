/** Korte meldingen onderin beeld. */
class Toasts {
	message = $state('');
	kind = $state<'ok' | 'warn'>('ok');
	/** Knop in de melding, bijvoorbeeld Ongedaan maken. */
	action = $state<{ label: string; run: () => void } | null>(null);
	/** Nog een knop ernaast. */
	second = $state<{ label: string; run: () => void } | null>(null);
	private timer: ReturnType<typeof setTimeout> | undefined;
	show(message: string, kind: 'ok' | 'warn' = 'ok', ms = 4000, action: { label: string; run: () => void } | null = null, second: { label: string; run: () => void } | null = null) {
		this.message = message;
		this.kind = kind;
		this.action = action;
		this.second = second;
		clearTimeout(this.timer);
		this.timer = setTimeout(() => (this.message = ''), ms);
	}
}
export const toast = new Toasts();
