// Gewone prijzen van een kassabon via de eigen AI. Draaien: npm test
import { before, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { alsGebruiker, database, huishouden, server } from './omgeving.mjs';

let db, mcp, wij, zij;
const rijen = async (sql, p = []) => (await db.query(sql, p)).rows;
const rij = async (sql, p = []) => (await rijen(sql, p))[0];
const als = async (wie, sql, p = []) => (await alsGebruiker(db, wie.user, sql, p)).rows;
const dag = async (n) => (await rij(`select to_char((now() at time zone 'Europe/Amsterdam')::date + $1::int, 'YYYY-MM-DD') d`, [n])).d;
const aantal = async (t) => (await rij(`select count(*)::int n from ${t}`)).n;
const prijzen = async () => (await rijen(`select *, to_char(recorded_at at time zone 'Europe/Amsterdam', 'YYYY-MM-DD') dag from product_prices order by recorded_at desc`)).map((x) => ({ ...x, price: Number(x.price) }));
const ai = async (args, wie = wij) => {
	const r = await mcp.tool(wie.key, 'prijzen_opslaan', args);
	assert.equal(r.ok, true, r.fout);
	return r.data;
};
const fout = async (args) => {
	const r = await mcp.tool(wij.key, 'prijzen_opslaan', args);
	assert.equal(r.ok, false, JSON.stringify(r.data));
	return r.fout;
};
const zet = (prijs, rest = {}, regel = {}) => ai({ winkel: 'AH', prijzen: [{ product_id: wij.kaas, prijs, ...regel }], ...rest });
const wijzigingen = () => rijen('select * from ai_changes order by created_at desc');
const terug = (id, wie = wij) => als(wie, 'select undo_ai_change($1)', [id]);

before(async () => { db = await database(); mcp = await server(db); });
beforeEach(async () => {
	await db.exec('delete from households; delete from auth.users;');
	wij = await huishouden(db, 1);
	zij = await huishouden(db, 2);
	for (const h of [wij, zij]) {
		h.ah = (await rij(`insert into stores(household_id, name, sort) values ($1, 'Albert Heijn', 1) returning id`, [h.hh])).id;
		h.kaas = (await rij(`insert into products(household_id, name, brand, unit, pack, category, store_id) values ($1, 'Jonge kaas', 'AH', 'g', 400, 'zuivel', $2) returning id`, [h.hh, h.ah])).id;
		h.melk = (await rij(`insert into products(household_id, name, unit, pack, category) values ($1, 'Melk', 'ml', 1000, 'zuivel') returning id`, [h.hh])).id;
	}
});

test('een bon: gewone prijzen bij de goede winkel, met wie en wanneer', async () => {
	const r = await ai({ winkel: 'AH', datum: await dag(-2), prijzen: [{ product_id: wij.kaas, prijs: 4.99 }, { product_id: wij.melk, prijs: '1,19' }] });
	assert.deepEqual([r.winkel, r.datum, r.toegevoegd.length, r.overgeslagen.length, r.toegevoegd[0].verpakking], ['Albert Heijn', await dag(-2), 2, 0, 400]);
	const p = await prijzen();
	assert.deepEqual(p.map((x) => [x.store_id, x.is_offer, x.organic, x.offer_until, x.dag, x.recorded_by]), Array(2).fill([wij.ah, false, false, null, await dag(-2), wij.user]));
	assert.deepEqual(p.map((x) => x.price).sort(), [1.19, 4.99]);
	assert.equal(await aantal('ai_changes'), 2);
});

test('dezelfde bon nog een keer: niets dubbel en geen extra wijziging', async () => {
	await zet(4.99);
	const r = await zet(4.99);
	assert.deepEqual([r.toegevoegd.length, r.bijgewerkt[0].was_al_zo, await aantal('product_prices'), await aantal('ai_changes')], [0, true, 1, 1]);
});

test('dezelfde dag een andere prijs: bijwerken, en terug naar de vorige', async () => {
	await zet(4.99);
	const r = await zet(4.79);
	assert.deepEqual([r.bijgewerkt[0].was_al_zo, Number(r.bijgewerkt[0].vorige_prijs), await aantal('product_prices')], [false, 4.99, 1]);
	const [laatst, eerst] = await wijzigingen();
	await assert.rejects(terug(eerst.id), /daarna nog gewijzigd/);
	await terug(laatst.id);
	assert.equal((await prijzen())[0].price, 4.99);
	await terug(eerst.id);
	assert.equal(await aantal('product_prices'), 0);
});

test('een oudere bon vervangt een nieuwere prijs niet', async () => {
	await zet(4.99);
	const r = await zet(4.49, { datum: await dag(-10) });
	assert.deepEqual([r.toegevoegd.length, r.toegevoegd[0].nieuwere_prijs], [1, true]);
	assert.deepEqual((await prijzen()).map((x) => x.price), [4.99, 4.49]);
});

test('een aanbieding blijft staan en telt niet als vorige prijs', async () => {
	await db.query(`insert into product_prices(household_id, product_id, store_id, price, is_offer, offer_until) values ($1, $2, $3, 2, true, current_date + 3)`, [wij.hh, wij.kaas, wij.ah]);
	const r = await zet(4.99);
	assert.equal('vorige_prijs' in r.toegevoegd[0], false);
	assert.deepEqual((await prijzen()).map((x) => [x.price, x.is_offer]).sort(), [[2, true], [4.99, false]]);
});

test('een prijs die veel afwijkt krijgt een waarschuwing', async () => {
	await zet(4.99, { datum: await dag(-7) });
	assert.match((await zet(9.98)).toegevoegd[0].let_op, /één verpakking/);
	await db.exec('delete from product_prices where price > 5');
	assert.equal('let_op' in (await zet(5.29)).toegevoegd[0], false);
});

test('foute regels met reden, de goede gaan door', async () => {
	const r = await ai({ winkel: 'AH', prijzen: [{ product_id: zij.kaas, prijs: 1 }, { product_id: wij.kaas, prijs: 0 }, { product_id: wij.kaas, prijs: 'gratis' }, { product_id: wij.kaas, prijs: 4.99 }, { product_id: wij.kaas, prijs: 5 }, 'x'] });
	assert.deepEqual(r.overgeslagen.map((x) => x.regel), [1, 2, 3, 5, 6]);
	assert.match(r.overgeslagen[0].reden, /Onbekend product/);
	assert.match(r.overgeslagen[3].reden, /al eerder/);
	assert.deepEqual((await prijzen()).map((x) => x.price), [4.99]);
	assert.equal(await aantal(`products where household_id = '${wij.hh}'`), 2);
});

test('foute winkel, datum of lijst: niets opgeslagen', async () => {
	assert.match(await fout({ winkel: 'Jumbo', prijzen: [{ product_id: wij.kaas, prijs: 1 }] }), /Wel bekend: Albert Heijn/);
	for (const [d, re] of [[await dag(1), /toekomst/], [await dag(-91), /90 dagen/], ['28-12-2026', /JJJJ-MM-DD/], ['2026-02-31', /JJJJ-MM-DD/]]) assert.match(await fout({ winkel: 'AH', datum: d, prijzen: [{ product_id: wij.kaas, prijs: 1 }] }), re);
	assert.match(await fout({ winkel: 'AH', prijzen: [] }), /1 tot 100/);
	assert.deepEqual([await aantal('product_prices'), await aantal('ai_changes'), await aantal('stores')], [0, 0, 2]);
});

test('alleen controleren: wel de uitkomst, niets opgeslagen', async () => {
	const r = await zet(4.99, { alleen_controleren: true });
	assert.deepEqual([r.alleen_gecontroleerd, r.toegevoegd.length, await aantal('product_prices'), await aantal('ai_changes')], [true, 1, 0, 0]);
});

test('een ander huishouden kan het niet terugdraaien, en de hulpfuncties zijn niet los aan te roepen', async () => {
	await zet(4.99);
	const [c] = await wijzigingen();
	await assert.rejects(terug(c.id, zij));
	assert.equal(await aantal('product_prices'), 1);
	const r = await rijen(`select p.proname, has_function_privilege('anon', p.oid, 'execute') a, has_function_privilege('authenticated', p.oid, 'execute') b from pg_proc p where p.proname in ('mcp_save_prices', 'undo_price')`);
	assert.deepEqual(r.map((x) => [x.a, x.b]), [[false, false], [false, false]]);
});

test('een gewijzigde of verwijderde prijs wordt niet teruggedraaid', async () => {
	await zet(4.99);
	const [c] = await wijzigingen();
	await db.exec('update product_prices set price = 6');
	await assert.rejects(terug(c.id), /daarna nog gewijzigd/);
	await db.exec('delete from product_prices');
	await assert.rejects(terug(c.id), /al niet meer/);
});
