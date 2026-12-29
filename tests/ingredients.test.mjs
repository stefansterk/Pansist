// Getypte en geplakte ingrediëntenlijsten. Draaien: npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fmtIngredientQty, inProductUnit, isSpoon, parseIngredient, rawIngredientQty, shortUnit, splitIngredients } from '../src/lib/ingredients.ts';

const kort = (t) => splitIngredients(t).map((x) => (x.alt ? 'OF ' : '') + x.text);

test('een geplakte lijst wordt losse regels, zonder opsomtekens en tussenkopjes', () => {
	assert.deepEqual(kort('Ingrediënten\n• 300 g spaghetti\r\n- 1 ui\n\nVoor de saus:\n  * 400 g   tomaten\n½ citroen'), ['300 g spaghetti', '1 ui', '400 g tomaten', '½ citroen']);
});
test('"of" met twee hoeveelheden wordt een keuze', () => {
	assert.deepEqual(kort('200 g linzen of 300 g gehakt'), ['200 g linzen', 'OF 300 g gehakt']);
	assert.deepEqual(kort('200 g linzen\nof 300 g gehakt\n1 ui'), ['200 g linzen', 'OF 300 g gehakt', '1 ui']);
});
test('andere zinnen met "of" blijven heel', () => {
	assert.deepEqual(kort('1 of 2 uien'), ['1 of 2 uien']);
	assert.deepEqual(kort('peper of zout\n200 ml melk of water'), ['peper of zout', '200 ml melk of water']);
	assert.deepEqual(kort('200 g koffie'), ['200 g koffie']);
});
test('leeg geeft niets', () => assert.deepEqual(kort(' \n\n'), []));

const ml = { unit: 'ml', pack: 125 };
const g = (spoon_g = null) => ({ unit: 'g', pack: 500, spoon_g });
const st = { unit: 'st', pack: 6 };
test('eetlepels en theelepels in de eenheid van het product', () => {
	assert.equal(inProductUnit(4, 'el', ml), 60);
	assert.equal(inProductUnit(1, 'tl', ml), 5);
	assert.equal(inProductUnit(1, 'l', ml), 1000);
	assert.equal(inProductUnit(1, 'el', g()), 15);
	assert.equal(inProductUnit(1, 'tl', g(7.5)), 2.5);
	assert.equal(inProductUnit(2, 'eetlepels', g(9)), 18);
	assert.equal(inProductUnit(2, 'Theelepel', ml), 10);
	assert.equal(inProductUnit(null, 'el', ml), null);
});
test('gram en milliliter onderling, beide kanten op', () => {
	assert.equal(inProductUnit(100, 'ml', g(9)), 60);
	assert.equal(inProductUnit(100, 'ml', g()), 100);
	assert.equal(inProductUnit(1, 'dl', g(9)), 60);
	assert.equal(inProductUnit(60, 'g', { ...ml, spoon_g: 9 }), 100);
	assert.equal(inProductUnit(0.5, 'kg', ml), 500);
	// Zelfde eenheid: spoon_g doet er dan niet toe.
	assert.equal(inProductUnit(200, 'g', g(9)), 200);
	assert.equal(inProductUnit(200, 'ml', { ...ml, spoon_g: 9 }), 200);
	// De database kan het getal als tekst sturen.
	assert.equal(inProductUnit(100, 'ml', g('9')), 60);
});
test('een product in stuks: el, tl, g en ml zijn niet om te rekenen; de rest werkt zoals het was', () => {
	for (const u of ['el', 'tl', 'g', 'ml', 'kg', 'l']) assert.equal(inProductUnit(2, u, { ...st, spoon_g: 9 }), null, u);
	assert.equal(inProductUnit(2, 'pak', g(9)), 1000);
	assert.equal(inProductUnit(1, 'blik', ml), 125);
	assert.equal(inProductUnit(1, 'zakje', st), 6);
	assert.equal(inProductUnit(2, 'st', { ...g(9), pieces: 5 }), 200);
	assert.equal(inProductUnit(2, 'plakjes', { ...g(), pieces: 10 }), 100);
	assert.equal(inProductUnit(2, 'stuks', g()), null);
	assert.equal(inProductUnit(2, 'tenen', st), 0.2);
	for (const u of ['bos', 'snuf', 'bakje', 'constructor']) assert.equal(inProductUnit(1, u, ml), null, u);
	assert.deepEqual([isSpoon('el'), isSpoon('theelepels'), isSpoon('ml'), isSpoon(null)], [true, true, false, false]);
});
test('gerecht voor 4 met 4 el, gekookt voor 2: toont 2 el en rekent met 30 ml', () => {
	const factor = 2 / 4;
	assert.equal(fmtIngredientQty(4 * factor, 'el'), '2 el');
	assert.equal(inProductUnit(4 * factor, 'el', ml), 30);
});
test('eetlepel en theelepel staan er altijd afgekort', () => {
	for (const u of ['el', 'eetl', 'eetlepel', 'eetlepels', 'Eetlepels']) assert.equal(fmtIngredientQty(2, u), '2 el', u);
	for (const u of ['tl', 'theel', 'theelepel', ' theelepels ']) assert.equal(fmtIngredientQty(0.5, u), '0,5 tl', u);
	assert.equal(fmtIngredientQty(1500, 'g'), '1,5 kg');
	assert.equal(fmtIngredientQty(1, 'zakje'), '1 zakje');
	assert.equal(fmtIngredientQty(3, 'st'), '3');
	assert.deepEqual(parseIngredient('2 eetlepels ketjap'), { qty: 2, unit: 'el', name: 'ketjap' });
	assert.deepEqual([shortUnit('eetlepels'), shortUnit(null), shortUnit('bakje')], ['el', null, 'bakje']);
	// De naam van een variant blijft gelijk aan wat al in de planning staat.
	assert.equal(rawIngredientQty(2, 'eetlepels'), '2 eetlepels');
});
