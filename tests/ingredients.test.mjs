// Getypte en geplakte ingrediëntenlijsten. Draaien: npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { splitIngredients } from '../src/lib/ingredients.ts';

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
