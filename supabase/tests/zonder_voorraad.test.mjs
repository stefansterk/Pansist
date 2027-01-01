// Zelf kiezen hoe je Pansist gebruikt: zonder voorraad gaat er bij kopen en koken niets bij of af. Draaien: npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { alsGebruiker, database, huishouden } from './omgeving.mjs';

const db = await database();
const a = await huishouden(db, 1);
const b = await huishouden(db, 2);
const one = async (sql, p) => (await db.query(sql, p)).rows[0];
const oppas = { user: (await one(`insert into auth.users(email) values ('oppas@voorbeeld.nl') returning id`)).id };
await db.query(`insert into members(household_id, user_id, name, role) values ($1, $2, 'Oppas', 'lijst')`, [a.hh, oppas.user]);
const product = async (hh = a.hh, v = {}) => (await one(`insert into products(household_id, name, unit, pack) values ($1, 'Rijst', 'g', $2) returning id`, [hh, v.pack ?? 500])).id;
const partij = (p, qty, hh = a.hh) => db.query('insert into pantry_batches(household_id, product_id, qty) values ($1, $2, $3)', [hh, p, qty]);
const voorraad = async (p) => Number((await one('select coalesce(sum(qty), 0) as n from pantry_batches where product_id = $1', [p])).n);
const stand = (mode, hh = a.hh) => db.query('insert into household_settings(household_id, use_mode) values ($1, $2) on conflict (household_id) do update set use_mode = $2', [hh, mode]);
const roep = async (wie, naam, args = {}) => {
	const k = Object.keys(args);
	return (await alsGebruiker(db, wie.user, `select public.${naam}(${k.map((n, i) => `${n} => $${i + 1}`)}) as r`, Object.values(args).map((x) => (x && typeof x === 'object' ? JSON.stringify(x) : x)))).rows[0].r;
};
const plan = async (hh = a.hh) => (await one(`insert into meal_plans(household_id, date, meal, kind) values ($1, current_date, 'lunch', 'recept') returning id`, [hh])).id;
const regel = (id) => one('select * from shopping_items where id = $1', [id]);

test('bestaande huishoudens blijven op alles staan, ook zonder instellingen', async () => {
	const p = await product();
	await roep(a, 'buy_item', { p_id: randomUUID(), p_product: p, p_qty: 500 });
	assert.equal(await voorraad(p), 500);
	assert.equal((await one('select no_stock from shopping_items where product_id = $1', [p])).no_stock, false);
});

for (const mode of ['koken', 'boodschappen'])
	test(`${mode}: kopen, afvinken en koken laten de voorraad met rust`, async () => {
		await stand('alles');
		const p = await product();
		await partij(p, 800);
		await stand(mode);
		await roep(a, 'buy_item', { p_id: randomUUID(), p_product: p, p_qty: 500 });
		const own = (await one(`insert into shopping_items(household_id, product_id, name, qty, source) values ($1, $2, 'Rijst', 500, 'handmatig') returning id`, [a.hh, p])).id;
		const meals = [{ plan: randomUUID(), key: p, qty: 300 }];
		const { items } = await roep(a, 'check_items', { p_items: [{ id: own, set: { meals } }] });
		assert.deepEqual(items[0].meals, meals);
		const m = await plan();
		const { plans } = await roep(a, 'cook_meals', { p_meals: [{ id: m, uses: [{ product_id: p, qty: 200 }] }] });
		assert.ok(plans[0].cooked_at);
		assert.equal(plans[0].used, null);
		assert.equal(await voorraad(p), 800);
		// Terugzetten haalt er ook niets af, ook niet als de voorraad intussen weer aan staat.
		await stand('alles');
		await roep(a, 'uncheck_item', { p_id: own });
		await roep(a, 'uncook_meals', { p_ids: [m] }).catch(() => {});
		assert.equal(await voorraad(p), 800);
		assert.equal((await regel(own)).no_stock, false);
	});

test('prijzen staan standaard aan; uitzetten geldt alleen voor het eigen huishouden', async () => {
	await stand('alles');
	await stand('alles', b.hh);
	const prijzen = async (hh) => (await one('select show_prices from household_settings where household_id = $1', [hh])).show_prices;
	assert.equal(await prijzen(a.hh), true);
	await alsGebruiker(db, a.user, 'update household_settings set show_prices = false where household_id = $1', [a.hh]);
	await alsGebruiker(db, a.user, 'update household_settings set show_prices = false where household_id = $1', [b.hh]);
	assert.deepEqual([await prijzen(a.hh), await prijzen(b.hh)], [false, true]);
	// Wie alleen de lijst mag gebruiken, kiest dit niet voor de rest.
	await alsGebruiker(db, oppas.user, 'update household_settings set show_prices = true where household_id = $1', [a.hh]);
	assert.equal(await prijzen(a.hh), false);
});

test('gekocht met voorraad en teruggezet blijft werken zoals altijd', async () => {
	await stand('alles');
	const p = await product();
	const id = randomUUID();
	await roep(a, 'buy_item', { p_id: id, p_product: p, p_qty: 500 });
	await roep(a, 'uncheck_item', { p_id: id });
	assert.equal(await voorraad(p), 0);
	assert.equal(await regel(id), undefined);
});

test('kopen voor een gerecht: ook zonder product, één keer, en terug te zetten', async () => {
	await stand('boodschappen');
	for (const wie of [a, oppas]) {
		const id = randomUUID();
		const meals = [{ plan: randomUUID(), key: 'n:ui|', qty: 2 }];
		const args = { p_id: id, p_line: { product_id: null, name: ' Ui ', qty: 2, unit: null, source: 'auto', meals } };
		await roep(wie, 'buy_for_meals', args);
		const { items } = await roep(wie, 'buy_for_meals', args);
		assert.equal(items.length, 1);
		const r = await regel(id);
		assert.deepEqual([r.name, r.product_id, Number(r.qty), r.source, r.no_stock], ['Ui', null, 2, 'auto', true]);
		assert.deepEqual(r.meals, meals);
		assert.deepEqual((await roep(wie, 'uncheck_item', { p_id: id })).removed, [id]);
		assert.equal(await regel(id), undefined);
		// Komt dezelfde tik door slecht bereik later nog eens binnen, dan telt hij niet meer.
		assert.deepEqual((await roep(wie, 'buy_for_meals', args)).removed, [id]);
		assert.equal(await regel(id), undefined);
	}
});

test('heb ik al: staat niet bij de aankopen, en gaat bij terugzetten helemaal weg', async () => {
	await stand('boodschappen');
	const p = await product();
	const id = randomUUID();
	await roep(a, 'buy_for_meals', { p_id: id, p_line: { product_id: p, qty: 300, source: 'thuis', meals: [] } });
	assert.equal((await regel(id)).source, 'thuis');
	assert.deepEqual((await roep(a, 'uncheck_item', { p_id: id })).removed, [id]);
});

test('zette iemand de voorraad intussen aan, dan komt een wachtende aankoop er gewoon bij', async () => {
	await stand('alles');
	const p = await product();
	const id = randomUUID();
	await roep(a, 'buy_for_meals', { p_id: id, p_line: { product_id: p, qty: 500, meals: [] } });
	await roep(a, 'buy_for_meals', { p_id: randomUUID(), p_line: { product_id: p, qty: 100, source: 'thuis', meals: [] } });
	assert.equal(await voorraad(p), 500);
	await roep(a, 'uncheck_item', { p_id: id });
	assert.equal(await voorraad(p), 0);
});

test('een deel van een eigen regel: de rest blijft staan', async () => {
	await stand('boodschappen');
	const p = await product();
	const own = (await one(`insert into shopping_items(household_id, product_id, name, qty, source) values ($1, $2, 'Rijst', 1000, 'handmatig') returning id`, [a.hh, p])).id;
	await roep(a, 'buy_for_meals', { p_id: randomUUID(), p_line: { product_id: p, qty: 500, source: 'handmatig', from: own, meals: [] } });
	assert.equal(Number((await regel(own)).qty), 500);
});

test('alleen je eigen huishouden', async () => {
	await stand('boodschappen');
	const p = await product(b.hh);
	const winkel = (await one(`insert into stores(household_id, name) values ($1, 'AH') returning id`, [b.hh])).id;
	await assert.rejects(roep(a, 'buy_for_meals', { p_id: randomUUID(), p_line: { product_id: p, qty: 1, meals: [] } }), /product_other_household/);
	await assert.rejects(roep(a, 'buy_for_meals', { p_id: randomUUID(), p_line: { name: 'Ui', store_id: winkel, meals: [] } }), /store_other_household/);
	const own = randomUUID();
	await roep(b, 'buy_for_meals', { p_id: own, p_line: { name: 'Ui', meals: [] } });
	await assert.rejects(roep(a, 'buy_for_meals', { p_id: own, p_line: { name: 'Ui', meals: [] } }), /item_other_household|duplicate|row-level/);
	assert.equal((await regel(own)).household_id, b.hh);
	const buiten = { user: (await one(`insert into auth.users(email) values ('x@voorbeeld.nl') returning id`)).id };
	await assert.rejects(roep(buiten, 'buy_for_meals', { p_id: randomUUID(), p_line: { name: 'Ui' } }), /not_a_member/);
});

test('onzin wordt geweigerd', async () => {
	for (const p_line of [{}, { name: '  ' }, { name: 'Ui', qty: 0 }, { name: 'Ui', qty: -1 }, { name: 'Ui', source: 'x' }]) await assert.rejects(roep(a, 'buy_for_meals', { p_id: randomUUID(), p_line }));
	await assert.rejects(stand('iets'));
	await assert.rejects(db.query(`insert into shopping_items(household_id, name, meals) values ($1, 'x', '{}')`, [a.hh]));
});

test('voorraad leeg opnieuw beginnen: alleen wie mag wijzigen, en alleen het eigen huishouden', async () => {
	await stand('alles', b.hh);
	const p = await product();
	const q = await product(b.hh);
	await partij(p, 100);
	await partij(q, 100, b.hh);
	await stand('boodschappen');
	await assert.rejects(roep(oppas, 'restart_stock'));
	assert.equal(await voorraad(p), 100);
	await roep(a, 'restart_stock');
	assert.equal(await voorraad(p), 0);
	assert.equal(await voorraad(q), 100);
	assert.equal((await one('select use_mode from household_settings where household_id = $1', [a.hh])).use_mode, 'alles');
});
