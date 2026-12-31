// Tijdens het koken: wat blijft er over dat daarna niet meer opgaat? Draaien: npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { keeps, openDays, surplus } from '../src/lib/finishUp.ts';

const today = '2026-12-31';
const go = (x) => surplus({ lots: [], pack: 250, use: 200, open: 4, later: [], today, ...x });
const lot = (qty, expires_on = null) => ({ qty, expires_on });

test('kleine rest van een open pak: gelijk opmaken', () => {
	assert.deepEqual(go({ lots: [lot(250, '2027-01-20')] }), { rest: 50, until: '2027-01-04', opened: true, add: true });
});
test('grote rest: wel zeggen, niet erbij', () => {
	assert.deepEqual(go({ lots: [lot(250, '2027-01-02')], use: 50 }), { rest: 200, until: '2027-01-02', opened: false, add: false });
});
test('later gepland en dan nog goed: niets zeggen', () => {
	assert.equal(go({ lots: [lot(250)], later: [{ date: '2027-01-03', qty: 50 }] }), null);
	assert.equal(go({ lots: [lot(250)], later: [{ date: '2027-01-03', qty: 20 }] }).rest, 30);
});
test('later gepland, maar dan al over datum', () => {
	assert.equal(go({ lots: [lot(250)], later: [{ date: '2027-01-06', qty: 50 }] }).rest, 50);
});
test('alles op, of nog lang goed: niets zeggen', () => {
	assert.equal(go({ lots: [lot(200)] }), null);
	assert.equal(go({ lots: [lot(500)], open: null }), null);
	assert.equal(go({ lots: [lot(500, '2027-02-01')], open: null }), null);
	assert.equal(go({ lots: [lot(250)], use: 0 }), null);
	assert.equal(go({ lots: [lot(203)] }), null);
});
test('een dicht pak is geen open rest', () => {
	assert.equal(go({ lots: [lot(250), lot(250)], use: 250 }), null);
	assert.deepEqual(go({ lots: [lot(250), lot(250, '2027-03-01')] }), { rest: 50, until: '2027-01-04', opened: true, add: true });
});
test('over datum raden we niet aan', () => {
	assert.equal(go({ lots: [lot(250, '2026-12-30')], open: null }), null);
	assert.equal(go({ lots: [lot(250, '2026-12-30')] }), null);
});
test('stuks met een datum', () => {
	assert.deepEqual(go({ lots: [lot(3, '2027-01-03')], pack: 1, use: 2, open: null }), { rest: 1, until: '2027-01-03', opened: false, add: true });
});
test('uien en aardappelen blijven weken goed, lente-ui niet', () => {
	for (const n of ['Rode uien', 'Knoflook', 'Vastkokende aardappelen']) assert.equal(keeps({ name: n, category: 'groente' }), true, n);
	for (const n of ['Lente-ui', 'Bosui', 'Paprika', 'Snijbonen']) assert.equal(keeps({ name: n, category: 'groente' }), false, n);
});
test('hoe lang iets open goed blijft', () => {
	const d = (name, category, diet = null) => openDays({ name, category, diet });
	assert.equal(d('Verse slagroom, biologisch', 'zuivel'), 4);
	assert.equal(d('Roomboter', 'zuivel'), null);
	assert.equal(d('Biologische Kaas Jong Belegen', 'zuivel'), null);
	assert.equal(d('Biologische eieren', 'zuivel'), null);
	assert.equal(d('Tomato Passata', 'conserven'), 2);
	assert.equal(d('Terra alternatief voor crème fraîch', 'overig'), 4);
	assert.equal(d('Kipfilet', 'vlees', 'vlees'), 1);
	assert.equal(d('Plantaardige rulgehakt', 'vlees', 'vegan'), 2);
	assert.equal(d('Pastasaus funghi', 'sauzen'), 4);
	for (const [n, c] of [['Ketjap manis', 'sauzen'], ['Olijfolie', 'sauzen'], ['Spaghetti', 'droog'], ['Sperziebonen', 'diepvries'], ['Bakken Zonder Palmolie', 'sauzen'], ['Mayonaise', 'sauzen']]) assert.equal(d(n, c), null, n);
});
