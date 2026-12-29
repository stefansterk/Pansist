// Alles bij één winkel of zo goedkoop mogelijk. Draaien: npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chainOf, houseOf, isActive, onlyElsewhere, planSum, planUntil } from '../src/lib/listPlan.ts';

const P = (name, brand = null, category = 'overig') => ({ name, brand, category });

test('huismerken herkennen', () => {
	assert.equal(houseOf(P('Tortilla Volkoren', 'Albert Heijn')), 'ah');
	assert.equal(houseOf(P('Pesto', 'Albert Heijn Terra')), 'ah');
	assert.equal(houseOf(P('Plantaardig rulgehakt (AH)')), 'ah');
	assert.equal(houseOf(P('Rulgehakt', 'Vemondo')), 'lidl');
	assert.equal(houseOf(P('Olijfolie', 'Pieter Pot')), 'pieter pot');
	for (const x of [P('Mayo', "Hellmann's"), P('Wit brood'), P('Ahornsiroop', 'Ahorn'), P('Pindakaas', 'Plusminus')]) assert.equal(houseOf(x), null, x.name);
	assert.equal(chainOf('Albert Heijn'), 'ah');
	assert.equal(chainOf('AH'), 'ah');
	assert.equal(chainOf('Lidl Zwolle'), 'lidl');
	assert.equal(chainOf('De Groenteboer'), 'de groenteboer');
});
test('een huismerk koop je niet bij een andere keten, groente en merken wel', () => {
	assert.equal(onlyElsewhere(P('Tortilla', 'Albert Heijn'), 'Lidl'), true);
	assert.equal(onlyElsewhere(P('Tortilla', 'Albert Heijn'), 'AH'), false);
	assert.equal(onlyElsewhere(P('Rode uien', 'Albert Heijn', 'groente'), 'Lidl'), false);
	assert.equal(onlyElsewhere(P('Mayo', "Hellmann's"), 'Lidl'), false);
});
test('het verschil telt alleen bekende prijzen', () => {
	assert.deepEqual(planSum([]), { moved: 0, known: 0, diff: 0 });
	assert.deepEqual(planSum([{ moved: true, now: 3, then: null }, { moved: false, now: 9, then: null }]), { moved: 1, known: 0, diff: null });
	assert.deepEqual(planSum([{ moved: true, now: 3, then: 2 }, { moved: true, now: 1, then: 1.5 }, { moved: true, now: null, then: 4 }]), { moved: 3, known: 2, diff: -0.5 });
});
test('een vergeten keuze loopt na een week af', () => {
	const p = { to: 'x', since: '2026-12-29T10:00:00Z', stay: [], also: [] };
	assert.equal(planUntil(p), '2027-01-05');
	assert.equal(isActive(p, '2027-01-05'), true);
	assert.equal(isActive(p, '2027-01-06'), false);
	assert.equal(isActive(null, '2027-01-01'), false);
	assert.equal(isActive({}, '2027-01-01'), false);
});
