// Vegen naar de pagina ernaast, en rijen groeperen. Draaien: npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { outcome } from '../src/lib/swipe.ts';
import { groupBy } from '../src/lib/group.ts';
import { tabsFor } from '../src/lib/tabs.ts';

test('naar links is de volgende pagina, naar rechts de vorige', () => {
	assert.equal(outcome(-120, 400, true, true), 1);
	assert.equal(outcome(120, 400, true, true), -1);
});
test('te kort of te langzaam: blijven', () => {
	assert.equal(outcome(-60, 600, true, true), 0);
	assert.equal(outcome(-20, 20, true, true), 0);
	assert.equal(outcome(-50, 90, true, true), 1, 'snelle veeg telt eerder');
});
test('aan het begin en het eind is er niets ernaast', () => {
	assert.equal(outcome(150, 200, false, true), 0);
	assert.equal(outcome(-150, 200, true, false), 0);
});
test('groeperen houdt de volgorde', () => {
	const m = groupBy([{ k: 'b', n: 1 }, { k: 'a', n: 2 }, { k: 'b', n: 3 }], (x) => x.k);
	assert.deepEqual([...m].map(([k, l]) => [k, l.map((x) => x.n)]), [['b', [1, 3]], ['a', [2]]]);
});
test('zonder voorraad of lijst vallen die tabs weg; wie alleen de lijst mag zien houdt de lijst', () => {
	const t = (edit, mode) => tabsFor(edit, mode).map((x) => x.label).join(' ');
	assert.equal(t(true, 'alles'), 'Week Lijst Voorraad Gerechten Meer');
	assert.equal(t(true, 'boodschappen'), 'Week Lijst Gerechten Meer');
	assert.equal(t(true, 'koken'), 'Week Gerechten Meer');
	assert.equal(t(false, 'koken'), 'Lijst Meer');
});
test('alleen lijst: alleen de pagina\'s Lijst en Meer', () => assert.deepEqual(tabsFor(false).map((t) => t.label), ['Lijst', 'Meer']));
