// Pansist zonder voorraad: de lijst komt uit het weekmenu, en wat je kocht hoort bij het gerecht waar het voor is. Draaien: npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { wereld } from './stores.mjs';
import { addDaysISO, todayISO } from '../src/lib/format.ts';

const dag = (n) => addDaysISO(todayISO(), n);
/** Een huishouden zonder voorraad, met rijst als product en verder losse ingrediënten. */
async function begin(mode = 'boodschappen') {
	const w = await wereld();
	await w.sql('update household_settings set use_mode = $2 where household_id = $1', [w.hh, mode]);
	const rijst = await w.product('Rijst', { pack: 1000 });
	await w.voorraad(rijst, 5000); // van toen de voorraad nog aan stond
	const gerecht = async (name, ings, servings = 1) => {
		const [r] = await w.sql('insert into recipes(household_id, name, servings) values ($1, $2, $3) returning id', [w.hh, name, servings]);
		for (const [i, [product, naam, qty, unit]] of ings.entries()) await w.sql('insert into recipe_ingredients(household_id, recipe_id, product_id, name, qty, unit, sort) values ($1, $2, $3, $4, $5, $6, $7)', [w.hh, r.id, product, naam, qty, unit, i]);
		return r.id;
	};
	const nasi = await gerecht('Nasi', [[rijst, 'rijst', 300, 'g'], [null, 'ui', 1, null], [null, 'prei', 200, 'g'], [null, 'Olijfolie', 2, 'el'], [null, 'zout', null, null], [null, 'ketjap', null, null]]);
	const curry = await gerecht('Curry', [[rijst, 'rijst', 400, 'g'], [null, 'Ui', 2, null], [null, 'ui', 50, 'g']]);
	const t = await w.telefoon();
	await t.laden();
	const plan = (rid, n, v = {}) => t.kitchen.savePlan({ date: dag(n), kind: 'recept', recipe_id: rid, choices: null, cooks: [], eaters: null, guests: 0, servings: 1, ...v });
	const lijst = (x = t) => Object.fromEntries(x.shopping.lines.map((l) => [l.name, l.text ?? l.qty]));
	const regel = (naam, x = t) => x.shopping.lines.find((l) => l.name === naam);
	return { w, t, rijst, nasi, curry, plan, lijst, regel };
}

test('elk ingrediënt komt op de lijst, ook zonder product, en de oude voorraad telt niet mee', async () => {
	const { t, nasi, curry, plan, lijst, regel } = await begin();
	await plan(nasi, 0);
	assert.deepEqual(lijst(), { Rijst: 1000, Ui: 1, Prei: 200, Ketjap: null });
	assert.equal(regel('Rijst').need, 300);
	assert.equal(regel('Prei').category, 'groente');
	assert.deepEqual(t.shopping.staples.map((x) => x.name), ['Olijfolie']);
	// Twee gerechten: dezelfde naam is één regel, met de eenheden apart.
	await plan(curry, 2);
	assert.deepEqual(lijst(), { Rijst: 1000, Ui: '3 + 50 g', Prei: 200, Ketjap: null });
	assert.equal(regel('Rijst').need, 700);
	assert.equal(regel('Ui').reasons.length, 2);
	assert.deepEqual([...t.shopping.openPerPlan.values()], [4, 3]);
});

test('afgevinkt blijft van de lijst, ook de volgende dag en op een andere telefoon; een nieuw gerecht vraagt het opnieuw', async () => {
	const { w, t, rijst, nasi, curry, plan, lijst, regel } = await begin();
	await plan(nasi, 3);
	for (const n of ['Rijst', 'Ui', 'Prei', 'Ketjap']) await t.shopping.check(regel(n));
	assert.deepEqual(lijst(), {});
	assert.equal(await w.totaal(rijst), 5000);
	assert.equal(t.shopping.done.length, 4);
	await w.sql(`update shopping_items set checked_at = now() - interval '5 days'`);
	const ander = await w.telefoon(await w.lid('Anna'));
	await ander.laden();
	assert.deepEqual(lijst(ander), {});
	assert.equal(ander.shopping.done.length, 0, 'oude aankopen staan niet meer bij Afgevinkt');
	await plan(curry, 4);
	assert.deepEqual(lijst(), { Rijst: 1000, Ui: '2 + 50 g' });
	assert.equal(regel('Rijst').need, 400);
});

test('meer porties: alleen wat erbij komt, en wat er van het pak over was telt mee', async () => {
	const { t, nasi, plan, lijst, regel } = await begin();
	const p = await plan(nasi, 1);
	for (const n of ['Rijst', 'Prei']) await t.shopping.check(regel(n));
	await t.kitchen.savePlan({ ...p, extra_portions: 1 });
	assert.equal(regel('Rijst'), undefined, 'er zat 1 kg in het pak en er is 600 g nodig');
	assert.equal(lijst().Prei, 200);
	// Verplaatsen naar een andere dag verandert niets aan wat je al hebt.
	await t.kitchen.savePlan({ ...p, extra_portions: 0, date: dag(5) });
	assert.deepEqual(Object.keys(lijst()), ['Ui', 'Ketjap']);
});

test('terugzetten, en het gerecht weghalen', async () => {
	const { t, nasi, plan, lijst, regel } = await begin();
	const p = await plan(nasi, 1);
	for (const n of ['Ui', 'Rijst']) await t.shopping.check(regel(n));
	for (const { item } of [...t.shopping.done]) await t.shopping.uncheck(item, false);
	assert.deepEqual(Object.keys(lijst()).sort(), ['Ketjap', 'Prei', 'Rijst', 'Ui']);
	await t.shopping.check(regel('Ui'));
	await t.kitchen.clearPlan(p.id);
	assert.deepEqual(lijst(), {});
	await plan(nasi, 1);
	assert.ok(regel('Ui'), 'opnieuw gepland is een nieuw gerecht');
});

test('heb ik al: van de lijst zonder aankoop, en terug te zetten', async () => {
	const { w, t, nasi, plan, lijst, regel } = await begin();
	await plan(nasi, 1);
	await t.shopping.had(regel('Rijst'));
	await t.shopping.had(regel('Ui'));
	assert.deepEqual(Object.keys(lijst()), ['Prei', 'Ketjap']);
	assert.deepEqual((await w.sql(`select distinct source, store_id from shopping_items`)), [{ source: 'thuis', store_id: null }]);
	await t.shopping.uncheck(t.shopping.done.find((x) => x.item.name === 'Ui').item, false);
	assert.ok(regel('Ui'));
});

test('altijd in de kast: eraf voor elk gerecht, en weer erop', async () => {
	const { t, nasi, curry, plan, lijst } = await begin();
	await plan(nasi, 0);
	await plan(curry, 1);
	await t.kitchen.setStaple(['Rijst'], true);
	assert.equal(lijst().Rijst, undefined);
	assert.deepEqual(t.shopping.staples.map((x) => x.name), ['Olijfolie', 'rijst']);
	await t.kitchen.setStaple(['olijfolie'], false);
	assert.equal(lijst().Olijfolie, 2);
	await t.kitchen.setStaple(['rijst'], false);
	assert.equal(lijst().Rijst, 1000);
});

test('zelf op de lijst gezet telt mee voor het gerecht, en komt na afvinken niet terug', async () => {
	const { t, rijst, nasi, plan, lijst } = await begin();
	await t.shopping.addManual('rijst', rijst, 1000, null);
	await t.shopping.addManual('prei', null, null, null);
	await plan(nasi, 1);
	assert.deepEqual(Object.keys(lijst()).sort(), ['Ketjap', 'Rijst', 'Ui', 'prei']);
	for (const l of t.shopping.lines.filter((x) => x.manual)) await t.shopping.check(l);
	assert.deepEqual(Object.keys(lijst()).sort(), ['Ketjap', 'Ui']);
});

test('een losse regel bij een winkel zetten, en daar afvinken', async () => {
	const { w, t, nasi, plan, regel } = await begin();
	await w.sql(`insert into stores(household_id, name) values ($1, 'Lidl')`, [w.hh]);
	await t.laden(true);
	await plan(nasi, 1);
	assert.equal(regel('Prei').store_id, null);
	await t.shopping.toStore(regel('Prei'), w.winkel);
	assert.equal(t.shopping.lines.filter((l) => l.name === 'Prei').length, 1);
	assert.equal(regel('Prei').store_id, w.winkel);
	await t.shopping.check(regel('Prei'));
	assert.equal(regel('Prei'), undefined);
});

test('een deel gekocht: de rest blijft staan', async () => {
	const { t, curry, nasi, plan, regel } = await begin();
	await plan(nasi, 0);
	await plan(curry, 1, { extra_portions: 2 });
	assert.deepEqual([regel('Rijst').qty, regel('Rijst').need], [2000, 1500]);
	await t.shopping.check(regel('Rijst'), 1000);
	assert.deepEqual([regel('Rijst').qty, regel('Rijst').need], [1000, 500]);
	await t.shopping.check(regel('Rijst'));
	assert.equal(regel('Rijst'), undefined);
});

for (const soort of ['weg', 'kwijt', 500])
	test(`slecht bereik (${soort}): meteen van de lijst en later precies één keer gekocht`, { timeout: 20000 }, async () => {
		const { w, t, nasi, plan, lijst, regel } = await begin();
		const { limits } = await t.haal('reach.ts');
		limits.direct = 60;
		limits.queue = 120;
		await plan(nasi, 1);
		t.storing((v) => (v.methode !== 'GET' ? soort : undefined));
		await t.shopping.check(regel('Ui'));
		await t.shopping.check(regel('Rijst'));
		assert.deepEqual(Object.keys(lijst()), ['Prei', 'Ketjap']);
		t.storing();
		await t.shopping.flush();
		assert.equal(t.shopping.pending.length, 0);
		assert.deepEqual(Object.keys(lijst()), ['Prei', 'Ketjap']);
		assert.equal((await w.sql('select id from shopping_items')).length, 2);
	});

test('winkelronde: wat je al hebt komt niet terug als "niet meer nodig"', async () => {
	const { w, t, nasi, plan, lijst, regel } = await begin();
	await plan(nasi, 1);
	await t.shopping.startTrip(w.winkel);
	await t.shopping.had(regel('Rijst'));
	await t.shopping.check(regel('Ui'));
	assert.deepEqual(Object.keys(lijst()), ['Prei', 'Ketjap']);
	await t.shopping.finishTrip(t.shopping.openTrips[0]);
	assert.deepEqual(Object.keys(lijst()), ['Prei', 'Ketjap']);
});

test('gekookt: niets afgeboekt, en niets over wat er te weinig was', async () => {
	const { w, t, rijst, nasi, plan } = await begin('koken');
	const p = await plan(nasi, 0);
	assert.equal(t.kitchen.checkDays([dag(0)]).size, 0);
	const r = await t.kitchen.cookAsPlanned(p);
	assert.deepEqual([r.count, r.short], [0, 0]);
	await r.undo();
	assert.equal(t.kitchen.plan(dag(0)).cooked_at, null);
	assert.equal(await w.totaal(rijst), 5000);
	assert.equal(t.kitchen.listOn, false);
	assert.equal(t.pantry.stockOf(rijst), 0, 'voor de app is er niets in huis');
});

test('weer aanzetten: de oude voorraad staat er nog', async () => {
	const { t, rijst, nasi, plan, lijst } = await begin();
	await plan(nasi, 1);
	await t.kitchen.saveSettings({ use_mode: 'alles' });
	assert.equal(t.pantry.stockOf(rijst), 5000);
	assert.deepEqual(lijst(), {}, 'er is genoeg rijst, en losse ingrediënten horen hier niet');
	await t.kitchen.restartStock();
	assert.equal(t.pantry.stockOf(rijst), 0);
	assert.deepEqual(lijst(), { Rijst: 1000 });
});

test('prijzen uit: geen kosten, aanbiedingen of vergelijking, en weer aan met alles er nog', async () => {
	const { w, t, rijst, nasi } = await begin('alles');
	await w.sql(`insert into product_prices(household_id, product_id, store_id, price) values ($1, $2, $3, 2.5)`, [w.hh, rijst, w.winkel]);
	await w.sql(`insert into product_prices(household_id, product_id, store_id, price, is_offer, offer_until) values ($1, $2, $3, 2, true, $4)`, [w.hh, rijst, w.winkel, dag(3)]);
	await t.laden(true);
	const stand = () => [!!t.pantry.pick(rijst), t.pantry.offers.length, !!t.kitchen.costPerPortion(nasi), t.kitchen.gapsOf(nasi).price];
	assert.deepEqual(stand(), [true, 1, true, 0]);
	await t.kitchen.saveSettings({ show_prices: false });
	assert.deepEqual(stand(), [false, 0, false, 0]);
	assert.equal(t.pantry.prices.length, 2, 'er wordt niets gewist');
	await t.kitchen.saveSettings({ show_prices: true });
	assert.deepEqual(stand(), [true, 1, true, 0]);
	// Zonder lijst zijn prijzen ook niet nodig.
	await t.kitchen.saveSettings({ use_mode: 'koken' });
	assert.equal(t.kitchen.pricesOn, false);
	assert.deepEqual(stand(), [false, 0, false, 0]);
});
