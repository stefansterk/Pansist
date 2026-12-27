// De lijst per winkel vergelijken. Draaien: npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { compareStores } from '../src/lib/compareStores.ts';

const r = (key, store, at) => ({ key, store, at });
const c = (n) => Math.round(n * 100) / 100;

test('totaal per winkel, goedkoopste eerst', () => {
	const x = compareStores([r('koffie', 'ah', { ah: 8, lidl: 6 }), r('melk', 'ah', { ah: 1, lidl: 1.2 })], ['ah', 'lidl']);
	assert.equal(c(x.now), 9);
	assert.deepEqual(x.stores.map((s) => [s.id, c(s.sum), s.known, s.enough]), [['lidl', 7.2, 2, true], ['ah', 9, 2, true]]);
	assert.deepEqual(x.savings.map((s) => [s.key, s.to, c(s.save)]), [['koffie', 'lidl', 2]]);
});
test('een ontbrekende prijs maakt een winkel niet goedkoper of duurder', () => {
	const x = compareStores([r('koffie', 'ah', { ah: 8, lidl: 6 }), r('melk', 'ah', { ah: 1 })], ['ah', 'lidl']);
	assert.equal(c(x.stores.find((s) => s.id === 'lidl').sum), 7);
	assert.equal(x.stores.find((s) => s.id === 'lidl').known, 1);
});
test('te weinig prijzen: geen uitspraak, en onderaan', () => {
	const x = compareStores([r('a', 'ah', { ah: 8, lidl: 1 }), r('b', 'ah', { ah: 1 }), r('c', 'ah', { ah: 1 })], ['lidl', 'ah']);
	assert.deepEqual(x.stores.map((s) => [s.id, s.enough]), [['ah', true], ['lidl', false]]);
	assert.equal(x.savings.length, 1, 'per product mag het wel');
});
test('zonder prijs telt een product nergens mee; zonder winkel telt de laagste', () => {
	const x = compareStores([r('kaarsen', null, {}), r('thee', null, { ah: 2, lidl: 1.5 })], ['ah', 'lidl']);
	assert.equal(x.rows, 1);
	assert.equal(x.now, 1.5);
	assert.deepEqual(x.savings, [], 'nu nergens gekozen, dus niets te besparen');
});
test('een paar cent is de moeite niet', () => assert.deepEqual(compareStores([r('a', 'ah', { ah: 1.03, lidl: 1 })], ['ah', 'lidl']).savings, []));
test('lege lijst', () => assert.deepEqual(compareStores([], ['ah']), { rows: 0, now: 0, stores: [{ id: 'ah', known: 0, sum: 0, enough: false }], savings: [] }));
