// Alternatieven bij een ingrediënt uit elkaar houden. Draaien: npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { optionLabels, sharedName } from '../src/lib/variants.ts';

const o = (name, product, qty = 175, unit = 'g') => ({ name, product, qty, unit });

test('verschillende namen blijven zoals ze zijn', () => assert.deepEqual(optionLabels([o('Kip', 'AH kipfilet'), o('Tofu')]), ['Kip', 'Tofu']));
test('zelfde naam: het product zegt welke', () => {
	const list = [o('Vega rulgehakt', 'Plantaardig rulgehakt (AH)'), o('vega rulgehakt', 'Plantaardig rulgehakt (Lidl)', 200)];
	assert.deepEqual(optionLabels(list), ['Plantaardig rulgehakt (AH)', 'Plantaardig rulgehakt (Lidl)']);
	assert.equal(sharedName(list), 'Vega rulgehakt');
});
test('ook het product hetzelfde of niet gekoppeld: dan de hoeveelheid, en anders een nummer', () => {
	assert.deepEqual(optionLabels([o('Kaas', undefined, 100), o('Kaas', undefined, 200)]), ['Kaas (100 g)', 'Kaas (200 g)']);
	assert.deepEqual(optionLabels([o('Kaas', undefined, null), o('Kaas', undefined, null)]), ['Kaas 1', 'Kaas 2']);
});
test('labels zijn altijd uniek', () => {
	const l = optionLabels([o('Kip'), o('Rul', 'Kip'), o('Rul', 'Rul B'), o('Rul')]);
	assert.equal(new Set(l.map((x) => x.toLowerCase())).size, 4, l.join());
});
