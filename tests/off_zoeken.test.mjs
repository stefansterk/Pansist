// Zoekopdrachten voor Open Food Facts, oude en nieuwe veldnamen. Draaien: npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { markQuery, narrowQueries, noLang, plainQuery, tagsOf } from '../src/lib/offQuery.ts';

test('kenmerken met de nieuwe en de oude veldnamen', () => {
	assert.equal(markQuery('bio', 'nieuw'), 'labels:"en:organic"');
	assert.equal(markQuery('bio', 'oud'), 'labels_tags:"en:organic"');
	assert.equal(markQuery('nutri', 'nieuw'), markQuery('nutri', 'oud'));
});
test('gericht zoeken bij een winkel: op huismerk en op winkel', () => {
	assert.deepEqual(narrowQueries('melk', [], 'Albert Heijn', 'nieuw'), ['melk brands:"albert heijn"', 'melk stores:"albert heijn"']);
	assert.deepEqual(narrowQueries('melk', ['bio'], 'Lidl', 'nieuw'), ['melk labels:"en:organic" brands:"lidl"', 'melk labels:"en:organic" stores:"lidl"']);
	assert.deepEqual(narrowQueries('melk', ['bio'], null, 'oud'), ['melk labels_tags:"en:organic"']);
	assert.deepEqual(narrowQueries('melk', [], null, 'nieuw'), [], 'zonder filter is de gewone zoekopdracht genoeg');
});
test('leestekens kunnen de zoekopdracht niet veranderen', () => {
	assert.equal(plainQuery('ben & jerry\'s (vegan) "x":*'), 'ben jerry s vegan x');
	assert.equal(narrowQueries('a" OR code:*', [], 'x" OR y', 'nieuw')[0], 'a OR code brands:"x or y"');
});
test('waarden lezen onder beide namen, maar geen losse tekst', () => {
	assert.deepEqual(tagsOf({ labels_tags: ['en:organic'] }, 'labels'), ['en:organic']);
	assert.deepEqual(tagsOf({ labels: ['en:organic'] }, 'labels'), ['en:organic']);
	assert.deepEqual(tagsOf({ labels: 'Biologisch, Fairtrade' }, 'labels'), []);
	assert.deepEqual(tagsOf({}, 'allergens'), []);
	assert.equal(noLang('xx:albert-heijn'), 'albert-heijn');
	assert.equal(noLang('Albert Heijn'), 'Albert Heijn');
});
