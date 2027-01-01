import test from 'node:test';
import assert from 'node:assert/strict';
import { plainStep, readMark, writeMark, stepLines } from '../src/lib/stepMarks.ts';
import { stepNeeds, waitsFor } from '../src/lib/stepOrder.ts';
import { StepEdit, keepCaret } from '../src/lib/stepEdit.ts';
import { cookTimes } from '../src/lib/cookTimes.ts';

const needs = (steps, ing = []) => stepNeeds(steps, ing).map((x) => x.needs.map((n) => n + 1));
const GADO = ['Snijd de spitskool in repen en de komkommer in plakjes. Zet een ruime pan water op voor de groente.', 'Breng de rijst aan de kook en laat met deksel garen. ⏱ 10 min', 'Intussen: kook de eieren. ⏱ 8 min', 'Laat de eieren schrikken en pel ze.', 'Zet het vuur onder de rijst uit en laat met deksel rusten. ⏱ 10 min', 'Kook de sperziebonen in het ruime water. ⏱ 4 min', 'Intussen: verwarm het eerste bakje saté. ⏱ 3 min 30 sec', 'Doe de spitskool bij de sperziebonen en kook mee. Giet af. ⏱ 3 min', 'Intussen: verwarm het tweede bakje saté. ⏱ 3 min 30 sec', 'Halveer de eieren. Verdeel alles over de borden.'];
const ING = ['Basmati rijst', 'Eieren', 'Sperziebonen', 'Komkommer', 'Veggie saté', 'Spitskool'];

test('het teken lezen en schrijven', () => {
	assert.deepEqual(readMark('Pel de eieren. ↳ na 4'), [3]);
	assert.deepEqual(readMark('Pel. ⏱ 10 min ↳ na 4, 5 en 8'), [3, 4, 7]);
	assert.deepEqual(readMark('Pel ↳ pas na stap 4 en stap 2.'), [1, 3]);
	assert.deepEqual(readMark('Kook ↳ meteen'), []);
	assert.equal(readMark('Pel ↳ na de rijst'), null);
	assert.equal(readMark('Roer na 4 minuten'), null);
	assert.equal(plainStep('Pel de eieren. ⏱ 10 min ↳ na 4 en 8'), 'Pel de eieren. ⏱ 10 min');
	assert.equal(writeMark('Pel de eieren. ↳ na 4', [1, 4, 7]), 'Pel de eieren. ↳ na 2, 5 en 8');
	assert.equal(writeMark('Pel de eieren. ↳ na 4', null), 'Pel de eieren.');
	assert.equal(writeMark('Pel', []), 'Pel ↳ meteen');
});

test('een heel gerecht: wie wacht op wie', () => {
	assert.deepEqual(needs(GADO, ING), [[], [], [], [3], [2], [], [], [1, 6], [7], [4, 5, 8, 9]]);
	// Wat de app niet ziet, schrijf je erbij.
	const own = [...GADO];
	own[5] += ' ↳ na 1';
	assert.deepEqual(needs(own, ING)[5], [1]);
	assert.deepEqual(needs(own, ING)[7], [6], 'na 1 is dan overbodig');
});

test('bij twijfel geldt de gewone volgorde', () => {
	assert.deepEqual(needs(['Doe alles in een kom.', 'Roer goed.', 'Breng op smaak.']), [[], [1], [2]]);
	assert.deepEqual(needs(['Fruit de ui.', 'Voeg het gehakt toe.', 'Intussen: kook de pasta.', 'Blus met wijn.'], ['Ui', 'Gehakt', 'Pasta']), [[], [1], [], [2]]);
	assert.deepEqual(needs(['Kneed de bloem tot deeg.', 'Rooster de walnoten.', 'Bak 30 minuten.'], ['Bloem', 'Walnoten']), [[], [], [1, 2]]);
});

test('onzin in de nummers loopt niet vast', () => {
	assert.deepEqual(needs(['A ↳ na 2', 'B ↳ na 1']), [[], [1]]);
	assert.deepEqual(needs(['A ↳ na 1', 'B ↳ na 99', 'C ↳ na 0']), [[], [], []]);
	assert.deepEqual(needs([]), []);
	const many = Array.from({ length: 60 }, (_, i) => `Roer ${i}`);
	assert.equal(needs(many)[59][0], 59);
});

test('een stap komt pas vrij als de vorige gedaan is en de tijd om is', () => {
	const steps = ['Kook de eieren. ⏱ 8 min', 'Pel de eieren.'];
	const order = stepNeeds(steps, ['Eieren']);
	const times = cookTimes(steps, ['Eieren']);
	const t = { id: '0|0', name: 'Eieren', rid: 'r', step: 0, n: 0, total: 480, end: 1000, left: null, goal: null, fixed: null, after: null };
	const w = (list, done = [], ran = [], now = 500) => waitsFor(1, order, times, list, (x) => `${x.step}|${x.n}`, { done, ran }, now).map((x) => [x.step, x.timer?.name ?? null]);
	assert.deepEqual(w([]), [[0, null]]);
	assert.deepEqual(w([t]), [[0, 'Eieren']]);
	assert.deepEqual(w([t], [0]), [[0, 'Eieren']], 'afgevinkt, maar de timer loopt nog');
	assert.deepEqual(w([{ ...t, end: null, left: 300 }], [0]), [[0, 'Eieren']], 'gepauzeerd telt ook als bezig');
	assert.deepEqual(w([t], [], [], 1000), [], 'tijd is om');
	assert.deepEqual(w([], [], ['0|0']), [], 'klaar gemeld');
	assert.deepEqual(w([], [0]), []);
});

test('rusten volgt op de stap die erbij staat', () => {
	const t = cookTimes(['Bak de kip. ⏱ 30 min', 'Kook de rijst. ⏱ 12 min', 'Laat rusten. ⏱ 5 min ↳ na 1'], ['Kip', 'Rijst']);
	assert.deepEqual(t.map((x) => x.after), [null, null, 0]);
	assert.equal(cookTimes(['Bak de kip. ⏱ 30 min', 'Laat rusten. ⏱ 5 min ↳ meteen'], ['Kip'])[1].after, null);
});

const START = 'Kook de eieren.\nKook de rijst.\nPel de eieren. ↳ na 1\nDien op. ↳ na 2 en 3';
test('nummers schuiven mee bij typen', () => {
	const e = new StepEdit(START);
	// Een regel ertussen: pas als er iets staat, telt hij mee.
	assert.equal(e.type(`\n${START}`), `\n${START}`);
	assert.equal(e.type(`D\n${START}`), 'D\nKook de eieren.\nKook de rijst.\nPel de eieren. ↳ na 2\nDien op. ↳ na 3 en 4');
	assert.equal(e.type(e.text.replace('D\n', 'Dek de tafel.\n')), e.text);
	// En weer weg.
	assert.equal(e.type(e.text.replace('Dek de tafel.\n', '')), START);
});

test('een stap weghalen, en elders terugplakken', () => {
	const e = new StepEdit(START);
	assert.equal(e.type('Kook de rijst.\nPel de eieren. ↳ na 1\nDien op. ↳ na 2 en 3'), 'Kook de rijst.\nPel de eieren.\nDien op. ↳ na 1 en 2');
	assert.equal(e.type('Kook de rijst.\nKook de eieren.\nPel de eieren.\nDien op. ↳ na 1 en 2'), 'Kook de rijst.\nKook de eieren.\nPel de eieren. ↳ na 2\nDien op. ↳ na 1 en 3');
});

test('een stap in tweeën en weer aan elkaar', () => {
	const e = new StepEdit('Kook de rijst. Giet af.\nRoer om. ↳ na 1');
	assert.equal(e.type('Kook de rijst.\n Giet af.\nRoer om. ↳ na 1'), 'Kook de rijst.\n Giet af.\nRoer om. ↳ na 2');
	assert.equal(e.type('Kook de rijst. Giet af.\nRoer om. ↳ na 2'), 'Kook de rijst. Giet af.\nRoer om. ↳ na 1');
});

test('zelf een verwijzing typen of een heel recept plakken', () => {
	const e = new StepEdit('A\nB\nC');
	e.type('A\nB\nC ↳ na 1');
	assert.equal(e.type('X\nA\nB\nC ↳ na 1'), 'X\nA\nB\nC ↳ na 2');
	e.type('X\nA\nB\nC ↳ na 3');
	assert.equal(e.type('A\nB\nC ↳ na 3'), 'A\nB\nC ↳ na 2');
	assert.equal(e.type(START), START);
	assert.equal(e.type('A ↳ na 12\nB'), 'A ↳ na 12\nB', 'een nummer dat niet bestaat blijft staan zoals je het typt');
});

test('kiezen en verplaatsen', () => {
	const e = new StepEdit(START);
	assert.equal(e.wait(1, [0]), 'Kook de eieren.\nKook de rijst. ↳ na 1\nPel de eieren. ↳ na 1\nDien op. ↳ na 2 en 3');
	assert.equal(e.wait(1, []), START.replace('rijst.', 'rijst. ↳ meteen'));
	assert.equal(e.wait(1, null), START);
	assert.equal(e.move(0, 1), 'Kook de rijst.\nKook de eieren.\nPel de eieren. ↳ na 2\nDien op. ↳ na 1 en 3');
	assert.equal(e.move(0, -1), e.text);
	assert.equal(e.move(3, 1), e.text);
});

test('hernummeren: willekeurig schuiven verandert nooit wie op wie wacht', () => {
	let seed = 7;
	const rnd = (n) => (seed = (seed * 1103515245 + 12345) % 2147483648) % n;
	for (let k = 0; k < 300; k++) {
		const n = 3 + rnd(9);
		const name = (i) => `Stap ${'abcdefghijkl'[i]}`;
		const e = new StepEdit(Array.from({ length: n }, (_, i) => (i && rnd(2) ? `${name(i)} ↳ na ${1 + rnd(i)}` : name(i))).join('\n'));
		const links = () => Object.fromEntries(stepLines(e.text).map((l, _, all) => [plainStep(l), (readMark(l) ?? []).map((x) => plainStep(all[x]))]));
		const was = links();
		for (let m = 0; m < 6; m++) {
			if (rnd(2)) e.move(rnd(n), rnd(2) ? 1 : -1);
			else {
				// Knippen en ergens anders plakken.
				const rows = e.text.split('\n');
				const [cut] = rows.splice(rnd(rows.length), 1);
				const next = e.type(rows.join('\n')).split('\n');
				next.splice(rnd(next.length + 1), 0, cut);
				e.type(next.join('\n'));
			}
		}
		assert.deepEqual(links(), was);
	}
});

test('de cursor blijft op zijn plek', () => {
	assert.equal(keepCaret('ab\ncd ↳ na 9\nef', 'ab\ncd ↳ na 10\nef', 15), 16);
	assert.equal(keepCaret('ab\ncd', 'ab\ncd', 1), 1);
});
