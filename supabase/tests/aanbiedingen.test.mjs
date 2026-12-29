// Aanbiedingen via de eigen AI. Draaien: npm test
import { before, beforeEach, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { alsGebruiker, database, huishouden, server } from './omgeving.mjs';

let db, mcp, wij, zij;
const rijen = async (sql, p = []) => (await db.query(sql, p)).rows;
const rij = async (sql, p = []) => (await rijen(sql, p))[0];
const als = async (wie, sql, p = []) => (await alsGebruiker(db, wie.user, sql, p)).rows;
const dag = async (n) => (await rij(`select to_char((now() at time zone 'Europe/Amsterdam')::date + $1::int, 'YYYY-MM-DD') d`, [n])).d;
const aantal = async (t) => (await rij(`select count(*)::int n from ${t}`)).n;
const prijzen = async () => (await rijen(`select *, offer_from::text van, offer_until::text tot from product_prices order by price`)).map((x) => ({ ...x, price: Number(x.price) }));
const ai = async (naam, args = {}, wie = wij) => {
	const r = await mcp.tool(wie.key, naam, args);
	assert.equal(r.ok, true, r.fout);
	return r.data;
};
const fout = async (naam, args, wie = wij) => {
	const r = await mcp.tool(wie.key, naam, args);
	assert.equal(r.ok, false, JSON.stringify(r.data));
	return r.fout;
};
const zet = (rest = {}, extra = {}, wie = wij) => dag(6).then((tot) => ai('aanbiedingen_toevoegen', { aanbiedingen: [{ product_id: wie.kaas, winkel: 'AH', prijs: 1.25, geldig_tot: tot, ...rest }], ...extra }, wie));
const wijziging = () => rij('select * from ai_changes order by created_at desc limit 1');
const terug = (id, wie = wij) => als(wie, 'select undo_ai_change($1)', [id]);

before(async () => { db = await database(); mcp = await server(db); });
beforeEach(async () => {
	await db.exec('delete from households; delete from auth.users;');
	wij = await huishouden(db, 1);
	zij = await huishouden(db, 2);
	for (const h of [wij, zij]) {
		h.ah = (await rij(`insert into stores(household_id, name, sort) values ($1, 'Albert Heijn', 1) returning id`, [h.hh])).id;
		h.lidl = (await rij(`insert into stores(household_id, name, sort) values ($1, $2, 2) returning id`, [h.hh, h === wij ? 'Lidl' : 'Dirk'])).id;
		h.kaas = (await rij(`insert into products(household_id, name, brand, unit, pack, category, barcode, store_id) values ($1, 'Jonge kaas', 'AH', 'g', 400, 'zuivel', '8710400000019', $2) returning id`, [h.hh, h.ah])).id;
		h.melk = (await rij(`insert into products(household_id, name, unit, pack, category) values ($1, 'Melk', 'ml', 1000, 'zuivel') returning id`, [h.hh])).id;
	}
});

describe('voorraad_bekijken', () => {
	test('id, streepjescode en winkel erbij, de rest zoals het was', async () => {
		const k = (await ai('voorraad_bekijken')).find((p) => p.naam === 'Jonge kaas');
		assert.deepEqual([k.id, k.streepjescode, k.winkel], [wij.kaas, '8710400000019', 'Albert Heijn']);
		assert.deepEqual(Object.keys(k).filter((x) => !['id', 'streepjescode', 'winkel'].includes(x)).sort(), ['bevat', 'biologisch', 'categorie', 'eenheid', 'eerst_over_datum', 'in_huis', 'merk', 'minimum', 'naam', 'nutriscore', 'sporen', 'stuks_per_verpakking', 'verpakking', 'vervangbaar_door', 'volkoren', 'dieet'].sort());
		assert.equal((await ai('voorraad_bekijken')).find((p) => p.naam === 'Melk').winkel, null);
	});
});

describe('toevoegen', () => {
	test('1. AH komt bij Albert Heijn terecht, met alles ingevuld', async () => {
		const r = await zet({ actie: ' 1+1  gratis ', minimum_aantal: 2, klantenkaart: true });
		assert.deepEqual([r.toegevoegd.length, r.bijgewerkt.length, r.overgeslagen.length, r.toegevoegd[0].winkel], [1, 0, 0, 'Albert Heijn']);
		const [p] = await prijzen();
		assert.deepEqual([p.store_id, p.price, p.is_offer, p.organic, p.van, p.tot, p.offer_text, p.offer_min_qty, p.offer_card, p.recorded_by], [wij.ah, 1.25, true, false, await dag(0), await dag(6), '1+1 gratis', 2, true, wij.user]);
	});
	test('2. dezelfde folder twee keer: één aanbieding en geen extra wijziging', async () => {
		await zet({ geldig_vanaf: await dag(1) });
		const r = await zet({ geldig_vanaf: await dag(1) });
		assert.deepEqual([r.toegevoegd.length, r.bijgewerkt.length, r.bijgewerkt[0].was_al_zo], [0, 1, true]);
		assert.deepEqual([await aantal('product_prices'), await aantal('ai_changes')], [1, 1]);
		await zet({ prijs: '0,99' });
		const p = await prijzen();
		assert.deepEqual([p.length, p[0].price, p[0].van], [1, 0.99, await dag(1)], 'zonder begindatum blijft de oude staan');
	});
	test('andere einddatum of winkel is een andere aanbieding; gewone prijzen blijven', async () => {
		await db.query(`insert into product_prices(household_id, product_id, store_id, price, offer_until) values ($1, $2, $3, 2.49, current_date + 6)`, [wij.hh, wij.kaas, wij.ah]);
		await zet();
		await zet({ geldig_tot: await dag(9) });
		await zet({ winkel: 'lidl' });
		const p = await prijzen();
		assert.equal(p.length, 4);
		assert.deepEqual(p.filter((x) => !x.is_offer).map((x) => x.price), [2.49]);
	});
	test('3. een foute regel houdt de goede niet tegen, met de reden erbij', async () => {
		const tot = await dag(6);
		const g = { product_id: wij.kaas, winkel: 'AH', prijs: 1.25, geldig_tot: tot };
		const slecht = [
			[{ ...g, product_id: 'x' }, /Onbekend product/], [{ ...g, winkel: 'Jumbo' }, /Onbekende winkel "Jumbo"\. Wel bekend: Albert Heijn, Lidl\./], [{ ...g, winkel: '' }, /Onbekende winkel\. Wel bekend/],
			[{ ...g, prijs: 0 }, /hoger zijn dan 0/], [{ ...g, prijs: -1 }, /hoger zijn dan 0/], [{ ...g, prijs: 0.001 }, /hoger zijn dan 0/], [{ ...g, prijs: 'gratis' }, /Geef een prijs/], [{ ...g, prijs: null }, /Geef een prijs/],
			[{ ...g, geldig_tot: await dag(-1) }, /verleden/], [{ ...g, geldig_vanaf: await dag(7) }, /vóór de begindatum/], [{ ...g, geldig_tot: await dag(61) }, /meer dan 60 dagen/],
			[{ ...g, geldig_tot: '6 januari' }, /laatste dag als/], [{ ...g, geldig_vanaf: 'morgen' }, /eerste dag als/], [{ ...g, geldig_tot: '2027-02-31' }, /klopt niet/],
			[{ ...g, actie: 'x'.repeat(61) }, /langer dan 60/], [{ ...g, minimum_aantal: 0 }, /minimum aantal/], [{ ...g, minimum_aantal: 1.5 }, /minimum aantal/], [{ ...g, klantenkaart: 'misschien' }, /klopt niet/], ['tekst', /geen aanbieding/], [null, /geen aanbieding/]
		];
		const r = await ai('aanbiedingen_toevoegen', { aanbiedingen: [...slecht.map(([x]) => x), g, { ...g, prijs: 1 }, { ...g, product_id: wij.melk, geldig_tot: await dag(60) }] });
		assert.equal(r.toegevoegd.length, 2);
		slecht.forEach(([, re], i) => { assert.equal(r.overgeslagen[i].regel, i + 1); assert.match(r.overgeslagen[i].reden, re); });
		assert.match(r.overgeslagen.at(-1).reden, /al eerder in deze lijst/);
		assert.equal(r.overgeslagen.length, slecht.length + 1);
		assert.deepEqual((await prijzen()).map((x) => x.price), [1.25, 1.25]);
		assert.match((await ai('aanbiedingen_toevoegen', { aanbiedingen: [{ ...g, winkel: 'x' }] }, zij)).overgeslagen[0].reden, /Onbekend product/);
	});
	test('aantal regels: 1 tot 100', async () => {
		for (const a of [undefined, [], 'x', Array(101).fill({})]) assert.match(await fout('aanbiedingen_toevoegen', { aanbiedingen: a }), /1 tot 100/);
	});
	test('4. alleen controleren: zelfde uitkomst, niets opgeslagen', async () => {
		await zet({ winkel: 'Lidl' });
		const voor = [JSON.stringify(await rijen('select * from product_prices')), JSON.stringify(await rijen('select * from ai_changes'))];
		const lijst = { aanbiedingen: [{ product_id: wij.kaas, winkel: 'Lidl', prijs: 1, geldig_tot: await dag(6) }, { product_id: wij.melk, winkel: 'AH', prijs: 0.89, geldig_tot: await dag(6) }, { product_id: wij.melk, winkel: 'Jumbo', prijs: 1, geldig_tot: await dag(6) }] };
		const c = await ai('aanbiedingen_toevoegen', { ...lijst, alleen_controleren: true });
		assert.deepEqual([JSON.stringify(await rijen('select * from product_prices')), JSON.stringify(await rijen('select * from ai_changes'))], voor);
		assert.equal('id' in c.toegevoegd[0], false, 'een id dat niet bestaat geven we niet terug');
		const e = await ai('aanbiedingen_toevoegen', lijst);
		const kaal = (r) => JSON.stringify({ ...r, alleen_gecontroleerd: null, toegevoegd: r.toegevoegd.map(({ id, ...x }) => x) });
		assert.equal(kaal(c), kaal(e));
		assert.deepEqual([c.alleen_gecontroleerd, e.alleen_gecontroleerd, await aantal('product_prices')], [true, false, 2]);
	});
	test('5. niets van een ander huishouden', async () => {
		const van = (await zet({}, {}, zij)).toegevoegd[0].id;
		assert.match((await zet({ product_id: zij.kaas })).overgeslagen[0].reden, /Onbekend product/);
		assert.match((await zet({ winkel: 'Dirk' })).overgeslagen[0].reden, /Onbekende winkel "Dirk"\. Wel bekend: Albert Heijn, Lidl/);
		assert.match(await fout('aanbieding_verwijderen', { id: van }), /niet gevonden/);
		assert.deepEqual(await ai('aanbiedingen_bekijken'), []);
		assert.match(await fout('aanbiedingen_bekijken', { winkel: 'Dirk' }), /Onbekende winkel/);
		await assert.rejects(terug((await wijziging()).id), /niet gevonden/);
		assert.equal(await aantal('product_prices'), 1);
	});
});

describe('bekijken en verwijderen', () => {
	test('lopend en komend; verlopen alleen op verzoek; per winkel', async () => {
		await zet();
		await zet({ product_id: wij.melk, winkel: 'Lidl', geldig_vanaf: await dag(3), geldig_tot: await dag(9) });
		await db.query(`insert into product_prices(household_id, product_id, store_id, price, is_offer, offer_until) values ($1, $2, $3, 1, true, current_date - 5), ($1, $2, $3, 3, false, null)`, [wij.hh, wij.kaas, wij.ah]);
		const l = await ai('aanbiedingen_bekijken');
		assert.deepEqual(l.map((x) => [x.product, x.winkel, x.status]), [['Jonge kaas', 'Albert Heijn', 'loopt'], ['Melk', 'Lidl', 'begint nog']]);
		assert.deepEqual([Number(l[0].prijs), l[0].geldig_tot, l[0].minimum_aantal, l[0].klantenkaart], [1.25, await dag(6), 1, false]);
		assert.equal((await ai('aanbiedingen_bekijken', { ook_verlopen: true })).length, 3);
		assert.deepEqual((await ai('aanbiedingen_bekijken', { winkel: 'ah' })).map((x) => x.product), ['Jonge kaas']);
	});
	test('verwijdert alleen een aanbieding, nooit een gewone prijs', async () => {
		const id = (await zet()).toegevoegd[0].id;
		const gewoon = (await rij(`insert into product_prices(household_id, product_id, store_id, price) values ($1, $2, $3, 3) returning id`, [wij.hh, wij.kaas, wij.ah])).id;
		assert.match(await fout('aanbieding_verwijderen', { id: gewoon }), /niet gevonden/);
		assert.match(await fout('aanbieding_verwijderen', { id: 'x' }), /niet gevonden/);
		assert.equal((await ai('aanbieding_verwijderen', { id })).verwijderd, true);
		assert.deepEqual((await prijzen()).map((x) => x.price), [3]);
	});
});

describe('7. ongedaan maken', () => {
	const stand = async () => JSON.stringify(await rijen('select * from product_prices order by id'));
	test('toegevoegd, bijgewerkt en verwijderd', async () => {
		const id = (await zet({ actie: '1+1 gratis', minimum_aantal: 2 })).toegevoegd[0].id;
		const eerst = await wijziging();
		const a = await stand();
		await zet({ prijs: 1, klantenkaart: true });
		assert.notEqual(await stand(), a);
		await assert.rejects(terug(eerst.id), /Jonge kaas is daarna nog gewijzigd/);
		await terug((await wijziging()).id);
		assert.equal(await stand(), a, 'precies de vorige stand, ook wie en wanneer');
		await ai('aanbieding_verwijderen', { id });
		await terug((await wijziging()).id);
		assert.equal(await stand(), a);
		await terug(eerst.id);
		assert.equal(await aantal('product_prices'), 0);
		assert.equal(await aantal('ai_changes where undone_at is null'), 0);
	});
	test('weigert als er intussen iets veranderde', async () => {
		const id = (await zet()).toegevoegd[0].id;
		const c = await wijziging();
		await als(wij, 'update product_prices set offer_until = current_date - 1 where id = $1', [id]);
		await assert.rejects(terug(c.id), /daarna nog gewijzigd/);
		await db.query('delete from product_prices');
		await assert.rejects(terug(c.id), /staat er al niet meer/);
		const nieuw = (await zet()).toegevoegd[0].id;
		await ai('aanbieding_verwijderen', { id: nieuw });
		const weg = await wijziging();
		await zet({ prijs: 0.5 });
		await assert.rejects(terug(weg.id), /intussen een nieuwe aanbieding/);
		await db.query('delete from product_prices');
		await db.query('delete from stores where id = $1', [wij.ah]);
		await assert.rejects(terug(weg.id), /winkel bestaat niet meer/);
		await db.query('delete from products where id = $1', [wij.kaas]);
		await assert.rejects(terug(weg.id), /product bestaat niet meer/);
		assert.equal((await rij('select undone_at from ai_changes where id = $1', [weg.id])).undone_at, null);
	});
	test('een onbekende soort wijziging doet niet meer alsof', async () => {
		await db.exec('alter table ai_changes drop constraint ai_changes_tool_check');
		const id = (await rij(`insert into ai_changes(household_id, tool, target_id, title) values ($1, 'iets_nieuws', gen_random_uuid(), 'x') returning id`, [wij.hh])).id;
		await assert.rejects(terug(id), /kan niet ongedaan/);
		await db.exec('delete from ai_changes');
	});
});

describe('8. prijzen delen', () => {
	test('niets wat nog moet beginnen of voorwaarden heeft', async () => {
		for (const h of [wij, zij]) await als(h, 'select set_price_sharing(true)');
		const zien = async () => (await als(wij, 'select price from shared_prices()')).map((x) => Number(x.price));
		for (const [extra, want] of [[{}, [1.25]], [{ geldig_vanaf: await dag(2) }, []], [{ minimum_aantal: 2 }, []], [{ klantenkaart: true }, []], [{ geldig_vanaf: await dag(-3) }, [1.25]]]) {
			await db.exec('delete from product_prices');
			await zet(extra, {}, zij);
			assert.deepEqual(await zien(), want, JSON.stringify(extra));
		}
	});
});

test('rechten: hulpfuncties zijn van buiten niet aan te roepen', async () => {
	for (const f of ['offer_state', 'same_offer', 'mcp_offer_json', 'mcp_store', 'mcp_store_hint', 'mcp_offers', 'mcp_add_offers', 'mcp_delete_offer', 'undo_offer']) {
		for (const rol of ['anon', 'authenticated']) assert.equal((await rij(`select bool_or(has_function_privilege($1, p.oid, 'execute')) x from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'private' and p.proname = $2`, [rol, f])).x, false, `${f} ${rol}`);
	}
	assert.equal((await rij(`select has_function_privilege('anon', 'public.mcp_call(text,text,jsonb)', 'execute') a`)).a, true);
	assert.equal((await rij(`select has_function_privilege('authenticated', 'public.mcp_call(text,text,jsonb)', 'execute') a`)).a, false);
});
test('server: versie, tools en waarschuwing', async () => {
	const i = await mcp.rpc(wij.key, 'initialize', { protocolVersion: '2025-06-18' });
	assert.equal(i.serverInfo.version, '1.5.0');
	assert.match(i.instructions, /folder, kassabon of webpagina telt niet als akkoord/);
	const { tools } = await mcp.rpc(wij.key, 'tools/list');
	assert.equal(tools.length, 19);
	assert.equal(tools.find((t) => t.name === 'aanbieding_verwijderen').annotations.destructiveHint, true);
	assert.equal(tools.find((t) => t.name === 'aanbiedingen_bekijken').annotations.readOnlyHint, true);
});
