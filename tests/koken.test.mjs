import test from 'node:test';
import assert from 'node:assert/strict';
import { wereld } from './stores.mjs';
import { cookTimes } from '../src/lib/cookTimes.ts';

const RID = 'cccc0001-0000-0000-0000-000000000000';
const TIMES = cookTimes(['Bak de kip 35 minuten.', 'Kook de rijst 12 minuten.', 'Laat de kip 5 minuten rusten.', 'Kook 10 minuten en laat 5 minuten afkoelen.'], ['kip', 'rijst']);

async function keuken() {
	const w = await wereld();
	const t = await w.telefoon();
	const { timers } = await t.haal('timers.svelte.ts');
	return { t, timers, sluit: () => { timers.reset(); return w.sluit?.(); }, names: () => timers.list.map((x) => x.name).sort() };
}

test('timers tijdens het koken', async (k) => {
	const { t, timers, sluit, names } = await keuken();
	await k.test('starten zet het rusten er vanzelf achter, één keer', () => {
		timers.start(RID, TIMES, TIMES[0]);
		timers.start(RID, TIMES, TIMES[0]);
		assert.deepEqual(names(), ['Kip', 'Rusten']);
		assert.equal(timers.goal(RID, TIMES, TIMES[1]).name, 'Kip');
	});
	await k.test('afvinken stopt de timer en het rusten begint; ongedaan maken draait beide terug', () => {
		timers.done(RID, 0);
		assert.deepEqual(names(), ['Rusten']);
		assert.ok(timers.list[0].end);
		timers.back();
		assert.deepEqual(names(), ['Kip', 'Rusten']);
		assert.deepEqual(timers.marksOf(RID).done, []);
	});
	await k.test('rusten dat al afgevinkt is, komt er niet meer bij', () => {
		timers.clear(RID);
		timers.done(RID, 2);
		timers.start(RID, TIMES, TIMES[0]);
		assert.deepEqual(names(), ['Kip']);
		timers.clear(RID);
		assert.deepEqual(timers.marksOf(RID).done, []);
	});
	await k.test('rusten in dezelfde stap begint bij afvinken', () => {
		timers.start(RID, TIMES, TIMES[3]);
		timers.done(RID, 3);
		assert.deepEqual(timers.list.map((x) => [x.name, x.end !== null]), [['Rusten', true]]);
		timers.clear(RID);
	});
	await k.test('een eigen timer blijft als het recept klaar is, en krijgt een nummer', () => {
		timers.own();
		timers.own();
		timers.start(RID, TIMES, TIMES[1]);
		timers.clear(RID);
		assert.deepEqual(names(), ['Timer', 'Timer 2']);
		timers.reset();
	});
	await k.test('bewaard op de telefoon, en weg bij uitloggen', () => {
		timers.start(RID, TIMES, TIMES[1]);
		const saved = JSON.parse(t.browser.localStorage.getItem('pansist-timers'));
		assert.equal(saved.list[0].name, 'Rijst');
		timers.reset();
		assert.equal(t.browser.localStorage.getItem('pansist-timers'), null);
	});
	await sluit();
});
