// Volkoren herkennen aan naam, vinkje en Open Food Facts. Draaien: npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isWhole, wholeFromName, wholeFromTags, wholegrain } from '../src/lib/variety.ts';

const P = (name, category = 'droog', whole_grain = null) => ({ name, category, whole_grain });

test('naam: volkoren alleen als het er echt staat', () => {
	for (const n of ['Tortilla Volkoren', 'Volkorenbrood']) assert.equal(wholeFromName(n, 'brood'), true, n);
	for (const n of ['Volkoren penne', 'Zilvervliesrijst', 'Haverrijst', 'Quinoa', 'Havermout', 'Whole wheat spaghetti']) assert.equal(wholeFromName(n, 'droog'), true, n);
	assert.equal(wholeFromName('Havermelk', 'zuivel'), false);
	assert.equal(wholeFromName('Quinoa chips', 'snoep'), false);
	assert.equal(wholeFromName('Meergranen brood', 'brood'), false);
	assert.equal(wholeFromName('Wit Brood', 'brood'), false);
});
test('het vinkje gaat voor de naam', () => {
	assert.equal(isWhole(P('Duetti Pasta', 'droog', true)), true);
	assert.equal(isWhole(P('Volkoren penne', 'droog', false)), false);
	assert.equal(isWhole(P('Volkoren penne')), true);
	assert.equal(isWhole({ name: 'Volkoren penne', category: 'droog' }), true);
});
test('Open Food Facts', () => {
	assert.equal(wholeFromTags(['en:pastas', 'en:whole-wheat-pastas']), true);
	assert.equal(wholeFromTags(['en:wholemeal-breads']), true);
	assert.equal(wholeFromTags(['en:whole-milks', 'en:pastas']), false);
});
test('gerecht: elk graanproduct moet volkoren zijn', () => {
	const g = (name, ...products) => ({ name, products });
	assert.equal(wholegrain([g('Tomaat', P('Tomaat', 'groente'))]), null);
	assert.equal(wholegrain([g('Pasta', P('Duetti Pasta'))]), false);
	assert.equal(wholegrain([g('Pasta', P('Duetti Pasta', 'droog', true))]), true);
	assert.equal(wholegrain([g('Volkoren pasta', P('Penne pasta'))]), true);
	assert.equal(wholegrain([g('Volkoren pasta', P('Penne pasta', 'droog', false))]), false);
	assert.equal(wholegrain([g('Volkoren wraps')]), true);
	assert.equal(wholegrain([g('Pasta', P('Volkoren pasta'), P('Witte pasta'))]), false);
	assert.equal(wholegrain([g('Pasta', P('Volkoren pasta')), g('Brood', P('Wit brood', 'brood'))]), false);
	assert.equal(wholegrain([g('Duetti', P('Duetti', 'droog', true))]), true);
});
