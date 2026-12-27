// Prijzen van andere huishoudens: wat telt mee. Draaien: npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { asPrice, plausible } from '../src/lib/sharedPrices.ts';

const s = (price, extra = {}) => asPrice({ product_id: 'p', store_id: 's', price, organic: false, is_offer: false, offer_until: null, seen_on: '2026-12-24', households: 2, ...extra });
const own = (price, extra = {}) => ({ price, is_offer: false, organic: false, ...extra });

test('is te herkennen als prijs van een ander', () => assert.deepEqual(s('1.29').seen, { on: '2026-12-24', households: 2 }));
test('zonder eigen prijs valt er niets te vergelijken', () => assert.equal(plausible(s(12.9), []), true));
test('een tikfout naast onze eigen prijs valt weg', () => {
	assert.equal(plausible(s(12.9), [own(1.29)]), false);
	assert.equal(plausible(s(0.13), [own(1.29)]), false);
	assert.equal(plausible(s(1.59), [own(1.29)]), true);
});
test('een aanbieding mag flink lager zijn', () => {
	assert.equal(plausible(s(0.43, { is_offer: true }), [own(1.29)]), true);
	assert.equal(plausible(s(0.43), [own(1.29)]), false);
});
test('bio vergelijken we met bio, en niet met een aanbieding', () => {
	assert.equal(plausible(s(4, { organic: true }), [own(1.29)]), true);
	assert.equal(plausible(s(4), [own(1.29, { is_offer: true })]), true);
});
