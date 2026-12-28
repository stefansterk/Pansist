// Producten die hetzelfde zijn van een ander merk of een andere winkel. Draaien: npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { sameThing, setName } from '../src/lib/sets.ts';

const p = (name, brand = null) => ({ name, brand });

test('hetzelfde, los van merk en winkel', () => {
	assert.ok(sameThing(p('Plantaardig rulgehakt (AH)', 'Albert Heijn Terra'), p('Plantaardig rulgehakt (Lidl)', 'Plantaardig')));
	assert.ok(sameThing(p('Olijfolie', 'Pieter Pot'), p('Biologische olijfolie', 'AH')));
	assert.ok(sameThing(p('Unox Knaks', 'Unox'), p('Vegetarische knaks', 'Unox')));
});
test('niet hetzelfde: het verschil doet ertoe', () => {
	for (const [a, b] of [['Volle melk', 'Halfvolle melk'], ['Witte bonen', 'Bruine bonen'], ['Rode uien', 'Gele uien'], ['Volkoren pasta', 'Pasta'], ['Basmati rijst', 'Haverrijst'], ['Biologisch', 'Vers']]) assert.ok(!sameThing(p(a), p(b)), `${a} / ${b}`);
});
test('naam van de groep', () => {
	assert.equal(setName(['Plantaardig rulgehakt (AH)', 'Plantaardig rulgehakt (Lidl)']), 'Plantaardig rulgehakt');
	assert.equal(setName(['Bakken Zonder Palmolie', 'Flower Farm Bakken zonder palmolie']), 'Bakken Zonder Palmolie');
	assert.equal(setName(['Mayonaise', '100% Plant Based Mayo']), 'Mayonaise / 100% Plant Based Mayo');
	assert.equal(setName(['Biologische melk', 'Biologische drinkmelk']), 'Biologische melk / Biologische drinkmelk', 'alleen biologisch is geen naam');
	assert.equal(setName(['Haverdrink', 'Sojadrink', 'Melk']), 'Melk en 2 andere');
	assert.equal(setName(['Olijfolie', 'Olijfolie']), 'Olijfolie');
});
