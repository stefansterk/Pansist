// Alternatieven bij een ingrediënt uit elkaar houden. Draaien: npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { bareName, looks, optionLabels, sharedName } from '../src/lib/variants.ts';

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

const l = (name, x = {}) => ({ name, bio: false, whole: false, store: 'ah', brand: 'AH', pack: '500 g', ...x });
test('bio staat als label naast de naam, dus niet nog eens erin', () => {
	assert.equal(bareName('Ketjap manis, biologisch', true), 'Ketjap manis');
	assert.equal(bareName('Sperziebonen, biologisch (diepvries)', true), 'Sperziebonen (diepvries)');
	assert.equal(bareName('Biologische eieren', true), 'Biologische eieren');
	assert.equal(bareName('Biologisch', true), 'Biologisch');
	assert.equal(bareName('Ketjap manis, biologisch', false), 'Ketjap manis, biologisch');
});
test('zelfde naam: bio houdt ze uit elkaar, de winkel alleen als die verschilt', () => {
	const [a, b] = looks([l('Ketjap manis, biologisch', { bio: true }), l('Ketjap manis')]);
	assert.deepEqual([a.name, a.bio, a.store, a.extra, b.name, b.bio, b.extra], ['Ketjap manis', true, null, '', 'Ketjap manis', false, '']);
	assert.deepEqual(looks([l('Bol'), l('Bol', { store: 'lidl' })]).map((x) => [x.store, x.extra]), [['ah', ''], ['lidl', '']]);
});
test('verder gelijk: het merk, en anders de inhoud', () => {
	assert.deepEqual(looks([l('Pesto', { brand: 'Bertolli' }), l('Pesto')]).map((x) => x.extra), ['Bertolli', 'AH']);
	assert.deepEqual(looks([l('Pesto', { pack: '90 g' }), l('Pesto', { pack: '190 g' })]).map((x) => x.extra), ['90 g', '190 g']);
});
