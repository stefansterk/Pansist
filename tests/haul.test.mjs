import test from 'node:test';
import assert from 'node:assert/strict';
import { HAUL_MS, newStore, priceDue, readHaul, readPrice } from '../src/lib/haul.ts';

const ids = ['ah', 'lidl'];
const at = 1_000_000_000;
const raw = (v) => JSON.stringify(v);

test('waar gehaald: een uur onthouden, en alleen een eigen winkel', () => {
	assert.equal(readHaul(raw({ id: 'lidl', at }), at, ids), 'lidl');
	assert.equal(readHaul(raw({ id: 'lidl', at }), at + HAUL_MS - 1, ids), 'lidl');
	assert.equal(readHaul(raw({ id: 'lidl', at }), at + HAUL_MS, ids), '');
	assert.equal(readHaul(raw({ id: 'lidl', at }), at - 5000, ids), '', 'klok teruggezet');
	assert.equal(readHaul(raw({ id: 'jumbo', at }), at, ids), '', 'winkel verwijderd of van een ander huishouden');
	for (const x of [null, '', '{kapot', 'null', '[]', raw({ id: 3, at }), raw({ id: 'ah' })]) assert.equal(readHaul(x, at, ids), '');
});

test('waar gehaald: huismerk gaat voor je keuze, je keuze voor een gok', () => {
	assert.equal(newStore({ brand: 'ah', chosen: 'lidl', guess: 'lidl' }), 'ah');
	assert.equal(newStore({ brand: null, chosen: 'lidl', guess: 'ah' }), 'lidl');
	assert.equal(newStore({ chosen: '', guess: 'ah' }), 'ah');
	assert.equal(newStore({ chosen: '' }), null);
});

test('prijs na het scannen: alleen een echt bedrag, en niet elke week opnieuw', () => {
	for (const [t, n] of [['1,29', 1.29], ['€ 1.29', 1.29], [' 2 ', 2], ['0,5', 0.5], ['12,', 12]]) assert.equal(readPrice(t), n, t);
	for (const t of ['', '0', '0,00', '-1', 'abc', '1,2,3', '1,299', '1290']) assert.equal(readPrice(t), null, t);
	assert.equal(priceDue(null, '2026-12-29'), true);
	assert.equal(priceDue('2026-12-23', '2026-12-29'), false);
	assert.equal(priceDue('2026-12-22', '2026-12-29'), true);
});
