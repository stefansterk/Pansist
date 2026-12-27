// Prijzen delen tussen huishoudens. Draaien: npm test
import { before, beforeEach, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { alsGebruiker, database, huishouden } from './omgeving.mjs';

let db, wij, zij, buren, vrienden;
const rijen = async (sql, p = []) => (await db.query(sql, p)).rows;
const rij = async (sql, p = []) => (await rijen(sql, p))[0];
const als = async (wie, sql, p = []) => (await alsGebruiker(db, wie.user, sql, p)).rows;
const deel = (h, aan = true) => als(h, 'select set_price_sharing($1)', [aan]);
const zien = async (h = wij) => (await als(h, 'select *, seen_on::text from shared_prices()')).map((x) => ({ ...x, price: Number(x.price) }));
const winkel = async (h, naam) => (await rij('insert into stores(household_id, name) values ($1, $2) returning id', [h.hh, naam])).id;
const product = async (h, code, { unit = 'g', pack = 500, store = null } = {}) => (await rij(`insert into products(household_id, name, unit, pack, category, barcode, store_id) values ($1, 'Pasta', $2, $3, 'droog', $4, $5) returning id`, [h.hh, unit, pack, code, store])).id;
/** dagen = zoveel dagen geleden ingevuld; tot = aanbieding geldig tot over zoveel dagen */
const prijs = (h, p, s, euro, { dagen = 1, tot = null, bio = false, offer = tot !== null } = {}) =>
	db.query(`insert into product_prices(household_id, product_id, store_id, price, is_offer, offer_until, organic, recorded_at) values ($1, $2, $3, $4, $5, (now() at time zone 'Europe/Amsterdam')::date + $6::int, $7, now() - $8::int * interval '1 day')`, [h.hh, p, s, euro, offer, tot, bio, dagen]);
const PASTA = '8710400000019';

before(async () => { db = await database(); });
beforeEach(async () => {
	await db.exec('delete from households; delete from auth.users;');
	[wij, zij, buren, vrienden] = [await huishouden(db, 1), await huishouden(db, 2), await huishouden(db, 3), await huishouden(db, 4)];
	for (const [h, naam] of [[wij, 'Albert Heijn'], [zij, 'AH'], [buren, 'albert heijn'], [vrienden, 'Albert Heijn']]) {
		h.ah = await winkel(h, naam);
		h.pasta = await product(h, PASTA);
	}
});

describe('aan en uit', () => {
	test('niets te zien tot beide kanten delen', async () => {
		await prijs(zij, zij.pasta, zij.ah, 1.29);
		assert.deepEqual(await zien(), []);
		await deel(zij);
		assert.deepEqual(await zien(), [], 'wij delen zelf nog niet');
		await deel(wij);
		assert.equal((await zien())[0].price, 1.29);
		await deel(zij, false);
		assert.deepEqual(await zien(), [], 'uitzetten werkt meteen');
	});
	test('alleen de beheerder, en nooit rechtstreeks in de tabel', async () => {
		const anna = { user: '55555555-0000-4000-8000-000000000000' };
		await db.query(`insert into auth.users(id, email) values ($1, '5@voorbeeld.nl')`, [anna.user]);
		await db.query(`insert into members(household_id, user_id, name) values ($1, $2, 'Anna')`, [wij.hh, anna.user]);
		await assert.rejects(deel(anna), /not_admin/);
		await assert.rejects(als(wij, 'insert into price_sharing(household_id) values ($1)', [wij.hh]), /permission denied/);
		await deel(wij);
		await deel(wij);
		assert.equal((await als(anna, 'select * from price_sharing')).length, 1, 'een lid ziet dat het aanstaat');
		assert.equal((await als(zij, 'select * from price_sharing')).length, 0, 'een ander huishouden ziet dat niet');
		await assert.rejects(als(anna, 'delete from price_sharing'), /permission denied/);
	});
	test('zegt niet van wie het komt, en je eigen prijzen komen niet terug', async () => {
		for (const h of [wij, zij]) await deel(h);
		await prijs(wij, wij.pasta, wij.ah, 1.1);
		assert.deepEqual(await zien(), []);
		await prijs(zij, zij.pasta, zij.ah, 1.29, { dagen: 3 });
		const [r] = await zien();
		assert.deepEqual(Object.keys(r).sort(), ['households', 'is_offer', 'offer_until', 'organic', 'price', 'product_id', 'seen_on', 'store_id']);
		assert.equal(r.product_id, wij.pasta);
		assert.equal(r.store_id, wij.ah);
		assert.equal(r.households, 1);
		assert.equal(r.seen_on, (await rij(`select ((now() - interval '3 days') at time zone 'Europe/Amsterdam')::date::text d`)).d);
	});
	test('zonder inloggen niets', async () => {
		await db.exec('set role anon');
		try {
			await assert.rejects(db.query('select * from shared_prices()'), /permission denied/);
			await assert.rejects(db.query('select set_price_sharing(true)'), /permission denied/);
		} finally { await db.exec('reset role'); }
	});
});

describe('welke prijzen', () => {
	beforeEach(async () => { for (const h of [wij, zij, buren, vrienden]) await deel(h); });
	test('andere winkel, andere verpakking of andere barcode telt niet', async () => {
		await prijs(zij, zij.pasta, await winkel(zij, 'Lidl'), 0.99);
		await db.query('update products set pack = 1000 where id = $1', [buren.pasta]);
		await prijs(buren, buren.pasta, buren.ah, 2.4);
		await db.query(`update products set unit = 'ml' where id = $1`, [vrienden.pasta]);
		await prijs(vrienden, vrienden.pasta, vrienden.ah, 2.4);
		await prijs(zij, await product(zij, '8710400000026'), zij.ah, 3);
		await prijs(zij, zij.pasta, null, 1);
		assert.deepEqual(await zien(), []);
	});
	test('oud, nul of verlopen telt niet', async () => {
		await prijs(zij, zij.pasta, zij.ah, 1.29, { dagen: 61 });
		await prijs(buren, buren.pasta, buren.ah, 0);
		await prijs(buren, buren.pasta, buren.ah, 0.89, { tot: -1 });
		await prijs(vrienden, vrienden.pasta, vrienden.ah, 0.79, { tot: 20, dagen: 22 });
		await prijs(vrienden, vrienden.pasta, vrienden.ah, 0.79, { offer: true });
		assert.deepEqual(await zien(), []);
	});
	test('gewoon, aanbieding en biologisch staan los van elkaar', async () => {
		await prijs(zij, zij.pasta, zij.ah, 1.29);
		await prijs(zij, zij.pasta, zij.ah, 0.99, { tot: 3 });
		await prijs(buren, buren.pasta, buren.ah, 1.79, { bio: true });
		assert.deepEqual((await zien()).map((x) => [x.price, x.is_offer, x.organic]).sort(), [[0.99, true, false], [1.29, false, false], [1.79, false, true]]);
	});
	test('per huishouden telt de laatste prijs, en daarvan de nieuwste', async () => {
		await prijs(zij, zij.pasta, zij.ah, 1.19, { dagen: 30 });
		await prijs(zij, zij.pasta, zij.ah, 1.35, { dagen: 2 });
		await prijs(buren, buren.pasta, buren.ah, 1.29, { dagen: 10 });
		await prijs(vrienden, vrienden.pasta, vrienden.ah, 1.35, { dagen: 5 });
		const r = await zien();
		assert.deepEqual(r.map((x) => [x.price, x.households]), [[1.35, 2]]);
	});
	test('een tikfout valt weg vanaf drie huishoudens, ook als hij het nieuwst is', async () => {
		await prijs(zij, zij.pasta, zij.ah, 1.29, { dagen: 4 });
		await prijs(buren, buren.pasta, buren.ah, 1.35, { dagen: 3 });
		await prijs(vrienden, vrienden.pasta, vrienden.ah, 12.9, { dagen: 1 });
		assert.equal((await zien())[0].price, 1.35);
	});
	test('gewogen: landelijke code wordt omgerekend, winkelcode alleen bij dezelfde winkel', async () => {
		const lidl = await winkel(zij, 'Lidl');
		await winkel(wij, 'Lidl');
		const kaas = await product(wij, '2352431', { pack: 1000, store: wij.ah });
		await prijs(zij, await product(zij, '2352431', { pack: 500, store: zij.ah }), zij.ah, 6);
		const witlof = await product(wij, '226232', { pack: 1000, store: wij.ah });
		await prijs(zij, await product(zij, '226232', { pack: 1000, store: lidl }), lidl, 9);
		await prijs(buren, await product(buren, '226232', { pack: 1000, store: buren.ah }), buren.ah, 3);
		const r = Object.fromEntries((await zien()).map((x) => [x.product_id, x.price]));
		assert.deepEqual(r, { [kaas]: 12, [witlof]: 3 });
	});
	test('een code van één stuk met de prijs erin wordt nooit vergeleken', async () => {
		await product(wij, '2262320012345', { store: wij.ah });
		await prijs(zij, await product(zij, '2262320012345', { store: zij.ah }), zij.ah, 4);
		assert.deepEqual(await zien(), []);
	});
});
