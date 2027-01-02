// Samen koken op twee toestellen: vinkjes en timers lopen gelijk, ook na slecht bereik. Draaien: npm test
import test from 'node:test';
import assert from 'node:assert/strict';
import { wereld } from './stores.mjs';
import { cookTimes } from '../src/lib/cookTimes.ts';

const TIMES = cookTimes(['Bak de kip 35 minuten.', 'Kook de rijst 12 minuten.', 'Laat de kip 5 minuten rusten.'], ['kip', 'rijst']);

async function keuken() {
	const w = await wereld();
	const rid = (await w.sql(`insert into recipes(household_id, name) values ($1, 'Kip') returning id`, [w.hh]))[0].id;
	const anna = await w.lid('Anna');
	const toestel = async (wie, opslag) => {
		const t = await w.telefoon(wie, opslag);
		const { timers } = await t.haal('timers.svelte.ts');
		const { cookSync } = await t.haal('cookSync.ts');
		cookSync.start(w.hh);
		await t.stil();
		const x = {
			t, timers, cookSync,
			sync: async () => { await cookSync.flush(); await t.stil(); },
			done: () => [...timers.marksOf(rid).done].sort(),
			got: () => [...timers.marksOf(rid).got].sort(),
			timer: (n) => timers.get(`${rid}|${n}|0`),
			sluit: () => { cookSync.stop(); timers.reset(); }
		};
		return x;
	};
	return { w, rid, toestel, anna };
}

test('samen koken', async (k) => {
	const { w, rid, toestel, anna } = await keuken();
	const a = await toestel(w.ik);
	const b = await toestel(anna);
	const sluiten = [];
	const gelijk = async () => { await a.sync(); await b.sync(); await a.sync(); };

	await k.test('wie niet meekookt, ziet en hoort geen timers', async () => {
		a.timers.join(rid);
		a.timers.start(rid, TIMES, TIMES[0]);
		a.timers.got(rid, 'kipfilet');
		await gelijk();
		assert.equal(b.timers.list.length, 0);
		b.timers.join(rid);
		assert.deepEqual(b.timers.list.map((x) => x.name).sort(), ['Kip', 'Rusten']);
		assert.equal(b.timer(0).end, a.timer(0).end);
		assert.deepEqual(b.got(), ['kipfilet']);
	});
	await k.test('tegelijk afvinken: niemand raakt iets kwijt', async () => {
		a.timers.done(rid, 1);
		b.timers.got(rid, 'ui');
		b.timers.done(rid, 2);
		await gelijk();
		for (const x of [a, b]) {
			assert.deepEqual(x.done(), [1, 2]);
			assert.deepEqual(x.got(), ['kipfilet', 'ui']);
		}
		b.timers.done(rid, 1);
		b.timers.done(rid, 2);
		await gelijk();
		assert.deepEqual(a.done(), []);
	});
	await k.test('erbij, pauze en klaar gaan mee, met het rusten erachteraan', async () => {
		const was = a.timer(0).end;
		b.timers.shift(`${rid}|0|0`, 300);
		await gelijk();
		assert.equal(a.timer(0).end, was + 300_000);
		a.timers.pause(`${rid}|0|0`);
		await gelijk();
		assert.ok(b.timer(0).left);
		b.timers.stop(`${rid}|0|0`);
		await gelijk();
		assert.equal(a.timer(0), undefined);
		assert.ok(a.timer(2).end, 'het rusten loopt overal');
		assert.deepEqual(a.done(), [0]);
	});
	await k.test('ongedaan maken laat staan wat de ander intussen deed', async () => {
		a.timers.shift(`${rid}|2|0`, 60);
		b.timers.got(rid, 'rijst');
		await gelijk();
		a.timers.back();
		await gelijk();
		for (const x of [a, b]) assert.deepEqual(x.got(), ['kipfilet', 'rijst', 'ui']);
		assert.equal(b.timer(2).end, a.timer(2).end);
	});
	await k.test('geluid wegtikken geldt overal', async () => {
		a.timers.shift(`${rid}|2|0`, -3600);
		await gelijk();
		assert.equal(b.timer(2).seen, b.timer(2).end);
		b.timers.shift(`${rid}|2|0`, 600);
		await gelijk();
		assert.notEqual(a.timer(2).seen, a.timer(2).end, 'met tijd erbij gaat hij straks weer af');
	});
	await k.test('zonder bereik gaat koken door, ook na het sluiten van de app', async () => {
		a.t.storing(() => 'weg');
		a.timers.done(rid, 1);
		await a.sync();
		b.timers.got(rid, 'zout');
		await b.sync();
		assert.deepEqual(a.done(), [0, 1]);
		// De app opnieuw open, met dezelfde opslag.
		const weer = await toestel(w.ik, a.t.localStorage);
		await weer.sync();
		assert.deepEqual(weer.done(), [0, 1]);
		assert.deepEqual(weer.got(), ['kipfilet', 'rijst', 'ui', 'zout']);
		await b.sync();
		assert.deepEqual(b.done(), [0, 1]);
		a.t.storing();
		await a.sync();
		sluiten.push(weer.sluit);
	});
	await k.test('antwoord kwijt: nog een keer versturen verandert niets', async () => {
		a.t.storingEven(1, 'kwijt');
		a.timers.got(rid, 'peper');
		await a.sync();
		b.timers.join(rid);
		await b.sync();
		b.timers.got(rid, 'peper');
		await b.sync();
		await a.sync();
		assert.equal(a.got().includes('peper'), false, 'wat Anna daarna weghaalde, komt niet terug');
	});
	await k.test('een eigen timer blijft op het eigen toestel', async () => {
		a.timers.own();
		await gelijk();
		assert.equal(b.timers.list.some((x) => x.rid === null), false);
		assert.doesNotMatch(JSON.stringify(a.t.verzoeken.at(-1).body), /eigen/);
	});
	await k.test('gekookt ruimt overal op, en daarna kun je opnieuw beginnen', async () => {
		b.timers.clear(rid);
		await gelijk();
		assert.deepEqual([a.done(), a.got(), a.timers.list.filter((x) => x.rid === rid)], [[], [], []]);
		a.timers.done(rid, 0);
		b.timers.join(rid);
		await gelijk();
		assert.deepEqual(b.done(), [0]);
	});
	await k.test('uitloggen wist niets bij de ander', async () => {
		const n = b.t.verzoeken.length;
		b.sluit();
		await b.t.stil();
		assert.equal(b.t.verzoeken.length, n);
		await a.sync();
		assert.deepEqual(a.done(), [0]);
	});
	a.sluit();
	for (const f of sluiten) f();
});

test('een toestel met een verkeerde klok telt toch goed af', async () => {
	const { rid, toestel, w, anna } = await keuken();
	const a = await toestel(w.ik);
	const b = await toestel(anna);
	const SCHEEF = 20 * 60_000;
	b.timers.setSkew(-SCHEEF); // de klok van Anna loopt twintig minuten voor
	b.timers.join(rid);
	a.timers.start(rid, TIMES, TIMES[1]);
	const end = a.timer(1).end;
	b.timers.receive(rid, a.timers.outgoing()[rid]);
	assert.equal(b.timer(1).end, end + SCHEEF);
	b.timers.shift(`${rid}|1|0`, 60);
	a.timers.receive(rid, b.timers.outgoing()[rid]);
	assert.equal(a.timer(1).end, end + 60_000);
	a.sluit();
	b.sluit();
});

test('kent de database dit nog niet, dan werkt koken zoals voorheen', async () => {
	const { rid, toestel, w } = await keuken();
	await w.sql('drop function cook_sync(jsonb)');
	const a = await toestel(w.ik);
	const n = a.t.verzoeken.length;
	a.timers.done(rid, 0);
	await a.sync();
	assert.deepEqual(a.done(), [0]);
	assert.equal(a.t.verzoeken.length, n, 'niet blijven vragen');
	a.sluit();
});
