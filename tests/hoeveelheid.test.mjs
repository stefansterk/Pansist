// Ingrediënt kiezen en de hoeveelheid instellen. Draaien: npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { findProducts, readQty, showQty, stepQty, usualAmount } from '../src/lib/amounts.ts';

test('hoeveelheid lezen en tonen', () => {
	assert.deepEqual(['1,5', '1/2', '½', '1 1/2', '200', '', 'veel'].map(readQty), [1.5, 0.5, 0.5, 1.5, 200, null, null]);
	assert.deepEqual([1.5, 1000, 1 / 3, null].map(showQty), ['1,5', '1000', '0,33', '']);
});
test('plus en min bij gram', () => {
	assert.deepEqual([null, 5, 50, 180, 200, 1000].map((n) => stepQty(n, 'g', 1)), [5, 10, 75, 200, 250, 1100]);
	assert.deepEqual([5, 50, 75, 200, 250, 1000].map((n) => stepQty(n, 'g', -1)), [null, 45, 50, 175, 200, 950]);
});
test('plus en min bij stuks: een half is de kleinste', () => {
	assert.deepEqual([null, 0.25, 0.5, 1, 1.5].map((n) => stepQty(n, 'st', 1)), [1, 0.5, 1, 2, 2]);
	assert.deepEqual([3, 1.5, 1, 0.5, null].map((n) => stepQty(n, 'el', -1)), [2, 1, 0.5, null, null]);
});
test('plus en daarna min komt weer uit bij hetzelfde ronde getal', () => {
	for (const n of [5, 25, 45, 50, 100, 175, 200, 400, 950, 1000]) assert.equal(stepQty(stepQty(n, 'g', 1), 'g', -1), n);
	for (const n of [1, 2, 7]) assert.equal(stepQty(stepQty(n, 'st', 1), 'st', -1), n);
});
test('voorstel uit eerdere gerechten, omgerekend naar personen', () => {
	assert.deepEqual(usualAmount([{ qty: 400, unit: 'g', servings: 4 }, { qty: 200, unit: 'g', servings: 2 }, { qty: 1, unit: 'pak', servings: 4 }], 3, null), { qty: 300, unit: 'g', known: true });
	assert.deepEqual(usualAmount([{ qty: 1, unit: 'el', servings: 4 }], 2, null), { qty: 0.5, unit: 'el', known: true });
	assert.deepEqual(usualAmount([{ qty: null, unit: null, servings: 4 }], 2, { unit: 'st', pack: 1 }), { qty: 1, unit: 'st', known: false });
});
test('anders een stuk of een heel pak, maar geen kilozak', () => {
	assert.equal(usualAmount([], 4, { unit: 'ml', pack: 200 }).qty, 200);
	assert.equal(usualAmount([], 4, { unit: 'g', pack: 1000 }).qty, null);
	assert.deepEqual(usualAmount([], 4, null), { qty: null, unit: 'st', known: false });
});
test('zoeken: begint ermee eerst, en wat in huis is gaat voor', () => {
	const p = ['Verse pastasaus tomaat', 'Tomatenpuree', 'Tomatenblokjes', 'Tofu', 'Crème fraîche'].map((name) => ({ name, brand: name === 'Tofu' ? 'Vivera' : null }));
	const find = (t) => findProducts(t, p, (x) => x.name === 'Tomatenblokjes').map((x) => x.name);
	assert.deepEqual(find('tom'), ['Tomatenblokjes', 'Tomatenpuree', 'Verse pastasaus tomaat']);
	assert.deepEqual(find('creme'), ['Crème fraîche']);
	assert.deepEqual(find('vivera'), ['Tofu']);
	assert.deepEqual(find(' '), []);
});
