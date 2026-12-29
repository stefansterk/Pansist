// Pakken delen en vaste boodschappen. Draaien: npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { restsOf, fitsRest } from '../src/lib/rests.ts';
import { rhythmOf } from '../src/lib/rhythm.ts';

const room = (stock = 0) => () => ({ stock, pack: 200, days: 7 });
const u = (date, qty, pid = 'room') => ({ date, pid, qty });

test('nieuw pak: de rest blijft over op de dag dat het opengaat', () => {
	assert.deepEqual(restsOf([u('2026-12-29', 100)], room()).get('room'), { rest: 100, date: '2026-12-29' });
	assert.deepEqual(restsOf([u('2026-12-29', 200)], room()).get('room'), { rest: 0, date: '2026-12-29' });
	assert.deepEqual(restsOf([u('2026-12-29', 250)], room()).get('room'), { rest: 150, date: '2026-12-29' });
});
test('twee geplande gerechten maken samen een pak op', () => {
	assert.equal(restsOf([u('2026-12-31', 100), u('2026-12-29', 100)], room()).get('room').rest, 0);
	assert.deepEqual(restsOf([u('2026-12-29', 150), u('2026-12-31', 150)], room()).get('room'), { rest: 100, date: '2026-12-31' });
});
test('voorraad telt mee', () => {
	assert.deepEqual(restsOf([u('2026-12-29', 50)], room(200)).get('room'), { rest: 150, date: '2026-12-29' });
	assert.deepEqual(restsOf([u('2026-12-29', 50)], room(150)).get('room'), { rest: 100, date: null }, 'was al open');
});
test('halve bloemkool', () => assert.deepEqual(restsOf([u('2026-12-29', 0.5)], () => ({ stock: 0, pack: 1, days: 5 })).get('room'), { rest: 0.5, date: '2026-12-29' }));
test('past alleen als er genoeg is en het vers blijft', () => {
	const r = { rest: 100, date: '2026-12-30' };
	assert.equal(fitsRest(r, 100, '2027-01-01', 7), true);
	assert.equal(fitsRest(r, 100, '2026-12-28', 7), true, 'eerder kan ook: dan maakt de andere dag het op');
	assert.equal(fitsRest(r, 150, '2027-01-01', 7), false);
	assert.equal(fitsRest(r, 100, '2027-01-04', 7), false, 'te lang open');
	assert.equal(fitsRest(r, 100, '2027-01-02', 3), false, 'niet lang genoeg vers');
	assert.equal(fitsRest(r, 100, '2026-12-30', 7), false);
	assert.equal(fitsRest({ rest: 0, date: '2026-12-30' }, 100, '2026-12-31', 7), false);
	assert.equal(fitsRest(undefined, 100, '2026-12-31', 7), false);
});

test('ritme pas vanaf drie keer', () => {
	assert.equal(rhythmOf(['2026-12-01', '2026-12-13'], '2026-12-26'), null);
	assert.deepEqual(rhythmOf(['2026-12-01', '2026-12-13', '2026-12-25'], '2026-12-27'), { every: 12, ago: 2, times: 3, due: false });
	assert.deepEqual(rhythmOf(['2026-11-20', '2026-12-02', '2026-12-14'], '2026-12-27'), { every: 12, ago: 13, times: 3, due: true });
});
test('onregelmatig kopen geeft geen voorstel', () => assert.equal(rhythmOf(['2026-10-01', '2026-10-04', '2026-11-20', '2026-11-28'], '2026-12-27'), null));
test('niet meer gekocht: niet blijven vragen', () => assert.equal(rhythmOf(['2026-10-01', '2026-10-08', '2026-10-15'], '2026-12-27').due, false));
test('twee dagen achter elkaar is één keer', () => assert.equal(rhythmOf(['2026-12-01', '2026-12-02', '2026-12-13'], '2026-12-27'), null));

test('een tijdstip net na middernacht hoort bij de nieuwe dag', async () => {
	const { dayOf, localISO } = await import('../src/lib/format.ts');
	const at = '2026-12-28T23:30:00Z';
	assert.equal(dayOf(at), localISO(new Date(at)));
	assert.equal(dayOf('2026-12-28'), '2026-12-28');
});
