// Afvinken met slecht bereik: de wachtrij van de boodschappenlijst. Draaien: npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { wereld } from './stores.mjs';

const schrijft = (v) => v.methode !== 'GET';
/** Rijst en melk, allebei nodig. Korte tijdslimiet, zodat de test niet lang hoeft te wachten. */
async function begin() {
	const w = await wereld();
	const rijst = await w.product('Rijst', { min_qty: 500 });
	const melk = await w.product('Melk', { min_qty: 1000, unit: 'ml', pack: 1000 });
	const t = await telefoon(w);
	return { w, t, rijst, melk, regel: (p) => t.shopping.lines.find((l) => l.product_id === p) };
}
async function telefoon(w, wie, opslag) {
	const t = await w.telefoon(wie, opslag);
	const { limits } = await t.haal('reach.ts').catch(() => ({ limits: {} }));
	limits.direct = 60;
	limits.queue = 120;
	await t.laden();
	return t;
}
const sleutel = (w) => `pansist:pending:${w.hh}`;
const opgeslagen = (w, t) => JSON.parse(t.localStorage.getItem(sleutel(w)) ?? '[]');

for (const soort of ['weg', 'hangt', 'kwijt', 500])
	test(`geen echt bereik terwijl de telefoon denkt van wel (${soort}): in de wachtrij, en daarna precies één keer`, { timeout: 20000 }, async () => {
		const { w, t, rijst, regel } = await begin();
		t.storing((v) => (schrijft(v) ? soort : undefined));
		await t.shopping.check(regel(rijst));
		assert.equal(t.shopping.pending.length, 1);
		assert.equal(opgeslagen(w, t).length, 1);
		assert.equal(regel(rijst), undefined, 'de regel is van de lijst');
		for (let n = 0; n < 2; n++) await t.shopping.flush();
		const ids = new Set(t.verzoeken.filter((v) => v.pad === 'rpc/buy_item').map((v) => v.body.p_id));
		assert.deepEqual([...ids], [t.shopping.pending[0].id], 'steeds hetzelfde id');
		t.storing();
		await t.shopping.flush();
		assert.equal(t.shopping.pending.length, 0);
		assert.equal(opgeslagen(w, t).length, 0);
		assert.equal(await w.totaal(rijst), 500);
		assert.equal(t.pantry.stockOf(rijst), 500);
		assert.equal(t.shopping.done.length, 1);
	});

test('wacht er al iets, dan sluit het volgende achteraan aan en blijft de volgorde kloppen', async () => {
	const { w, t, rijst, melk, regel } = await begin();
	t.storing((v) => (schrijft(v) ? 'weg' : undefined));
	await t.shopping.check(regel(rijst));
	await t.shopping.check(regel(melk));
	await t.stil();
	assert.deepEqual(t.shopping.pending.map((p) => p.line.product_id), [rijst, melk]);
	t.storing();
	await t.gebeurt('online');
	await t.shopping.flush();
	await t.stil();
	assert.deepEqual([await w.totaal(rijst), await w.totaal(melk)], [500, 1000]);
});

test('een verwijderde winkel houdt de rest niet tegen, wordt gemeld en gaat niet stil verloren', async () => {
	const { w, t, rijst, melk, regel } = await begin();
	t.browser.navigator.onLine = false;
	await t.gebeurt('offline');
	await t.shopping.check(regel(rijst));
	await t.shopping.check(regel(melk));
	// Een huisgenoot gooit de winkel weg waar de rijst vandaan kwam.
	t.shopping.pending = t.shopping.pending.map((p, i) => (i ? p : { ...p, line: { ...p.line, store_id: crypto.randomUUID() } }));
	t.browser.navigator.onLine = true;
	await t.gebeurt('online');
	await t.shopping.flush();
	await t.stil();
	assert.deepEqual([await w.totaal(rijst), await w.totaal(melk)], [0, 1000]);
	assert.equal(t.shopping.failed.length, 1);
	assert.match(t.shopping.failed[0].error, /winkel/i);
	assert.equal(t.shopping.failed[0].name, 'Rijst');
	assert.equal(opgeslagen(w, t).length, 1, 'ook bewaard als je de app sluit');
	// Opnieuw: de winkel bestaat niet meer, dus dan zonder winkel.
	await t.shopping.retry(t.shopping.failed[0].id);
	assert.equal(await w.totaal(rijst), 500);
	assert.equal(t.shopping.pending.length, 0);
});

test('een eigen regel die intussen is weggehaald, wordt gemeld', async () => {
	const { w, t } = await begin();
	await t.shopping.addManual('Kaarsen', null, null, w.winkel);
	t.browser.navigator.onLine = false;
	await t.gebeurt('offline');
	await t.shopping.check(t.shopping.lines.find((l) => l.manual));
	await w.sql('delete from shopping_items');
	t.browser.navigator.onLine = true;
	await t.gebeurt('online');
	await t.shopping.flush();
	assert.equal(t.shopping.failed[0]?.name, 'Kaarsen');
	assert.match(t.shopping.failed[0].error, /niet meer op de lijst/);
	t.shopping.drop(t.shopping.failed[0].id);
	assert.equal(opgeslagen(w, t).length, 0);
});

test('een wachtrij van de vorige versie blijft werken', async () => {
	const { w, t, rijst, melk } = await begin();
	const at = new Date().toISOString();
	const eigen = await t.shopping.addManual('', melk, 1000, w.winkel);
	const af = await t.shopping.addManual('Kaarsen', null, null, w.winkel);
	await t.shopping.check(t.shopping.lines.find((l) => l.manual?.id === af));
	t.localStorage.setItem(sleutel(w), JSON.stringify([
		{ id: crypto.randomUUID(), kind: 'buy', line: { product_id: rijst, qty: 500, name: 'Rijst', store_id: w.winkel }, at },
		{ id: crypto.randomUUID(), kind: 'check', itemId: eigen, set: { store_id: null }, at },
		{ id: crypto.randomUUID(), kind: 'uncheck', itemId: af, at }
	]));
	const nieuw = await telefoon(w, undefined, t.localStorage);
	await nieuw.shopping.flush();
	await nieuw.stil();
	assert.equal(nieuw.shopping.pending.length, 0);
	assert.deepEqual([await w.totaal(rijst), await w.totaal(melk)], [500, 1000]);
	const [k] = await w.sql('select checked_at from shopping_items where id = $1', [af]);
	assert.equal(k.checked_at, null);
});

test('de app gesloten terwijl er nog op antwoord werd gewacht: de actie is niet weg', { timeout: 20000 }, async () => {
	const { w, t, rijst, regel } = await begin();
	t.storing((v) => (schrijft(v) ? 'hangt' : undefined));
	const bezig = t.shopping.check(regel(rijst));
	await t.stil();
	assert.equal(opgeslagen(w, t).length, 1);
	const nieuw = await telefoon(w, undefined, t.localStorage);
	await nieuw.shopping.flush();
	assert.equal(await w.totaal(rijst), 500);
	t.storing();
	await bezig;
	await t.shopping.flush();
	assert.equal(await w.totaal(rijst), 500);
});

test('terugzetten van iets dat misschien toch is aangekomen', async () => {
	const { w, t, rijst, regel } = await begin();
	t.storingEven(1, 'kwijt', schrijft);
	await t.shopping.check(regel(rijst));
	assert.equal(await w.totaal(rijst), 500);
	const { item, pending } = t.shopping.done[0];
	assert.equal(pending, true);
	await t.shopping.uncheck(item, pending);
	await t.shopping.flush();
	assert.equal(await w.totaal(rijst), 0);
	assert.equal(t.shopping.pending.length, 0);
	assert.ok(regel(rijst), 'staat weer op de lijst');
});

test('een deel van een eigen regel kan ook zonder internet', async () => {
	const { w, t, rijst } = await begin();
	await t.shopping.addManual('', rijst, 1500, w.winkel);
	t.browser.navigator.onLine = false;
	await t.gebeurt('offline');
	await t.shopping.check(t.shopping.lines.find((l) => l.manual), 500);
	assert.equal(t.shopping.lines.find((l) => l.manual).qty, 1000);
	t.browser.navigator.onLine = true;
	await t.gebeurt('online');
	await t.shopping.flush();
	assert.equal(await w.totaal(rijst), 500);
	assert.equal(t.shopping.lines.find((l) => l.manual).qty, 1000);
});

test('tellen wat er nog wacht, over alle huishoudens op deze telefoon', async () => {
	const { t, rijst, regel } = await begin();
	const { waitingCount, clearSnapshots } = await t.haal('snapshot.ts');
	assert.equal(waitingCount(), 0);
	t.storing((v) => (schrijft(v) ? 'weg' : undefined));
	await t.shopping.check(regel(rijst));
	t.localStorage.setItem('pansist:pending:ander-huis', '[{"id":"x"}]');
	assert.equal(waitingCount(), 2);
	clearSnapshots();
	assert.equal(waitingCount(), 0);
});

test('alleen lijst: afvinken, terugzetten en de wachtrij werken ook', async () => {
	const { w, rijst } = await begin();
	const t = await telefoon(w, await w.lid('Oppas', 'lijst'));
	const regel = () => t.shopping.lines.find((l) => l.product_id === rijst);
	t.storingEven(1, 'weg', schrijft);
	await t.shopping.check(regel());
	await t.shopping.flush();
	assert.equal(await w.totaal(rijst), 500);
	await t.shopping.uncheck(t.shopping.done[0].item, false);
	assert.equal(await w.totaal(rijst), 0);
});
