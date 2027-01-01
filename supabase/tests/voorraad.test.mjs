// Voorraad erbij en eraf in de database. Draaien: npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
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
	for (const f of ['add_stock(uuid, numeric, date, text, uuid)', 'use_stock(uuid, numeric, uuid)', 'change_batch(uuid, numeric, uuid)', 'count_stock(uuid, numeric, date, date)']) {
		const r = await one(`select has_function_privilege('anon', 'public.${f}', 'execute') as anon, has_function_privilege('authenticated', 'public.${f}', 'execute') as lid`);
		assert.deepEqual([r.anon, r.lid], [false, true], f);
	}
});

// ---------- veilig herhalen (20270101000400) ----------

test('dezelfde wijziging nog eens: telt één keer, met het antwoord van toen en de voorraad van nu', async () => {
	const p = await product();
	const x = await partij(p, 1000);
	const ids = [randomUUID(), randomUUID(), randomUUID()];
	const eerst = await roep(a, 'add_stock', p, 500, null, 'stukken', ids[0]);
	await roep(a, 'use_stock', p, 300, ids[1]);
	await roep(a, 'change_batch', x, -100, ids[2]);
	const nog = [await roep(a, 'add_stock', p, 500, null, 'stukken', ids[0]), await roep(a, 'use_stock', p, 300, ids[1]), await roep(a, 'change_batch', x, -100, ids[2])];
	assert.deepEqual(await voorraad(p), [[1100, null]]);
	assert.deepEqual(nog[0].before, eerst.before);
	assert.deepEqual(nog[0].after.map((b) => b.qty), [1500]);
	assert.deepEqual(nog.map((r) => r.batches[0].qty), [1100, 1100, 1100]);
	assert.deepEqual(nog[1].used, [{ product_id: p, qty: 300, expires_on: null }]);
});
test('hetzelfde id bij een ander huishouden is gewoon een eigen wijziging', async () => {
	const [p, q, id] = [await product(), await product({}, b.hh), randomUUID()];
	await roep(a, 'add_stock', p, 500, null, 'stukken', id);
	await roep(b, 'add_stock', q, 250, null, 'stukken', id);
	assert.deepEqual([await voorraad(p), await voorraad(q)], [[[500, null]], [[250, null]]]);
});
test('een deel een eigen datum geven: in één keer, en herhalen verandert niets', async () => {
	const p = await product();
	const x = await partij(p, 700, '2027-06-01');
	const id = randomUUID();
	for (let n = 0; n < 2; n++) assert.equal((await roep(a, 'split_batch', x, 200, '2027-02-01', id)).part, id);
	assert.deepEqual(await voorraad(p), [[200, '2027-02-01'], [500, '2027-06-01']]);
	// Alles van de partij: dan verandert alleen de datum.
	const heel = randomUUID();
	for (let n = 0; n < 2; n++) assert.equal((await roep(a, 'split_batch', x, 500, '2027-07-01', heel)).part, x);
	assert.deepEqual(await voorraad(p), [[200, '2027-02-01'], [500, '2027-07-01']]);
	await assert.rejects(roep(b, 'split_batch', x, 100, null, randomUUID()), /niet meer/);
});
test('restjes: porties er één keer af, op is weg, en niet voor een ander of alleen lijst', async () => {
	const rest = async (n) => (await one(`insert into leftovers(household_id, name, portions, until) values ($1, 'Nasi', $2, current_date) returning id`, [a.hh, n])).id;
	const dag = async (l) => (await one(`insert into meal_plans(household_id, date, meal, kind, leftover_id) values ($1, current_date, 'lunch', 'restjes', $2) returning id`, [a.hh, l])).id;
	const over = async (l) => (await one('select portions from leftovers where id = $1', [l]))?.portions;
	const l = await rest(5);
	const d = await dag(l);
	await assert.rejects(roep(b, 'eat_leftover', d, 2), /niet meer in de planning/);
	const user = (await one(`insert into auth.users(email) values ('oppas@voorbeeld.nl') returning id`)).id;
	await db.query(`insert into members(household_id, user_id, name, role) values ($1, $2, 'Oppas', 'lijst')`, [a.hh, user]);
	await assert.rejects(roep({ user }, 'eat_leftover', d, 2), /only_list/);
	for (let n = 0; n < 2; n++) assert.equal((await roep(a, 'eat_leftover', d, 2)).leftovers[0].portions, 3);
	assert.equal(await over(l), 3);
	const r = await roep(a, 'eat_leftover', await dag(l), 3);
	assert.deepEqual([r.leftovers, r.plan.leftover_id], [[], null]);
	assert.ok(r.plan.cooked_at);
	assert.equal(await over(l), undefined);
});
test('de nieuwe functies zijn niet voor anon, en de hulpfuncties voor niemand', async () => {
	const fns = (await db.query(`select p.proname, n.nspname, has_function_privilege('anon', p.oid, 'execute') as anon, has_function_privilege('authenticated', p.oid, 'execute') as lid, p.proconfig from pg_proc p join pg_namespace n on n.oid = p.pronamespace
		where p.proname in ('add_stock', 'use_stock', 'change_batch', 'split_batch', 'eat_leftover', 'change_done', 'change_keep')`)).rows;
	assert.equal(fns.length, 7);
	for (const f of fns) assert.deepEqual([f.anon, f.lid, !!f.proconfig?.some((x) => x.startsWith('search_path='))], [false, f.nspname === 'public', true], f.proname);
	await assert.rejects(alsGebruiker(db, a.user, 'select * from private.done_changes'), /permission denied/);
});
