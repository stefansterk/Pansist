// Gerechten wijzigen en verwijderen via de eigen AI. Draaien: npm run test:mcp
import { before, beforeEach, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { alsGebruiker, database, huishouden, server } from './omgeving.mjs';

let db, mcp, wij, zij, pasta, producten;
const rij = async (sql, p = []) => (await db.query(sql, p)).rows[0];
const rijen = async (sql, p = []) => (await db.query(sql, p)).rows;
/** Alles van een gerecht: de rij zelf, de ingrediënten (met id) en de planning. */
const stand = async (id) => ({
	gerecht: await rij('select * from recipes where id = $1', [id]),
	ingredienten: await rijen('select * from recipe_ingredients where recipe_id = $1 order by sort', [id]),
	planning: await rijen('select * from meal_plans where recipe_id = $1 order by date, meal', [id])
});
const bijwerken = (args, key = wij.key) => mcp.tool(key, 'gerecht_bijwerken', args);
const verwijderen = (id, key = wij.key) => mcp.tool(key, 'gerecht_verwijderen', { id });
const plan = (dag, meer = {}) => {
	const v = { meal: 'diner', recipe_id: pasta, cooked_at: null, skipped: false, servings: null, choices: null, ...meer };
	return rij(`insert into meal_plans(household_id, date, meal, kind, recipe_id, cooked_at, skipped, servings, choices)
		values ($1, (now() at time zone 'Europe/Amsterdam')::date + $2::int, $3, 'recept', $4, $5, $6, $7, $8) returning id, date`, [wij.hh, dag, v.meal, v.recipe_id, v.cooked_at, v.skipped, v.servings, v.choices && JSON.stringify(v.choices)]);
};

before(async () => {
	db = await database();
	wij = await huishouden(db, 1);
	zij = await huishouden(db, 2);
	mcp = await server(db);
	producten = {};
	for (const [n, hh] of [['Spaghetti', wij.hh], ['Tomaten', wij.hh], ['Tofu', wij.hh], ['Philadelphia', wij.hh], ['Tofu', zij.hh]]) {
		const p = await rij(`insert into products(household_id, name, unit, pack, category) values ($1, $2, 'g', 500, 'droog') returning id`, [hh, n]);
		if (hh === wij.hh) producten[n] = p.id;
	}
});

beforeEach(async () => {
	await db.exec('delete from meal_plans; delete from recipes;');
	const r = await mcp.tool(wij.key, 'gerecht_toevoegen', {
		naam: 'Pasta', personen: 4, minuten: 25, soort: 'diner', stappen: 'Koken\nEten', bron: 'https://voorbeeld.nl/pasta',
		ingredienten: [
			{ naam: 'spaghetti', hoeveelheid: 400, eenheid: 'g' },
			{ naam: 'Roomkaas', hoeveelheid: 100, eenheid: 'g' },
			{ naam: 'Tofu', hoeveelheid: 200, eenheid: 'g', keuzegroep: 'eiwit' },
			{ naam: 'Kip', hoeveelheid: 200, eenheid: 'g', keuzegroep: 'eiwit' }
		]
	});
	pasta = r.data.id;
	// Zelf gekoppeld in de app, favoriet en sterren
	await db.query(`update recipe_ingredients set product_id = $1 where recipe_id = $2 and name = 'Roomkaas'`, [producten.Philadelphia, pasta]);
	await db.query(`update recipes set favorite = true, rating = 4, base = 'pasta' where id = $1`, [pasta]);
});

describe('gerecht_bijwerken', () => {
	test('één veld wijzigen laat de rest intact', async () => {
		await plan(-20, { cooked_at: new Date().toISOString() });
		await plan(2, { choices: { eiwit: 'Kip' } });
		const voor = await stand(pasta);
		const r = await bijwerken({ id: pasta, minuten: 30 });
		assert.equal(r.ok, true, r.fout);
		const na = await stand(pasta);
		assert.equal(na.gerecht.prep_minutes, 30);
		const zonder = ({ prep_minutes, updated_at, ...x }) => x;
		assert.deepEqual(zonder(na.gerecht), zonder(voor.gerecht));
		assert.deepEqual(na.ingredienten, voor.ingredienten);
		assert.deepEqual(na.planning, voor.planning);
		assert.equal(na.gerecht.favorite, true);
		assert.equal(Number(na.gerecht.rating), 4);
		const [z] = (await mcp.tool(wij.key, 'gerechten_zoeken')).data;
		assert.equal(z.laatst_gegeten, voor.planning[0].date.toISOString().slice(0, 10));
	});

	test('elk los veld is te wijzigen en de rest blijft staan', async () => {
		const nieuw = { naam: 'Nieuwe pasta', soort: 'lunch', personen: 2, minuten: 10, stappen: 'Anders', bron: 'http://a.nl' };
		for (const [veld, waarde] of Object.entries(nieuw)) {
			const voor = (await mcp.tool(wij.key, 'gerecht_bekijken', { id: pasta })).data;
			const na = (await bijwerken({ id: pasta, [veld]: waarde })).data;
			assert.deepEqual(na, { ...voor, [veld]: waarde }, veld);
		}
	});

	test('null maakt een optioneel veld leeg', async () => {
		const { data } = await bijwerken({ id: pasta, minuten: null, stappen: null, bron: null });
		assert.deepEqual([data.minuten, data.stappen, data.bron], [null, null, null]);
		assert.equal(data.ingredienten.length, 4);
		assert.deepEqual((await bijwerken({ id: pasta, ingredienten: null })).data.ingredienten, []);
	});

	test('ingrediëntenlijst vervangen, met koppeling aan de voorraad en keuzegroep', async () => {
		const r = await bijwerken({ id: pasta, ingredienten: [
			{ naam: 'TOMATEN', hoeveelheid: 300, eenheid: 'g' },
			{ naam: 'roomkaas', hoeveelheid: 50, eenheid: 'g' },
			{ naam: 'Tofu', hoeveelheid: 250, eenheid: 'g', keuzegroep: 'eiwit' },
			{ naam: 'Zalm', hoeveelheid: 250, eenheid: 'g', keuzegroep: 'eiwit' },
			{ naam: 'zout' }
		] });
		assert.equal(r.ok, true, r.fout);
		const { ingredienten } = await stand(pasta);
		assert.deepEqual(ingredienten.map((i) => [i.name, i.qty && Number(i.qty), i.unit, i.choice, i.product_id]), [
			['TOMATEN', 300, 'g', null, producten.Tomaten],
			['roomkaas', 50, 'g', null, producten.Philadelphia], // zelfgelegde koppeling blijft
			['Tofu', 250, 'g', 'eiwit', producten.Tofu], // van ons, niet van het andere huishouden
			['Zalm', 250, 'g', 'eiwit', null],
			['zout', null, null, null, null]
		]);
	});

	test('het antwoord heeft de vorm van gerecht_bekijken', async () => {
		const na = (await bijwerken({ id: pasta, naam: 'Pasta rood' })).data;
		assert.deepEqual(na, (await mcp.tool(wij.key, 'gerecht_bekijken', { id: pasta })).data);
		assert.deepEqual(Object.keys(na).sort(), ['bron', 'dieet', 'id', 'ingredienten', 'minuten', 'naam', 'past_niet_bij', 'personen', 'soort', 'stappen']);
	});

	const fout = {
		'lege naam': [{ naam: ' ' }, /naam mag niet leeg/],
		'naam null': [{ naam: null }, /naam mag niet leeg/],
		'te lange naam': [{ naam: 'x'.repeat(101) }, /100 tekens/],
		'onbekende soort': [{ soort: 'fiets' }, /Soort moet/],
		'te veel personen': [{ personen: 51 }, /1 tot en met 50/],
		'personen null': [{ personen: null }, /1 tot en met 50/],
		'minuten als tekst': [{ minuten: 'tien' }, /1 tot en met 1440/],
		'bron zonder link': [{ bron: 'oma' }, /http/],
		'te veel ingrediënten': [{ ingredienten: Array.from({ length: 61 }, () => ({ naam: 'ui' })) }, /hooguit 60/],
		'ingrediënt zonder naam': [{ ingredienten: [{ naam: 'ui' }, { hoeveelheid: 2 }] }, /Ingrediënt 2 heeft geen naam/],
		'hoeveelheid als tekst': [{ ingredienten: [{ naam: 'ui', hoeveelheid: 'veel' }] }, /hoeveelheid van ui/],
		'geen enkel veld': [{}, /minstens één veld/]
	};
	for (const [naam, [args, melding]] of Object.entries(fout))
		test(`mislukt en verandert niets: ${naam}`, async () => {
			await plan(1, { choices: { eiwit: 'Tofu' } });
			const voor = await stand(pasta);
			// Ook een geldige wijziging in dezelfde aanroep mag niet blijven hangen.
			const r = await bijwerken({ id: pasta, ...(Object.keys(args).length ? { stappen: 'Mag niet blijven' } : {}), ...args });
			assert.equal(r.ok, false);
			assert.match(r.fout, melding);
			assert.deepEqual(await stand(pasta), voor);
		});

	test('een fout halverwege het opslaan draait alles terug', async () => {
		const voor = await stand(pasta);
		await db.exec(`create function private.test_stuk() returns trigger language plpgsql as $$ begin if new.name = 'boem' then raise exception 'stuk'; end if; return new; end $$;
			create trigger test_stuk before insert on recipe_ingredients for each row execute function private.test_stuk();`);
		try {
			const r = await bijwerken({ id: pasta, naam: 'Half', ingredienten: [{ naam: 'ui' }, { naam: 'boem' }] });
			assert.deepEqual([r.ok, r.fout], [false, 'stuk']);
			assert.deepEqual(await stand(pasta), voor);
		} finally {
			await db.exec('drop function private.test_stuk() cascade');
		}
	});
});

describe('planning en boodschappenlijst na een wijziging', () => {
	// De app rekent de lijst uit: hoeveelheid × geplande porties ÷ personen, per gekoppeld product.
	const nodig = async (product) => Number((await rij(`select coalesce(sum(i.qty * p.servings / r.servings), 0) n from meal_plans p join recipes r on r.id = p.recipe_id join recipe_ingredients i on i.recipe_id = r.id where i.product_id = $1 and p.cooked_at is null`, [product])).n);

	test('nieuwe ingrediënten tellen mee, oude niet meer', async () => {
		await plan(1, { servings: 4 });
		assert.equal(await nodig(producten.Spaghetti), 400);
		await bijwerken({ id: pasta, ingredienten: [{ naam: 'Tomaten', hoeveelheid: 600, eenheid: 'g' }] });
		assert.deepEqual([await nodig(producten.Spaghetti), await nodig(producten.Tomaten)], [0, 600]);
	});

	test('bakken: twee keer blijft twee keer als het aantal personen verandert', async () => {
		await bijwerken({ id: pasta, soort: 'bakken' });
		await plan(2, { meal: 'bakken', servings: 8 });
		await plan(-10, { meal: 'bakken', servings: 4, cooked_at: new Date().toISOString() });
		await bijwerken({ id: pasta, personen: 6 });
		const { planning } = await stand(pasta);
		assert.deepEqual(planning.map((p) => p.servings), [4, 12]); // gekookt blijft zoals het was
		assert.equal(await nodig(producten.Spaghetti), 800);
	});

	test('een variant die niet meer bestaat verdwijnt uit de komende planning', async () => {
		await plan(1, { choices: { eiwit: 'Kip' } });
		await plan(3, { choices: { eiwit: 'Tofu' } });
		await plan(-5, { choices: { eiwit: 'Kip' }, cooked_at: new Date().toISOString() });
		await bijwerken({ id: pasta, ingredienten: [{ naam: 'Tofu', keuzegroep: 'eiwit' }, { naam: 'Zalm', keuzegroep: 'eiwit' }] });
		assert.deepEqual((await stand(pasta)).planning.map((p) => p.choices), [{ eiwit: 'Kip' }, null, { eiwit: 'Tofu' }]);
	});
});

describe('gerecht_verwijderen', () => {
	test('gepland gerecht wordt niet verwijderd en noemt de dagen', async () => {
		const a = await plan(0);
		await plan(9, { meal: 'lunch' });
		const voor = await stand(pasta);
		const r = await verwijderen(pasta);
		assert.equal(r.ok, false);
		assert.match(r.fout, /^Pasta staat nog gepland op /);
		assert.ok(r.fout.includes(a.date.toLocaleDateString('nl-NL', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' })), r.fout);
		assert.match(r.fout, /\(lunch\)/);
		assert.deepEqual(await stand(pasta), voor);
	});

	test('eerder deze week gepland en nog open telt ook', async () => {
		const maandag = await rij(`select date_trunc('week', now() at time zone 'Europe/Amsterdam')::date - (now() at time zone 'Europe/Amsterdam')::date n`);
		await plan(maandag.n);
		assert.equal((await verwijderen(pasta)).ok, false);
		await db.exec('delete from meal_plans');
		await plan(maandag.n - 1);
		assert.equal((await verwijderen(pasta)).ok, true);
	});

	test('verdwijnt uit de lijsten, geschiedenis blijft, terugzetten kan', async () => {
		await plan(-3, { cooked_at: new Date().toISOString() });
		const voor = await stand(pasta);
		const r = await verwijderen(pasta);
		assert.equal(r.ok, true, r.fout);
		assert.deepEqual([r.data.verwijderd, r.data.naam], [true, 'Pasta']);
		const na = await stand(pasta);
		assert.deepEqual(na.planning, voor.planning);
		assert.deepEqual(na.ingredienten, voor.ingredienten);
		assert.deepEqual((await mcp.tool(wij.key, 'gerechten_zoeken')).data, []);
		for (const [tool, args] of [['gerecht_bekijken', {}], ['gerecht_bijwerken', { naam: 'x' }], ['gerecht_verwijderen', {}]])
			assert.match((await mcp.tool(wij.key, tool, { id: pasta, ...args })).fout, /Gerecht niet gevonden/, tool);
		const dag = new Date(Date.now() + 86400000).toISOString().slice(0, 10);
		assert.match((await mcp.tool(wij.key, 'week_plannen', { datum: dag, gerecht_id: pasta })).fout, /Gerecht niet gevonden/);
		await alsGebruiker(db, wij.user, 'update recipes set archived_at = null where id = $1', [pasta]);
		assert.equal((await mcp.tool(wij.key, 'gerechten_zoeken')).data.length, 1);
	});
});

describe('toegang', () => {
	test('een ander huishouden kan niets wijzigen, verwijderen of bekijken', async () => {
		const voor = await stand(pasta);
		for (const r of [await bijwerken({ id: pasta, naam: 'Gekaapt' }, zij.key), await verwijderen(pasta, zij.key), await mcp.tool(zij.key, 'gerecht_bekijken', { id: pasta })]) {
			assert.equal(r.ok, false);
			assert.match(r.fout, /Gerecht niet gevonden/);
		}
		assert.deepEqual(await stand(pasta), voor);
	});

	test('ook de databaseregels (RLS) houden een ander huishouden tegen', async () => {
		const voor = await stand(pasta);
		for (const sql of [`update recipes set name = 'Gekaapt', archived_at = now() where id = $1`, 'delete from recipes where id = $1', 'delete from recipe_ingredients where recipe_id = $1'])
			assert.equal((await alsGebruiker(db, zij.user, sql, [pasta])).affectedRows, 0, sql);
		assert.deepEqual((await alsGebruiker(db, zij.user, 'select id from recipes where id = $1', [pasta])).rows, []);
		assert.deepEqual(await stand(pasta), voor);
	});

	test('de hulpfuncties zijn niet rechtstreeks aan te roepen', async () => {
		await assert.rejects(alsGebruiker(db, zij.user, `select private.mcp_update_recipe($1, $2)`, [wij.hh, JSON.stringify({ id: pasta, naam: 'x' })]), /permission denied/);
		await assert.rejects(alsGebruiker(db, zij.user, `select private.mcp_delete_recipe($1, $2)`, [wij.hh, JSON.stringify({ id: pasta })]), /permission denied/);
	});

	test('onbekend, ongeldig of ontbrekend id geeft een Nederlandse melding', async () => {
		for (const id of ['00000000-0000-4000-8000-000000000000', 'pasta', '', null, undefined])
			for (const r of [await bijwerken({ id, naam: 'x' }), await verwijderen(id)]) assert.match(r.fout, /^Gerecht niet gevonden/, String(id));
	});

	test('ongeldige sleutel', async () => {
		assert.match((await bijwerken({ id: pasta, naam: 'x' }, `pansist_${'9'.repeat(48)}`)).fout, /sleutel/);
	});
});

describe('server', () => {
	test('beide tools staan in de lijst en zijn als wijzigend gemarkeerd', async () => {
		const { tools } = await mcp.rpc(wij.key, 'tools/list');
		const t = (n) => tools.find((x) => x.name === n);
		assert.equal(t('gerecht_verwijderen').annotations.destructiveHint, true);
		assert.deepEqual(t('gerecht_verwijderen').inputSchema.required, ['id']);
		assert.deepEqual(t('gerecht_bijwerken').inputSchema.required, ['id']);
		assert.match(t('gerecht_bijwerken').description, /vervangt de HELE bestaande lijst/);
		const nieuw = t('gerecht_toevoegen').inputSchema.properties.ingredienten;
		assert.deepEqual(t('gerecht_bijwerken').inputSchema.properties.ingredienten.items, nieuw.items);
		assert.equal(t('gerecht_bijwerken').inputSchema.properties.ingredienten.maxItems, nieuw.maxItems);
	});

	test('bereiding: bij toevoegen en bijwerken dezelfde opbouw', async () => {
		const { tools } = await mcp.rpc(wij.key, 'tools/list');
		const stappen = (n) => tools.find((x) => x.name === n).inputSchema.properties.stappen;
		const tekst = stappen('gerecht_toevoegen').description;
		assert.match(tekst, /^Bereiding, één stap per regel, zonder nummering\./);
		assert.match(tekst, /'⏱ 10 min', hooguit één per stap/);
		assert.match(tekst, /'↳ na 4 en 8'/);
		assert.match(tekst, /'↳ meteen'/);
		assert.equal(stappen('gerecht_bijwerken').description, `${tekst} Vervangt de hele bereiding. Null maakt het leeg.`);
		assert.deepEqual(stappen('gerecht_bijwerken').type, ['string', 'null']);
	});

	test('de instructies vragen om akkoord', async () => {
		const { instructions } = await mcp.rpc(wij.key, 'initialize', {});
		assert.match(instructions, /Wijzig of verwijder een gerecht nooit zonder uitdrukkelijk akkoord/);
	});
});
