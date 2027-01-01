import test from 'node:test';
import assert from 'node:assert/strict';
import { plainStep, readMark, shortStep, writeMark, stepLines } from '../src/lib/stepMarks.ts';
import { stepNeeds, waitsFor } from '../src/lib/stepOrder.ts';
import { StepEdit } from '../src/lib/stepEdit.ts';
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

test('een stap in een paar woorden', () => {
	assert.equal(shortStep('Intussen: kook de eieren. ⏱ 8 min ↳ na 1'), 'Kook de eieren');
	assert.equal(shortStep('Breng de rijst met 300 ml water aan de kook. Zet het vuur laag.'), 'Breng de rijst met 300 ml water');
	assert.equal(shortStep('Breng de rijst met 300 ml water aan de kook.', 30), 'Breng de rijst');
	assert.equal(shortStep('Kook de sperziebonen in het ruime water. ⏱ 4 min'), 'Kook de sperziebonen in het ruime');
	assert.equal(shortStep('Kook de sperziebonen in het ruime water. ⏱ 4 min', 28), 'Kook de sperziebonen');
	assert.equal(shortStep('Kook 1,5 uur'), 'Kook 1,5 uur');
	assert.equal(shortStep('Snijd de ui, de prei en de wortel'), 'Snijd de ui');
	assert.equal(shortStep('Intussen'), '');
});

const START = 'Kook de eieren.\nKook de rijst.\nPel de eieren. ↳ na 1\nDien op. ↳ na 2 en 3';
const VIEW = 'Kook de eieren.\nKook de rijst.\nPel de eieren.\nDien op.';
test('in het tekstvak staat geen teken, bij het opslaan wel', () => {
	const e = new StepEdit(START);
	assert.equal(e.view, VIEW);
	assert.equal(e.full(), START);
	const odd = new StepEdit('A\n\n  B ↳ na 99\n');
	assert.equal(odd.view, 'A\n\n  B ↳ na 99\n', 'een nummer dat niet bestaat blijft gewoon staan');
	assert.equal(odd.full(), odd.view);
	assert.equal(new StepEdit('').full(), '');
});

test('waar een stap op wacht blijft kloppen bij typen', () => {
	const e = new StepEdit(START);
	e.type(`\n${VIEW}`);
	assert.equal(e.full(), `\n${START}`, 'een lege regel telt niet mee');
	for (let i = 1; i <= 13; i++) e.type(`${'Dek de tafel.'.slice(0, i)}\n${VIEW}`);
	assert.equal(e.full(), 'Dek de tafel.\nKook de eieren.\nKook de rijst.\nPel de eieren. ↳ na 2\nDien op. ↳ na 3 en 4');
	e.type(VIEW);
	e.type(VIEW.replace('Pel de eieren.', 'Pel alle eieren heel voorzichtig.'));
	assert.equal(e.full(), 'Kook de eieren.\nKook de rijst.\nPel alle eieren heel voorzichtig. ↳ na 1\nDien op. ↳ na 2 en 3');
});

test('een stap weghalen, en elders terugplakken', () => {
	const e = new StepEdit(START);
	e.type('Kook de rijst.\nPel de eieren.\nDien op.');
	assert.equal(e.full(), 'Kook de rijst.\nPel de eieren.\nDien op. ↳ na 1 en 2');
	e.type('Kook de rijst.\nKook de eieren.\nPel de eieren.\nDien op.');
	assert.equal(e.full(), 'Kook de rijst.\nKook de eieren.\nPel de eieren. ↳ na 2\nDien op. ↳ na 1 en 3');
});

test('een stap in tweeën en weer aan elkaar', () => {
	const e = new StepEdit('Kook de rijst. Giet af.\nRoer om. ↳ na 1');
	e.type('Kook de rijst.\n Giet af.\nRoer om.');
	assert.equal(e.full(), 'Kook de rijst.\n Giet af.\nRoer om. ↳ na 2');
	e.type('Kook de rijst. Giet af.\nRoer om.');
	assert.equal(e.full(), 'Kook de rijst. Giet af.\nRoer om. ↳ na 1');
});

test('een recept met tekens plakken', () => {
	const e = new StepEdit('Iets anders.');
	e.type(START);
	assert.equal(e.absorb(), VIEW);
	assert.equal(e.full(), START);
});

test('kiezen en verplaatsen', () => {
	const e = new StepEdit(START);
	e.wait(1, [0]);
	assert.equal(e.full(), 'Kook de eieren.\nKook de rijst. ↳ na 1\nPel de eieren. ↳ na 1\nDien op. ↳ na 2 en 3');
	e.wait(1, []);
	assert.equal(e.full(), START.replace('rijst.', 'rijst. ↳ meteen'));
	e.wait(1, null);
	assert.equal(e.full(), START);
	e.move(0, 1);
	assert.equal(e.full(), 'Kook de rijst.\nKook de eieren.\nPel de eieren. ↳ na 2\nDien op. ↳ na 1 en 3');
	e.move(0, -1);
	e.move(3, 1);
	assert.equal(e.view, 'Kook de rijst.\nKook de eieren.\nPel de eieren.\nDien op.');
});

test('willekeurig schuiven, knippen en plakken verandert nooit wie op wie wacht', () => {
	let seed = 7;
	const rnd = (n) => (seed = (seed * 1103515245 + 12345) % 2147483648) % n;
	for (let k = 0; k < 300; k++) {
		const n = 3 + rnd(9);
		const name = (i) => `Stap ${'abcdefghijkl'[i]}`;
		const e = new StepEdit(Array.from({ length: n }, (_, i) => (i && rnd(2) ? `${name(i)} ↳ na ${1 + rnd(i)}` : name(i))).join('\n'));
		const links = () => Object.fromEntries(stepLines(e.full()).map((l, _, all) => [plainStep(l), (readMark(l) ?? []).map((x) => plainStep(all[x]))]));
		const was = links();
		for (let m = 0; m < 6; m++) {
			if (rnd(2)) e.move(rnd(n), rnd(2) ? 1 : -1);
			else {
				const rows = e.view.split('\n');
				const [cut] = rows.splice(rnd(rows.length), 1);
				e.type(rows.join('\n'));
				rows.splice(rnd(rows.length + 1), 0, cut);
				e.type(rows.join('\n'));
			}
		}
		assert.deepEqual(links(), was);
	}
});
