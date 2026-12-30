// Mijn AH Premium: 10% op AH Terra, hoe het merk ook geschreven is. Draaien: npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isTerra } from '../src/lib/terra.ts';

test('AH Terra herkennen aan het merk of de naam', () => {
	for (const brand of ['AH Terra', 'Albert Heijn Terra', 'albert heijn terra', 'Terra', ' AH Terra ']) assert.ok(isTerra({ name: 'Plantaardige pesto verde', brand }), brand);
	assert.ok(isTerra({ name: 'AH Terra Hollandse bruine bonen', brand: null }));
	assert.ok(isTerra({ name: 'Albert Heijn Terra kruidencrème', brand: 'Albert Heijn' }));
});
test('andere merken niet', () => {
	for (const [name, brand] of [['Pesto', 'Albert Heijn'], ['Pesto', 'Terra Chips'], ['Terrasaus', 'Calvé'], ['Pesto', null], ['Spaghetti', 'Albert Heijn Biologisch']]) assert.ok(!isTerra({ name, brand }), `${name} ${brand}`);
});
