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
