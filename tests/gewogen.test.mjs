// Gewogen producten: bedrag, gewicht en kiloprijs horen bij elkaar. Draaien: npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fits, gramsFor, isWeighedKey, kiloFor } from '../src/lib/weighed.ts';

test('ander gewicht geeft een andere kiloprijs, en andersom', () => {
	assert.equal(kiloFor(4.62, 314, 14.23).toFixed(2), '14.71');
	assert.equal(gramsFor(4.62, 14.23, 314), 325);
	assert.equal(gramsFor(4.62, 14.71, 325), 314);
	assert.equal(gramsFor(4.62, 15, null), 308);
});
test('een goed overgenomen etiket verschuift niet door afronding', () => {
	for (const [g, k] of [[314, 14.69], [180, 2.58], [298, 2.58], [1250, 9.99], [47, 32.5]]) {
		const price = Math.round(g * k) / 1000;
		const label = Math.round(price * 100) / 100;
		assert.ok(fits(label, g, k), `${g} g voor ${k}`);
		assert.equal(kiloFor(label, g, k), k);
		assert.equal(gramsFor(label, k, g), g);
	}
});
test('gewogen is alleen het vaste deel van zo\'n code', () => {
	assert.ok(isWeighedKey('2352431') && isWeighedKey('226232') && isWeighedKey('281234'));
	for (const x of ['20163419', '8714719023022', '235243', '2012345', '', null, undefined]) assert.ok(!isWeighedKey(x), String(x));
});

import { partsOf, packText } from '../src/lib/packs.ts';
import { fmtPacks, fmtStock } from '../src/lib/format.ts';
const kaas = { unit: 'g', pack: 397, barcode: '2352431' };
const pak = { unit: 'g', pack: 500, barcode: '8714719023022' };
const partij = (id, qty, expires_on = '2027-01-06') => ({ id, qty, expires_on });
test('elk gewogen stuk blijft een eigen stuk, ook met dezelfde datum', () => {
	const parts = partsOf(kaas, [partij('a', 314), partij('b', 397), partij('c', 820)]);
	assert.deepEqual(parts.map((x) => [x.batch, x.qty, x.open]), [['a', 314, false], ['b', 397, false], ['c', 820, false]]);
	assert.equal(packText(kaas, parts), '3 stukken');
	assert.equal(packText(kaas, parts.slice(0, 1)), '1 stuk');
	assert.equal(partsOf(pak, [partij('a', 700)]).length, 2, 'gewone pakken blijven pakken');
});
test('op de lijst staat een gewogen stuk bij benadering', () => {
	assert.equal(fmtPacks(kaas, 1), '1 stuk, ± 400 g');
	assert.equal(fmtPacks(kaas, 2), '2 stukken van ± 400 g');
	assert.equal(fmtPacks(pak, 2), '2 × 500 g');
	assert.equal(fmtStock(kaas, 397), '397 g');
	assert.equal(fmtStock(pak, 1000), '2 × 500 g');
});
