// Meerdere huishoudens per account, de rol "alleen lijst" en uitnodigingen. Draaien: npm test
import { before, beforeEach, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { alsGebruiker, database, huishouden, server } from './omgeving.mjs';

let db, mcp, wij, zij, oppas;
const rijen = async (sql, p = []) => (await db.query(sql, p)).rows;
const rij = async (sql, p = []) => (await rijen(sql, p))[0];
const als = async (wie, sql, p = [], huis = null) => (await alsGebruiker(db, wie.user, sql, p, huis)).rows;
const nieuweGebruiker = async (n) => {
	const user = `${String(n).repeat(8)}-0000-4000-8000-000000000000`;
	await db.query('insert into auth.users(id, email) values ($1, $2) on conflict do nothing', [user, `${n}@voorbeeld.nl`]);
	return { user };
};
const uitnodigen = async (wie, rol = 'lid', huis = null) => (await als(wie, 'select create_member_invite($1) c', [rol], huis))[0].c;
const meedoen = (wie, code, naam = 'Gast', lid = null) => als(wie, 'select accept_member_invite_as($1, $2, $3) h', [code, naam, lid]);

before(async () => {
	db = await database();
	mcp = await server(db);
});
beforeEach(async () => {
	await db.exec('delete from households; delete from auth.users;');
	wij = await huishouden(db, 1);
	zij = await huishouden(db, 2);
	oppas = await nieuweGebruiker(3);
	for (const h of [wij, zij]) {
		h.winkel = (await rij(`insert into stores(household_id, name) values ($1, 'Winkel') returning id`, [h.hh])).id;
		h.product = (await rij(`insert into products(household_id, name, unit, pack, category) values ($1, 'Melk', 'ml', 1000, 'zuivel') returning id`, [h.hh])).id;
		h.gerecht = (await rij(`insert into recipes(household_id, name) values ($1, 'Pasta') returning id`, [h.hh])).id;
		await db.query(`insert into household_settings(household_id) values ($1)`, [h.hh]);
	}
});

describe('meerdere huishoudens', () => {
	beforeEach(async () => { await meedoen(wij, await uitnodigen(zij), 'Buur'); });

	test('je ziet en wijzigt alleen het gekozen huishouden', async () => {
		assert.deepEqual((await als(wij, 'select name, role from my_households()')).map((x) => `${x.name}:${x.role}`), ['Huis 1:beheerder', 'Huis 2:lid']);
		for (const [huis, h] of [[null, wij], [wij.hh, wij], [zij.hh, zij]]) {
			assert.deepEqual((await als(wij, 'select id from recipes', [], huis)).map((x) => x.id), [h.gerecht]);
			assert.deepEqual((await als(wij, 'select id from households', [], huis)).map((x) => x.id), [h.hh]);
			assert.equal((await als(wij, 'select id from members where user_id = auth.uid()', [], huis)).length, 1);
		}
		await assert.rejects(als(wij, `insert into recipes(household_id, name) values ($1, 'Fout')`, [zij.hh], wij.hh), /row-level security/);
		await als(wij, `insert into recipes(household_id, name) values ($1, 'Goed')`, [zij.hh], zij.hh);
		await als(wij, `update recipes set name = 'Stiekem' where id = $1`, [zij.gerecht], wij.hh);
		assert.equal((await rij('select name from recipes where id = $1', [zij.gerecht])).name, 'Pasta');
	});
	test('een huishouden waar je niet bij hoort geeft niets, ook niet je eigen gegevens', async () => {
		assert.equal((await als(zij, 'select id from recipes', [], wij.hh)).length, 0);
		await assert.rejects(als(zij, `select add_member('X')`, [], wij.hh), /not_a_member/);
		assert.equal((await als(zij, 'select id from recipes', [], 'onzin')).length, 0);
	});
	test('live meldingen: alle eigen huishoudens, nooit een ander', async () => {
		assert.equal((await als(wij, 'select id from recipes', [], 'realtime')).length, 2);
		assert.deepEqual((await als(zij, 'select id from recipes', [], 'realtime')).map((x) => x.id), [zij.gerecht]);
	});
	test('beheerder in het ene huis is dat niet in het andere', async () => {
		const zijn = (await rij('select id from members where household_id = $1 and user_id = $2', [zij.hh, zij.user])).id;
		await assert.rejects(als(wij, 'select remove_member($1)', [zijn], zij.hh), /not_admin/);
		await assert.rejects(als(wij, 'select remove_member($1)', [zijn], wij.hh), /member_not_found/);
		await als(wij, `update households set name = 'Gekaapt' where id = $1`, [zij.hh], zij.hh);
		assert.equal((await rij('select name from households where id = $1', [zij.hh])).name, 'Huis 2');
		// Beheer overdragen in huis 2 verandert de rol in huis 1 niet
		const buur = (await rij('select id from members where household_id = $1 and user_id = $2', [zij.hh, wij.user])).id;
		await als(zij, 'select make_admin($1)', [buur]);
		assert.deepEqual((await rijen('select role from members where user_id = $1 order by created_at', [wij.user])).map((x) => x.role), ['beheerder', 'beheerder']);
	});
	test('niet twee keer in hetzelfde huis, en hooguit vijf', async () => {
		const code = await uitnodigen(zij);
		await assert.rejects(meedoen(wij, code), /already_member/);
		assert.equal((await als(wij, 'select member_invite_info($1) i', [code]))[0].i.already, true);
		for (const n of [4, 5, 6]) await meedoen(wij, await uitnodigen(await huishouden(db, n)), 'X');
		await assert.rejects(meedoen(wij, await uitnodigen(await huishouden(db, 7))), /too_many_households/);
	});
	test('verlaten raakt één huishouden, account verwijderen alle', async () => {
		await als(wij, 'select leave_household()', [], zij.hh);
		assert.deepEqual((await als(wij, 'select name from my_households()')).map((x) => x.name), ['Huis 1']);
		await meedoen(wij, await uitnodigen(zij), 'Buur');
		await als(wij, 'select delete_my_account()');
		assert.deepEqual((await rijen('select name from households')).map((x) => x.name), ['Huis 2']);
		assert.equal((await rijen('select 1 from members where household_id = $1', [zij.hh])).length, 1);
	});
	test('AI-sleutel hoort bij het gekozen huishouden', async () => {
		const key = (await als(wij, `select create_mcp_key('x') k`, [], zij.hh))[0].k;
		assert.equal((await mcp.tool(key, 'huishouden')).data.huishouden, 'Huis 2');
		assert.equal((await mcp.tool(wij.key, 'huishouden')).data.huishouden, 'Huis 1');
		assert.equal((await als(wij, 'select id from mcp_keys', [], zij.hh)).length, 1);
	});
	test('gegevens downloaden bevat beide huishoudens', async () => {
		const d = (await als(wij, 'select export_my_data() d'))[0].d;
		assert.deepEqual(d.huishoudens.map((h) => [h.naam, h.jouw_rol, h.leden.length]), [['Huis 1', 'beheerder', 1], ['Huis 2', 'lid', 2]]);
	});
});

describe('alleen lijst', () => {
	beforeEach(async () => { await meedoen(oppas, await uitnodigen(wij, 'lijst'), 'Oppas'); });

	test('kan de lijst zien, aanvullen en afvinken', async () => {
		const id = (await als(oppas, `insert into shopping_items(household_id, name, added_by) values ($1, 'Kaas', $2) returning id`, [wij.hh, oppas.user]))[0].id;
		assert.equal((await als(oppas, 'update shopping_items set checked_at = now() where id = $1 returning id', [id])).length, 1);
		await als(oppas, `insert into pantry_batches(household_id, product_id, qty) values ($1, $2, 1000)`, [wij.hh, wij.product]);
		await als(oppas, `insert into shopping_trips(household_id, store_id) values ($1, $2)`, [wij.hh, wij.winkel]);
		assert.equal((await als(oppas, 'select id from stores')).length, 1);
	});
	test('kan verder niets wijzigen, ook niet rechtstreeks in de database', async () => {
		const nee = /row-level security|only_list|not_admin/;
		await assert.rejects(als(oppas, `insert into recipes(household_id, name) values ($1, 'X')`, [wij.hh]), nee);
		await assert.rejects(als(oppas, `insert into meal_plans(household_id, date) values ($1, current_date)`, [wij.hh]), nee);
		await assert.rejects(als(oppas, `insert into products(household_id, name) values ($1, 'X')`, [wij.hh]), nee);
		for (const [sql, p] of [[`update recipes set name = 'X' returning id`, []], ['delete from recipes returning id', []], [`update products set name = 'X' returning id`, []], ['delete from products returning id', []], [`update stores set name = 'X' returning id`, []], [`update household_settings set veg_target = 7 returning household_id`, []], [`update households set name = 'X' returning id`, []]])
			assert.equal((await als(oppas, sql, p)).length, 0, sql);
		for (const sql of [`select add_member('X')`, 'select create_member_invite()', `select create_mcp_key('x')`, 'select * from open_invites()', `select set_member_role('${wij.member}', 'lid')`, `select make_admin('${wij.member}')`, `select remove_member('${wij.member}')`, `select set_auto_pick('${wij.member}', true)`, `select move_meals('{}')`, `select undo_ai_change(gen_random_uuid())`])
			await assert.rejects(als(oppas, sql), nee, sql);
	});
	test('kan zichzelf niet meer rechten geven', async () => {
		await assert.rejects(als(oppas, `update members set role = 'beheerder' where user_id = auth.uid()`), /permission denied/);
	});
	test('beheerder kan de rol wijzigen; een gewoon lid niet', async () => {
		const id = (await rij('select id from members where user_id = $1', [oppas.user])).id;
		await als(wij, `select set_member_role($1, 'lid')`, [id]);
		assert.equal((await als(oppas, `insert into recipes(household_id, name) values ($1, 'Nu wel') returning id`, [wij.hh])).length, 1);
		const key = (await als(oppas, `select create_mcp_key('x') k`))[0].k;
		await assert.rejects(als(oppas, `select set_member_role($1, 'lijst')`, [wij.member]), /not_admin/);
		await als(wij, `select set_member_role($1, 'lijst')`, [id]);
		assert.match((await mcp.tool(key, 'gerechten_zoeken')).fout, /alleen lijst/);
		await assert.rejects(als(wij, `select set_member_role($1, 'lijst')`, [wij.member]), /member_not_found/);
	});
	test('gaat de laatste bewoner weg, dan wordt de oppas geen beheerder', async () => {
		await als(wij, 'select leave_household()');
		assert.equal((await rijen('select 1 from households where id = $1', [wij.hh])).length, 0);
	});
	test('telt niet mee als eter bij de eigen AI', async () => {
		assert.deepEqual((await mcp.tool(wij.key, 'huishouden')).data.leden, ['Lid 1']);
	});
});

describe('uitnodigingen', () => {
	test('bekijken en intrekken, alleen in het eigen huishouden', async () => {
		const code = await uitnodigen(wij);
		await uitnodigen(wij, 'lijst');
		assert.deepEqual((await als(wij, 'select role, by_member from open_invites()')).map((x) => `${x.role}:${x.by_member}`).sort(), ['lid:Lid 1', 'lijst:Lid 1']);
		assert.equal((await als(zij, 'select * from open_invites()')).length, 0);
		await assert.rejects(als(zij, 'select revoke_member_invite($1)', [code]), /invite_invalid/);
		await als(wij, 'select revoke_member_invite($1)', [code]);
		await assert.rejects(meedoen(oppas, code), /invite_invalid/);
	});
	test('een mislukte poging maakt de uitnodiging niet op', async () => {
		const code = await uitnodigen(zij);
		await meedoen(zij, code).catch(() => {});
		await meedoen(oppas, code, 'Oppas');
		assert.equal((await rijen('select 1 from members where user_id = $1', [oppas.user])).length, 1);
	});
	test('koppelen aan een lid zonder account', async () => {
		const kind = (await als(wij, `select add_member('Kind') i`))[0].i;
		const code = (await als(wij, 'select create_member_invite_for($1) c', [kind]))[0].c;
		await als(oppas, 'select accept_member_invite($1, $2)', [code, 'Kind']);
		assert.equal((await rij('select id from members where user_id = $1', [oppas.user])).id, kind);
	});
});
