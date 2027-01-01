// Voorraad erbij en eraf in de database. Draaien: npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { alsGebruiker, database, huishouden } from './omgeving.mjs';

const db = await database();
const a = await huishouden(db, 1);
const b = await huishouden(db, 2);
const one = async (sql, p) => (await db.query(sql, p)).rows[0];
const product = async (v = {}, hh = a.hh) => {
	const x = { household_id: hh, name: 'Rijst', unit: 'g', pack: 500, ...v };
	const k = Object.keys(x);
	return (await one(`insert into products(${k}) values (${k.map((_, i) => `$${i + 1}`)}) returning id`, Object.values(x))).id;
};
const partij = async (p, qty, tot = null, hh = a.hh) => (await one('insert into pantry_batches(household_id, product_id, qty, expires_on) values ($1, $2, $3, $4) returning id', [hh, p, qty, tot])).id;
const voorraad = async (p) => (await db.query('select qty, expires_on::text as tot from pantry_batches where product_id = $1 order by expires_on nulls last, qty', [p])).rows.map((x) => [Number(x.qty), x.tot]);
const roep = async (wie, naam, ...args) => (await alsGebruiker(db, wie.user, `select public.${naam}(${args.map((_, i) => `$${i + 1}`)}) as r`, args)).rows[0].r;

test('erbij: zelfde datum samen, andere datum apart, gewogen stukken los', async () => {
	const p = await product();
	await roep(a, 'add_stock', p, 500, '2027-02-01');
	await roep(a, 'add_stock', p, 250, '2027-02-01');
	const r = await roep(a, 'add_stock', p, 500, null);
	assert.deepEqual(await voorraad(p), [[750, '2027-02-01'], [500, null]]);
	assert.deepEqual(r.batches.map((x) => x.qty), [750, 500]);
	const kaas = await product({ barcode: '211234', pack: 300 });
	await roep(a, 'add_stock', kaas, 600, '2027-02-01');
	await roep(a, 'add_stock', kaas, 280, '2027-02-01', 'los');
	assert.deepEqual(await voorraad(kaas), [[280, '2027-02-01'], [300, '2027-02-01'], [300, '2027-02-01']]);
});
test('eraf: wat het eerst over datum gaat eerst, nooit onder nul, en je krijgt terug wat er af ging', async () => {
	const p = await product();
	await partij(p, 500);
	await partij(p, 200, '2027-02-01');
	const r = await roep(a, 'use_stock', p, 300);
	assert.deepEqual(r.used, [{ product_id: p, qty: 200, expires_on: '2027-02-01' }, { product_id: p, qty: 100, expires_on: null }]);
	assert.deepEqual(await voorraad(p), [[400, null]]);
	await roep(a, 'use_stock', p, 9999);
	assert.deepEqual(await voorraad(p), []);
	assert.deepEqual((await roep(a, 'use_stock', p, 10)).used, []);
});
test('één partij: erbij, eraf, en op is weg', async () => {
	const p = await product();
	const x = await partij(p, 500, '2027-02-01');
	await roep(a, 'change_batch', x, -150);
	await roep(a, 'change_batch', x, 50);
	assert.deepEqual(await voorraad(p), [[400, '2027-02-01']]);
	await roep(a, 'change_batch', x, -400);
	assert.deepEqual(await voorraad(p), []);
	assert.equal((await roep(a, 'change_batch', x, 100)).gone, x);
});
test('tellen zet een vast totaal', async () => {
	const p = await product();
	await partij(p, 700, '2027-02-01');
	await roep(a, 'count_stock', p, 300, '2027-01-01', '2027-06-01');
	assert.deepEqual(await voorraad(p), [[300, '2027-02-01']]);
	// Een deel van een pak hoort bij wat er ligt, een heel pak erbij is nieuw.
	await roep(a, 'count_stock', p, 400, '2027-01-01', '2027-06-01');
	assert.deepEqual(await voorraad(p), [[400, '2027-02-01']]);
	await roep(a, 'count_stock', p, 900, '2027-01-01', '2027-06-01');
	assert.deepEqual(await voorraad(p), [[400, '2027-02-01'], [500, '2027-06-01']]);
	await roep(a, 'count_stock', p, 0, '2027-01-01');
	assert.deepEqual(await voorraad(p), []);
});
test('niets bij of van een ander huishouden, en niet zonder inlog', async () => {
	const hun = await product({}, b.hh);
	const x = await partij(hun, 500, null, b.hh);
	for (const args of [['add_stock', hun, 1], ['use_stock', hun, 1], ['count_stock', hun, 1, '2027-01-01']]) await assert.rejects(roep(a, ...args), /product_other_household/);
	assert.equal((await roep(a, 'change_batch', x, -100)).gone, x);
	assert.deepEqual(await voorraad(hun), [[500, null]]);
	for (const f of ['add_stock(uuid, numeric, date, text)', 'use_stock(uuid, numeric)', 'change_batch(uuid, numeric)', 'count_stock(uuid, numeric, date, date)']) {
		const r = await one(`select has_function_privilege('anon', 'public.${f}', 'execute') as anon, has_function_privilege('authenticated', 'public.${f}', 'execute') as lid`);
		assert.deepEqual([r.anon, r.lid], [false, true], f);
	}
});
