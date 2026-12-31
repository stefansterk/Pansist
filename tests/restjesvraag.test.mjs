// De vraag "Restjes over?" na Gekookt in één tik. Draaien: npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { leftChoices, readAsks } from '../src/lib/leftAsk.ts';

test('onthouden vragen: alleen geldige en recente', () => {
	const ok = { id: 'a', date: '2026-12-31', left: null, done: false };
	assert.deepEqual(readAsks(JSON.stringify([ok, { ...ok, date: '2026-12-20' }, { id: 3 }, null]), '2026-12-27'), [ok]);
	assert.deepEqual(readAsks('{kapot', '2026-12-27'), []);
	assert.deepEqual(readAsks('{}', '2026-12-27'), []);
	assert.deepEqual(readAsks(null, '2026-12-27'), []);
});
test('keuzes: nee en 1 t/m 4, plus wat er al stond', () => {
	assert.deepEqual(leftChoices(0), [0, 1, 2, 3, 4]);
	assert.deepEqual(leftChoices(2), [0, 1, 2, 3, 4]);
	assert.deepEqual(leftChoices(6), [0, 1, 2, 3, 4, 6]);
});
