// Is een product duurder geworden? Draaien: npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { changeOf } from '../src/lib/priceChange.ts';

const p = (price, dag, extra = {}) => ({ price, recorded_at: `2026-12-${dag}T10:00:00Z`, store_id: 'ah', is_offer: false, organic: false, ...extra });
const round = (c) => c && { from: c.from, to: c.to, was: c.was.slice(8, 10), since: c.since.slice(8, 10), diff: Math.round(c.diff * 100) / 100 };
const go = (list, store = 'ah', bio = false) => round(changeOf(list, store, bio));

test('één prijs of dezelfde prijs: geen seintje', () => {
	assert.equal(go([p(1.29, '01')]), null);
	assert.equal(go([p(1.29, '01'), p(1.29, '10')]), null);
});
test('duurder en goedkoper, in elke volgorde', () => {
	assert.deepEqual(go([p(1.29, '01'), p(1.49, '10')]), { from: 1.29, to: 1.49, was: '01', since: '10', diff: 0.2 });
	assert.deepEqual(go([p(1.29, '10'), p(1.49, '01')]), { from: 1.49, to: 1.29, was: '01', since: '10', diff: -0.2 });
});
test('sinds de eerste keer dat de nieuwe prijs er was', () => {
	assert.deepEqual(go([p(1.29, '01'), p(1.29, '05'), p(1.49, '10'), p(1.49, '20')]), { from: 1.29, to: 1.49, was: '05', since: '10', diff: 0.2 });
});
test('een aanbieding, bio-prijs, andere winkel of prijs van een ander telt niet', () => {
	assert.equal(go([p(1.29, '01'), p(0.99, '10', { is_offer: true })]), null);
	assert.equal(go([p(1.29, '01'), p(1.99, '10', { organic: true })]), null);
	assert.equal(go([p(1.29, '01'), p(1.99, '10', { store_id: 'lidl' })]), null);
	assert.equal(go([p(1.29, '01'), p(1.99, '10', { seen: { on: '2026-12-10', households: 1 } })]), null);
	assert.deepEqual(go([p(2.29, '01', { organic: true }), p(2.59, '10', { organic: true })], 'ah', true)?.diff, 0.3);
});
test('een paar cent of een klein deel is geen verandering', () => {
	assert.equal(go([p(1.29, '01'), p(1.32, '10')]), null);
	assert.equal(go([p(9.99, '01'), p(10.19, '10')]), null);
	assert.ok(go([p(0.49, '01'), p(0.54, '10')]));
});
test('een tikfout die je dezelfde dag verbetert, geeft geen seintje', () => {
	assert.equal(go([p(1.29, '01'), p(12.9, '10', { recorded_at: '2026-12-10T09:00:00Z' }), p(1.29, '10', { recorded_at: '2026-12-10T09:01:00Z' })]), null);
});
