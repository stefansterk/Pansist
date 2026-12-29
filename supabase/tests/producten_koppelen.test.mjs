// Producten aanmaken en ingrediënten koppelen via de eigen AI. Draaien: npm test
import { before, beforeEach, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { alsGebruiker, database, huishouden, server } from './omgeving.mjs';
import { validChecksum } from '../../src/lib/barcode.ts';
import { inProductUnit } from '../../src/lib/ingredients.ts';

let db, mcp, wij, zij;
const rij = async (sql, p = []) => (await db.query(sql, p)).rows[0];
const rijen = async (sql, p = []) => (await db.query(sql, p)).rows;
const roep = (naam, args, key = wij.key) => mcp.tool(key, naam, args);
const goed = async (naam, args, key) => { const r = await roep(naam, args, key); assert.equal(r.ok, true, r.fout); return r.data; };
const maak = (producten, meer = {}) => goed('product_toevoegen', { producten: [].concat(producten), ...meer });
const koppel = (koppelingen, meer = {}) => goed('ingredient_koppelen', { koppelingen, ...meer });
const bekijk = (id) => goed('gerecht_bekijken', { id });
const terug = async (tool) => { const c = await rij('select id from ai_changes where tool = $1 and undone_at is null order by created_at desc, ctid desc limit 1', [tool]); return alsGebruiker(db, wij.user, 'select undo_ai_change($1)', [c.id]); };
const product = async (h, naam, x = {}) => (await rij(`insert into products(household_id, name, unit, pack, category, allergens, pieces, brand, barcode) values ($1, $2, $3, $4, $5, $6, $7, $8, $9) returning id`, [h.hh, naam, x.unit ?? 'g', x.pack ?? 500, x.cat ?? 'groente', x.bevat ?? null, x.pieces ?? null, x.merk ?? null, x.code ?? null])).id;
const kern = (l) => l.map((i) => [i.ingredient_id, i.naam, i.hoeveelheid, i.eenheid, i.keuzegroep]);
const KIP = { naam: 'Kipfilet', eenheid: 'g', categorie: 'vlees', dieet: 'vlees', verpakking: 300 };

before(async () => { db = await database(); mcp = await server(db); });
beforeEach(async () => { await db.exec('delete from households; delete from auth.users;'); wij = await huishouden(db, 1); zij = await huishouden(db, 2); await db.query(`insert into stores(household_id, name, kind) values ($1, 'Albert Heijn', 'winkel')`, [wij.hh]); });

describe('product_toevoegen', () => {
	test('nieuw product met alles erop en eraan, voorraad 0', async () => {
		const r = await maak({ naam: '  Volle   yoghurt ', merk: 'Merk', winkel: 'AH', eenheid: 'g', categorie: 'zuivel', dieet: 'vega', verpakking: 1000, stuks_per_verpakking: 4, streepjescode: '8710400 000082', minimum: 500, biologisch: true, bevat: ['lactose'], sporen: ['noten', 'lactose'] });
		assert.deepEqual([r.alleen_gecontroleerd, r.bestond_al, r.overgeslagen], [false, [], []]);
		const { id, let_op, lijkt_op, regel, ...rest } = r.aangemaakt[0];
		assert.deepEqual(rest, { naam: 'Volle yoghurt', merk: 'Merk', streepjescode: '8710400000082', winkel: 'Albert Heijn', categorie: 'zuivel', eenheid: 'g', verpakking: 1000, stuks_per_verpakking: 4, minimum: 500, biologisch: true, volkoren: false, dieet: 'vega', bevat: ['lactose'], sporen: ['noten'], in_huis: 0 });
		assert.match(let_op, /meteen op de boodschappenlijst/);
		const p = await rij('select household_id, created_by from products where id = $1', [id]);
		assert.deepEqual(p, { household_id: wij.hh, created_by: wij.user });
	});
	test('niet opgegeven allergenen blijven null, een lege lijst blijft leeg', async () => {
		const r = await maak([KIP, { ...KIP, naam: 'Rijst', categorie: 'droog', dieet: 'vegan', bevat: [], sporen: [] }]);
		assert.deepEqual(r.aangemaakt.map((p) => [p.bevat, p.sporen]), [[null, null], [[], []]]);
		assert.deepEqual(await rijen('select allergens, whole_grain from products order by name'), [{ allergens: null, whole_grain: null }, { allergens: [], whole_grain: null }]);
	});
	test('dubbele streepjescode: niets aangemaakt, bestaand product terug', async () => {
		const id = await product(wij, 'Cola', { code: '8710400000082' });
		const r = await maak({ naam: 'Iets anders', eenheid: 'ml', categorie: 'drinken', dieet: 'vegan', verpakking: 1000, streepjescode: '08710400000082' });
		assert.deepEqual([r.aangemaakt, r.bestond_al[0].product.id, r.bestond_al[0].product.naam], [[], id, 'Cola']);
		assert.equal((await rijen('select 1 from products')).length, 1);
		assert.equal((await rijen('select 1 from ai_changes')).length, 0);
	});
	test('dezelfde naam en merk bestaat al, ook binnen één lijst; ander merk mag en wordt gemeld', async () => {
		const id = await product(wij, 'Kipfilet', { merk: 'AH' });
		const r = await maak([{ ...KIP, naam: 'KIPFILET ', merk: 'ah' }, { ...KIP, merk: 'Lidl' }, { ...KIP, merk: 'Lidl' }]);
		assert.equal(r.bestond_al[0].product.id, id);
		assert.deepEqual([r.aangemaakt.length, r.bestond_al.length, r.aangemaakt[0].lijkt_op[0].id], [1, 2, id]);
	});
	test('een ander huishouden met dezelfde code of naam staat los', async () => {
		await product(zij, 'Kipfilet', { code: '8710400000082' });
		const r = await maak({ ...KIP, streepjescode: '8710400000082' });
		assert.deepEqual([r.aangemaakt.length, r.aangemaakt[0].lijkt_op], [1, []]);
	});
	test('een foute regel wordt overgeslagen met reden, de goede gaat door', async () => {
		const fout = async (x, re) => { const r = await maak([{ ...KIP, ...x }, { ...KIP, naam: 'Goed' }]); assert.match(r.overgeslagen[0]?.reden ?? 'niets', re, JSON.stringify(x)); assert.equal(r.aangemaakt.length + r.bestond_al.length, 1); };
		await fout({ naam: ' ' }, /naam/);
		await fout({ naam: 'x'.repeat(81) }, /80/);
		await fout({ eenheid: 'kg' }, /st, g of ml/);
		await fout({ categorie: 'fruit' }, /Categorie/);
		await fout({ dieet: undefined }, /dieet/i);
		await fout({ verpakking: undefined }, /verpakking/);
		await fout({ verpakking: 0 }, /hoger dan 0/);
		await fout({ verpakking: '300' }, /getal/);
		await fout({ stuks_per_verpakking: 1 }, /2 tot en met 500/);
		await fout({ eenheid: 'st', verpakking: 4, stuks_per_verpakking: 4 }, /alleen bij g en ml/);
		await fout({ minimum: -1 }, /Minimum/);
		await fout({ biologisch: 'ja' }, /true of false/);
		await fout({ streepjescode: '8710400000083' }, /controlecijfer/);
		await fout({ streepjescode: '123' }, /klopt niet/);
		await fout({ streepjescode: '2112345012348' }, /winkel zelf/);
		await fout({ winkel: 'Jumbo' }, /Onbekende winkel.*Albert Heijn/);
		await fout({ bevat: ['melk'] }, /Bevat mag alleen/);
		await fout({ sporen: 'noten' }, /lijst/);
	});
	test('dieet hoeft niet bij huishoudelijke spullen, en st heeft standaard verpakking 1', async () => {
		const r = await maak([{ naam: 'Afwasmiddel', eenheid: 'st', categorie: 'huishouden' }]);
		assert.equal(r.aangemaakt[0].verpakking, 1);
	});
	test('alleen controleren: zelfde uitkomst, niets opgeslagen en geen id', async () => {
		const r = await maak([KIP, KIP], { alleen_controleren: true });
		assert.deepEqual([r.alleen_gecontroleerd, r.aangemaakt.length, 'id' in r.aangemaakt[0], 'id' in r.bestond_al[0].product], [true, 1, false, false]);
		assert.equal((await rijen('select 1 from products')).length + (await rijen('select 1 from ai_changes')).length, 0);
	});
	test('waarschuwt bij een allergie', async () => {
		await db.query(`insert into household_settings(household_id, allergies) values ($1, '{noten}') on conflict (household_id) do update set allergies = '{noten}'`, [wij.hh]);
		assert.match((await maak({ ...KIP, naam: 'Reep', dieet: 'vega', bevat: ['noten'] })).aangemaakt[0].let_op, /Past niet bij: noten/);
	});
	test('ongedaan maken: alleen als het nergens gebruikt wordt', async () => {
		await maak(KIP);
		await terug('product_toevoegen');
		assert.equal((await rijen('select 1 from products')).length, 0);
		const { id } = (await maak(KIP)).aangemaakt[0];
		await db.query('insert into pantry_batches(household_id, product_id, qty) values ($1, $2, 100)', [wij.hh, id]);
		await assert.rejects(terug('product_toevoegen'), /al in gebruik/);
		await db.exec(`delete from pantry_batches; update products set min_qty = 5`);
		await assert.rejects(terug('product_toevoegen'), /daarna nog gewijzigd/);
	});
	test('de rol alleen lijst en een verkeerde sleutel komen er niet in', async () => {
		await db.query(`update members set role = 'lijst' where id = $1`, [wij.member]);
		for (const t of ['product_toevoegen', 'ingredient_koppelen']) assert.match((await roep(t, {})).fout, /alleen lijst/);
		assert.match((await roep('product_toevoegen', { producten: [KIP] }, `pansist_${'9'.repeat(48)}`)).fout, /sleutel/);
	});
});

describe('koppelen', () => {
	let burger, sla, ijsberg, vreemd;
	beforeEach(async () => {
		ijsberg = await product(wij, 'Ijsbergsla', { unit: 'st', pack: 1 });
		vreemd = await product(zij, 'Ijsbergsla', { unit: 'st', pack: 1 });
		const r = await goed('gerecht_toevoegen', { naam: 'Burger', ingredienten: [{ naam: 'Sla', hoeveelheid: 1, eenheid: 'st' }, { naam: 'Ijsbergsla', hoeveelheid: 2, eenheid: 'st', keuzegroep: 'groen' }, { naam: 'Rucola', hoeveelheid: 50, eenheid: 'g', keuzegroep: 'groen' }] });
		assert.deepEqual([r.ingredienten, r.gekoppeld.map((x) => [x.ingredient, x.product_id]), r.niet_gekoppeld.map((x) => x.ingredient)], [3, [['Ijsbergsla', ijsberg]], ['Sla', 'Rucola']]);
		burger = r.id;
		sla = (await bekijk(burger)).ingredienten[0].ingredient_id;
	});
	const rijtje = (x) => ({ gerecht_id: burger, ingredient_id: sla, ...x });

	test('Sla aan Ijsbergsla koppelen verandert verder niets', async () => {
		const voor = await bekijk(burger);
		const r = await koppel([rijtje({ product_id: ijsberg })]);
		assert.deepEqual([r.gekoppeld[0].ingredient, r.gekoppeld[0].product, r.gekoppeld[0].was, r.gekoppeld[0].let_op], ['Sla', 'Ijsbergsla', null, null]);
		assert.deepEqual(r.gerechten[0].nog_niet_gekoppeld, ['Rucola']);
		const na = await bekijk(burger);
		assert.deepEqual(kern(na.ingredienten), kern(voor.ingredienten));
		assert.deepEqual(na.ingredienten.map((i) => i.product), ['Ijsbergsla', 'Ijsbergsla', null]);
	});
	test('gerecht_id mag ook één keer bovenaan', async () => {
		assert.equal((await koppel([{ ingredient_id: sla, product_id: ijsberg }], { gerecht_id: burger })).gekoppeld.length, 1);
	});
	test('losmaken, en het blijft los bij gerecht_bijwerken', async () => {
		const id = (await bekijk(burger)).ingredienten[1].ingredient_id;
		const r = await koppel([rijtje({ ingredient_id: id, product_id: null })]);
		assert.deepEqual(r.losgemaakt.map((x) => [x.ingredient, x.was]), [['Ijsbergsla', 'Ijsbergsla']]);
		const lijst = (await bekijk(burger)).ingredienten.map(({ naam, hoeveelheid, eenheid, keuzegroep }) => ({ naam, hoeveelheid, eenheid, keuzegroep }));
		const na = await goed('gerecht_bijwerken', { id: burger, ingredienten: lijst });
		assert.equal(na.ingredienten[1].product_id, null, 'er is wel een product met die naam, maar het was bewust los');
	});
	test('een product, gerecht of ingrediënt van een ander huishouden wordt geweigerd', async () => {
		const hun = (await goed('gerecht_toevoegen', { naam: 'Hun', ingredienten: [{ naam: 'Sla' }] }, zij.key)).id;
		const hunSla = (await goed('gerecht_bekijken', { id: hun }, zij.key)).ingredienten[0].ingredient_id;
		const r = await koppel([rijtje({ product_id: vreemd }), { gerecht_id: hun, ingredient_id: hunSla, product_id: ijsberg }, rijtje({ ingredient_id: hunSla, product_id: ijsberg })]);
		assert.deepEqual(r.overgeslagen.map((x) => x.reden.split('.')[0]), ['Onbekend product', 'Gerecht niet gevonden', 'Dit ingrediënt staat niet in dit gerecht']);
		assert.deepEqual([r.gekoppeld, JSON.stringify(r).includes('Hun')], [[], false]);
		for (const x of [{ naam: 'Sla', product_id: vreemd }, { naam: 'Sla', ingredient_id: hunSla }]) assert.equal((await roep('gerecht_bijwerken', { id: burger, ingredienten: [x] })).ok, false);
		assert.equal((await bekijk(burger)).ingredienten.length, 3, 'er is niets half gewijzigd');
	});
	test('overgeslagen met reden: al zo, dubbel, zonder product_id en onzin', async () => {
		await koppel([rijtje({ product_id: ijsberg })]);
		const r = await koppel([rijtje({ product_id: ijsberg }), rijtje({}), 'x', rijtje({ product_id: null }), rijtje({ product_id: ijsberg }), rijtje({ product_id: 'abc' })]);
		assert.deepEqual(r.overgeslagen.map((x) => x.reden.split(/[.,]/)[0]), ['Was al zo gekoppeld', 'Geef een product_id', 'Deze regel is geen koppeling', 'Dit ingrediënt staat al eerder in deze lijst', 'Onbekend product']);
		assert.equal(r.losgemaakt.length, 1);
	});
	test('alleen controleren slaat niets op', async () => {
		const r = await koppel([rijtje({ product_id: ijsberg })], { alleen_controleren: true });
		assert.deepEqual([r.alleen_gecontroleerd, r.gekoppeld.length, r.gerechten[0].nog_niet_gekoppeld], [true, 1, ['Rucola']]);
		assert.equal((await bekijk(burger)).ingredienten[0].product_id, null);
		assert.equal((await rijen(`select 1 from ai_changes where tool = 'ingredient_koppelen'`)).length, 0);
	});
	test('meer gerechten tegelijk; waarschuwt bij een eenheid die niet past, bij een allergie en als het gepland staat', async () => {
		await db.query(`insert into household_settings(household_id, allergies) values ($1, '{selderij}') on conflict (household_id) do update set allergies = '{selderij}'`, [wij.hh]);
		const ui = await product(wij, 'Rode uien', { bevat: ['selderij'] });
		const soep = (await goed('gerecht_toevoegen', { naam: 'Soep', ingredienten: [{ naam: 'Ui', hoeveelheid: 2, eenheid: 'st' }] })).id;
		await goed('week_plannen', { datum: (await goed('huishouden')).vandaag, gerecht_id: soep });
		const uiId = (await bekijk(soep)).ingredienten[0].ingredient_id;
		const r = await koppel([rijtje({ product_id: ijsberg }), { gerecht_id: soep, ingredient_id: uiId, product_id: ui }]);
		assert.match(r.gekoppeld[1].let_op, /2 stuks.*niet om te rekenen naar g.*hoeveel stuks/);
		const s = r.gerechten.find((g) => g.naam === 'Soep');
		assert.deepEqual([s.past_niet_bij, s.gepland_op.length], [['selderij'], 1]);
		await db.query('update products set pieces = 5 where id = $1', [ui]);
		assert.equal((await goed('gerecht_bijwerken', { id: soep, ingredienten: [{ naam: 'Ui', hoeveelheid: 2, eenheid: 'stuks' }] })).gekoppeld[0].let_op, null);
	});
	test('een geplande variant volgt mee als hij door de koppeling anders heet', async () => {
		const [a, b] = [await product(wij, 'Gehakt AH'), await product(wij, 'Gehakt Lidl')];
		const g = (await goed('gerecht_toevoegen', { naam: 'Wraps', ingredienten: [{ naam: 'Gehakt', hoeveelheid: 200, eenheid: 'g', keuzegroep: 'eiwit', product_id: a }, { naam: 'Gehakt', hoeveelheid: 300, eenheid: 'g', keuzegroep: 'eiwit' }] })).id;
		const i = (await bekijk(g)).ingredienten;
		await goed('week_plannen', { datum: (await goed('huishouden')).vandaag, gerecht_id: g, varianten: { eiwit: i[1].variant } });
		await koppel([{ gerecht_id: g, ingredient_id: i[1].ingredient_id, product_id: b }]);
		const keuze = async () => (await rij('select choices from meal_plans where recipe_id = $1', [g])).choices.eiwit;
		assert.equal(await keuze(), 'Gehakt Lidl');
		await terug('ingredient_koppelen');
		assert.equal(await keuze(), i[1].variant);
	});
	test('ongedaan maken zet alleen terug wat deze wijziging deed', async () => {
		const i = (await bekijk(burger)).ingredienten;
		const ruc = await product(wij, 'Rucola zakje');
		await koppel([rijtje({ product_id: ijsberg }), rijtje({ ingredient_id: i[1].ingredient_id, product_id: null })]);
		await db.query('update recipe_ingredients set product_id = $1 where id = $2', [ruc, i[2].ingredient_id]);
		await terug('ingredient_koppelen');
		assert.deepEqual((await bekijk(burger)).ingredienten.map((x) => x.product_id), [null, ijsberg, ruc]);
		await koppel([rijtje({ product_id: ijsberg })]);
		await db.query('update recipe_ingredients set product_id = $1 where id = $2', [ruc, sla]);
		await assert.rejects(terug('ingredient_koppelen'), /daarna al gewijzigd/);
	});
	test('product aanmaken en koppelen, dan alles terug, de nieuwste eerst', async () => {
		const { id } = (await maak({ naam: 'Kropsla', eenheid: 'st', categorie: 'groente', dieet: 'vegan' })).aangemaakt[0];
		await koppel([rijtje({ product_id: id })]);
		await assert.rejects(terug('product_toevoegen'), /gekoppeld aan een ingrediënt van Burger/);
		await terug('ingredient_koppelen');
		await terug('product_toevoegen');
		assert.equal((await rijen('select 1 from products where id = $1', [id])).length, 0);
	});
});

describe('gerecht_bijwerken en koppelingen', () => {
	let g, a, b;
	const lijst = async () => (await bekijk(g)).ingredienten;
	beforeEach(async () => {
		a = await product(wij, 'Philadelphia'); b = await product(wij, 'Prei');
		g = (await goed('gerecht_toevoegen', { naam: 'Pasta', ingredienten: [{ naam: 'Roomkaas', hoeveelheid: 100, eenheid: 'g', product_id: a }, { naam: 'Prei', hoeveelheid: 200, eenheid: 'g', product_id: null }, { naam: 'Zout' }] })).id;
	});
	test('null bij toevoegen koppelt ook niet op naam', async () => assert.deepEqual((await lijst()).map((i) => i.product_id), [a, null, null]));
	test('zonder product_id blijven koppelingen en id-s staan', async () => {
		const voor = await lijst();
		const na = await goed('gerecht_bijwerken', { id: g, ingredienten: [{ naam: 'zout' }, { naam: 'roomkaas', hoeveelheid: 150, eenheid: 'g' }, { naam: 'Prei', hoeveelheid: 200, eenheid: 'g' }, { naam: 'Philadelphia', hoeveelheid: 1, eenheid: 'pak' }] });
		assert.deepEqual(na.ingredienten.map((i) => [i.ingredient_id === (voor.find((v) => v.naam.toLowerCase() === i.naam.toLowerCase())?.ingredient_id), i.product_id]), [[true, null], [true, a], [true, null], [false, a]]);
		assert.deepEqual([na.gekoppeld.length, na.niet_gekoppeld.map((x) => x.ingredient)], [2, ['zout', 'Prei']]);
	});
	test('met ingredient_id mag de naam veranderen en blijft de koppeling', async () => {
		const [r] = await lijst();
		const na = await goed('gerecht_bijwerken', { id: g, ingredienten: [{ ingredient_id: r.ingredient_id, naam: 'Verse kaas', hoeveelheid: 100, eenheid: 'g' }] });
		assert.deepEqual([na.ingredienten.length, na.ingredienten[0].ingredient_id, na.ingredienten[0].product_id], [1, r.ingredient_id, a]);
		assert.match((await roep('gerecht_bijwerken', { id: g, ingredienten: [{ ingredient_id: r.ingredient_id, naam: 'A' }, { ingredient_id: r.ingredient_id, naam: 'B' }] })).fout, /twee keer/);
	});
	test('null maakt los, een id koppelt', async () => {
		const na = await goed('gerecht_bijwerken', { id: g, ingredienten: [{ naam: 'Roomkaas', product_id: null }, { naam: 'Prei', product_id: b }] });
		assert.deepEqual(na.ingredienten.map((i) => i.product_id), [null, b]);
	});
	test('een wijziging van alleen de koppeling is terug te draaien; los blijft los', async () => {
		const zelfde = (await lijst()).map(({ naam, hoeveelheid, eenheid }) => ({ naam, hoeveelheid, eenheid }));
		await goed('gerecht_bijwerken', { id: g, ingredienten: [{ ...zelfde[0], product_id: null }, ...zelfde.slice(1)] });
		await terug('gerecht_bijwerken');
		assert.deepEqual((await lijst()).map((i) => i.product_id), [a, null, null]);
		await goed('gerecht_bijwerken', { id: g, ingredienten: zelfde.slice(0, 1) });
		await terug('gerecht_bijwerken');
		assert.deepEqual((await lijst()).map((i) => i.product_id), [a, null, null]);
	});
	test('zelfde naam twee keer: ieder houdt zijn eigen product, ook in een andere volgorde', async () => {
		const x = (await goed('gerecht_toevoegen', { naam: 'Twee', ingredienten: [{ naam: 'Kaas', product_id: a, hoeveelheid: 1 }, { naam: 'Kaas', product_id: b, hoeveelheid: 2 }] })).id;
		const v = (await bekijk(x)).ingredienten;
		const na = await goed('gerecht_bijwerken', { id: x, ingredienten: [{ naam: 'Kaas', product_id: b, hoeveelheid: 5 }, { naam: 'Kaas', ingredient_id: v[0].ingredient_id, hoeveelheid: 6 }] });
		assert.deepEqual(na.ingredienten.map((i) => [i.ingredient_id, i.product_id, i.hoeveelheid]), [[v[1].ingredient_id, b, 5], [v[0].ingredient_id, a, 6]]);
		assert.match((await roep('gerecht_bijwerken', { id: x, ingredienten: [{ naam: 'Kaas' }] })).fout, /ingredient_id/);
	});
});

test('controlecijfer en omrekenen: de database zegt hetzelfde als de app', async () => {
	for (const c of ['8710400000082', '8710400000083', '96385074', '96385075', '036000291452', '18710400000089', '12', '', 'abcdefgh', '1234567890']) assert.equal((await rij('select private.valid_barcode($1) x', [c])).x, validChecksum(c), c);
	for (const p of [{ unit: 'g', pack: 500, pieces: null }, { unit: 'g', pack: 500, pieces: 4 }, { unit: 'st', pack: 1, pieces: null }, { unit: 'ml', pack: 1000, pieces: null }, { unit: 'g', pack: 500, pieces: null, spoon_g: 7.5 }, { unit: 'ml', pack: 125, pieces: null, spoon_g: 9 }, { unit: 'st', pack: 6, pieces: null, spoon_g: 9 }])
		for (const u of [null, 'st', 'stuks', 'g', 'gram', 'kg', 'ml', 'l', 'dl', 'el', 'EL', 'eetl', 'eetlepel', 'eetlepels', 'tl', 'theel', 'theelepel', 'theelepels', 'lepel', 'pak', 'zakje', 'blikjes', 'tenen', 'teen', 'plakjes', 'bosje', 'bakje'])
			assert.equal((await rij(`select private.unit_fits(2, $1, jsonb_populate_record(null::products, $2)) x`, [u, JSON.stringify(p)])).x, inProductUnit(2, u, p) !== null, `${u} / ${p.unit} ${p.pieces} ${p.spoon_g}`);
	assert.deepEqual([inProductUnit(1.5, 'kg', { unit: 'g', pack: 500 }), inProductUnit(1, 'zakje', { unit: 'g', pack: 35 }), inProductUnit(2, 'tenen', { unit: 'st', pack: 1 })], [1500, 35, 0.2]);
});

test('gram per eetlepel: mag leeg, anders meer dan 0 en hooguit 50; unit_fits blijft afgeschermd', async () => {
	const p = (await rij(`insert into products(household_id, name, unit, pack, category) select id, 'Bloem voor lepels', 'g', 1000, 'kruiden' from households limit 1 returning id, spoon_g`));
	assert.equal(p.spoon_g, null);
	for (const n of [0.1, 7.5, 50]) assert.equal(Number((await rij('update products set spoon_g = $2 where id = $1 returning spoon_g', [p.id, n])).spoon_g), n);
	for (const n of [0, -1, 50.1]) await assert.rejects(rij('update products set spoon_g = $2 where id = $1 returning 1', [p.id, n]), /products_spoon_g_check/);
	assert.equal((await rij(`select proacl::text a from pg_proc where proname = 'unit_fits'`)).a, '{postgres=X/postgres}');
	await rij('delete from products where id = $1 returning 1', [p.id]);
});
