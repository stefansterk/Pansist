// Niet te vaak hetzelfde gerecht. Draaien: npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { gapOf, nearest, rank } from '../src/lib/repeat.ts';

const g = (ago, next = null) => ({ ago, next, nextDate: null });
const it = (id, score, gap, extra = {}) => ({ id, score, gap, blocked: false, ...extra });
const ids = (l) => l.map((x) => x.id);

test('dagen terug en vooruit, ook over de jaarwisseling en de zomertijd', () => {
	assert.deepEqual(gapOf(['2026-12-20', '2026-12-28', '2027-01-05'], '2027-01-01'), { ago: 4, next: 4, nextDate: '2027-01-05' });
	assert.equal(gapOf(['2026-03-28'], '2026-03-30').ago, 2);
	assert.deepEqual(gapOf([], '2027-01-01'), { ago: null, next: null, nextDate: null });
	assert.equal(nearest(gapOf([], '2027-01-01')), Infinity);
	assert.equal(gapOf(['2027-01-01'], '2027-01-01').next, 0);
});
test('de grens is hard, ook voor een favoriet met een hoge score', () => {
	assert.deepEqual(ids(rank([it('favoriet', 30, g(2)), it('gewoon', 1, g(12)), it('nieuw', 2, g(null))], 10)), ['nieuw', 'gewoon']);
	assert.deepEqual(ids(rank([it('straks', 30, g(null, 3)), it('gewoon', 1, g(10))], 10)), ['gewoon']);
});
test('is er niets anders, dan het langst geleden eerst', () => {
	assert.deepEqual(ids(rank([it('a', 9, g(2)), it('b', 1, g(6)), it('c', 5, g(4)), it('vandaag', 9, g(null, 0))], 10)), ['b', 'c', 'a']);
	assert.deepEqual(ids(rank([it('a', 9, g(2)), it('b', 1, g(6))], 10, { min: 3 })), ['b']);
	assert.deepEqual(rank([it('a', 9, g(2))], 10, { min: 3 }), []);
});
test('allergie komt er nooit in, ook niet als er niets anders is', () => {
	assert.deepEqual(rank([it('noten', 50, g(null), { blocked: true })], 10, { all: true }), []);
});
test('al gebruikt deze ronde komt pas na de rest', () => {
	const l = [it('a', 9, g(5), { used: true }), it('b', 1, g(null)), it('c', 3, g(2))];
	assert.deepEqual(ids(rank(l, 4)), ['b']);
	assert.deepEqual(ids(rank(l, 4, { all: true })), ['b', 'a', 'c']);
	assert.deepEqual(ids(rank([l[0]], 4)), ['a']);
});
test('grens 0: alles mag', () => assert.deepEqual(ids(rank([it('a', 1, g(1)), it('b', 2, g(3))], 0)), ['b', 'a']));
