/** Korte meldingen onderin beeld. */
class Toasts {
	message = $state('');
	kind = $state<'ok' | 'warn'>('ok');
	private timer: ReturnType<typeof setTimeout> | undefined;
	show(message: string, kind: 'ok' | 'warn' = 'ok', ms = 4000) {
		this.message = message;
		this.kind = kind;
		clearTimeout(this.timer);
		this.timer = setTimeout(() => (this.message = ''), ms);
	}
}
export const toast = new Toasts();
