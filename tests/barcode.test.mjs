// Barcodes van gewogen producten. Draaien: npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { bestScan, codeKey, isPublicCode, lookupCode, parseScan, readCode, validChecksum } from '../src/lib/barcode.ts';

const compleet = (eerste12) => [0, 1, 2, 3, 4, 5, 6, 7, 8, 9].map((c) => eerste12 + c).find(validChecksum);

test('echte etiketten van Albert Heijn', () => {
	assert.deepEqual(readCode('2262326000463'), { kind: 'gewogen', key: '226232', price: 0.46, grams: null, shop: true }); // witlof, 0,180 kg à € 2,58
	assert.deepEqual(readCode('2352431005658'), { kind: 'gewogen', key: '2352431', price: 5.65, grams: null, shop: false }); // kaas, 314 g à € 17,99
	assert.equal(Math.round((5.65 / 17.99) * 1000), 314);
});
test('de kortingssticker geeft dezelfde code en het percentage', () => {
	assert.deepEqual(parseScan('01023524310056589135'), { code: '2352431005658', discount: 35 });
	assert.deepEqual(parseScan(']C101023524310056589135'), { code: '2352431005658', discount: 35 });
	assert.deepEqual(bestScan(['2352431005658', '01023524310056589135']), { code: '2352431005658', discount: 35 });
});
test('een ander stuk van hetzelfde product heeft hetzelfde vaste deel', () => {
	const andere = [];
	for (let v = 0; v < 10; v++) for (const prijs of ['0400', '0732', '1299']) andere.push(compleet(`2352431${v}${prijs}`));
	const goed = andere.map(readCode).filter((x) => x.kind === 'gewogen');
	assert.equal(goed.length, 3); // per prijs klopt precies één controlecijfer
	assert.deepEqual(goed.map((x) => x.price).sort((a, b) => a - b), [4, 7.32, 12.99]);
	assert.ok(goed.every((x) => x.key === codeKey('2352431005658')));
});
test('een eigen indeling van een winkel lezen we niet als prijs', () => {
	const c = compleet('235243130565');
	assert.deepEqual(readCode(c), { kind: 'winkel', key: c });
	assert.equal(readCode(compleet('201234567890')).kind, 'winkel');
});
test('gewone codes blijven zoals ze zijn', () => {
	for (const c of ['8714719023022', '20080709', '034000470693', '4006381333931']) assert.deepEqual(readCode(c), { kind: 'gewoon', key: c });
	assert.deepEqual(parseScan('8714719023022'), { code: '8714719023022', discount: null });
});
test('verkeerd gelezen of vreemde codes tellen niet', () => {
	for (const c of ['2352431005657', '01023524310056579135', '0102352431005658913', 'ABC-123', '']) assert.equal(parseScan(c), null);
});
test('alleen openbare codes gaan naar Open Food Facts', () => {
	assert.equal(isPublicCode('8714719023022'), true);
	for (const c of ['2352431005658', '2352431', '226232', compleet('201234567890'), null]) assert.equal(isPublicCode(c), false);
	assert.equal(lookupCode({ barcode: '2352431', off_code: null }), '');
	assert.equal(lookupCode({ barcode: '2352431', off_code: '8714719023022' }), '8714719023022');
});
