import { aiChanges } from './aiChanges.svelte';
import { cookSync } from './cookSync';
import { kitchen } from './kitchen.svelte';
import { pantry } from './pantry.svelte';
import { shopping } from './shopping.svelte';
import { timers } from './timers.svelte';

/** Alles van het huidige huishouden uit het geheugen halen, bij wisselen of uitloggen. */
export function resetStores() {
	pantry.reset();
	kitchen.reset();
	shopping.reset();
	aiChanges.reset();
	cookSync.stop();
	timers.reset();
}
