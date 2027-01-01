// Zelf een product uit een groep gekozen: dan gaat precies dat product van de voorraad af. Draaien: npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { wereld } from './stores.mjs';

/** Een groep met twee soorten pindakaas. Pot B is eerder over datum, dus zonder keuze gaat die op. */
async function groep() {
	const w = await wereld();
	const group_id = randomUUID();
	const a = await w.product('Pindakaas Calve', { group_id, group_name: 'Pindakaas' });
	const b = await w.product('Pindakaas Jumbo', { group_id, group_name: 'Pindakaas' });
	const [r] = await w.sql(`insert into recipes(household_id, name, servings) values ($1, 'Sate', 1) returning id`, [w.hh]);
	for (const [i, [p, name]] of [[a, 'pindakaas a'], [b, 'pindakaas b']].entries())
		await w.sql(`insert into recipe_ingredients(household_id, recipe_id, product_id, name, qty, unit, sort, choice) values ($1, $2, $3, $4, 100, 'g', $5, 'pot')`, [w.hh, r.id, p, name, i]);
	await w.voorraad(a, 500, '2027-12-01');
	await w.voorraad(b, 500, '2027-06-01');
	const t = await w.telefoon();
	await t.laden();
	const label = (p) => t.kitchen.choicesOf(r.id)[0].options.find((o) => o.product_id === p).label;
	return { w, t, a, b, rid: r.id, label };
}

test('koken met een zelf gekozen product boekt dat product af, niet een ander uit de groep', async () => {
	const { w, t, a, b, rid, label } = await groep();
	const p = await t.kitchen.savePlan({ date: '2099-01-01', kind: 'recept', recipe_id: rid, choices: { pot: label(a) }, cooks: [], eaters: null, guests: 0, servings: 1 });
	await t.kitchen.cookAsPlanned(p);
	assert.equal(await w.totaal(a), 400);
	assert.equal(await w.totaal(b), 500);
});

test('niets gekozen: dan gaat op wat het eerst over datum is', async () => {
	const { t, a, b } = await groep();
	assert.deepEqual(t.kitchen.deduction([{ product_id: a, qty: 100 }])[0].uses.map((u) => u.product_id), [b]);
});

test('gekozen en gewone behoefte aan hetzelfde product samen: het gekozen product wordt eerst apart gehouden', async () => {
	const { t, a, b } = await groep();
	const rows = t.kitchen.deduction([{ product_id: a, qty: 900 }, { product_id: a, qty: 200, exact: true }]);
	assert.deepEqual(rows[1].uses, [{ product_id: a, qty: 200 }]);
	assert.equal(rows[1].short, false);
	assert.deepEqual(rows[0].uses, [{ product_id: b, qty: 500 }, { product_id: a, qty: 300 }]);
	assert.equal(rows[0].short, true);
});

test('optellen over gerechten houdt gekozen en gewoon apart', async () => {
	const { t, a, b } = await groep();
	assert.deepEqual(t.kitchen.addNeeds([{ product_id: a, qty: 100, exact: true }, { product_id: a, qty: 50 }, { product_id: b, qty: 10 }, { product_id: a, qty: 25, exact: true }]), [
		{ product_id: a, qty: 125, exact: true },
		{ product_id: a, qty: 50 },
		{ product_id: b, qty: 10 }
	]);
});

test('is alleen het andere product in huis, dan is het gekozen product niet in huis', async () => {
	const { w, a, rid, label } = await groep();
	await w.sql('delete from pantry_batches where product_id = $1', [a]);
	const t = await w.telefoon();
	await t.laden();
	assert.deepEqual(t.kitchen.availability(rid, { pot: label(a) }), { have: 0, total: 1 });
	assert.equal(t.kitchen.availability(rid).have, 1);
	const [ing] = t.kitchen.ingredientsFor(rid, { pot: label(a) });
	assert.equal(t.kitchen.isExact(rid, ing, { pot: label(a) }), true);
	assert.equal(t.kitchen.isExact(rid, t.kitchen.ingredientsFor(rid)[0]), false);
});
