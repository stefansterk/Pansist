// Opslaan terwijl de verbinding hapert: nooit half, en opnieuw proberen verandert niets extra. Draaien: npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { wereld } from './stores.mjs';

const ING = (name, qty = 1) => ({ product_id: null, name, qty, unit: 'st', choice: null });

test('gerecht bewaren: valt de verbinding weg, dan blijven de oude ingrediënten staan', async () => {
	const w = await wereld();
	const t = await w.telefoon();
	await t.laden();
	const r = await t.kitchen.saveRecipe({ name: 'Soep', servings: 4 }, [ING('ui'), ING('wortel')]);
	const namen = async () => (await w.sql('select name from recipe_ingredients where recipe_id = $1 order by sort', [r.id])).map((x) => x.name);
	assert.deepEqual(await namen(), ['ui', 'wortel']);
	// Na hooguit één verzoek is de verbinding weg, welk verzoek dat ook is.
	let n = 0;
	t.storing((v) => (v.methode !== 'GET' && n++ > 0 ? 'weg' : undefined));
	await t.kitchen.saveRecipe({ id: r.id, name: 'Tomatensoep' }, [ING('tomaat'), ING('ui'), ING('room')]).catch(() => {});
	const nu = await namen();
	assert.ok(['ui,wortel', 'tomaat,ui,room'].includes(nu.join()), `half bewaard: ${nu}`);
	const [{ name }] = await w.sql('select name from recipes where id = $1', [r.id]);
	assert.equal(name === 'Tomatensoep', nu.length === 3, 'naam en ingrediënten horen bij elkaar');
	t.storing();
	const r2 = await t.kitchen.saveRecipe({ id: r.id, name: 'Tomatensoep' }, [ING('tomaat'), ING('ui'), ING('room')]);
	assert.equal(r2.servings, 4, 'wat niet is meegegeven blijft staan');
	assert.deepEqual(t.kitchen.ingredientsOf(r.id).map((x) => x.name), ['tomaat', 'ui', 'room']);
});

test('nieuw gerecht: antwoord kwijt en opnieuw proberen geeft één gerecht', async () => {
	const w = await wereld();
	const t = await w.telefoon();
	await t.laden();
	const id = crypto.randomUUID();
	t.storingEven(1, 'kwijt', (v) => v.methode !== 'GET');
	await assert.rejects(t.kitchen.saveRecipe({ name: 'Pasta' }, [ING('penne')], id));
	await t.kitchen.saveRecipe({ name: 'Pasta' }, [ING('penne')], id);
	assert.equal((await w.sql('select 1 from recipes')).length, 1);
	assert.equal((await w.sql('select 1 from recipe_ingredients')).length, 1);
});

// ---------- kopen, bezorgd en koken ----------

/** Een huishouden met rijst in huis. */
async function metRijst(qty = 0, v = {}) {
	const w = await wereld();
	const p = await w.product('Rijst', { min_qty: 500, ...v });
	if (qty) await w.voorraad(p, qty);
	const t = await w.telefoon();
	await t.laden();
	return { w, p, t, regel: () => t.shopping.lines.find((l) => l.product_id === p) };
}
const schrijft = (v) => v.methode !== 'GET';

for (const soort of ['weg', 'kwijt', 500])
	test(`500 g kopen met drie mislukte pogingen (${soort}): daarna precies 500 g`, async () => {
		const { w, p, t, regel } = await metRijst();
		assert.equal(regel().qty, 500);
		// Zonder internet afgevinkt, en daarna drie keer op rij net te weinig bereik. Dat gaat mis bij het laatste verzoek.
		t.browser.navigator.onLine = false;
		await t.gebeurt('offline');
		await t.shopping.check(regel());
		t.browser.navigator.onLine = true;
		t.storing((v) => (schrijft(v) && (v.pad.startsWith('rpc/') || v.pad === 'shopping_items') ? soort : undefined));
		await t.gebeurt('online');
		for (let n = 0; n < 2; n++) await t.shopping.flush();
		assert.equal(t.verzoeken.filter((v) => schrijft(v) && v.pad === 'rpc/buy_item').length, 3);
		t.storing();
		await t.shopping.flush();
		assert.equal(await w.totaal(p), 500);
		assert.equal(t.pantry.stockOf(p), 500);
		assert.equal((await w.sql('select 1 from shopping_items where checked_at is not null')).length, 1);
		assert.equal(t.shopping.pending.length, 0);
	});

test('eigen regel afvinken, drie keer geen antwoord: één keer in de voorraad', async () => {
	const { w, p, t } = await metRijst(0, { min_qty: 0 });
	await t.shopping.addManual('', p, 500, w.winkel);
	const l = t.shopping.lines.find((x) => x.manual);
	t.storingEven(3, 'kwijt', schrijft);
	// Drie keer op dezelfde regel getikt, met een wachtrij die het intussen ook probeert.
	for (let n = 0; n < 3; n++) await t.shopping.check(l).catch(() => {});
	await t.shopping.flush();
	t.storing();
	await t.shopping.flush();
	await t.shopping.flush();
	assert.equal(t.shopping.pending.length, 0);
	assert.equal(await w.totaal(p), 500);
	assert.equal(t.pantry.stockOf(p), 500);
});

test('bezorgd melden: eerste poging mislukt halverwege, daarna telt alles precies één keer', async () => {
	const { w, p, t } = await metRijst();
	const q = await w.product('Melk', { unit: 'ml', pack: 1000 });
	for (const [id, n] of [[p, 500], [q, 2000]]) await w.sql(`insert into shopping_items(household_id, product_id, name, qty, ordered_at, delivery_date) values ($1, $2, 'x', $3, now(), current_date)`, [w.hh, id, n]);
	await t.laden(true);
	const items = [...t.shopping.items];
	assert.equal(items.length, 2);
	t.storingEven(1, 'kwijt', (v) => schrijft(v) && (v.pad.startsWith('rpc/') || (v.pad === 'shopping_items' && v.url.href.includes(items[1].id))));
	await assert.rejects(t.shopping.delivered(items));
	await t.shopping.delivered(items);
	assert.deepEqual([await w.totaal(p), await w.totaal(q)], [500, 2000]);
	assert.deepEqual([t.pantry.stockOf(p), t.pantry.stockOf(q)], [500, 2000]);
});

async function metGerecht(qty) {
	const x = await metRijst(qty, { min_qty: 0 });
	const [r] = await x.w.sql(`insert into recipes(household_id, name, servings) values ($1, 'Nasi', 1) returning id`, [x.w.hh]);
	await x.w.sql(`insert into recipe_ingredients(household_id, recipe_id, product_id, name, qty, unit) values ($1, $2, $3, 'rijst', 300, 'g')`, [x.w.hh, r.id, x.p]);
	await x.w.sql(`insert into meal_plans(household_id, date, recipe_id) values ($1, current_date, $2)`, [x.w.hh, r.id]);
	await x.t.laden(true);
	return { ...x, plan: () => x.t.kitchen.plans[0] };
}
for (const soort of ['weg', 'kwijt'])
	test(`koken met 300 g uit 1000 g, eerste poging mislukt (${soort}): daarna 700 g`, async () => {
		const { w, p, t, plan } = await metGerecht(1000);
		// Het laatste verzoek van het koken gaat mis: dat waarmee de dag als gekookt wordt gemarkeerd.
		t.storingEven(1, soort, (v) => schrijft(v) && (v.pad.startsWith('rpc/') || v.pad.startsWith('meal_plans')));
		await assert.rejects(t.kitchen.cookAsPlanned(plan()));
		await t.kitchen.cookAsPlanned(plan());
		assert.equal(await w.totaal(p), 700);
		assert.equal(t.pantry.stockOf(p), 700);
		assert.ok(plan().cooked_at);
		assert.deepEqual(plan().used.map((u) => u.qty), [300]);
		// Terugzetten, waarvan het antwoord ook een keer kwijtraakt.
		t.storingEven(1, 'kwijt', schrijft);
		await assert.rejects(t.kitchen.undoCooked(plan()));
		await t.kitchen.undoCooked(plan());
		assert.equal(await w.totaal(p), 1000);
		assert.equal(t.pantry.stockOf(p), 1000);
	});

test('koken: de dag nog eens bewaren na een kwijtgeraakt antwoord maakt koken niet ongedaan', async () => {
	const { w, p, t, plan } = await metGerecht(1000);
	const oud = plan();
	t.storingEven(1, 'kwijt', (v) => v.pad.startsWith('rpc/'));
	await assert.rejects(t.kitchen.cookAsPlanned(oud));
	// Het dagvenster bewaart eerst de dag en kookt dan, met wat het nog van voor de fout weet.
	const na = await t.kitchen.savePlan({ ...oud, guests: 1 });
	assert.ok(na.cooked_at);
	await t.kitchen.cookAsPlanned(na);
	assert.equal(await w.totaal(p), 700);
});

test('antwoord kwijt bij terugzetten van een aankoop: één keer eraf', async () => {
	const { w, p, t, regel } = await metRijst(100);
	await t.shopping.check(regel());
	assert.equal(await w.totaal(p), 600);
	const { item } = t.shopping.done[0];
	t.storingEven(1, 'kwijt', schrijft);
	await t.shopping.uncheck(item, false).catch(() => {});
	t.storing();
	const nog = t.shopping.done.find((x) => x.item.id === item.id);
	if (nog) await t.shopping.uncheck(nog.item, nog.pending);
	await t.shopping.flush();
	assert.equal(await w.totaal(p), 100);
	assert.equal(t.pantry.stockOf(p), 100);
	assert.equal(t.shopping.done.length, 0);
});

test('een deel van een eigen regel kopen gaat in één keer', async () => {
	const { w, p, t } = await metRijst(0, { min_qty: 0 });
	await t.shopping.addManual('', p, 1500, w.winkel);
	const l = t.shopping.lines.find((x) => x.manual);
	t.storing((v) => (schrijft(v) && !v.pad.startsWith('rpc/') ? 'weg' : undefined));
	await t.shopping.check(l, 500);
	assert.equal(await w.totaal(p), 500);
	assert.equal(t.shopping.lines.find((x) => x.manual).qty, 1000);
	assert.deepEqual((await w.sql('select qty::float from shopping_items order by qty')).map((x) => x.qty), [500, 1000]);
});

// ---------- twee telefoons tegelijk ----------

test('1000 g, huisgenoot -300, ik +500: 1200 g', async () => {
	const { w, p, t } = await metRijst(1000);
	const ander = await w.telefoon(await w.lid('Huisgenoot'));
	await ander.laden();
	await ander.pantry.use(p, 300);
	await t.pantry.add(p, 500, null);
	assert.equal(await w.totaal(p), 1200);
	assert.equal(t.pantry.stockOf(p), 1200);
});

test('ook een open pak bijwerken en ongedaan maken laten de wijziging van een huisgenoot staan', async () => {
	const { w, p, t } = await metRijst(1000);
	const ander = await w.telefoon(await w.lid('Huisgenoot'));
	await ander.laden();
	const prod = t.pantry.product(p);
	const undo = await t.pantry.undoable(prod, () => t.pantry.takeOne(prod)); // ik: 500 g eraf
	assert.equal(await w.totaal(p), 500);
	await ander.pantry.add(p, 250, null);
	await undo();
	assert.equal(await w.totaal(p), 1250);
	// Ik breek een vol pak aan terwijl de huisgenoot er iets bij zet.
	await t.laden(true);
	await ander.pantry.add(p, 500, null);
	await t.pantry.setOpen(prod, 100); // open pak van 250 naar 100: 150 eraf
	assert.equal(await w.totaal(p), 1600);
});

test('ongedaan maken draait alleen mijn eigen wijziging terug, ook als de app nog een oud aantal liet zien', async () => {
	const { w, p, t } = await metRijst(1000);
	await w.sql('update pantry_batches set qty = 700'); // de huisgenoot, nog niet te zien op deze telefoon
	const undo = await t.pantry.undoable(t.pantry.product(p), () => t.pantry.add(p, 500, null));
	assert.equal(await w.totaal(p), 1200);
	await undo();
	assert.equal(await w.totaal(p), 700);
	await w.sql('update pantry_batches set qty = 600');
	const undo2 = await t.pantry.undoable(t.pantry.product(p), () => t.pantry.takeOne(t.pantry.product(p)));
	await undo2();
	assert.equal(await w.totaal(p), 600);
});

test('ongedaan maken van opmaken en van iets nieuws', async () => {
	const { w, p, t } = await metRijst(500);
	const prod = t.pantry.product(p);
	const terug = await t.pantry.undoable(prod, () => t.pantry.takeOne(prod));
	assert.equal(await w.totaal(p), 0);
	await terug();
	assert.equal(await w.totaal(p), 500);
	const weg = await t.pantry.undoable(prod, () => t.pantry.add(p, 500, '2027-05-01'));
	assert.deepEqual(await w.partijen(p), [{ qty: 500, tot: '2027-05-01' }, { qty: 500, tot: null }]);
	await weg();
	assert.deepEqual(await w.partijen(p), [{ qty: 500, tot: null }]);
});

test('zelf tellen zet een vast totaal, ook als de app nog een oud aantal liet zien', async () => {
	const { w, p, t } = await metRijst(1000);
	await w.sql('update pantry_batches set qty = 700');
	await t.pantry.setStock(t.pantry.product(p), 400);
	assert.equal(await w.totaal(p), 400);
	assert.equal(t.pantry.stockOf(p), 400);
	await w.sql('update pantry_batches set qty = 50');
	await t.pantry.setStock(t.pantry.product(p), 600);
	assert.equal(await w.totaal(p), 600);
	await t.pantry.setStock(t.pantry.product(p), 0);
	assert.equal(await w.totaal(p), 0);
});
