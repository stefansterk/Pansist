// save_recipe: gerecht en ingrediënten in één transactie. Draaien: npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { alsGebruiker, database, huishouden } from './omgeving.mjs';

const db = await database();
const a = await huishouden(db, 1);
const b = await huishouden(db, 2);
const one = async (sql, p) => (await db.query(sql, p)).rows[0];
const bewaar = async (wie, id, recipe, ings, nieuw = false) => (await alsGebruiker(db, wie.user, 'select public.save_recipe($1, $2, $3, $4) as r', [id, JSON.stringify(recipe), JSON.stringify(ings), nieuw])).rows[0].r;
const namen = async (id) => (await db.query('select name from recipe_ingredients where recipe_id = $1 order by sort', [id])).rows.map((x) => x.name);

const id = randomUUID();
test('nieuw gerecht met ingrediënten, in volgorde', async () => {
	const r = await bewaar(a, id, { name: ' Soep ', servings: 2, groups: ['soep'], meal_type: 'diner' }, [{ name: 'ui', qty: 1.5, unit: 'st' }, { name: 'zout', qty: null, unit: null, choice: null }], true);
	assert.equal(r.recipe.name, 'Soep');
	assert.equal(r.recipe.household_id, a.hh);
	assert.equal(r.recipe.created_by, a.user);
	assert.deepEqual(r.recipe.groups, ['soep']);
	assert.deepEqual(r.ingredients.map((x) => [x.name, x.qty, x.sort]), [['ui', 1.5, 0], ['zout', null, 1]]);
});
test('herhalen geeft geen tweede gerecht en geen dubbele ingrediënten', async () => {
	await bewaar(a, id, { name: 'Soep' }, [{ name: 'ui', qty: 1, unit: 'st' }], true);
	assert.equal((await one('select count(*)::int as n from recipes where household_id = $1', [a.hh])).n, 1);
	assert.deepEqual(await namen(id), ['ui']);
});
test('wat niet is meegegeven blijft staan; leeg maken kan wel', async () => {
	await bewaar(a, id, { steps: 'Roeren', base: 'rijst' }, [{ name: 'ui' }]);
	const r = await bewaar(a, id, { name: 'Uiensoep', base: null }, [{ name: 'ui' }]);
	assert.equal(r.recipe.steps, 'Roeren');
	assert.equal(r.recipe.servings, 2);
	assert.equal(r.recipe.base, null);
});
test('alles of niets: een fout ingrediënt laat gerecht en lijst zoals ze waren', async () => {
	await assert.rejects(bewaar(a, id, { name: 'Anders' }, [{ name: 'prei' }, { name: '' }]));
	assert.equal((await one('select name from recipes where id = $1', [id])).name, 'Uiensoep');
	assert.deepEqual(await namen(id), ['ui']);
});
test('huishouden, maker en archief zijn niet mee te geven', async () => {
	const r = await bewaar(a, id, { name: 'Uiensoep', household_id: b.hh, created_by: b.user, id: randomUUID(), archived_at: '2026-01-01' }, [{ name: 'ui', household_id: b.hh, recipe_id: randomUUID() }]);
	assert.equal(r.recipe.household_id, a.hh);
	assert.equal(r.recipe.created_by, a.user);
	assert.equal(r.recipe.archived_at, null);
	assert.equal(r.ingredients[0].household_id, a.hh);
});
test('een ander huishouden kan er niet bij, ook niet als nieuw gerecht met hetzelfde id', async () => {
	await assert.rejects(bewaar(b, id, { name: 'Gekaapt' }, []), /bestaat niet meer/);
	await assert.rejects(bewaar(b, id, { name: 'Gekaapt' }, [], true));
	assert.equal((await one('select name from recipes where id = $1', [id])).name, 'Uiensoep');
	assert.deepEqual(await namen(id), ['ui']);
});
test('een product van een ander huishouden koppelen kan niet', async () => {
	const p = (await one(`insert into products(household_id, name) values ($1, 'Van de buren') returning id`, [b.hh])).id;
	await assert.rejects(bewaar(a, id, { name: 'Uiensoep' }, [{ name: 'x', product_id: p }]), /product_other_household/);
});
test('alleen lijst en niet ingelogd mogen niets bewaren', async () => {
	const user = (await one(`insert into auth.users(email) values ('oppas@voorbeeld.nl') returning id`)).id;
	await db.query(`insert into members(household_id, user_id, name, role) values ($1, $2, 'Oppas', 'lijst')`, [a.hh, user]);
	await assert.rejects(bewaar({ user }, id, { name: 'x' }, []), /only_list/);
	await assert.rejects(bewaar({ user }, randomUUID(), { name: 'x' }, [], true), /only_list/);
	await db.exec('set role anon');
	await assert.rejects(db.query(`select public.save_recipe($1, '{}', '[]')`, [id]), /permission denied/);
	await db.exec('reset role');
});
