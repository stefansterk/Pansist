import { addDaysISO, todayISO } from './format';
import { readAsks, type LeftAsk } from './leftAsk.ts';

const KEY = 'pansist:restjes';
/** Bewaard op dit apparaat, zodat de vraag er na het eten nog staat. */
class LeftAsks {
	list = $state.raw<LeftAsk[]>([]);
	constructor() {
		if (typeof localStorage === 'undefined') return;
		try {
			this.list = readAsks(localStorage.getItem(KEY), addDaysISO(todayISO(), -4));
		} catch {
			/* geen opslag: dan alleen zolang de app open is */
		}
	}
	private keep(list: LeftAsk[]) {
		this.list = list;
		try {
			localStorage.setItem(KEY, JSON.stringify(list));
		} catch {
			/* zie hierboven */
		}
	}
	get(id: string) {
		return this.list.find((x) => x.id === id);
	}
	put(a: LeftAsk) {
		this.keep([...this.list.filter((x) => x.id !== a.id), a]);
	}
	drop(id: string) {
		if (this.get(id)) this.keep(this.list.filter((x) => x.id !== id));
	}
}
export const leftAsks = new LeftAsks();
