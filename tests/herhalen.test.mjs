// Nog eens proberen na een haperende verbinding, bij voorraad en restjes. Draaien: npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { wereld } from './stores.mjs';

const schrijft = (v) => v.methode !== 'GET';
async function begin(qty = 1000) {
	const w = await wereld();
	const p = await w.product('Rijst');
	if (qty) await w.voorraad(p, qty);
	const t = await w.telefoon();
	const { limits } = await t.haal('reach.ts');
	limits.direct = 60;
	limits.queue = 120;
	await t.laden();
	return { w, p, t };
}

for (const soort of ['weg', 'kwijt', 'hangt', 500])
	test(`plusknop: gaat het één keer mis (${soort}), dan lost de app dat zelf op`, { timeout: 20000 }, async () => {
		const { w, p, t } = await begin();
		t.storingEven(1, soort, schrijft);
		await t.pantry.add(p, 500, null);
		assert.equal(await w.totaal(p), 1500);
		assert.equal(t.pantry.stockOf(p), 1500);
	});

test('plusknop: blijft het antwoord weg, dan telt opnieuw tikken niet dubbel', async () => {
	const { w, p, t } = await begin();
	t.storingEven(2, 'kwijt', schrijft);
	await assert.rejects(t.pantry.add(p, 500, null));
	await t.pantry.add(p, 500, null);
	assert.equal(await w.totaal(p), 1500);
	// Daarna is elke tik weer een nieuwe.
	await t.pantry.add(p, 500, null);
	assert.equal(await w.totaal(p), 2000);
	// Heeft de app intussen de echte voorraad laten zien, dan is een nieuwe tik ook echt nieuw.
	t.storingEven(2, 'kwijt', schrijft);
	await assert.rejects(t.pantry.add(p, 500, null));
	assert.equal(t.pantry.unsure, true);
	await t.pantry.load(true);
	assert.equal(t.pantry.unsure, false);
	assert.equal(t.pantry.stockOf(p), 2500);
	await t.pantry.add(p, 500, null);
	assert.equal(await w.totaal(p), 3000);
});

test('minknop en open pak: idem, en ongedaan maken klopt daarna', async () => {
	const { w, p, t } = await begin();
	const prod = t.pantry.product(p);
	t.storingEven(1, 'kwijt', schrijft);
	const undo = await t.pantry.undoable(prod, () => t.pantry.takeOne(prod));
	assert.equal(await w.totaal(p), 500);
	assert.equal(t.pantry.stockOf(p), 500);
	// Ook het ongedaan maken zelf mag misgaan.
	t.storingEven(2, 'kwijt', schrijft);
	await assert.rejects(undo());
	await undo();
	assert.equal(await w.totaal(p), 1000);
	assert.equal(t.pantry.stockOf(p), 1000);
});

test('ongedaan maken van opmaken: de partij komt één keer terug', async () => {
	const { w, p, t } = await begin(500);
	const prod = t.pantry.product(p);
	const undo = await t.pantry.undoable(prod, () => t.pantry.takeOne(prod));
	t.storingEven(2, 'kwijt', schrijft);
	await undo().catch(() => {});
	await undo().catch(() => {});
	await undo();
	assert.equal(await w.totaal(p), 500);
	assert.equal(t.pantry.stockOf(p), 500);
});

test('een pak een eigen datum geven: samen of helemaal niet', async () => {
	const { w, p, t } = await begin(700);
	const part = t.pantry.partsOf(t.pantry.product(p)).find((x) => x.open);
	assert.equal(part.qty, 200);
	t.storing((v) => (schrijft(v) && v.methode !== 'POST' ? 'weg' : undefined));
	let n = 0;
	t.storing((v) => (schrijft(v) && n++ === 1 ? 'weg' : undefined));
	await t.pantry.setPartExpiry(part, '2027-03-01').catch(() => {});
	assert.equal(await w.totaal(p), 700);
	t.storing();
	const over = t.pantry.partsOf(t.pantry.product(p)).find((x) => x.qty === 200);
	await t.pantry.setPartExpiry(over, '2027-03-01');
	assert.deepEqual(await w.partijen(p), [{ qty: 200, tot: '2027-03-01' }, { qty: 500, tot: null }]);
	assert.equal(t.pantry.stockOf(p), 700);
});

async function metRestjes(porties) {
	const x = await begin();
	const [l] = await x.w.sql(`insert into leftovers(household_id, name, portions, until) values ($1, 'Nasi', $2, current_date + 2) returning id`, [x.w.hh, porties]);
	await x.w.sql(`insert into meal_plans(household_id, date, kind, leftover_id, servings) values ($1, current_date, 'restjes', $2, 1)`, [x.w.hh, l.id]);
	await x.t.laden(true);
	const n = x.t.kitchen.portions(x.t.kitchen.plans[0]);
	return { ...x, n, over: async () => (await x.w.sql('select portions from leftovers')).map((r) => r.portions), plan: () => x.t.kitchen.plans[0] };
}
test('restjes gegeten: porties gaan er één keer af, ook als het antwoord kwijtraakt', async () => {
	const { t, n, over, plan } = await metRestjes(10);
	t.storingEven(1, 'kwijt', (v) => schrijft(v) && (v.pad.startsWith('rpc/') || v.pad.startsWith('meal_plans')));
	await t.kitchen.eatLeftover(plan()).catch(() => {});
	await t.kitchen.eatLeftover(plan());
	assert.deepEqual(await over(), [10 - n]);
	assert.equal(t.kitchen.leftovers[0].portions, 10 - n);
	assert.ok(plan().cooked_at);
});
test('restjes helemaal op: weg, en de dag staat als gegeten', async () => {
	const { t, over, plan } = await metRestjes(1);
	await t.kitchen.eatLeftover(plan());
	assert.deepEqual(await over(), []);
	assert.equal(t.kitchen.leftovers.length, 0);
	assert.ok(plan().cooked_at);
});
test('restjes bewaren: antwoord kwijt en nog eens geeft één bakje', async () => {
	const { w, t } = await begin();
	t.storingEven(2, 'kwijt', schrijft);
	await assert.rejects(t.kitchen.addLeftover('Soep', null, 2));
	const l = await t.kitchen.addLeftover('Soep', null, 2);
	assert.equal(l.name, 'Soep');
	assert.equal((await w.sql('select 1 from leftovers')).length, 1);
	assert.equal(t.kitchen.leftovers.length, 1);
	await t.kitchen.addLeftover('Soep', null, 2);
	assert.equal((await w.sql('select 1 from leftovers')).length, 2, 'een tweede bakje kan gewoon');
});
