// Samen koken: vinkjes en timers samenvoegen in de database. Draaien: npm test
import { before, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { alsGebruiker, database, huishouden } from './omgeving.mjs';

let db, wij, zij, gerecht, hunne;
const rij = async (sql, p = []) => (await db.query(sql, p)).rows[0];
const sync = async (wie, c = {}) => (await alsGebruiker(db, wie.user, 'select cook_sync($1) r', [JSON.stringify(c)])).rows[0].r;
const NU = Date.now();

before(async () => { db = await database(); });
beforeEach(async () => {
	await db.exec('delete from households; delete from auth.users;');
	wij = await huishouden(db, 1);
	zij = await huishouden(db, 2);
	gerecht = (await rij(`insert into recipes(household_id, name) values ($1, 'Curry') returning id`, [wij.hh])).id;
	hunne = (await rij(`insert into recipes(household_id, name) values ($1, 'Soep') returning id`, [zij.hh])).id;
});

test('vinkjes van twee toestellen komen bij elkaar, en per vinkje wint de laatste', async () => {
	await sync(wij, { [gerecht]: { 'd:0': { v: 'dag', at: NU }, 'g:a': { v: 'dag', at: NU } } });
	const r = await sync(wij, { [gerecht]: { 'd:1': { v: 'dag', at: NU + 1 }, 'g:a': { v: null, at: NU + 5 }, 'd:0': { v: null, at: NU - 5 } } });
	assert.deepEqual(r.rows[gerecht], { 'd:0': { v: 'dag', at: NU }, 'd:1': { v: 'dag', at: NU + 1 }, 'g:a': { v: null, at: NU + 5 } });
	assert.ok(Math.abs(r.now - Date.now()) < 5000);
});

test('klaar wist alles van daarvoor; wat daarna komt telt weer', async () => {
	await sync(wij, { [gerecht]: { 'd:0': { v: 'dag', at: NU } } });
	await sync(wij, { [gerecht]: { x: { v: true, at: NU + 10 } } });
	const r = await sync(wij, { [gerecht]: { 'd:1': { v: 'dag', at: NU + 9 }, 'd:2': { v: 'dag', at: NU + 11 } } });
	assert.deepEqual(Object.keys(r.rows[gerecht]).sort(), ['d:2', 'x']);
});

test('een ander huishouden ziet en wijzigt niets', async () => {
	await sync(wij, { [gerecht]: { 'd:0': { v: 'dag', at: NU } } });
	const r = await sync(zij, { [gerecht]: { 'd:0': { v: null, at: NU + 99 } }, [hunne]: { 'd:3': { v: 'dag', at: NU } } });
	assert.deepEqual(Object.keys(r.rows), [hunne], 'het vreemde gerecht is overgeslagen, het eigen gerecht bewaard');
	assert.equal((await sync(wij)).rows[gerecht]['d:0'].v, 'dag');
	for (const huis of [null, 'realtime']) assert.deepEqual((await alsGebruiker(db, zij.user, 'select recipe_id from cook_progress', [], huis)).rows.map((x) => x.recipe_id), [hunne]);
});

test('rechtstreeks schrijven kan niet, en "alleen lijst" kookt niet mee', async () => {
	await sync(wij, { [gerecht]: { 'd:0': { v: 'dag', at: NU } } });
	for (const sql of [`update cook_progress set items = '{}'`, 'delete from cook_progress', `insert into cook_progress(household_id, recipe_id) values ('${wij.hh}', '${gerecht}')`])
		await assert.rejects(alsGebruiker(db, wij.user, sql), /permission denied/);
	await db.query(`update members set role = 'lijst' where id = $1`, [wij.member]);
	await assert.rejects(sync(wij), /only_list/);
});

test('onzin en een klok die ver voorloopt', async () => {
	const r = await sync(wij, { onzin: { 'd:0': { v: 1, at: 1 } }, [gerecht]: { 'd:0': { v: 'dag', at: 'gisteren' }, 'z:1': { v: 1, at: NU }, 'd:1': 'x', 'd:2': { v: 'dag', at: NU + 9e9 }, 'd:3': { v: 'dag', at: NU } } });
	assert.deepEqual(Object.keys(r.rows[gerecht]).sort(), ['d:2', 'd:3']);
	assert.ok(r.rows[gerecht]['d:2'].at < NU + 2 * 86400000);
	await assert.rejects(sync(wij, [1]), /Ongeldige/);
});

test('na twee dagen opgeruimd, en weg met het gerecht', async () => {
	await sync(wij, { [gerecht]: { 'd:0': { v: 'dag', at: NU } } });
	await db.exec(`update cook_progress set updated_at = now() - interval '3 days'`);
	assert.deepEqual((await sync(zij)).rows, {});
	assert.equal((await rij('select count(*)::int n from cook_progress')).n, 0);
	await sync(wij, { [gerecht]: { 'd:0': { v: 'dag', at: NU } } });
	await db.query('delete from recipes where id = $1', [gerecht]);
	assert.equal((await rij('select count(*)::int n from cook_progress')).n, 0);
});
