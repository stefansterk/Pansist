// Waar de app opent: snelkoppeling, lopende winkelronde of de week. Draaien: npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { readRound, startAt } from '../src/lib/round.ts';

const now = Date.parse('2026-12-31T15:00:00Z');
const raw = (at, store = 'w1') => JSON.stringify({ store, at });
test('een lopende ronde telt twaalf uur', () => {
	assert.equal(readRound(raw('2026-12-31T14:00:00Z'), now), 'w1');
	assert.equal(readRound(raw('2026-12-31T02:00:00Z'), now), null);
	assert.equal(readRound(raw('morgen'), now), null);
	assert.equal(readRound('{kapot', now), null);
	assert.equal(readRound(null, now), null);
	assert.equal(readRound('{"store":3}', now), null);
});
test('snelkoppeling gaat voor de ronde, de ronde voor de week', () => {
	assert.equal(startAt(null, null), '/week');
	assert.equal(startAt(null, 'w1'), '/lijst?winkel=w1');
	assert.equal(startAt('scan', 'w1'), '/voorraad?doe=scan');
	assert.equal(startAt('toevoegen', 'w1'), '/lijst?doe=toevoegen');
	assert.equal(startAt('lijst', 'w1'), '/lijst?winkel=w1');
	assert.equal(startAt('lijst', null), '/lijst');
	assert.equal(startAt('iets', null), '/week');
});
test('elke snelkoppeling in het manifest opent iets', () => {
	const m = JSON.parse(readFileSync(new URL('../static/manifest.webmanifest', import.meta.url)));
	assert.equal(m.shortcuts.length, 3);
	for (const s of m.shortcuts) {
		assert.notEqual(startAt(new URL(s.url, 'https://x.nl/a/').searchParams.get('doe'), null), '/week');
		readFileSync(new URL(`../static/${s.icons[0].src}`, import.meta.url));
	}
});
