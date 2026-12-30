// Prijs per kilo of liter, het weekritme en leren van weggooien. Draaien: npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { unitPrice } from '../src/lib/unitPrice.ts';
import { awayDays, awayOn } from '../src/lib/awayDays.ts';
import { habitOf } from '../src/lib/waste.ts';

test('prijs per liter, kilo of stuk', () => {
	assert.deepEqual(unitPrice({ unit: 'ml', pack: 125 }, 1.75), { value: 14, per: 'liter' });
	assert.equal(unitPrice({ unit: 'ml', pack: 500 }, 1.49).value.toFixed(2), '2.98');
	assert.equal(unitPrice({ unit: 'g', pack: 70 }, 0.49).value.toFixed(2), '7.00');
	assert.deepEqual(unitPrice({ unit: 'st', pack: 6 }, 3), { value: 0.5, per: 'stuk' });
	assert.equal(unitPrice({ unit: 'st', pack: 1 }, 3), null);
	assert.equal(unitPrice({ unit: 'g', pack: 0 }, 3), null);
});

const vr = ['2026-12-04', '2026-12-11', '2026-12-18', '2026-12-25'];
test('een dag telt pas als vaste dag na drie keer niet thuis, en meestal', () => {
	const uit = (d) => ({ date: d, kind: 'uit' });
	const thuis = (d) => ({ date: d, kind: 'recept' });
	assert.equal(awayDays(vr.slice(0, 2).map(uit)).size, 0, 'twee keer is nog geen gewoonte');
	assert.deepEqual(awayOn(awayDays(vr.slice(0, 3).map(uit)), '2027-01-01'), { away: 3, of: 3 });
	assert.deepEqual(awayOn(awayDays([...vr.slice(0, 3).map(uit), thuis(vr[3])]), '2027-01-01'), { away: 3, of: 4 });
	assert.equal(awayOn(awayDays(vr.slice(0, 3).map(uit)), '2027-01-02'), null, 'alleen die weekdag');
	const half = [...vr.slice(0, 3).map(uit), thuis('2026-11-27'), thuis('2026-11-20'), thuis(vr[3])];
	assert.equal(awayDays(half).size, 0, 'de helft is niet meestal');
	assert.equal(awayDays(vr.map((d) => ({ date: d, kind: 'recept', skipped: true }))).size, 0);
	assert.equal(awayDays(vr.slice(0, 3).map((d) => ({ date: d, kind: 'geen' }))).size, 1, 'geen avondeten telt ook');
});

test('weggooien wordt pas een gewoonte bij twee keer en een half pak', () => {
	const p = { id: 'a', unit: 'g', pack: 500 };
	const r = (qty, x = {}) => ({ product_id: 'a', unit: 'g', qty, ...x });
	assert.equal(habitOf([r(400)], p), null);
	assert.equal(habitOf([r(50), r(50)], p), null, 'kleine restjes tellen niet');
	assert.deepEqual(habitOf([r(200), r(150)], p), { times: 2, qty: 350 });
	assert.equal(habitOf([r(200), r(150), r(-150)], p), null, 'ongedaan gemaakt telt niet');
	assert.equal(habitOf([r(200), r(1, { unit: 'st' }), r(300, { product_id: 'b' })], p), null);
});
