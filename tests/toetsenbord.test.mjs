// Ruimte boven het toetsenbord, en de volgorde bij zoeken in een lijst. Draaien: npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { roomOf } from '../src/lib/keyboard.ts';
import { matching } from '../src/lib/matchOrder.ts';

const v = (height, offsetTop = 0, scale = 1) => ({ height, offsetTop, scale });
test('toetsenbord open: de strook onderaan', () => {
	assert.deepEqual(roomOf(1000, v(620)), { open: true, kb: 380, seen: 620 });
	assert.deepEqual(roomOf(1000, v(620, 100)), { open: true, kb: 280, seen: 620 }, 'de browser is zelf al wat verschoven');
	assert.equal(roomOf(1000, v(620, 400)).kb, 0);
});
test('adresbalk of inzoomen is geen toetsenbord', () => {
	assert.equal(roomOf(1000, v(1000)).open, false);
	assert.equal(roomOf(1000, v(940)).open, false);
	assert.equal(roomOf(1000, v(500, 0, 2)).open, false);
});
test('zoeken op "ba": basmatirijst voor mayonaise', () => {
	const l = ['100% Plant Based Mayo', 'Aubergine', 'Bami kruiden', 'Basmati bio rijst', 'Kruidenbasis', 'Crème'];
	assert.deepEqual(matching(l, 'Ba', (x) => x), ['Bami kruiden', 'Basmati bio rijst', '100% Plant Based Mayo', 'Kruidenbasis']);
	assert.deepEqual(matching(l, 'creme', (x) => x), ['Crème']);
	assert.equal(matching(l, ' ', (x) => x).length, 6);
	assert.deepEqual(matching([{ n: 'Tofu', b: 'Vivera' }], 'viv', (x) => x.n, (x) => x.b).length, 1);
});
