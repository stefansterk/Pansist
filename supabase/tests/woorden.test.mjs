// Allergieën in namen en voorkeuren voor de eigen AI. Draaien: npm test
import { before, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { database, huishouden, server } from './omgeving.mjs';
import { WOORDEN } from '../../tests/woorden.mjs';

let db, mcp, wij;
const rij = async (sql, p = []) => (await db.query(sql, p)).rows[0];
const ai = async (naam, args = {}) => { const r = await mcp.tool(wij.key, naam, args); assert.equal(r.ok, true, r.fout); return r.data; };
before(async () => { db = await database(); mcp = await server(db); });
beforeEach(async () => { await db.exec('delete from households; delete from auth.users;'); wij = await huishouden(db, 1); });

test('de database herkent woorden net als de app', async () => {
	for (const [naam, woord, ja] of WOORDEN) assert.equal((await rij('select private.mentions($1, $2) x', [naam, woord])).x, ja, `${naam} / ${woord}`);
	assert.equal((await rij('select private.mentions(null, $1) x', ['ei'])).x, false);
});
test('past_niet_bij kijkt ook naar het gekoppelde product', async () => {
	await db.query(`insert into household_settings(household_id, allergies, avoid) values ($1, '{pinda,ei}', '{ui}') on conflict (household_id) do update set allergies = excluded.allergies, avoid = excluded.avoid`, [wij.hh]);
	const p = (await rij(`insert into products(household_id, name, unit, pack, category) values ($1, 'Pindakaas', 'g', 350, 'beleg') returning id`, [wij.hh])).id;
	const r = async (naam, ing, prod = null) => { const id = (await rij('insert into recipes(household_id, name, servings) values ($1, $2, 2) returning id', [wij.hh, naam])).id; await db.query(`insert into recipe_ingredients(household_id, recipe_id, product_id, name, qty, unit, sort) values ($1, $2, $3, $4, 10, 'g', 0)`, [wij.hh, id, prod, ing]); };
	await r('Broodje', 'Beleg', p);
	await r('Soep', 'Prei');
	await r('Salade', 'Rode ui');
	const lijst = Object.fromEntries((await ai('gerechten_zoeken')).map((x) => [x.naam, x.past_niet_bij]));
	assert.deepEqual(lijst, { Broodje: ['pinda'], Soep: [], Salade: ['ui'] });
});
test('de eigen AI ziet voorkeuren en volkoren', async () => {
	await db.query(`insert into household_settings(household_id, prefer_wholegrain, quick_weekdays) values ($1, true, false) on conflict (household_id) do update set prefer_wholegrain = true, quick_weekdays = false`, [wij.hh]);
	const h = await ai('huishouden');
	assert.deepEqual([h.liever_volkoren, h.doordeweeks_liever_snel, h.vega_dagen_per_week], [true, false, 2]);
	for (const [n, w] of [['Volkoren penne', null], ['Penne', null], ['Duetti', true], ['Volkoren wrap', false]]) await db.query(`insert into products(household_id, name, unit, pack, category, whole_grain) values ($1, $2, 'g', 500, 'droog', $3)`, [wij.hh, n, w]);
	const v = Object.fromEntries((await ai('voorraad_bekijken')).map((x) => [x.naam, x.volkoren]));
	assert.deepEqual(v, { 'Volkoren penne': true, Penne: false, Duetti: true, 'Volkoren wrap': false });
});
