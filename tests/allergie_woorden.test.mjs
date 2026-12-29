// Allergie of "eten we niet" herkennen in een naam. Draaien: npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mentions } from '../src/lib/allergens.ts';
import { whyNot } from '../src/lib/substitutes.ts';
import { WOORDEN } from './woorden.mjs';

test('korte woorden tellen alleen als het echt dat woord is', () => {
	for (const [naam, woord, ja] of WOORDEN) assert.equal(mentions(naam, woord), ja, `${naam} / ${woord}`);
});
test('glutenvrije pasta mag gewone pasta vervangen bij een glutenallergie', () => {
	const p = (id, name, x = {}) => ({ id, name, unit: 'g', pack: 500, diet: 'vegan', ...x });
	assert.equal(whyNot(p('a', 'Penne'), p('b', 'Glutenvrije penne'), ['gluten']), null);
	assert.match(whyNot(p('a', 'Saus'), p('b', 'Saus met ei'), ['ei']), /bevat ei/);
	assert.equal(whyNot(p('a', 'Taugé'), p('b', 'Prei'), ['ei']), null);
	assert.match(whyNot(p('a', 'Penne'), p('b', 'Glutenvrije penne', { allergens: ['gluten'] }), ['gluten']), /bevat gluten/);
});
