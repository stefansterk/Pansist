// Supabase geeft hooguit 1000 regels per verzoek. Draaien: npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { wereld } from './stores.mjs';

const w = await wereld();
await w.sql(`update household_settings set allergies = '{pinda}' where household_id = $1`, [w.hh]);

test('120 gerechten met 10 ingrediënten, het laatste is pinda: 120 waarschuwingen', async () => {
	await w.sql(`with r as (insert into recipes(household_id, name) select $1, 'Gerecht ' || g from generate_series(1, 120) g returning id)
		insert into recipe_ingredients(household_id, recipe_id, name, sort) select $1, r.id, case when s = 9 then 'pinda' else 'ingredient ' || s end, s from r, generate_series(0, 9) s`, [w.hh]);
	const t = await w.telefoon();
	await t.laden();
	assert.equal(t.kitchen.ingredients.length, 1200);
	assert.equal(t.kitchen.recipes.filter((r) => t.kitchen.conflicts(r.id).allergy.includes('pinda')).length, 120);
});

test('ook producten, voorraad, planning, lijst en verspilling komen compleet binnen', async () => {
	await w.sql(`with p as (insert into products(household_id, name) select $1, 'Product ' || lpad(g::text, 4, '0') from generate_series(1, 1100) g returning id, name),
		b as (insert into pantry_batches(household_id, product_id, qty) select $1, id, 1 from p),
		i as (insert into shopping_items(household_id, product_id, name, qty, checked_at) select $1, id, name, 1, case when random() < 0.5 then now() end from p)
		insert into waste_log(household_id, product_id, name, qty, unit) select $1, (select id from p order by name desc limit 1), 'x', 1, 'st' from generate_series(1, 1100)`, [w.hh]);
	await w.sql(`insert into meal_plans(household_id, date, meal, kind) select $1, current_date + (g % 7), 'lunch', 'recept' from generate_series(1, 1100) g`, [w.hh]);
	const t = await w.telefoon();
	await t.laden();
	assert.equal(t.pantry.products.length, 1100);
	assert.equal(t.pantry.batches.length, 1100);
	assert.equal(t.kitchen.plans.length, 1100);
	assert.equal(t.shopping.items.length, 1100);
	assert.equal(new Set(t.pantry.batches.map((x) => x.id)).size, 1100, 'geen regel dubbel');
	const laatste = t.pantry.products.find((p) => p.name === 'Product 1100');
	assert.equal(t.pantry.wasteOf(laatste.id)?.qty, 1100);
});

test('mislukt een pagina, dan blijft staan wat er stond', async () => {
	const t = await w.telefoon();
	await t.laden();
	t.storing((v) => (v.pad === 'recipe_ingredients' && Number(v.url.searchParams.get('offset')) > 0 ? 500 : undefined));
	await t.kitchen.load(true);
	assert.equal(t.kitchen.ingredients.length, 1200, 'geen halve lijst');
	// Eerste keer op een nieuwe telefoon: een fout, geen halve lijst.
	const nieuw = await w.telefoon();
	nieuw.storing((v) => (['recipe_ingredients', 'products', 'pantry_batches', 'shopping_items'].includes(v.pad) && Number(v.url.searchParams.get('offset')) > 0 ? 500 : undefined));
	await nieuw.laden();
	assert.equal(nieuw.kitchen.loaded, false);
	assert.equal(nieuw.kitchen.ingredients.length, 0);
	assert.ok(nieuw.kitchen.error);
	assert.equal(nieuw.pantry.loaded, false);
	assert.ok(nieuw.pantry.error);
	assert.equal(nieuw.shopping.loaded, false, 'geen lege lijst alsof er niets nodig is');
	assert.ok(nieuw.shopping.error);
	nieuw.storing();
	await nieuw.laden();
	assert.equal(nieuw.kitchen.ingredients.length, 1200);
	assert.equal(nieuw.shopping.error, '');
});

test('ook prijzen: mislukt een pagina, dan blijven de prijzen die er waren', async () => {
	const p = await w.product('Koffie');
	await w.sql(`insert into product_prices(household_id, product_id, store_id, price, recorded_at) select $1, $2, $3, 1 + g / 1000.0, now() - g * interval '1 hour' from generate_series(1, 1500) g`, [w.hh, p, w.winkel]);
	const t = await w.telefoon();
	await t.laden();
	assert.equal(t.pantry.prices.length, 1500);
	t.storing((v) => (v.pad === 'product_prices' && Number(v.url.searchParams.get('offset')) > 0 ? 500 : undefined));
	await t.pantry.load(true);
	assert.equal(t.pantry.prices.length, 1500);
});

test('verschuift er iets terwijl we ophalen, dan beginnen we opnieuw', async () => {
	const t = await w.telefoon();
	let keer = 0;
	t.storing((v) => {
		// Net na de eerste pagina gooit een huisgenoot een ingrediënt weg dat daar op stond.
		if (v.pad === 'recipe_ingredients' && Number(v.url.searchParams.get('offset')) > 0 && !keer++) w.db.query(`delete from recipe_ingredients where id = (select id from recipe_ingredients order by sort, id limit 1)`);
	});
	await t.laden();
	assert.equal(t.kitchen.ingredients.length, 1199);
	assert.equal(new Set(t.kitchen.ingredients.map((x) => x.id)).size, 1199);
});

test('sterren en restjes komen ook compleet binnen, en blijven staan als ophalen mislukt', async () => {
	await w.sql(`insert into leftovers(household_id, name, portions, until) select $1, 'Bakje ' || g, 1, current_date + 1 from generate_series(1, 1100) g`, [w.hh]);
	await w.sql(`with r as (insert into recipes(household_id, name) select $1, 'Ster ' || g from generate_series(1, 1100) g returning id)
		insert into recipe_ratings(household_id, recipe_id, member_id, rating) select $1, r.id, $2, 5 from r`, [w.hh, w.ik.member]);
	const t = await w.telefoon();
	await t.laden();
	assert.equal(t.kitchen.leftovers.length, 1100);
	assert.equal(t.kitchen.ratings.length, 1100);
	t.storing((v) => (['leftovers', 'recipe_ratings'].includes(v.pad) ? 500 : undefined));
	await t.kitchen.load(true);
	assert.equal(t.kitchen.leftovers.length, 1100);
	assert.equal(t.kitchen.ratings.length, 1100);
});
