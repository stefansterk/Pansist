// Zoekresultaten op volgorde, en allergieën erbij. Draaien: npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { allergyNote, kindMatch, nameScore, rankResults, refine, refineWords } from '../src/lib/searchRank.ts';

let n = 0;
const o = (name, x = {}) => ({ code: String(++n), name, brand: null, category: 'overig', unit: 'ml', pack: 1000, packKnown: true, image: 'x', allergens: [], traces: [], marks: [], store: '', ...x });
const names = (l) => l.map((x) => x.name);
const rank = (l, q, al = []) => rankResults(l, q, (x) => x.store === 'ah', al);

test('een gewoon product gaat voor iets waar het woord toevallig in zit', () => {
	assert.deepEqual(names(rank([o('Melkchocolade met hazelnoot'), o('Koffie met melk en suiker'), o('Halfvolle melk'), o('Melk')], 'melk')), ['Melk', 'Halfvolle melk', 'Koffie met melk en suiker', 'Melkchocolade met hazelnoot']);
	assert.ok(nameScore('halfvolle melk', 'AH Halfvolle melk', 'Albert Heijn') === 60, 'huismerk telt niet mee in de naam');
	assert.ok(nameScore('campina melk', 'Halfvolle melk', 'Campina') > 0, 'zoeken op merk mag');
	assert.ok(nameScore('melk', 'Kaas', null) < 0);
});
test('eigen winkel en volledige gegevens gaan voor', () => {
	assert.deepEqual(names(rank([o('Volle melk'), o('Verse melk', { store: 'ah' })], 'melk')), ['Verse melk', 'Volle melk']);
	assert.deepEqual(names(rank([o('Verse melk', { packKnown: false, image: null }), o('Volle melk')], 'melk')), ['Volle melk', 'Verse melk']);
});
test('dubbele vallen weg, een andere inhoud of ander merk niet', () => {
	const l = [o('AH Halfvolle melk', { brand: 'Albert Heijn', image: null }), o('Halfvolle melk', { brand: 'Albert Heijn' }), o('Halfvolle melk', { brand: 'Albert Heijn', pack: 2000 }), o('Halfvolle melk', { brand: 'Jumbo' })];
	const r = rank(l, 'halfvolle melk');
	assert.equal(r.length, 3);
	assert.ok(r.every((x) => x.image), 'die met foto blijft over');
});
test('allergie: bevat, sporen, niet ingevuld, en nooit "veilig"', () => {
	const a = (x, al = ['pinda']) => allergyNote(o('Reep', x), al);
	assert.deepEqual(a({ allergens: ['pinda', 'lactose'] }), { level: 'bevat', text: 'bevat pinda' });
	assert.deepEqual(a({ allergens: ['lactose'], traces: ['pinda'] }), { level: 'sporen', text: 'kan sporen bevatten van pinda' });
	assert.deepEqual(a({ allergens: null }), { level: 'onbekend', text: 'allergenen niet ingevuld' });
	assert.equal(a({ allergens: ['lactose'] }), null);
	assert.equal(a({ allergens: null }, []), null, 'zonder allergieën geen melding');
});
test('allergie in de naam telt ook, maar "vrij" of "zonder" niet', () => {
	assert.equal(allergyNote(o('Pindakaas', { allergens: null }), ['pinda']).level, 'bevat');
	assert.equal(allergyNote(o('Reep zonder pinda', { allergens: null }), ['pinda']).level, 'onbekend');
	assert.equal(allergyNote(o('Glutenvrij brood', { allergens: null }), ['gluten']).level, 'onbekend');
});
test('lactosevrije melk: bevat melk, wel lactosevrij', () => {
	const m = o('Lactosevrije melk', { allergens: ['lactose'], marks: ['lactosevrij'] });
	assert.deepEqual(allergyNote(m, ['lactose']), { level: 'sporen', text: 'bevat melk, wel lactosevrij' });
	assert.equal(allergyNote(m, ['melk']).level, 'bevat', 'bij een melkallergie blijft het een waarschuwing');
});
test('wat niet mag staat onderaan maar blijft zichtbaar', () => {
	assert.deepEqual(names(rank([o('Reep', { allergens: ['pinda'], store: 'ah' }), o('Reep puur en iets heel anders')], 'reep', ['pinda'])), ['Reep puur en iets heel anders', 'Reep']);
});
test('bij dubbele blijft de allergiewaarschuwing staan', () => {
	const l = [o('Reep', { brand: 'Merk', allergens: null, store: 'ah' }), o('Reep', { brand: 'Merk', allergens: ['pinda'], image: null })];
	const r = rank(l, 'reep', ['pinda']);
	assert.equal(r.length, 1);
	assert.equal(allergyNote(r[0], ['pinda']).level, 'bevat');
});
test('zoeken op melk bij Albert Heijn: eerst melk, dan pas chocolade', () => {
	const ah = { brand: 'Albert Heijn', store: 'ah' };
	const l = [
		o('Melk', { ...ah, category: 'snoep', unit: 'g', pack: 200 }), o('Melk', { ...ah, category: 'snoep', unit: 'g', pack: 100 }),
		o('Melk Vlokken', { brand: 'De Ruijter', store: 'ah', category: 'conserven', unit: 'g', pack: 200 }), o('Delicata Melk met pistachevulling', { brand: 'Delicata', store: 'ah', category: 'snoep', unit: 'g', pack: 180 }),
		o('Volle melk', { brand: 'De Zaanse Hoeve', store: 'ah', category: 'zuivel' }), o('XXL melk', { brand: 'Venz', store: 'ah', category: 'conserven', unit: 'g', pack: 380 }),
		o('Wafelkoekjes Melk', { ...ah, category: 'snoep', unit: 'g', pack: 125 }), o('Boerderijzuivel Volle Melk', { ...ah, category: 'zuivel' }), o('Melk chocopasta', { ...ah, category: 'conserven', unit: 'st', pack: 1, packKnown: false })
	];
	assert.deepEqual(names(rank(l, 'Melk')).slice(0, 2), ['Volle melk', 'Boerderijzuivel Volle Melk']);
});
test('soort telt alleen als we die kennen', () => {
	assert.equal(kindMatch('melk', { category: 'zuivel', unit: 'ml' }), 'past');
	assert.equal(kindMatch('melk', { category: 'zuivel', unit: 'g' }), 'ver', 'gram: een reep zonder soort bij Open Food Facts');
	assert.equal(kindMatch('melk', { category: 'overig', unit: 'st' }), null);
	assert.equal(kindMatch('iets onbekends', { category: 'snoep', unit: 'g' }), null);
	assert.equal(kindMatch('tomaten', { category: 'conserven', unit: 'g' }), 'beetje');
	assert.equal(kindMatch('melkchocolade', { category: 'snoep', unit: 'g' }), 'past', 'wie chocolade zoekt, krijgt chocolade');
	assert.equal(kindMatch('paprika', { category: 'snoep', unit: 'g' }), 'ver', 'geen chips');
});
test('zoek je precies iets wat niet mag, dan staat het boven wat er niets mee te maken heeft', () => {
	const l = [o('Halfvolle melk', { store: 'ah', category: 'zuivel' }), o('Amandelmelk', { allergens: ['noten'], category: 'zuivel' }), o('Amandelmelk zonder suiker', { category: 'zuivel' })];
	assert.deepEqual(names(rank(l, 'amandelmelk', ['noten'])), ['Amandelmelk zonder suiker', 'Amandelmelk', 'Halfvolle melk']);
});
test('verfijnen: woorden die iets kiezen, zonder merk en zoekwoord', () => {
	const l = [o('Halfvolle melk', { brand: 'Campina' }), o('AH Halfvolle melk', { brand: 'Albert Heijn' }), o('Halfvol melk biologisch'), o('Volle melk'), o('Verse volle melk'), o('Campina Volle melk', { brand: 'Campina' }), o('Karnemelk')];
	const w = refineWords(l, 'melk');
	assert.deepEqual(w.map((x) => [x.label, x.n]), [['halfvolle', 3], ['volle', 3]]);
	assert.deepEqual(names(refine(l, [w[0].id])), ['Halfvolle melk', 'AH Halfvolle melk', 'Halfvol melk biologisch']);
	assert.deepEqual(names(refine(l, [])), names(l));
	assert.deepEqual(refine(l, w.map((x) => x.id)), []);
});
test('verfijnen: niets te kiezen, dan geen knoppen', () => {
	assert.deepEqual(refineWords([o('Melk'), o('Volle melk'), o('Volle melk')], 'melk'), []);
	assert.deepEqual(refineWords(Array.from({ length: 8 }, () => o('Volle melk')), 'melk'), []);
	assert.deepEqual(refineWords([], ''), []);
});
