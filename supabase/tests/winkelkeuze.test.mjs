// De winkelkeuze voor deze keer wordt bij het huishouden bewaard. Draaien: npm test
import { before, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { database, huishouden } from './omgeving.mjs';

let db, wij;
before(async () => { db = await database(); });
beforeEach(async () => { await db.exec('delete from households; delete from auth.users;'); wij = await huishouden(db, 1); });
const zet = (v) => db.query('insert into household_settings(household_id, list_plan) values ($1, $2) on conflict (household_id) do update set list_plan = excluded.list_plan returning list_plan, allergies', [wij.hh, v]);

test('bewaren en weer leegmaken raakt andere instellingen niet', async () => {
	await db.query(`insert into household_settings(household_id, allergies) values ($1, '{ei}') on conflict (household_id) do update set allergies = '{ei}'`, [wij.hh]);
	const plan = { to: 'goedkoopst', since: '2026-12-29T10:00:00Z', stay: [], also: [] };
	assert.deepEqual((await zet(plan)).rows[0], { list_plan: plan, allergies: ['ei'] });
	assert.deepEqual((await zet(null)).rows[0], { list_plan: null, allergies: ['ei'] });
});
test('onzin wordt geweigerd', async () => {
	await assert.rejects(zet({ to: 'x' }), /list_plan_check/);
	await assert.rejects(zet(JSON.stringify([1])), /list_plan_check/);
});
