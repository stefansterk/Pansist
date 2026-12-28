// Van gelezen tekst naar prijs, actie en product. Draaien: npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isSure, matchLabel, readLabel } from '../src/lib/shelfLabel.ts';

/** Regels zoals de lezer ze geeft: [tekst, hoogte, x, y, breedte]. */
const lees = (...r) => readLabel(r.map(([text, h = 40, x = 300, y = 0, w = 200]) => ({ text, h, x, y, w, a: 0, conf: 1 })), '2026-12-28');
const kort = (l) => [l.price, l.checked, l.offer, l.offerText, l.minQty];

test('gewone labels: punt, komma en kleine centen', () => {
	assert.deepEqual(kort(lees(['Rode uien'], ['1 kg'], ['1.25', 180])), [1.25, false, false, null, 1]);
	assert.deepEqual(kort(lees(['Tortilla wraps'], ['320 g'], ['2,29', 200], ['per kg 7,16', 45])), [2.29, true, false, null, 1]);
	assert.deepEqual(kort(lees(['Halfvolle melk'], ['1 l'], ['2', 133, 900, 600, 60], ['49', 85, 990, 580, 90], ['per l 2,49', 38])), [2.49, true, false, null, 1]);
	assert.equal(lees(['Haverrijst'], ['399', 150]).price, 3.99);
});

test('de kiloprijs is nooit de prijs, ook niet als alleen die te lezen is', () => {
	assert.equal(lees(['Kaas'], ['200 g'], ['per kg 17,45', 40]).price, null);
	assert.equal(lees(['Kaas'], ['1 kg = 3,23', 60]).price, null);
	assert.equal(lees(['Saté'], ['99', 90], ['mq6.19', 35]).price, null);
});

test('alleen de centen gelezen: de kiloprijs vult het aan', () => {
	assert.deepEqual(kort(lees(['Knaks'], ['400 g'], ['49', 90], ['per kg 11,23', 40])), [4.49, true, false, null, 1]);
	assert.equal(lees(['Knaks'], ['49', 90]).price, null);
});

test('acties: prijs per stuk en vanaf hoeveel', () => {
	const l = lees(['l+l gratis', 75], ['Halfvolle melk'], ['1 l per l 1,29'], ['1,29', 80], ['t/m zondag 3 januari']);
	assert.deepEqual([...kort(l), l.single, l.until], [0.65, true, true, '1+1 gratis', 2, 1.29, '2027-01-03']);
	assert.deepEqual(kort(lees(['2e halve prijs', 76], ['Rulgehakt'], ['7,99', 96])), [5.99, false, true, '2e halve prijs', 2]);
	assert.deepEqual(kort(lees(['2 voor 5,00', 80], ['Mayo'], ['3,19', 50])), [2.5, false, true, '2 voor 5,00', 2]);
	assert.deepEqual(kort(lees(['BONUS', 60], ['Koffie'], ['7,83', 43], ['5.59', 99])), [5.59, false, true, 'Bonus', 1]);
});

test('de einddatum, en een datum die niet kan', () => {
	assert.equal(lees(['BONUS'], ['1.99', 99], ['geldig t/m 31-12']).until, '2026-12-31');
	assert.equal(lees(['BONUS'], ['1.99', 99], ['t/m 31 februari']).until, null);
	assert.equal(lees(['BONUS'], ['1.99', 99], ['t/m 20 juni']).until, null);
});

test('0% en "voor" in een naam zijn geen actie', () => {
	const l = lees(['Griekse yoghurt 0%'], ['Kruiden voor kip'], ['1.19', 200]);
	assert.deepEqual([l.offer, l.words], [false, ['griekse', 'yoghurt', 'kruiden', 'voor', 'kip']]);
});

const items = [
	{ id: 'kaas', name: 'Jong belegen kaas', brand: 'AH', pack: 200, unit: 'g' },
	{ id: 'champ', name: 'Kastanje Champignons', brand: 'Albert Heijn', pack: 400, unit: 'g' },
	{ id: 'filet', name: 'Plantaardige filet americain', brand: 'AH Terra', pack: 150, unit: 'g' },
	{ id: 'melk', name: 'Halfvolle melk', pack: 1000, unit: 'ml' },
	{ id: 'melk2', name: 'Volle melk', pack: 1000, unit: 'ml' }
];
const zoek = (...namen) => matchLabel(lees(...namen.map((n) => [n])), items);

test('het goede product, ook met een andere schrijfwijze', () => {
	for (const [id, ...t] of [['kaas', 'AH Jong belegen kaas plakken', '200 g'], ['champ', 'AH Kastanjechampignons', '400 g'], ['melk', 'AH Halfvolle melk', '1 l'], ['filet', 'AH Terra Plantaardige filet americain', '150 g']]) {
		const m = zoek(...t);
		assert.equal(m[0].id, id);
		assert.equal(isSure(m), true, id);
	}
});

test('bij twijfel vraagt de app het', () => {
	assert.equal(isSure(zoek('AH Filet americain', '150 g')), false);
	assert.equal(isSure(zoek('AH Karnemelk', '1 l')), false);
	assert.equal(isSure(zoek('Afwasmiddel', '500 ml')), false);
	assert.equal(isSure(matchLabel(lees(['Douwe Egberts Aroma rood'], ['500 g']), [{ id: 'brood', name: 'Brood', pack: 500, unit: 'g' }])), false);
	assert.deepEqual(matchLabel({ words: [], size: null }, items), []);
});
