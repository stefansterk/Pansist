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
