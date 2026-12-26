// Sporen, sterren per persoon, apparaten en de gedeelde catalogus. Draaien: npm test
import { before, beforeEach, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { alsGebruiker, database, huishouden, server } from './omgeving.mjs';

let db, mcp, wij, zij, anna, kind, gerecht, pesto;
const rijen = async (sql, p = []) => (await db.query(sql, p)).rows;
const rij = async (sql, p = []) => (await rijen(sql, p))[0];
const als = async (wie, sql, p = []) => (await alsGebruiker(db, wie.user, sql, p)).rows;

before(async () => { db = await database(); mcp = await server(db); });
beforeEach(async () => {
	await db.exec('delete from households; delete from auth.users;');
	wij = await huishouden(db, 1);
	zij = await huishouden(db, 2);
	anna = { user: '33333333-0000-4000-8000-000000000000' };
	await db.query(`insert into auth.users(id, email) values ($1, '3@voorbeeld.nl')`, [anna.user]);
	anna.member = (await rij(`insert into members(household_id, user_id, name) values ($1, $2, 'Anna') returning id`, [wij.hh, anna.user])).id;
	kind = (await rij(`insert into members(household_id, name) values ($1, 'Kind') returning id`, [wij.hh])).id;
	pesto = (await rij(`insert into products(household_id, name, unit, pack, category, allergens, traces) values ($1, 'Pesto', 'g', 190, 'conserven', '{lactose}', '{noten,pinda}') returning id`, [wij.hh])).id;
	gerecht = (await rij(`insert into recipes(household_id, name, rating) values ($1, 'Pasta', 3) returning id`, [wij.hh])).id;
	await db.query(`insert into recipe_ingredients(household_id, recipe_id, product_id, name) values ($1, $2, $3, 'Groene saus')`, [wij.hh, gerecht, pesto]);
	await db.query(`insert into household_settings(household_id, allergies) values ($1, '{pinda}'), ($2, '{}')`, [wij.hh, zij.hh]);
});

describe('sporen', () => {
	test('tellen alleen mee als het huishouden dat wil', async () => {
		assert.deepEqual((await mcp.tool(wij.key, 'gerecht_bekijken', { id: gerecht })).data.past_niet_bij, []);
		await als(wij, 'update household_settings set traces_count = true');
		const r = (await mcp.tool(wij.key, 'gerecht_bekijken', { id: gerecht })).data;
		assert.deepEqual(r.past_niet_bij, ['pinda']);
		assert.deepEqual(r.ingredienten[0].sporen, ['noten', 'pinda']);
	});
	test('de eigen AI ziet sporen ook als ze niet meetellen', async () => {
		assert.deepEqual((await mcp.tool(wij.key, 'voorraad_bekijken')).data[0].sporen, ['noten', 'pinda']);
		assert.match((await mcp.tool(wij.key, 'huishouden')).data.allergenen_uitleg, /sporen/);
	});
	test('alleen bekende allergenen', async () => {
		await assert.rejects(als(wij, `update products set traces = '{lucht}'`), /check constraint/);
	});
});

describe('sterren per persoon', () => {
	const geef = (wie, lid, n) => als(wie, `insert into recipe_ratings(household_id, recipe_id, member_id, rating) values ($1, $2, $3, $4) on conflict (recipe_id, member_id) do update set rating = excluded.rating`, [wij.hh, gerecht, lid, n]);
	const gemiddeld = async () => Number((await rij('select rating from recipes where id = $1', [gerecht])).rating);
	test('het gerecht krijgt het gemiddelde; oude sterren blijven tot iemand zelf kiest', async () => {
		assert.equal(await gemiddeld(), 3);
		await geef(wij, wij.member, 5);
		assert.equal(await gemiddeld(), 5);
		await geef(anna, anna.member, 4);
		await geef(anna, kind, 2);
		assert.equal(await gemiddeld(), 3.7);
		await geef(anna, anna.member, 1);
		assert.equal(await gemiddeld(), 2.7);
		await als(anna, 'delete from recipe_ratings where member_id = $1', [anna.member]);
		assert.equal(await gemiddeld(), 3.5);
		assert.equal((await mcp.tool(wij.key, 'gerechten_zoeken')).data[0].sterren, 3.5);
	});
	test('niet voor een ander met een account, en niet in een ander huishouden', async () => {
		await assert.rejects(geef(wij, anna.member, 1), /row-level security/);
		await geef(anna, anna.member, 5);
		await als(wij, 'delete from recipe_ratings where member_id = $1', [anna.member]);
		assert.equal((await rijen('select 1 from recipe_ratings')).length, 1);
		await assert.rejects(als(zij, `insert into recipe_ratings(household_id, recipe_id, member_id, rating) values ($1, $2, $3, 1)`, [zij.hh, gerecht, zij.member]), /recipe_other_household/);
		assert.equal((await als(zij, 'select 1 from recipe_ratings')).length, 0);
	});
	test('gerecht of lid verwijderen ruimt de sterren op', async () => {
		await geef(wij, wij.member, 5);
		await geef(wij, kind, 1);
		await als(wij, 'select remove_member($1)', [kind]);
		assert.equal(await gemiddeld(), 5);
		await als(wij, 'delete from recipes where id = $1', [gerecht]);
		assert.equal((await rijen('select 1 from recipe_ratings')).length, 0);
	});
});

describe('apparaten', () => {
	test('alleen je eigen apparaten, zonder IP-adres, en uitloggen kan alleen daar', async () => {
		const [a, b] = await Promise.all([wij, zij].map(async (w) => (await rij(`insert into auth.sessions(user_id, user_agent, ip) values ($1, 'Mozilla/5.0 (Android)', '10.0.0.1') returning id`, [w.user])).id));
		await db.exec(`select set_config('request.jwt.claims', '{"session_id":"${a}"}', false)`);
		const s = await als(wij, 'select * from my_sessions()');
		assert.equal(s.length, 1);
		assert.equal(s[0].current, true);
		assert.ok(!('ip' in s[0]));
		await assert.rejects(als(wij, 'select end_session($1)', [b]), /al uitgelogd/);
		await als(zij, 'select end_session($1)', [b]);
		assert.equal((await rijen('select 1 from auth.sessions')).length, 1);
		await db.exec(`select set_config('request.jwt.claims', '', false)`);
	});
});

describe('gedeelde catalogus', () => {
	const product = async (h, naam, code, winkel) => {
		const s = winkel && (await rij('insert into stores(household_id, name) values ($1, $2) returning id', [h.hh, winkel])).id;
		return (await rij(`insert into products(household_id, name, unit, pack, category, barcode, store_id, allergens) values ($1, $2, 'g', 314, 'zuivel', $3, $4, '{lactose}') returning id`, [h.hh, naam, code, s ?? null])).id;
	};
	const aan = (h) => als(h, 'update household_settings set share_products = true');
	test('delen kan alleen als het aanstaat; een ander huishouden vindt het zonder te zien van wie', async () => {
		const kaas = await product(wij, 'Biologische kaas jong', '2352431');
		await assert.rejects(als(wij, 'select catalog_share($1)', [kaas]), /staat uit/);
		await aan(wij);
		await als(wij, 'select catalog_share($1)', [kaas]);
		const [r] = await als(zij, `select * from catalog_lookup('2352431')`);
		assert.equal(r.name, 'Biologische kaas jong');
		assert.deepEqual(Object.keys(r).sort(), ['brand', 'category', 'households', 'name', 'organic', 'pack', 'shop', 'unit']);
		assert.equal((await als(wij, `select * from catalog_lookup('2352431')`)).length, 0);
		await assert.rejects(als(zij, 'select * from catalog_entries'), /permission denied/);
	});
	test('een winkelnummer telt alleen bij dezelfde winkel', async () => {
		await aan(wij);
		await assert.rejects(als(wij, 'select catalog_share($1)', [await product(wij, 'Witlof los', '226299')]), /Kies eerst een winkel/);
		await als(wij, 'select catalog_share($1)', [await product(wij, 'Witlof', '226232', 'AH')]);
		await db.query(`insert into stores(household_id, name) values ($1, 'Lidl')`, [zij.hh]);
		assert.equal((await als(zij, `select * from catalog_lookup('226232')`)).length, 0);
		await db.query(`insert into stores(household_id, name) values ($1, 'Albert Heijn')`, [zij.hh]);
		assert.equal((await als(zij, `select * from catalog_lookup('226232')`))[0].name, 'Witlof');
	});
	test('delen uitzetten haalt alles weg', async () => {
		await aan(wij);
		await als(wij, 'select catalog_share($1)', [await product(wij, 'Kaas', '2352431')]);
		await als(wij, 'update household_settings set share_products = false');
		assert.equal((await rijen('select 1 from catalog_entries')).length, 0);
	});
	test('niet andermans product, en beheer alleen voor de app-maker', async () => {
		await aan(zij);
		await assert.rejects(als(zij, 'select catalog_share($1)', [await product(wij, 'Kaas', '2352431')]), /geen barcode/);
		await assert.rejects(als(wij, 'select * from admin_catalog()'), /not_app_admin/);
	});
});
