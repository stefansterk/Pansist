// Wanneer een aanbieding meetelt. Draaien: npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { bestOffer, offerTerms, packsFor, runsOn } from '../src/lib/offers.ts';

const o = (price, x = {}) => ({ is_offer: true, price, offer_from: null, offer_until: '2027-01-04', offer_text: null, offer_min_qty: 1, offer_card: false, ...x });

test('6. pas vanaf de eerste dag, en tot en met de laatste', () => {
	const za = o(1, { offer_from: '2027-01-02' });
	assert.deepEqual(['2027-01-01', '2027-01-02', '2027-01-04', '2027-01-05'].map((d) => runsOn(za, d)), [false, true, true, false]);
	assert.equal(runsOn({ is_offer: true, price: 1, offer_until: null }, '2027-01-01'), true, 'van voor deze versie');
	assert.equal(runsOn(o(1, { is_offer: false }), '2027-01-02'), false);
});
test('vanaf 2 stuks telt alleen bij genoeg', () => {
	const list = [o(1.25, { offer_min_qty: 2 }), o(1.99), o(1.5)];
	assert.equal(bestOffer(list, '2027-01-02', 1).price, 1.99, 'nieuwste invoer zonder voorwaarde');
	assert.equal(bestOffer(list, '2027-01-02', 2).price, 1.25);
	assert.equal(bestOffer([list[0]], '2027-01-02'), null);
});
test('aantal verpakkingen', () => assert.deepEqual([packsFor(400, 400), packsFor(401, 400), packsFor(800, 400), packsFor(0.3 * 3, 0.9), packsFor(1, 0)], [1, 2, 2, 1, 1]));
test('tekst', (t) => {
	// Vaste dag, ver van de aanbieding: dichtbij schrijft de app "vandaag" of "morgen" in plaats van een datum.
	t.mock.timers.enable({ apis: ['Date'], now: new Date('2026-12-20T12:00:00') });
	assert.match(offerTerms(o(1), '2027-01-02'), /^aanbieding, t\/m .*4 jan/);
	assert.match(offerTerms(o(1, { offer_text: '1+1 gratis', offer_min_qty: 2, offer_card: true, offer_from: '2027-01-03' }), '2027-01-02'), /^1\+1 gratis, vanaf 2 stuks, vanaf .*3 jan, t\/m .*4 jan, met klantenkaart$/);
});
