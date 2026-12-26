// Wat de eigen AI veranderde, en ongedaan maken. Draaien: npm run test:mcp
import { before, beforeEach, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { alsGebruiker, database, huishouden, server } from './omgeving.mjs';

let db, mcp, wij, zij, pasta, producten;
const rij = async (sql, p = []) => (await db.query(sql, p)).rows[0];
const rijen = async (sql, p = []) => (await db.query(sql, p)).rows;
const ai = async (naam, args) => {
	const r = await mcp.tool(wij.key, naam, args);
	assert.equal(r.ok, true, r.fout);
	return r.data;
};
const laatste = () => rij('select * from ai_changes order by created_at desc limit 1');
const terug = (id, wie = wij) => alsGebruiker(db, wie.user, 'select undo_ai_change($1)', [id]);
const terugLaatste = async () => terug((await laatste()).id);
const dag = async (n) => (await rij(`select to_char((now() at time zone 'Europe/Amsterdam')::date + $1::int, 'YYYY-MM-DD') d`, [n])).d;
const gerecht = async () => {
	const { updated_at, ...g } = await rij('select * from recipes where id = $1', [pasta]);
	return { g, i: await rijen('select product_id, name, qty, unit, sort, choice from recipe_ingredients where recipe_id = $1 order by sort', [pasta]) };
};
const plannen = async () => (await rijen('select * from meal_plans order by date, meal')).map(({ updated_at, ...p }) => p);

before(async () => {
	db = await database();
	wij = await huishouden(db, 1);
	zij = await huishouden(db, 2);
	mcp = await server(db);
	producten = {};
	for (const n of ['Spaghetti', 'Tofu', 'Philadelphia']) producten[n] = (await rij(`insert into products(household_id, name, unit, pack, category) values ($1, $2, 'g', 500, 'droog') returning id`, [wij.hh, n])).id;
});
beforeEach(async () => {
	await db.exec('delete from meal_plans; delete from recipes; delete from shopping_items;');
	pasta = (await ai('gerecht_toevoegen', {
		naam: 'Pasta', personen: 4, minuten: 25, stappen: 'Koken\nEten',
		ingredienten: [{ naam: 'spaghetti', hoeveelheid: 400, eenheid: 'g' }, { naam: 'Roomkaas', hoeveelheid: 100, eenheid: 'g' }, { naam: 'Tofu', hoeveelheid: 200, eenheid: 'g', keuzegroep: 'eiwit' }, { naam: 'Kip', hoeveelheid: 200, eenheid: 'g', keuzegroep: 'eiwit' }]
	})).id;
	await db.query(`update recipe_ingredients set product_id = $1 where recipe_id = $2 and name = 'Roomkaas'`, [producten.Philadelphia, pasta]);
	await db.query('update recipes set favorite = true, rating = 4 where id = $1', [pasta]);
	await db.exec('delete from ai_changes');
});

describe('vastleggen', () => {
	test('alle vijf schrijvende tools komen in het overzicht, met wie en welke app', async () => {
		const nieuw = await ai('gerecht_toevoegen', { naam: 'Soep' });
		await ai('gerecht_bijwerken', { id: pasta, minuten: 30 });
		await ai('week_plannen', { datum: await dag(1), gerecht_id: pasta });
		await ai('week_plannen', { datum: await dag(1), gerecht_id: pasta, maaltijd: 'lunch' });
		await ai('boodschap_toevoegen', { naam: 'Melk', hoeveelheid: 2, eenheid: 'pak' });
		await ai('gerecht_verwijderen', { id: nieuw.id });
		const r = await rijen('select tool, title, app, member_id, household_id from ai_changes order by created_at');
		assert.deepEqual(r.map((x) => `${x.tool}:${x.title}`), ['gerecht_toevoegen:Soep', 'gerecht_bijwerken:Pasta', 'week_plannen:Pasta', 'week_plannen:Pasta', 'boodschap_toevoegen:Melk', 'gerecht_verwijderen:Soep']);
		assert.ok(r.every((x) => x.app === 'test' && x.member_id === wij.member && x.household_id === wij.hh));
	});
	test('lezen, mislukken en niets veranderen komt er niet in', async () => {
		await ai('gerechten_zoeken', {});
		await ai('gerecht_bekijken', { id: pasta });
		await ai('gerecht_bijwerken', { id: pasta, minuten: 25 });
		assert.equal((await mcp.tool(wij.key, 'gerecht_bijwerken', { id: pasta, naam: '' })).ok, false);
		assert.equal((await rij('select count(*)::int n from ai_changes')).n, 0);
	});
	test('na 90 dagen verdwijnt een oude regel', async () => {
		await ai('gerecht_bijwerken', { id: pasta, minuten: 30 });
		await db.exec(`update ai_changes set created_at = now() - interval '91 days'`);
		await ai('gerecht_bijwerken', { id: pasta, minuten: 35 });
		assert.equal((await rij('select count(*)::int n from ai_changes')).n, 1);
	});
});

describe('gerecht ongedaan maken', () => {
	test('een wijziging van alles komt precies terug, ook koppelingen', async () => {
		const voor = await gerecht();
		await ai('gerecht_bijwerken', { id: pasta, naam: 'Rijst', soort: 'lunch', personen: 2, minuten: null, stappen: null, bron: 'https://voorbeeld.nl', ingredienten: [{ naam: 'Rijst', hoeveelheid: 300, eenheid: 'g' }] });
		await terugLaatste();
		assert.deepEqual(await gerecht(), voor);
		const c = await laatste();
		assert.ok(c.undone_at);
		assert.equal(c.undone_by, wij.member);
	});
	test('de gekozen variant in de planning komt ook terug', async () => {
		await ai('week_plannen', { datum: await dag(2), gerecht_id: pasta, varianten: { eiwit: 'Kip' } });
		await ai('gerecht_bijwerken', { id: pasta, ingredienten: [{ naam: 'Tofu', hoeveelheid: 200, keuzegroep: 'eiwit' }, { naam: 'Tempeh', hoeveelheid: 200, keuzegroep: 'eiwit' }] });
		assert.equal((await plannen())[0].choices, null);
		await terugLaatste();
		assert.deepEqual((await plannen())[0].choices, { eiwit: 'Kip' });
	});
	test('bakken blijft 2 keer als het aantal personen wordt teruggezet', async () => {
		await db.query(`insert into meal_plans(household_id, date, meal, kind, recipe_id, servings) values ($1, $2, 'bakken', 'recept', $3, 8)`, [wij.hh, await dag(1), pasta]);
		await ai('gerecht_bijwerken', { id: pasta, personen: 6 });
		assert.equal((await plannen())[0].servings, 12);
		await terugLaatste();
		assert.equal((await plannen())[0].servings, 8);
	});
	test('wat iemand daarna zelf aanpaste, blijft staan', async () => {
		await ai('gerecht_bijwerken', { id: pasta, minuten: 30 });
		await db.query(`update recipes set name = 'Pasta van oma', favorite = false where id = $1`, [pasta]);
		await terugLaatste();
		const { g } = await gerecht();
		assert.equal(g.name, 'Pasta van oma');
		assert.equal(g.favorite, false);
		assert.equal(g.prep_minutes, 25);
	});
	test('een later gewijzigd veld wordt niet overschreven', async () => {
		await ai('gerecht_bijwerken', { id: pasta, minuten: 30, stappen: 'Anders' });
		await db.query('update recipes set prep_minutes = 45 where id = $1', [pasta]);
		const voor = await gerecht();
		await assert.rejects(terugLaatste(), /daarna nog gewijzigd \(tijd\)/);
		assert.deepEqual(await gerecht(), voor);
		assert.equal((await laatste()).undone_at, null);
	});
	test('twee wijzigingen op rij: eerst de laatste, dan de eerste', async () => {
		await ai('gerecht_bijwerken', { id: pasta, minuten: 30 });
		const eerste = (await laatste()).id;
		await ai('gerecht_bijwerken', { id: pasta, minuten: 40 });
		await assert.rejects(terug(eerste), /daarna nog gewijzigd/);
		await terugLaatste();
		await terug(eerste);
		assert.equal((await gerecht()).g.prep_minutes, 25);
	});
	test('een gewist product geeft geen fout; het ingrediënt komt zonder koppeling terug', async () => {
		const p = (await rij(`insert into products(household_id, name, unit, pack, category) values ($1, 'Tijdelijk', 'g', 1, 'droog') returning id`, [wij.hh])).id;
		await db.query(`update recipe_ingredients set product_id = $1 where recipe_id = $2 and name = 'Kip'`, [p, pasta]);
		await ai('gerecht_bijwerken', { id: pasta, ingredienten: [] });
		await db.query('delete from products where id = $1', [p]);
		await terugLaatste();
		const { i } = await gerecht();
		assert.deepEqual(i.map((x) => [x.name, x.product_id]), [['spaghetti', producten.Spaghetti], ['Roomkaas', producten.Philadelphia], ['Tofu', producten.Tofu], ['Kip', null]]);
	});
	test('een lange lijst uit de app komt helemaal terug', async () => {
		await db.query(`insert into recipe_ingredients(household_id, recipe_id, name, sort) select $1, $2, 'extra ' || n, 10 + n from generate_series(1, 70) n`, [wij.hh, pasta]);
		await ai('gerecht_bijwerken', { id: pasta, ingredienten: [] });
		await terugLaatste();
		assert.equal((await gerecht()).i.length, 74);
	});
	test('verwijderd komt terug, toegevoegd gaat weg', async () => {
		await ai('gerecht_verwijderen', { id: pasta });
		await terugLaatste();
		assert.equal((await gerecht()).g.archived_at, null);
		const nieuw = await ai('gerecht_toevoegen', { naam: 'Soep' });
		const c = await laatste();
		await ai('week_plannen', { datum: await dag(1), gerecht_id: nieuw.id });
		await assert.rejects(terug(c.id), /staat nog gepland/);
		await terugLaatste();
		await terug(c.id);
		assert.ok((await rij('select archived_at from recipes where id = $1', [nieuw.id])).archived_at);
	});
});

describe('planning en boodschappen ongedaan maken', () => {
	test('een lege dag wordt weer leeg, een vervangen dag komt precies terug', async () => {
		await ai('week_plannen', { datum: await dag(1), gerecht_id: pasta });
		await terugLaatste();
		assert.equal((await plannen()).length, 0);
		await db.query(`insert into meal_plans(household_id, date, kind, recipe_id, note, cooks, guests, servings, extra_portions, choices) values ($1, $2, 'recept', $3, 'oma komt', $4, 2, 6, 1, '{"eiwit":"Kip"}')`, [wij.hh, await dag(2), pasta, [wij.member]]);
		const voor = await plannen();
		await ai('week_plannen', { datum: await dag(2), soort: 'uit', overschrijven: true });
		assert.equal((await laatste()).title, 'Uit eten');
		await terugLaatste();
		assert.deepEqual(await plannen(), voor);
	});
	test('een dag die daarna is veranderd of gekookt, blijft staan', async () => {
		await ai('week_plannen', { datum: await dag(1), gerecht_id: pasta });
		await db.exec(`update meal_plans set note = 'lekker'`);
		await assert.rejects(terugLaatste(), /daarna nog gewijzigd/);
		await db.exec('update meal_plans set note = null, cooked_at = now()');
		await assert.rejects(terugLaatste(), /al gekookt/);
		assert.equal((await plannen()).length, 1);
	});
	test('vorige gerecht intussen verwijderd: duidelijke melding', async () => {
		const soep = await ai('gerecht_toevoegen', { naam: 'Soep' });
		await ai('week_plannen', { datum: await dag(1), gerecht_id: soep.id });
		await ai('week_plannen', { datum: await dag(1), gerecht_id: pasta, overschrijven: true });
		const c = await laatste();
		await ai('gerecht_verwijderen', { id: soep.id });
		await assert.rejects(terug(c.id), /Het vorige gerecht \(Soep\) is intussen verwijderd/);
	});
	test('boodschap: van de lijst, maar niet als hij al gehaald is', async () => {
		await ai('boodschap_toevoegen', { naam: 'Melk' });
		await terugLaatste();
		assert.equal((await rijen('select 1 from shopping_items')).length, 0);
		await ai('boodschap_toevoegen', { naam: 'Brood' });
		await db.exec('update shopping_items set checked_at = now()');
		await assert.rejects(terugLaatste(), /al gehaald/);
	});
});

describe('toegang', () => {
	test('een ander huishouden ziet niets en kan niets terugdraaien', async () => {
		await ai('gerecht_bijwerken', { id: pasta, minuten: 30 });
		const c = await laatste();
		assert.equal((await alsGebruiker(db, zij.user, 'select * from ai_changes')).rows.length, 0);
		assert.equal((await alsGebruiker(db, wij.user, 'select * from ai_changes')).rows.length, 1);
		await assert.rejects(terug(c.id, zij), /niet gevonden/);
		assert.equal((await gerecht()).g.prep_minutes, 30);
	});
	test('twee keer terugdraaien kan niet, en zelf schrijven in het overzicht ook niet', async () => {
		await ai('gerecht_bijwerken', { id: pasta, minuten: 30 });
		const c = await laatste();
		await terug(c.id);
		await assert.rejects(terug(c.id), /al ongedaan/);
		await assert.rejects(alsGebruiker(db, wij.user, `update ai_changes set before = '{}'`), /permission denied/);
		await assert.rejects(alsGebruiker(db, wij.user, 'delete from ai_changes'), /permission denied/);
		await assert.rejects(alsGebruiker(db, wij.user, 'select private.recipe_state($1)', [pasta]), /permission denied/);
		await db.exec('set role anon');
		await assert.rejects(db.query('select undo_ai_change($1)', [c.id]), /permission denied/).finally(() => db.exec('reset role'));
	});
});
