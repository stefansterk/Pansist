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
	await k.test('afvinken terwijl de timer loopt: hij telt gewoon door', () => {
		const end = timers.get(`${RID}|0|0`).end;
		timers.done(RID, 0);
		assert.deepEqual(timers.marksOf(RID).done, [0]);
		assert.deepEqual(names(), ['Kip', 'Rusten']);
		assert.equal(timers.get(`${RID}|0|0`).end, end);
		assert.equal(timers.undo, null, 'er is niets weggehaald, dus ook niets terug te draaien');
		// Gepauzeerd blijft gepauzeerd, en het vinkje weghalen doet niets met de timer.
		timers.pause(`${RID}|0|0`);
		timers.done(RID, 0);
		timers.done(RID, 0);
		assert.ok(timers.get(`${RID}|0|0`).left);
		timers.pause(`${RID}|0|0`);
		timers.done(RID, 0);
		assert.deepEqual(timers.marksOf(RID).done, []);
	});
	await k.test('klaar melden na het afvinken zet het rusten in gang', () => {
		timers.done(RID, 0);
		const was = timers.list;
		timers.stop(`${RID}|0|0`);
		assert.deepEqual(names(), ['Rusten']);
		assert.ok(timers.list[0].end);
		timers.back();
		assert.equal(timers.list.length, was.length);
		timers.done(RID, 0);
	});
	await k.test('is de tijd om, dan is de timer klaar bij afvinken en begint het rusten; ongedaan maken draait beide terug', () => {
		timers.shift(`${RID}|0|0`, -35 * 60);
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
	await k.test('een timer die alleen gepland staat, vervalt bij afvinken', () => {
		timers.start(RID, TIMES, TIMES[0]);
		timers.plan(RID, TIMES, TIMES[1], `${RID}|0|0`);
		timers.done(RID, 1);
		assert.deepEqual(names(), ['Kip', 'Rusten']);
		timers.clear(RID);
	});
	await k.test('rusten in dezelfde stap begint als de tijd om is en je afvinkt', () => {
		timers.start(RID, TIMES, TIMES[3]);
		timers.done(RID, 3);
		assert.equal(timers.list.length, 2);
		timers.done(RID, 3);
		timers.shift(`${RID}|3|0`, -10 * 60);
		timers.done(RID, 3);
		assert.deepEqual(timers.list.map((x) => [x.name, x.end !== null]), [['Rusten', true]]);
		timers.clear(RID);
	});
	await k.test('klaar gemeld: de stap is dan ook gedaan, maar pas na de laatste tijd van die stap', () => {
		timers.start(RID, TIMES, TIMES[1]);
		timers.stop(`${RID}|1|0`);
		assert.deepEqual(timers.marksOf(RID).done, [1]);
		timers.back();
		assert.deepEqual(timers.marksOf(RID).done, []);
		timers.clear(RID);
		timers.start(RID, TIMES, TIMES[3]);
		timers.stop(`${RID}|3|0`);
		assert.deepEqual(timers.marksOf(RID).done, [], 'het afkoelen loopt nog');
		timers.stop(`${RID}|3|1`);
		assert.deepEqual(timers.marksOf(RID).done, [3]);
		// Vinkje eraf: dan begint die stap helemaal opnieuw.
		timers.done(RID, 3);
		assert.deepEqual(timers.marksOf(RID).ran, []);
		timers.clear(RID);
		// Iets weghalen dat nog niet liep, telt niet als gedaan.
		timers.start(RID, TIMES, TIMES[0]);
		timers.plan(RID, TIMES, TIMES[1], `${RID}|0|0`);
		timers.stop(`${RID}|1|0`);
		assert.deepEqual(timers.marksOf(RID).done, []);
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
