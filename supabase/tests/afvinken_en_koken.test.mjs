// Kopen, afvinken, bezorgd, koken en terugzetten: elk in één transactie en veilig te herhalen. Draaien: npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { alsGebruiker, database, huishouden } from './omgeving.mjs';

const db = await database();
const a = await huishouden(db, 1);
const b = await huishouden(db, 2);
const one = async (sql, p) => (await db.query(sql, p)).rows[0];
const oppas = { hh: a.hh, user: (await one(`insert into auth.users(email) values ('oppas@voorbeeld.nl') returning id`)).id };
await db.query(`insert into members(household_id, user_id, name, role) values ($1, $2, 'Oppas', 'lijst')`, [a.hh, oppas.user]);
const winkel = { [a.hh]: (await one(`insert into stores(household_id, name) values ($1, 'AH') returning id`, [a.hh])).id, [b.hh]: (await one(`insert into stores(household_id, name) values ($1, 'AH') returning id`, [b.hh])).id };

const product = async (v = {}, hh = a.hh) => {
	const x = { household_id: hh, name: 'Rijst', unit: 'g', pack: 500, ...v };
	const k = Object.keys(x);
	return (await one(`insert into products(${k}) values (${k.map((_, i) => `$${i + 1}`)}) returning id`, Object.values(x))).id;
};
const partij = (p, qty, tot = null, hh = a.hh, added = '2026-01-01') => db.query('insert into pantry_batches(household_id, product_id, qty, expires_on, added_at) values ($1, $2, $3, $4, $5)', [hh, p, qty, tot, added]);
const voorraad = async (p) => (await db.query('select qty, expires_on::text as tot from pantry_batches where product_id = $1 order by expires_on nulls last, added_at, qty', [p])).rows.map((x) => [Number(x.qty), x.tot]);
const roep = async (wie, naam, args) => {
	const k = Object.keys(args);
	return (await alsGebruiker(db, wie.user, `select public.${naam}(${k.map((n, i) => `${n} => $${i + 1}`)}) as r`, Object.values(args).map((x) => (x && typeof x === 'object' && !Array.isArray(x) ? JSON.stringify(x) : x)))).rows[0].r;
};
const koop = (wie, p, v = {}) => roep(wie, 'buy_item', { p_id: randomUUID(), p_product: p, p_qty: 500, ...v });
const regel = async (v = {}, hh = a.hh) => {
	const x = { household_id: hh, name: 'Regel', source: 'handmatig', ...v };
	const k = Object.keys(x);
	return (await one(`insert into shopping_items(${k}) values (${k.map((_, i) => `$${i + 1}`)}) returning id`, Object.values(x))).id;
};
const vink = (wie, ...items) => roep(wie, 'check_items', { p_items: JSON.stringify(items) });
const plan = async (v = {}, hh = a.hh) => (await one(`insert into meal_plans(household_id, date, meal, kind) values ($1, current_date, 'lunch', 'recept') returning id`, [hh])).id;
const kook = (wie, ...meals) => roep(wie, 'cook_meals', { p_meals: JSON.stringify(meals) });

// ---------- kopen ----------

for (const [wie, naam] of [[a, 'beheerder'], [oppas, 'alleen lijst']])
	test(`kopen (${naam}): komt er één keer bij, hoe vaak je het ook herhaalt`, async () => {
		const p = await product();
		const id = randomUUID();
		const eerst = await koop(wie, p, { p_id: id, p_store: winkel[a.hh], p_expires: '2027-02-01' });
		const nog = await koop(wie, p, { p_id: id, p_store: winkel[a.hh], p_expires: '2027-03-01' });
		assert.deepEqual(await voorraad(p), [[500, '2027-02-01']]);
		assert.equal(eerst.items[0].id, id);
		assert.ok(eerst.items[0].checked_at);
		assert.deepEqual(nog.items, eerst.items);
		assert.deepEqual(nog.batches.map((x) => x.qty), [500]);
		assert.equal((await one('select count(*)::int as n from shopping_items where id = $1', [id])).n, 1);
	});
test('kopen: dezelfde datum bij elkaar, een andere datum apart', async () => {
	const p = await product();
	await partij(p, 100, '2027-02-01');
	await koop(a, p, { p_expires: '2027-02-01' });
	await koop(a, p, { p_expires: '2027-02-09' });
	await koop(a, p);
	assert.deepEqual(await voorraad(p), [[600, '2027-02-01'], [500, '2027-02-09'], [500, null]]);
});
test('kopen: gewogen stukken blijven elk apart', async () => {
	const p = await product({ barcode: '211234', pack: 300 });
	await partij(p, 250, '2027-02-01');
	await koop(a, p, { p_qty: 600, p_expires: '2027-02-01' });
	assert.deepEqual(await voorraad(p), [[250, '2027-02-01'], [300, '2027-02-01'], [300, '2027-02-01']]);
});
test('kopen: "moet op" gaat uit als het op was, en blijft aan als er nog iets lag', async () => {
	const op = await product({ use_up: true });
	const rest = await product({ use_up: true });
	await partij(rest, 10);
	await koop(oppas, op);
	await koop(oppas, rest);
	assert.equal((await one('select use_up from products where id = $1', [op])).use_up, false);
	assert.equal((await one('select use_up from products where id = $1', [rest])).use_up, true);
});
test('kopen: een deel van een eigen regel, de rest blijft staan', async () => {
	const p = await product();
	const van = await regel({ product_id: p, qty: 1500 });
	const id = randomUUID();
	for (let n = 0; n < 2; n++) await koop(a, p, { p_id: id, p_source: 'handmatig', p_from: van });
	assert.equal(Number((await one('select qty from shopping_items where id = $1', [van])).qty), 1000);
	assert.deepEqual(await voorraad(p), [[500, null]]);
});
test('kopen: niets van of voor een ander huishouden', async () => {
	const mijn = await product();
	const hun = await product({}, b.hh);
	await assert.rejects(koop(a, hun), /product_other_household/);
	await assert.rejects(koop(a, mijn, { p_store: winkel[b.hh] }), /store_other_household/);
	const id = randomUUID();
	await koop(a, mijn, { p_id: id });
	await assert.rejects(koop(b, hun, { p_id: id }), /item_other_household/);
	const vanHen = await regel({ product_id: hun, qty: 900 }, b.hh);
	await koop(a, mijn, { p_from: vanHen });
	assert.equal(Number((await one('select qty from shopping_items where id = $1', [vanHen])).qty), 900);
	assert.deepEqual(await voorraad(hun), []);
	assert.deepEqual(await voorraad(mijn), [[1000, null]]);
});
test('kopen: mislukt de regel, dan komt er ook geen voorraad bij', async () => {
	const p = await product();
	await assert.rejects(koop(a, p, { p_store: randomUUID() }));
	await assert.rejects(koop(a, p, { p_qty: 0 }));
	assert.deepEqual(await voorraad(p), []);
});

// ---------- eigen regel en bezorgd ----------

test('afvinken: alleen voorraad erbij als de regel nog open stond, ook voor alleen lijst', async () => {
	const p = await product();
	const id = await regel({ product_id: p, qty: 750 });
	const r = await vink(oppas, { id, expires_on: '2027-02-01' });
	await vink(a, { id, expires_on: '2027-02-01' });
	assert.deepEqual(await voorraad(p), [[750, '2027-02-01']]);
	assert.ok(r.items[0].checked_at);
	assert.equal(r.items[0].checked_by, oppas.user);
});
test('afvinken: zonder aantal telt één verpakking, zonder product geen voorraad', async () => {
	const p = await product();
	await vink(a, { id: await regel({ product_id: p }) });
	assert.deepEqual(await voorraad(p), [[500, null]]);
	const r = await vink(a, { id: await regel() });
	assert.deepEqual(r.batches, []);
	assert.equal(r.items.length, 1);
});
test('afvinken met een ander product en een andere winkel: samen of helemaal niet', async () => {
	const p = await product();
	const ander = await product({ name: 'Basmati' });
	const id = await regel({ product_id: p, qty: 500 });
	await assert.rejects(vink(a, { id, set: { product_id: ander, store_id: winkel[b.hh] } }), /store_other_household/);
	assert.deepEqual(await voorraad(ander), []);
	const r = await vink(a, { id, set: { product_id: ander, name: 'Basmati', qty: 1000, store_id: winkel[a.hh], household_id: b.hh, checked_by: b.user } });
	assert.deepEqual(await voorraad(p), []);
	assert.deepEqual(await voorraad(ander), [[1000, null]]);
	assert.deepEqual([r.items[0].name, r.items[0].household_id, r.items[0].checked_by], ['Basmati', a.hh, a.user]);
});
test('bezorgd: alles in één keer, wat al afgevinkt was telt niet nog eens', async () => {
	const p = await product();
	const q = await product({ name: 'Melk', unit: 'ml', pack: 1000 });
	const ids = [await regel({ product_id: p, qty: 500 }), await regel({ product_id: q, qty: 2000 })];
	await vink(a, { id: ids[0] });
	for (let n = 0; n < 2; n++) await vink(a, ...ids.map((id) => ({ id })));
	assert.deepEqual([await voorraad(p), await voorraad(q)], [[[500, null]], [[2000, null]]]);
});
test('afvinken van een regel van een ander huishouden doet niets', async () => {
	const p = await product({}, b.hh);
	const id = await regel({ product_id: p, qty: 500 }, b.hh);
	assert.deepEqual((await vink(a, { id })).items, []);
	assert.equal((await one('select checked_at from shopping_items where id = $1', [id])).checked_at, null);
	assert.deepEqual(await voorraad(p), []);
});

// ---------- terugzetten ----------

const terug = (wie, id, v = {}) => roep(wie, 'uncheck_item', { p_id: id, ...v });
test('terugzetten van een aankoop: één keer eraf, en een verlate aankoop komt er niet alsnog bij', async () => {
	const p = await product();
	await partij(p, 200);
	const id = randomUUID();
	await koop(oppas, p, { p_id: id });
	for (let n = 0; n < 2; n++) assert.deepEqual((await terug(oppas, id)).items, []);
	assert.deepEqual(await voorraad(p), [[200, null]]);
	await koop(oppas, p, { p_id: id });
	assert.deepEqual(await voorraad(p), [[200, null]]);
	// Andersom: eerst teruggezet, en dan pas komt de aankoop binnen.
	const laat = randomUUID();
	await terug(a, laat);
	assert.deepEqual((await koop(a, p, { p_id: laat })).items, []);
	assert.deepEqual(await voorraad(p), [[200, null]]);
});
test('terugzetten van een eigen regel: één keer eraf, ook als er geen aantal bij stond', async () => {
	const p = await product();
	await partij(p, 2000);
	const id = await regel({ product_id: p });
	await vink(a, { id });
	for (let n = 0; n < 2; n++) assert.equal((await terug(a, id)).items[0].checked_at, null);
	assert.deepEqual(await voorraad(p), [[2000, null]]);
});
test('terugzetten: niet als een huisgenoot hem intussen opnieuw afvinkte', async () => {
	const p = await product();
	const id = await regel({ product_id: p, qty: 500 });
	const eerst = (await vink(a, { id })).items[0].checked_at;
	await terug(a, id, { p_checked_at: eerst });
	await vink(oppas, { id });
	await terug(a, id, { p_checked_at: eerst });
	assert.deepEqual(await voorraad(p), [[500, null]]);
});
test('terugzetten bij gewogen: het laatste stuk eruit, niet een hapje van een ander', async () => {
	const p = await product({ barcode: '211235', pack: 300 });
	await partij(p, 250, '2026-12-01');
	const id = randomUUID();
	await koop(a, p, { p_id: id, p_qty: 300 });
	await terug(a, id);
	assert.deepEqual(await voorraad(p), [[250, '2026-12-01']]);
});
test('terugzetten bij een ander huishouden doet niets', async () => {
	const p = await product();
	const id = randomUUID();
	await koop(a, p, { p_id: id });
	await terug(b, id);
	assert.deepEqual(await voorraad(p), [[500, null]]);
	assert.equal((await one('select count(*)::int as n from shopping_items where id = $1', [id])).n, 1);
});

// ---------- koken ----------

test('koken: één keer eraf, wat het eerst over datum gaat eerst, en used klopt', async () => {
	const p = await product();
	await partij(p, 100, '2027-01-10');
	await partij(p, 900, '2027-03-10');
	const id = await plan();
	const r = await kook(a, { id, uses: [{ product_id: p, qty: 300 }] });
	await kook(a, { id, uses: [{ product_id: p, qty: 300 }] });
	assert.deepEqual(await voorraad(p), [[700, '2027-03-10']]);
	assert.deepEqual(r.plans[0].used, [{ product_id: p, qty: 100, expires_on: '2027-01-10' }, { product_id: p, qty: 200, expires_on: '2027-03-10' }]);
	assert.ok(r.plans[0].cooked_at);
	for (let n = 0; n < 2; n++) await roep(a, 'uncook_meals', { p_ids: [id] });
	assert.deepEqual(await voorraad(p), [[100, '2027-01-10'], [900, '2027-03-10']]);
	const na = await one('select cooked_at, used from meal_plans where id = $1', [id]);
	assert.deepEqual([na.cooked_at, na.used], [null, null]);
});
test('koken: niet meer eraf dan er is, en gangen gaan samen', async () => {
	const p = await product();
	await partij(p, 250);
	const ids = [await plan(), await plan()];
	const r = await kook(a, { id: ids[0], uses: [{ product_id: p, qty: 200 }] }, { id: ids[1], uses: [{ product_id: p, qty: 200 }] });
	assert.deepEqual(await voorraad(p), []);
	assert.deepEqual(r.plans.map((x) => x.used[0].qty), [200, 50]);
});
test('koken: een stukje van een gewogen stuk gaat terug in datzelfde stuk', async () => {
	const p = await product({ barcode: '211236', pack: 300 });
	await partij(p, 300, '2027-02-01');
	const id = await plan();
	const r = await kook(a, { id, uses: [{ product_id: p, qty: 100 }] });
	assert.equal(r.plans[0].used[0].part, true);
	await roep(a, 'uncook_meals', { p_ids: [id] });
	assert.deepEqual(await voorraad(p), [[300, '2027-02-01']]);
});
test('koken: gaat het bij de tweede gang mis, dan is er niets afgeboekt', async () => {
	const p = await product();
	await partij(p, 1000);
	const ids = [await plan(), await plan()];
	const hun = await product({}, b.hh);
	await assert.rejects(kook(a, { id: ids[0], uses: [{ product_id: p, qty: 300 }] }, { id: ids[1], uses: [{ product_id: hun, qty: 1 }] }), /product_other_household/);
	assert.deepEqual(await voorraad(p), [[1000, null]]);
	assert.equal((await one('select cooked_at from meal_plans where id = $1', [ids[0]])).cooked_at, null);
});
test('koken: niet voor alleen lijst en niet voor een ander huishouden', async () => {
	const p = await product();
	await partij(p, 1000);
	const id = await plan();
	await assert.rejects(kook(oppas, { id, uses: [{ product_id: p, qty: 300 }] }), /only_list/);
	await assert.rejects(kook(b, { id, uses: [] }), /niet meer in de planning/);
	await kook(a, { id, uses: [{ product_id: p, qty: 300 }] });
	await assert.rejects(roep(oppas, 'uncook_meals', { p_ids: [id] }), /only_list/);
	assert.deepEqual((await roep(b, 'uncook_meals', { p_ids: [id] })).plans, []);
	assert.deepEqual(await voorraad(p), [[700, null]]);
});

test('zonder inlog is niets toegankelijk, en de hulpfuncties zijn voor niemand', async () => {
	const fns = (await db.query(`select p.oid::regprocedure::text as f, p.prosecdef, p.proconfig, has_function_privilege('anon', p.oid, 'execute') as anon, has_function_privilege('authenticated', p.oid, 'execute') as ingelogd, n.nspname
		from pg_proc p join pg_namespace n on n.oid = p.pronamespace where p.proname in ('save_recipe', 'buy_item', 'check_items', 'uncheck_item', 'cook_meals', 'uncook_meals', 'lock_products', 'is_weighed', 'stock_put', 'stock_use', 'stock_take_back', 'stock_json')`)).rows;
	assert.equal(fns.length, 12);
	for (const f of fns) {
		assert.equal(f.anon, false, f.f);
		assert.equal(f.ingelogd, f.nspname === 'public', f.f);
		assert.ok(f.proconfig?.some((x) => x.startsWith('search_path=')), f.f);
	}
	await assert.rejects(alsGebruiker(db, a.user, 'select * from private.undone_buys'), /permission denied/);
});
