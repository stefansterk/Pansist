// Eigen AI: restjes, en kiezen tussen varianten met dezelfde naam. Draaien: npm test
import { before, beforeEach, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { alsGebruiker, database, huishouden, server } from './omgeving.mjs';
import { optionLabels } from '../../src/lib/variants.ts';
import { fmtIngredientQty } from '../../src/lib/ingredients.ts';

let db, mcp, wij, zij;
const rijen = async (sql, p = []) => (await db.query(sql, p)).rows;
const rij = async (sql, p = []) => (await rijen(sql, p))[0];
const als = async (wie, sql, p = []) => (await alsGebruiker(db, wie.user, sql, p)).rows;
const dag = async (n) => (await rij(`select to_char((now() at time zone 'Europe/Amsterdam')::date + $1::int, 'YYYY-MM-DD') d`, [n])).d;
const ai = async (naam, args = {}, wie = wij) => { const r = await mcp.tool(wie.key, naam, args); assert.equal(r.ok, true, r.fout); return r.data; };
const fout = async (naam, args, wie = wij) => { const r = await mcp.tool(wie.key, naam, args); assert.equal(r.ok, false, JSON.stringify(r.data)); return r.fout; };
const laatste = () => rij('select * from ai_changes order by created_at desc limit 1');
const terug = async () => als(wij, 'select undo_ai_change($1)', [(await laatste()).id]);
const plan = async (n) => rij(`select *, date::text dag from meal_plans where date = $1 and meal = 'diner'`, [await dag(n)]);
const soep = (x = {}) => ai('restjes_toevoegen', { naam: 'Soep van de buren', porties: 2, plek: 'vriezer', ...x });

before(async () => { db = await database(); mcp = await server(db); });
beforeEach(async () => {
	await db.exec('delete from households; delete from auth.users;');
	wij = await huishouden(db, 1);
	zij = await huishouden(db, 2);
	const p = async (naam, hh = wij.hh) => (await rij(`insert into products(household_id, name, unit, pack, category) values ($1, $2, 'g', 200, 'vlees') returning id`, [hh, naam])).id;
	wij.ah = await p('Rulgehakt (AH)');
	wij.lidl = await p('Rulgehakt (Lidl)');
	zij.kip = await p('Kip', zij.hh);
	wij.wraps = (await rij(`insert into recipes(household_id, name, servings) values ($1, 'Wraps', 2) returning id`, [wij.hh])).id;
	const ing = (n, naam, prod, keuze, qty = 175) => db.query(`insert into recipe_ingredients(household_id, recipe_id, product_id, name, qty, unit, choice, sort) values ($1, $2, $3, $4, $5, 'g', $6, $7)`, [wij.hh, wij.wraps, prod, naam, qty, keuze, n]);
	await ing(0, 'Wraps', null, null);
	await ing(1, 'Vega rulgehakt', wij.ah, 'eiwit');
	await ing(2, 'vega rulgehakt', wij.lidl, 'eiwit', 200);
	await ing(3, 'Kip', null, 'eiwit');
});

describe('varianten', () => {
	test('gerecht_bekijken noemt de variant, met het product erbij', async () => {
		const i = (await ai('gerecht_bekijken', { id: wij.wraps })).ingredienten;
		assert.deepEqual(i.map((x) => x.variant), [undefined, 'Rulgehakt (AH)', 'Rulgehakt (Lidl)', 'Kip']);
		assert.deepEqual([i[2].product_id, i[2].product, i[0].product_id], [wij.lidl, 'Rulgehakt (Lidl)', null]);
	});
	test('kiezen op variant, op product_id en op een naam die maar één keer voorkomt', async () => {
		for (const [v, goed] of [['rulgehakt (lidl)', 'Rulgehakt (Lidl)'], [wij.ah, 'Rulgehakt (AH)'], ['kip', 'Kip']]) {
			await ai('week_plannen', { datum: await dag(2), gerecht_id: wij.wraps, varianten: { eiwit: v }, overschrijven: true });
			assert.deepEqual((await plan(2)).choices, { eiwit: goed });
		}
	});
	test('onduidelijk of onbekend: niets gepland, wel de keuzes', async () => {
		const a = { datum: await dag(2), gerecht_id: wij.wraps };
		assert.match(await fout('week_plannen', { ...a, varianten: { eiwit: 'Vega rulgehakt' } }), /zijn er meer.*Rulgehakt \(AH\), Rulgehakt \(Lidl\), Kip/);
		assert.match(await fout('week_plannen', { ...a, varianten: { eiwit: 'tofu' } }), /Onbekende variant "tofu"/);
		assert.match(await fout('week_plannen', { ...a, varianten: { saus: 'rood' } }), /geen keuzegroep "saus". Wel: eiwit/);
		assert.equal(await plan(2), undefined);
		await ai('week_plannen', a);
		assert.equal((await plan(2)).choices, null);
	});
	test('ook bij een lunch blijft de keuze bewaard', async () => {
		await ai('week_plannen', { datum: await dag(2), maaltijd: 'lunch', gerecht_id: wij.wraps, varianten: { eiwit: 'Kip' } });
		assert.deepEqual((await rij(`select choices from meal_plans where meal = 'lunch'`)).choices, { eiwit: 'Kip' });
	});
	test('een keuze op product overleeft een wijziging van het gerecht', async () => {
		await ai('week_plannen', { datum: await dag(2), gerecht_id: wij.wraps, varianten: { eiwit: 'Rulgehakt (Lidl)' } });
		const i = (await ai('gerecht_bekijken', { id: wij.wraps })).ingredienten;
		await ai('gerecht_bijwerken', { id: wij.wraps, ingredienten: [...i, { naam: 'Sla' }] });
		assert.deepEqual((await plan(2)).choices, { eiwit: 'Rulgehakt (Lidl)' });
	});
	test('de namen zijn dezelfde als in de app', async () => {
		const namen = ['Kaas', 'kaas ', 'Kip'];
		const prod = [null, wij.ah, wij.lidl];
		for (let n = 0; n < 60; n++) {
			const o = Array.from({ length: 2 + (n % 4) }, (_, i) => ({ name: namen[(n * 7 + i * i) % 3], pid: prod[(n + i * 5) % 3], qty: [null, 100, 1500, 0.5, 100][(n * 3 + i) % 5], unit: ['g', 'st', 'ml', null][(n + i) % 4] }));
			await db.query('delete from recipe_ingredients where recipe_id = $1', [wij.wraps]);
			for (const [i, x] of o.entries()) await db.query(`insert into recipe_ingredients(household_id, recipe_id, product_id, name, qty, unit, choice, sort) values ($1, $2, $3, $4, $5, $6, 'k', $7)`, [wij.hh, wij.wraps, x.pid, x.name, x.qty, x.unit, i]);
			const sql = (await rijen(`select l.label from private.option_labels($1) l join recipe_ingredients i on i.id = l.id order by i.sort`, [wij.wraps])).map((x) => x.label);
			assert.deepEqual(sql, optionLabels(o.map((x) => ({ ...x, product: x.pid === wij.ah ? 'Rulgehakt (AH)' : x.pid ? 'Rulgehakt (Lidl)' : undefined }))));
		}
		for (const [q, u] of [[1500, 'g'], [0.25, 'st'], [12.5, 'ml'], [1000, 'ml'], [1234, 'el'], [2, null], [999.999, 'g'], [1.005, 'el']]) assert.equal((await rij('select private.qty_text($1, $2) t', [q, u])).t, fmtIngredientQty(q, u), `${q} ${u}`);
	});
});

describe('koppeling met de voorraad', () => {
	const links = async () => (await rijen('select product_id from recipe_ingredients where recipe_id = $1 and name ilike $2 order by sort', [wij.wraps, '%rulgehakt%'])).map((x) => x.product_id);
	const lijst = async () => (await ai('gerecht_bekijken', { id: wij.wraps })).ingredienten.map(({ naam, hoeveelheid, eenheid, keuzegroep }) => ({ naam, hoeveelheid, eenheid, keuzegroep }));
	test('twee met dezelfde naam houden elk hun eigen product, ook na terugdraaien', async () => {
		await ai('gerecht_bijwerken', { id: wij.wraps, ingredienten: [...(await lijst()), { naam: 'Sla' }] });
		assert.deepEqual(await links(), [wij.ah, wij.lidl]);
		await terug();
		assert.deepEqual(await links(), [wij.ah, wij.lidl]);
	});
	test('één ervan weg: alleen met product_id, dan blijft de goede over', async () => {
		const zonder = (await lijst()).filter((_, i) => i !== 1);
		assert.match(await fout('gerecht_bijwerken', { id: wij.wraps, ingredienten: zonder }), /product_id/);
		assert.deepEqual(await links(), [wij.ah, wij.lidl]);
		await ai('gerecht_bijwerken', { id: wij.wraps, ingredienten: zonder.map((x) => (x.naam === 'vega rulgehakt' ? { ...x, product_id: wij.lidl } : x)) });
		assert.deepEqual(await links(), [wij.lidl]);
		await terug();
		assert.deepEqual(await links(), [wij.ah, wij.lidl]);
	});
	test('een product van een ander huishouden kan niet', async () => {
		assert.match(await fout('gerecht_toevoegen', { naam: 'Kip', ingredienten: [{ naam: 'Kip', product_id: zij.kip }] }), /niet gevonden/);
		assert.equal((await rij('select count(*)::int n from recipes')).n, 1);
	});
});

describe('restjes', () => {
	test('toevoegen, bekijken en terugdraaien', async () => {
		const r = await soep();
		assert.deepEqual([r.goed_tot, r.let_op], [await dag(90), null]);
		await soep({ naam: 'wraps', plek: 'koelkast', porties: 1 });
		const l = await ai('restjes_bekijken');
		assert.deepEqual(l.map((x) => [x.naam, x.porties, x.plek, x.goed_tot, x.gerecht_id, x.past_niet_bij, x.gepland_op]), [['wraps', 1, 'koelkast', await dag(3), wij.wraps, [], null], ['Soep van de buren', 2, 'vriezer', await dag(90), null, null, null]]);
		assert.deepEqual(await ai('restjes_bekijken', {}, zij), []);
		await terug();
		assert.equal((await ai('restjes_bekijken')).length, 1);
	});
	test('bij allergieën: de app weet niet wat erin zit', async () => {
		await db.query(`insert into household_settings(household_id, allergies) values ($1, '{noten}') on conflict (household_id) do update set allergies = excluded.allergies`, [wij.hh]);
		assert.match((await soep()).let_op, /niet voor allergieën/);
		assert.equal((await soep({ naam: 'Wraps' })).let_op, null);
	});
	test('foute invoer: niets opgeslagen', async () => {
		for (const [x, re] of [[{ naam: ' ' }, /Wat voor restjes/], [{ porties: 0 }, /Porties/], [{ porties: 1.5 }, /Porties/], [{ plek: 'kelder' }, /Plek/], [{ goed_tot: await dag(-1) }, /al voorbij/], [{ goed_tot: '31-12-2026' }, /JJJJ/], [{ goed_tot: '2027-02-30' }, /JJJJ/], [{ gerecht_id: 'x' }, /./]]) assert.match(await fout('restjes_toevoegen', { naam: 'Soep', porties: 2, plek: 'vriezer', ...x }), re);
		assert.deepEqual([(await rij('select count(*)::int n from leftovers')).n, (await rij('select count(*)::int n from ai_changes')).n], [0, 0]);
	});
	test('inplannen: naam erbij, niet dubbel, niet over datum, en terug te draaien', async () => {
		const { id } = await soep({ goed_tot: await dag(4) });
		const r = await ai('week_plannen', { datum: await dag(2), restjes_id: id });
		assert.deepEqual([r.soort, r.restjes, r.porties], ['restjes', 'Soep van de buren', 2]);
		const p = await plan(2);
		assert.deepEqual([p.kind, p.leftover_id, p.note, p.recipe_id], ['restjes', id, 'Soep van de buren', null]);
		assert.equal((await ai('restjes_bekijken'))[0].gepland_op, await dag(2));
		assert.equal((await ai('week_bekijken', { van: await dag(2), dagen: 1 }))[0].restjes_id, id);
		assert.match(await fout('week_plannen', { datum: await dag(3), restjes_id: id }), /al gepland op/);
		assert.match(await fout('week_plannen', { datum: await dag(5), restjes_id: id }), /goed tot en met/);
		assert.match(await fout('week_plannen', { datum: await dag(1), restjes_id: id }, zij), /niet gevonden/);
		const eerst = await rij(`select id from ai_changes where tool = 'restjes_toevoegen'`);
		await assert.rejects(als(wij, 'select undo_ai_change($1)', [eerst.id]), /staan gepland/);
		await terug();
		assert.equal(await plan(2), undefined);
		await als(wij, 'select undo_ai_change($1)', [eerst.id]);
		assert.equal((await ai('restjes_bekijken')).length, 0);
	});
	test('over een ander plan heen, en dat komt weer terug', async () => {
		const { id } = await soep();
		await ai('week_plannen', { datum: await dag(2), restjes_id: id });
		await ai('week_plannen', { datum: await dag(2), gerecht_id: wij.wraps, overschrijven: true });
		assert.equal((await plan(2)).leftover_id, null);
		await terug();
		const p = await plan(2);
		assert.deepEqual([p.kind, p.leftover_id, p.note], ['restjes', id, 'Soep van de buren']);
		await ai('week_plannen', { datum: await dag(3), soort: 'restjes' });
		assert.deepEqual([(await plan(3)).leftover_id, (await plan(3)).note], [null, null]);
	});
	test('daarna zelf aangepast: niet terugdraaien', async () => {
		await soep();
		await db.exec('update leftovers set portions = 1');
		await assert.rejects(terug(), /daarna nog gewijzigd/);
	});
	test('de hulpfuncties zijn niet los aan te roepen', async () => {
		const r = await rijen(`select proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'private' and proname in ('qty_text','option_labels','pick_choices','link_key','recipe_links','leftover_state','mcp_leftovers','mcp_add_leftover','mcp_leftover_for','undo_leftover') and (has_function_privilege('anon', p.oid, 'execute') or has_function_privilege('authenticated', p.oid, 'execute'))`);
		assert.deepEqual(r, []);
	});
});
