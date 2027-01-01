import test from 'node:test';
import assert from 'node:assert/strict';
import * as T from '../src/lib/timers.ts';

const MIN = 60_000;
const NOW = 1_800_000_000_000;
const t = (id, minutes, extra = {}) => ({ id, name: id, rid: 'r', step: 0, n: 0, total: minutes * 60, ...extra });
const get = (l, id) => l.find((x) => x.id === id);
const inMin = (ms) => (ms - NOW) / MIN;

test('starten, doorlopen en onder nul doortellen', () => {
	const l = T.start([], t('rijst', 12), NOW);
	assert.equal(T.leftOf(l[0], NOW + 5 * MIN), 7 * MIN);
	assert.equal(T.clock(T.leftOf(l[0], NOW + 5 * MIN)), '7:00');
	assert.equal(T.clock(T.leftOf(l[0], NOW + 12 * MIN + 34_000)), '−0:34');
	assert.equal(T.overdue(l[0], NOW + 12 * MIN), true);
	// Nog een keer op start tikken zet hem niet terug.
	assert.equal(T.start(l, t('rijst', 12), NOW + MIN), l);
});

test('erbij en eraf houdt de seconden', () => {
	const l = T.start([], t('rijst', 12), NOW);
	const now = NOW + 22_000;
	assert.equal(T.clock(T.leftOf(T.add(l, 'rijst', 300, now)[0], now)), '16:38');
	assert.equal(T.clock(T.leftOf(T.add(l, 'rijst', -300, now)[0], now)), '6:38');
	// Nooit meer eraf dan er op staat.
	assert.equal(T.leftOf(T.add(l, 'rijst', -900, now)[0], now), 0);
	// Over de tijd: vijf minuten vanaf nu, en eraf doet dan niets.
	const late = NOW + 13 * MIN;
	assert.equal(T.leftOf(T.add(l, 'rijst', 300, late)[0], late), 5 * MIN);
	assert.equal(T.leftOf(T.add(l, 'rijst', -300, late)[0], late), -MIN);
});

test('pauze', () => {
	let l = T.pause(T.start([], t('rijst', 12), NOW), 'rijst', NOW + 2 * MIN);
	assert.equal(T.leftOf(l[0], NOW + 30 * MIN), 10 * MIN);
	l = T.add(l, 'rijst', 120, NOW + 30 * MIN);
	l = T.pause(l, 'rijst', NOW + 30 * MIN);
	assert.equal(inMin(l[0].end), 42);
	// Wat al om is blijft doortellen.
	assert.equal(T.pause(l, 'rijst', NOW + 50 * MIN)[0].end, l[0].end);
});

test('tegelijk klaar rekent het rusten mee', () => {
	let l = T.start([], t('kip', 35), NOW);
	l = T.follow(l, t('rust', 5), 'kip');
	assert.equal(inMin(T.doneOf(l, get(l, 'kip'), NOW)), 40);
	l = T.plan(l, t('rijst', 12), 'kip');
	assert.equal(inMin(T.beginOf(l, get(l, 'rijst'), NOW)), 28);
	assert.equal(inMin(T.allDone(l, NOW)), 40);
	// Kip krijgt er vijf minuten bij: de rijst schuift mee.
	l = T.add(l, 'kip', 300, NOW);
	assert.equal(inMin(T.beginOf(l, get(l, 'rijst'), NOW)), 33);
	// De rijst moet zelf ook nog twee minuten droogstomen: dan eerder beginnen.
	const m = T.follow(l, t('stoom', 2), 'rijst');
	assert.equal(inMin(T.beginOf(m, get(m, 'rijst'), NOW)), 31);
	// Loopt de kip uit, dan schuift alles mee met nu.
	assert.equal((T.beginOf(l, get(l, 'rijst'), NOW + 50 * MIN) - NOW) / MIN, 43);
});

test('kip klaar: rusten begint en de rijst mikt op het einde daarvan', () => {
	let l = T.plan(T.follow(T.start([], t('kip', 35), NOW), t('rust', 10), 'kip'), t('boon', 8), 'kip');
	const now = NOW + 34 * MIN;
	l = T.stop(l, 'kip', now);
	assert.deepEqual(l.map((x) => x.id).sort(), ['boon', 'rust']);
	assert.equal(inMin(get(l, 'rust').end), 44);
	assert.equal(inMin(T.beginOf(l, get(l, 'boon'), now)), 36);
	// Nu ook het rusten klaar: de boontjes houden hun tijdstip.
	l = T.stop(l, 'rust', NOW + 35 * MIN);
	assert.equal(l.length, 1);
	assert.equal(T.planned(l[0]), true);
	assert.equal(inMin(T.beginOf(l, l[0], NOW + 35 * MIN)), 36);
});

test('een geplande starten geeft de volle tijd', () => {
	let l = T.plan(T.start([], t('kip', 35), NOW), t('rijst', 12), 'kip');
	l = T.start(l, t('rijst', 12), NOW + 25 * MIN);
	assert.equal(inMin(get(l, 'rijst').end), 37);
	assert.equal(get(l, 'rijst').goal, null);
	// Aangepast in de planning blijft aangepast.
	let m = T.add(T.plan(T.start([], t('kip', 35), NOW), t('rijst', 12), 'kip'), 'rijst', 180, NOW);
	m = T.start(m, t('rijst', 12), NOW);
	assert.equal(inMin(get(m, 'rijst').end), 15);
});

test('weghalen wat nog niet begonnen was neemt het vervolg mee', () => {
	let l = T.follow(T.plan(T.start([], t('kip', 35), NOW), t('rijst', 12), 'kip'), t('stoom', 2), 'rijst');
	l = T.stop(l, 'rijst', NOW);
	assert.deepEqual(l.map((x) => x.id), ['kip']);
});

test('volgorde: wat loopt blijft op zijn plek', () => {
	let l = T.start(T.start([], t('kip', 35), NOW), t('saus', 10), NOW);
	l = T.plan(T.plan(l, t('boon', 8), 'kip'), t('rijst', 12), 'kip');
	assert.deepEqual(T.inOrder(l, NOW).map((x) => x.id), ['kip', 'saus', 'rijst', 'boon']);
	assert.deepEqual(T.inOrder(T.start(l, t('boon', 8), NOW), NOW).map((x) => x.id), ['kip', 'saus', 'boon', 'rijst']);
});

test('tegelijk klaar kan alleen met iets dat lang genoeg duurt', () => {
	const l = T.start(T.start([], t('kip', 35), NOW), t('saus', 10), NOW);
	assert.equal(T.goalFor(l, 12 * 60, NOW).id, 'kip');
	assert.equal(T.goalFor(l, 40 * 60, NOW), null);
	assert.equal(T.goalFor(l, 35 * 60, NOW), null);
	assert.equal(T.goalFor([], 60, NOW), null);
	// Het rusten telt mee: dan past 38 minuten nog wel.
	assert.equal(T.goalFor(T.follow(l, t('rust', 5), 'kip'), 38 * 60, NOW).id, 'kip');
});

test('een uur na afloop is hij weg', () => {
	const l = T.plan(T.follow(T.start([], t('kip', 35), NOW), t('rust', 5), 'kip'), t('rijst', 12), 'kip');
	assert.equal(T.tidy(l, NOW + 94 * MIN), l);
	assert.deepEqual(T.tidy(l, NOW + 96 * MIN), []);
});

test('cijfers', () => {
	assert.equal(T.clock(0), '0:00');
	assert.equal(T.clock(59_400), '1:00');
	assert.equal(T.clock(3_912_000), '1:05:12');
	assert.equal(T.clock(3_912_000, true), '1u05');
	assert.equal(T.clock(-400), '0:00');
});

test('bewaarde timers teruglezen', () => {
	const l = T.plan(T.follow(T.start([], t('kip', 35), NOW), t('rust', 5), 'kip'), t('rijst', 12), 'kip');
	assert.deepEqual(T.readTimers(JSON.parse(JSON.stringify(l))), l);
	for (const bad of [null, {}, 'x', [null], [{ id: 1 }], [{ id: 'a', name: 'a', total: -1, end: 1 }], [{ id: 'a', name: 'a', total: 60, goal: 'weg' }]]) assert.deepEqual(T.readTimers(bad), []);
});

test('verwijzingen in een rondje laten de app niet hangen', () => {
	const l = [
		{ ...t('a', 5), end: null, left: null, goal: 'b', fixed: null, after: null },
		{ ...t('b', 5), end: null, left: null, goal: 'a', fixed: null, after: null },
		{ ...t('c', 5), end: null, left: null, goal: null, fixed: null, after: 'd' },
		{ ...t('d', 5), end: null, left: null, goal: null, fixed: null, after: 'c' }
	];
	assert.equal(typeof T.allDone(l, NOW), 'number');
	assert.equal(T.inOrder(l, NOW).length, 4);
	T.stop(l, 'a', NOW);
	T.stop(l, 'c', NOW);
});
