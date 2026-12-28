// Schaplabels delen om de scanner te verbeteren. Draaien: npm test
import { before, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { alsGebruiker, database, huishouden } from './omgeving.mjs';

let db, wij, zij;
const FOTO = '/9j/' + 'A'.repeat(400);
const als = async (wie, sql, p = []) => (await alsGebruiker(db, wie.user, sql, p)).rows;
const aantal = async (w = 'true') => (await db.query(`select count(*)::int n from scan_photos where ${w}`)).rows[0].n;
const zet = (wie, aan) => als(wie, 'select set_scan_sharing($1)', [aan]);
const deel = (wie, x = {}) => als(wie, 'select share_scan($1, $2, $3, $4, $5, $6) id', [x.kind ?? 'prijs', 'Lidl', x.foto ?? FOTO, JSON.stringify(x.lines ?? [{ text: '1.29' }]), '{"price":129}', '{"price":1.29}']);

before(async () => { db = await database(); });
beforeEach(async () => {
	await db.exec('delete from households; delete from auth.users;');
	wij = await huishouden(db, 1);
	zij = await huishouden(db, 2);
});

test('staat uit: niets wordt aangenomen, ook niet rechtstreeks', async () => {
	await assert.rejects(deel(wij), /Delen staat uit/);
	await zet(wij, true);
	await assert.rejects(als(wij, `insert into scan_photos(user_id, kind, photo, lines, read, truth) values ($1, 'prijs', $2, '[]', '{}', '{}')`, [wij.user, FOTO]), /permission denied/);
	await assert.rejects(als(zij, `insert into scan_sharing(user_id) values ($1)`, [zij.user]), /permission denied/);
	await assert.rejects(deel(zij), /Delen staat uit/);
	assert.equal(await aantal(), 0);
});

test('aan: alleen jij ziet je foto, en kunt hem verwijderen', async () => {
	await zet(wij, true);
	const [{ id }] = await deel(wij);
	assert.deepEqual((await als(wij, 'select kind, store, read, truth from scan_photos')).map((x) => [x.kind, x.store, x.read.price, x.truth.price]), [['prijs', 'Lidl', 129, 1.29]]);
	assert.equal((await als(zij, 'select * from scan_photos')).length, 0);
	await als(zij, 'delete from scan_photos where id = $1', [id]);
	assert.equal(await aantal(), 1);
	await als(wij, 'delete from scan_photos where id = $1', [id]);
	assert.equal(await aantal(), 0);
});

test('uit: alles van jou is meteen weg, van een ander niet', async () => {
	for (const h of [wij, zij]) { await zet(h, true); await deel(h); }
	await zet(wij, false);
	assert.deepEqual([await aantal(`user_id = '${wij.user}'`), await aantal(`user_id = '${zij.user}'`)], [0, 1]);
	await assert.rejects(deel(wij), /Delen staat uit/);
	await db.query('delete from auth.users where id = $1', [zij.user]);
	assert.equal(await aantal(), 0);
});

test('na 90 dagen weg, en nooit meer dan 200', async () => {
	await zet(wij, true);
	await db.query(`insert into scan_photos(user_id, created_at, kind, photo, lines, read, truth) select $1, now() - interval '91 days', 'prijs', $2, '[]', '{}', '{}'`, [wij.user, FOTO]);
	await db.query(`insert into scan_photos(user_id, created_at, kind, photo, lines, read, truth) select $1, now() - (n || ' hours')::interval - interval '2 days', 'prijs', $2, '[]', '{}', '{}' from generate_series(1, 200) n`, [wij.user, FOTO]);
	await deel(wij);
	assert.deepEqual([await aantal(), await aantal(`created_at < now() - interval '90 days'`), await aantal(`created_at > now() - interval '1 minute'`)], [200, 0, 1]);
});

test('alleen kleine foto\'s, en hooguit 40 per dag', async () => {
	await zet(wij, true);
	await assert.rejects(deel(wij, { foto: '/9j/' + 'A'.repeat(200000) }), /check constraint/);
	await assert.rejects(deel(wij, { foto: '<script>' }), /check constraint/);
	await assert.rejects(deel(wij, { kind: 'anders' }), /check constraint/);
	for (let i = 0; i < 40; i++) await deel(wij);
	await assert.rejects(deel(wij), /genoeg gedeeld/);
});

test('in je eigen download, en niet voor bezoekers', async () => {
	await zet(wij, true);
	await deel(wij);
	const g = (await als(wij, 'select export_my_data() g'))[0].g;
	assert.deepEqual([g.gedeelde_scans.length, g.gedeelde_scans[0].goed.price, g.account.email], [1, 1.29, '1@voorbeeld.nl']);
	const r = (await db.query(`select bool_or(has_function_privilege('anon', p.oid, 'execute')) a from pg_proc p where proname in ('share_scan', 'set_scan_sharing', 'tidy_scans')`)).rows[0];
	assert.equal(r.a, false);
});
