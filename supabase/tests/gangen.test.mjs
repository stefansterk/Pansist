// Soorten, groepen, gangen en verplaatsen. Draaien: npm test
import { before, beforeEach, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { alsGebruiker, database, huishouden, server } from './omgeving.mjs';

let db, mcp, wij, zij, soep, taart;
const rijen = async (sql, p = []) => (await db.query(sql, p)).rows;
const rij = async (sql, p = []) => (await rijen(sql, p))[0];
const als = async (wie, sql, p = []) => (await alsGebruiker(db, wie.user, sql, p)).rows;
const dag = async (n) => (await rij(`select to_char(current_date + $1::int, 'YYYY-MM-DD') d`, [n])).d;
const plan = async (h, n, meal, extra = {}) => (await rij('insert into meal_plans(household_id, date, meal, kind, recipe_id, cooked_at) values ($1, current_date + $2::int, $3, $4, $5, $6) returning id', [h.hh, n, meal, 'recept', extra.recept ?? null, extra.klaar ? new Date().toISOString() : null])).id;
const waar = async (id) => (await rij('select date - current_date n from meal_plans where id = $1', [id])).n;
const verplaats = async (wie, moves) => als(wie, 'select * from move_meals($1)', [JSON.stringify(Object.fromEntries(await Promise.all(Object.entries(moves).map(async ([k, n]) => [k, await dag(n)]))))]);

before(async () => { db = await database(); mcp = await server(db); });
beforeEach(async () => {
	await db.exec('delete from households; delete from auth.users;');
	wij = await huishouden(db, 1);
	zij = await huishouden(db, 2);
	soep = (await rij(`insert into recipes(household_id, name, meal_type) values ($1, 'Tomatensoep', 'voorgerecht') returning id`, [wij.hh])).id;
	taart = (await rij(`insert into recipes(household_id, name, meal_type) values ($1, 'Tiramisu', 'toetje') returning id`, [wij.hh])).id;
});

describe('soorten en groepen', () => {
	test('nieuwe soorten producten mogen, onzin niet', async () => {
		for (const c of ['sauzen', 'beleg', 'kruiden', 'verzorging', 'conserven']) await als(wij, `insert into products(household_id, name, category) values ($1, 'X', $2)`, [wij.hh, c]);
		await assert.rejects(als(wij, `insert into products(household_id, name, category) values ($1, 'X', 'fiets')`, [wij.hh]), /check constraint/);
	});
	test('groep producten: eigen naam mag, een lege of te lange niet', async () => {
		const id = (await als(wij, `insert into products(household_id, name) values ($1, 'Rulgehakt') returning id`, [wij.hh]))[0].id;
		await als(wij, 'update products set group_name = $1 where id = $2', ['Vega rulgehakt', id]);
		for (const n of ['', '   ', 'x'.repeat(61)]) await assert.rejects(als(wij, 'update products set group_name = $1 where id = $2', [n, id]), /check constraint/);
		await als(zij, 'update products set group_name = $1 where id = $2', ['Van een ander', id]);
		assert.equal((await rij('select group_name from products where id = $1', [id])).group_name, 'Vega rulgehakt');
	});
	test('groepen: meer tegelijk, leeg en automatisch', async () => {
		for (const g of [['soep', 'oven'], [], null]) await als(wij, 'update recipes set groups = $1 where id = $2', [g, soep]);
		await assert.rejects(als(wij, `update recipes set groups = '{fiets}' where id = $1`, [soep]), /check constraint/);
	});
});

describe('gangen', () => {
	test('meer gangen op een dag, maar één avondeten', async () => {
		for (const m of ['diner', 'voorgerecht', 'bijgerecht', 'bijgerecht', 'toetje']) await plan(wij, 1, m);
		await assert.rejects(plan(wij, 1, 'diner'), /meal_plans_one_dinner/);
	});
	test('avondeten met gangen wisselt met een andere dag; lunch blijft staan', async () => {
		const [a, t, l, b, v] = [await plan(wij, 1, 'diner'), await plan(wij, 1, 'toetje'), await plan(wij, 1, 'lunch'), await plan(wij, 3, 'diner'), await plan(wij, 3, 'voorgerecht')];
		const r = await verplaats(wij, { [a]: 3, [t]: 3, [b]: 1, [v]: 1 });
		assert.equal(r.length, 4);
		assert.deepEqual([await waar(a), await waar(t), await waar(l), await waar(b), await waar(v)], [3, 3, 1, 1, 1]);
	});
	test('alleen de lunch of een toetje verplaatsen, ook naar een dag met avondeten', async () => {
		const [l, t] = [await plan(wij, 1, 'lunch'), await plan(wij, 1, 'toetje')];
		await plan(wij, 2, 'diner');
		await plan(wij, 2, 'lunch');
		await verplaats(wij, { [l]: 2, [t]: 2 });
		assert.deepEqual([await waar(l), await waar(t)], [2, 2]);
	});
	test('nooit twee keer avondeten, niet wat al gekookt is, en niet van een ander', async () => {
		const [a, b, klaar] = [await plan(wij, 1, 'diner'), await plan(wij, 2, 'diner'), await plan(wij, 1, 'toetje', { klaar: true })];
		await assert.rejects(verplaats(wij, { [a]: 2 }), /intussen iets anders/);
		await assert.rejects(verplaats(wij, { [a]: 4, [b]: 4 }), /Ongeldige dag/);
		await assert.rejects(verplaats(wij, { [klaar]: 3 }), /gekookt/);
		await assert.rejects(verplaats(zij, { [a]: 3 }), /veranderd/);
		assert.equal(await waar(a), 1);
	});
});

describe('eigen AI', () => {
	test('plant een toetje en maakt een voorgerecht', async () => {
		const r = await mcp.tool(wij.key, 'week_plannen', { datum: await dag(1), gerecht_id: taart, maaltijd: 'toetje' });
		assert.equal(r.ok, true, r.fout);
		assert.equal((await rij('select meal from meal_plans')).meal, 'toetje');
		const g = await mcp.tool(wij.key, 'gerecht_toevoegen', { naam: 'Bruschetta', soort: 'voorgerecht' });
		assert.equal(g.ok, true, g.fout);
		assert.equal((await mcp.tool(wij.key, 'gerecht_bijwerken', { id: g.data.id, soort: 'bijgerecht' })).ok, true);
		assert.equal((await mcp.tool(wij.key, 'gerecht_bijwerken', { id: g.data.id, soort: 'fiets' })).ok, false);
	});
});

describe('bezorgwinkels', () => {
	test('wat is afgesplitst, wordt ook nog bezorgd', async () => {
		// De stap uit de uitbreiding nog eens op een winkel van voor die tijd.
		const sql = (await import('node:fs')).readFileSync(new URL('../migrations/20261228000100_soorten_groepen_gangen.sql', import.meta.url), 'utf8').match(/update public\.stores set delivers[\s\S]*?;/)[0];
		const id = (await rij(`insert into stores(household_id, name, kind, delivers) values ($1, 'Pieter Pot', 'bezorg', '{droog,conserven}') returning id`, [wij.hh])).id;
		await db.exec(sql);
		await db.exec(sql);
		assert.deepEqual((await rij('select delivers from stores where id = $1', [id])).delivers.sort(), ['beleg', 'conserven', 'droog', 'kruiden', 'sauzen']);
	});
});
