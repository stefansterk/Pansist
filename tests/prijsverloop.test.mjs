// Prijsverloop, het oordeel over een aanbieding en de vaste boodschappen. Draaien: npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { dealsOf, drift, judge, pointsOf, tracksOf } from '../src/lib/priceHistory.ts';

let n = 0;
const p = (price, day, extra = {}) => ({ id: `p${++n}`, price, recorded_at: `${day}T10:00:00Z`, store_id: 'ah', is_offer: false, offer_until: null, organic: false, ...extra });
const o = (price, from, until, extra = {}) => p(price, from, { is_offer: true, offer_from: from, offer_until: until, ...extra });
const today = '2026-12-20';
const say = (x) => `€${x.toFixed(2)}`;
const names = { ah: 'AH', jumbo: 'Jumbo' };
const go = (offer, own, now = null) => judge(offer, [offer, ...own], today, now, say, (id) => names[id] ?? '');

test('oudste eerst, twee keer op een dag telt de laatste', () => {
	const l = pointsOf([p(1.5, '2026-12-03'), p(1, '2026-11-01'), { ...p(1.4, '2026-12-03'), recorded_at: '2026-12-03T18:00:00Z' }]);
	assert.deepEqual(l.map((x) => [x.day, x.price]), [['2026-11-01', 1], ['2026-12-03', 1.4]]);
});
test('prijzen van anderen en aanbiedingen staan niet tussen de gewone prijzen', () => {
	assert.equal(pointsOf([{ ...p(1, '2026-11-01'), seen: { on: '2026-11-01', households: 1 } }, o(0.5, '2026-11-02', '2026-11-08')]).length, 0);
});
test('een opnieuw ingevulde aanbieding telt één keer, een andere voorwaarde apart', () => {
	const a = o(1, '2026-12-01', '2026-12-07');
	const b = { ...o(0.9, '2026-12-01', '2026-12-07'), recorded_at: '2026-12-02T10:00:00Z' };
	const c = o(0.8, '2026-12-01', '2026-12-07', { offer_min_qty: 2 });
	assert.deepEqual(dealsOf([a, b, c]).map((x) => x.price).sort(), [0.8, 0.9]);
	assert.equal(dealsOf([o(1, '2026-12-05', '2026-12-04')]).length, 0);
});
test('per winkel, bio apart', () => {
	assert.equal(tracksOf([p(1, '2026-11-01'), p(2, '2026-11-01', { store_id: 'jumbo' }), p(3, '2026-11-01', { organic: true })]).length, 3);
});
test('eerste aanbieding met weinig geschiedenis: niets zeggen', () => {
	assert.equal(go(o(1, '2026-12-18', '2026-12-24'), []), null);
	assert.equal(go(o(1, '2026-12-18', '2026-12-24'), [p(1.5, '2026-12-01')]), null);
});
test('laagste prijs sinds', () => {
	assert.deepEqual(go(o(1, '2026-12-18', '2026-12-24'), [p(1.5, '2026-08-01'), p(1.6, '2026-11-01')]), { text: 'Laagste prijs sinds augustus', good: true });
	assert.deepEqual(go(o(1, '2026-12-18', '2026-12-24'), [p(1.5, '2026-11-20'), o(1.2, '2026-11-22', '2026-11-28')]), { text: 'Laagste prijs sinds november', good: true });
});
test('eerder goedkoper of even goedkoop', () => {
	const now = o(1, '2026-12-18', '2026-12-24');
	assert.deepEqual(go(now, [o(0.8, '2026-10-01', '2026-10-07', { store_id: 'jumbo' })]), { text: 'Was in oktober bij Jumbo €0.80', good: false });
	assert.deepEqual(go(now, [o(1, '2026-10-01', '2026-10-07'), o(1, '2026-11-01', '2026-11-07')]), { text: 'Even goedkoop als in november', good: true });
	assert.deepEqual(go(now, [p(0.95, '2026-09-01')]), { text: 'Was in september gewoon €0.95', good: false });
	assert.deepEqual(go(now, [p(1, '2026-09-01')]), { text: 'Was in september de gewone prijs', good: false });
});
test('een andere winkel is nu goedkoper', () => {
	assert.deepEqual(go(o(1, '2026-12-18', '2026-12-24'), [], { price: 0.9, store: 'Lidl' }), { text: 'Bij Lidl nu goedkoper: €0.90', good: false });
	assert.equal(go(o(1, '2026-12-18', '2026-12-24'), [], { price: 1, store: 'Lidl' }), null);
});
test('langer dan een jaar terug telt niet mee', () => {
	assert.equal(go(o(1, '2026-12-18', '2026-12-24'), [o(0.5, '2025-10-01', '2025-10-07')]), null);
});
test('een bio-aanbieding vergelijk je met bio', () => {
	assert.equal(go(o(1, '2026-12-18', '2026-12-24', { organic: true }), [o(0.5, '2026-10-01', '2026-10-07')]), null);
});
test('vaste boodschappen: alleen met een prijs van toen en van daarna', () => {
	const l = (...x) => pointsOf(x.map(([price, day]) => p(price, day)));
	assert.deepEqual(drift(l([1, '2026-11-01'], [1.2, '2026-12-10']), '2026-11-20', 30), { was: 1, now: 1.2 });
	assert.deepEqual(drift(l([1, '2026-11-24'], [1.2, '2026-12-10']), '2026-11-20', 30), { was: 1, now: 1.2 });
	assert.equal(drift(l([1, '2026-12-01'], [1.2, '2026-12-10']), '2026-11-20', 30), null);
	assert.equal(drift(l([1, '2026-10-01'], [1.2, '2026-11-10']), '2026-11-20', 30), null);
	assert.equal(drift(l([1, '2026-11-01']), '2026-11-20', 30), null);
});
