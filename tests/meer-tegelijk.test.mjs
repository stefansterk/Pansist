// Meer dingen tegelijk op de lijst, en de vragen bij "Gegevens aanvullen". Draaien: npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { findOwn, readWish, splitWishes, stem, wishQty } from '../src/lib/quickAdd.ts';
import { asks } from '../src/lib/fillIn.ts';

const read = (s, names) => splitWishes(s, names).map((x) => { const w = readWish(x, names); return [w.qty, w.unit, w.name]; });

test('komma, en, regels', () => {
	assert.deepEqual(read('2 melk, brood en kaas'), [[2, 'st', 'melk'], [null, null, 'brood'], [null, null, 'kaas']]);
	assert.deepEqual(read('melk\n- brood\n• 6 eieren'), [[null, null, 'melk'], [null, null, 'brood'], [6, 'st', 'eieren']]);
	assert.deepEqual(read('melk,brood,, en kaas,'), [[null, null, 'melk'], [null, null, 'brood'], [null, null, 'kaas']]);
});
test('ingesproken, zonder komma en met woorden als aantal', () => {
	assert.deepEqual(read('twee melk drie brood en een komkommer'), [[2, 'st', 'melk'], [3, 'st', 'brood'], [1, 'st', 'komkommer']]);
	assert.deepEqual(read('een paar bananen'), [[2, 'st', 'bananen']]);
	assert.deepEqual(read('2 pakken melk 500 g gehakt'), [[2, 'pak', 'melk'], [500, 'g', 'gehakt']]);
});
test('decimale komma en aantal achteraan', () => {
	assert.deepEqual(read('1,5 liter cola, wraps 8 stuks, melk 2'), [[1500, 'ml', 'cola'], [8, 'st', 'wraps'], [2, 'st', 'melk']]);
	assert.deepEqual(read('6x bier, 2 × chips'), [[6, 'st', 'bier'], [2, 'st', 'chips']]);
	assert.deepEqual(read('cola 1,5 liter en chips'), [[1500, 'ml', 'cola'], [null, null, 'chips']]);
});
test('eigen product met "en", een komma of een getal blijft heel', () => {
	const own = ['Peper en zout', 'Vitamine B 12', 'Mac en cheese'];
	assert.deepEqual(read('melk, peper en zout en brood', own).map((x) => x[2]), ['melk', 'peper en zout', 'brood']);
	assert.deepEqual(read('vitamine b 12', own), [[null, null, 'vitamine b 12']]);
	assert.deepEqual(read('2 mac en cheese', own), [[2, 'st', 'mac en cheese']]);
});
test('niets of alleen leestekens', () => {
	assert.deepEqual(read(''), []);
	assert.deepEqual(read(' , ,, '), []);
	assert.equal(read('0 melk')[0][0], null);
	assert.deepEqual(read('en'), [[null, null, 'en']]);
});
test('enkelvoud en meervoud', () => {
	for (const [a, b] of [['tomaat', 'tomaten'], ['ei', 'eieren'], ['druif', 'druiven'], ['ui', 'uien'], ['banaan', 'bananen'], ['wortel', 'wortels'], ['aubergine', 'aubergines']]) assert.equal(stem(a), stem(b), `${a} ${b}`);
	assert.notEqual(stem('melk'), stem('meel'));
});

const p = (name, extra = {}) => ({ id: name, name, brand: null, unit: 'st', pack: 1, ...extra });
test('koppelen: één duidelijke, of een groep, anders kiezen', () => {
	const list = [p('Halfvolle melk'), p('Kokosmelk'), p('Tomaat'), p('Cherrytomaten'), p('Jonge kaas'), p('Geraspte kaas'), p('Tofu'), p('Tofu gerookt')];
	assert.equal(findOwn('melk', list).product?.name, 'Halfvolle melk');
	assert.equal(findOwn('tomaten', list).product?.name, 'Tomaat');
	const kaas = findOwn('kaas', list);
	assert.equal(kaas.product, null);
	assert.equal(kaas.maybe.length, 2);
	assert.equal(findOwn('kaas', list, () => true, (l) => l[1]).product?.name, kaas.maybe[1].name);
	assert.equal(findOwn('tofu', list).product?.name, 'Tofu');
	const echt = [p('Vastkokende aardappelen'), p('Tuinkruiden saus', { brand: 'Aardappel Anders' }), p('Filterkoffie 250 g'), p('Cola', { brand: 'Picnic' }), p('Cola Regular', { brand: 'Albert Heijn' })];
	assert.equal(findOwn('aardappelen', echt).product?.name, 'Vastkokende aardappelen');
	assert.equal(findOwn('koffie', echt).product, null);
	assert.equal(findOwn('koffie', echt).maybe[0].name, 'Filterkoffie 250 g');
	assert.equal(findOwn('picnic cola', echt).product?.brand, 'Picnic');
	assert.equal(findOwn('batterijen', list).maybe.length, 0);
});
test('hele verpakkingen', () => {
	const melk = { unit: 'ml', pack: 1000 };
	assert.equal(wishQty(2, 'st', melk), 2000);
	assert.equal(wishQty(1500, 'ml', melk), 2000);
	assert.equal(wishQty(500, 'g', { unit: 'g', pack: 250 }), 500);
	assert.equal(wishQty(6, 'st', { unit: 'st', pack: 10 }), 10);
	assert.equal(wishQty(12, 'st', { unit: 'st', pack: 10 }), 20);
	assert.equal(wishQty(2, 'st', { unit: 'st', pack: 8 }), 16);
	assert.equal(wishQty(2, 'pak', { unit: 'st', pack: 8 }), 16);
	assert.equal(wishQty(3, 'st', { unit: 'st', pack: 1 }), 3);
	assert.equal(wishQty(null, null, melk), null);
});

test('aanvullen: meest gebruikt eerst, per product achter elkaar', () => {
	const list = [{ id: 'a', name: 'A', store_id: null, min_qty: 0 }, { id: 'b', name: 'B', store_id: 's', min_qty: 0 }, { id: 'c', name: 'C', store_id: null, min_qty: 0 }];
	const f = { use: (id) => ({ a: 1, b: 9 })[id] ?? 0, priced: () => false, often: (id) => id === 'b', said: () => false };
	assert.deepEqual(asks(list, f).map((x) => `${x.id}-${x.kind}`), ['b-prijs', 'b-altijd', 'a-winkel', 'a-prijs']);
	assert.deepEqual(asks(list, { ...f, said: (x) => x.kind === 'winkel' }).map((x) => `${x.id}-${x.kind}`), ['b-prijs', 'b-altijd']);
});
