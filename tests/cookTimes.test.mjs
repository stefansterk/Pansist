import test from 'node:test';
import assert from 'node:assert/strict';
import { cookTimes, sayTime } from '../src/lib/cookTimes.ts';

const min = (line, ing) => cookTimes([line], ing).map((t) => (t.max ? [t.seconds / 60, t.max / 60] : t.seconds / 60));

test('gewone tijden, in cijfers en in woorden', () => {
	assert.deepEqual(min('Kook de rijst 12 minuten.'), [12]);
	assert.deepEqual(min('Zet 25 min in de oven'), [25]);
	assert.deepEqual(min('Laat vijf minuten doorkoken'), [5]);
	assert.deepEqual(min('Roer dit één minuutje door'), [1]);
	assert.deepEqual(min('Verwarm 90 seconden in de magnetron'), [1.5]);
	assert.deepEqual(min('Laat een half uurtje sudderen'), [30]);
	assert.deepEqual(min('Laat een kwartier staan'), [15]);
	assert.deepEqual(min('Stoof drie kwartier'), [45]);
	assert.deepEqual(min('Stoof anderhalf uur'), [90]);
	assert.deepEqual(min('Stoof 2,5 uur'), [150]);
	assert.deepEqual(min('Stoof 1½ uur'), [90]);
	assert.deepEqual(min('Stoof 1 uur en 45 minuten'), [105]);
	assert.deepEqual(min('Stoof 1 uur 15 min'), [75]);
});

test('van tot', () => {
	for (const s of ['20-25 minuten', '20 - 25 min', '20 à 25 minuten', '20 tot 25 minuten', '20/25 minuten', '20 of 25 minuten', '20 minuten tot 25 minuten']) assert.deepEqual(min(`Bak ${s} in de oven`), [[20, 25]], s);
	assert.deepEqual(min('Stoof 1,5 tot 2 uur'), [[90, 120]]);
	assert.deepEqual(min('Laat 1 tot anderhalf uur trekken'), [[60, 90]]);
	assert.deepEqual(min('Bak 45 minuten tot 1 uur'), [[45, 60]]);
	assert.deepEqual(min('Laat een half uur tot drie kwartier sudderen'), [[30, 45]]);
});

test('een minuut of tien is tien minuten', () => {
	assert.deepEqual(min('Laat een minuut of tien sudderen'), [10]);
	assert.deepEqual(min('Bak een minuut of twee'), [2]);
	assert.deepEqual(min('Bak een minuut of 10 à 15'), [[10, 15]]);
});

test('meer tijden in een stap', () => {
	assert.deepEqual(min('Kook de aardappels 15 minuten, voeg de broccoli toe en kook nog 5 minuten.'), [15, 5]);
	assert.deepEqual(cookTimes(['Kook 3 minuten. Laat 2 minuten staan.']).map((t) => [t.step, t.n]), [[0, 0], [0, 1]]);
});

test('geen timer voor wat geen wachttijd is', () => {
	for (const s of [
		'Bereidingstijd: 40 minuten', 'Bereidingstijd: 4 uur (exclusief 2 uur in de koelkast)', 'Roer elke 5 minuten', 'Draai om de 10 minuten om', 'Kook de doperwten de laatste 5 minuten mee',
		'Voeg 5 minuten voor het einde de room toe', 'Doe de erwten erbij, 5 minuten voordat de rijst klaar is', 'Bak nog een paar minuten', 'Laat enkele uren trekken', 'Laat 24 uur weken', 'Laat 3 weken staan',
		'Snijd in 12 stukken', 'Verwarm de oven op 200 graden', 'Eet binnen 2 uur op', 'Dit is 2 uur houdbaar', 'Voeg 300 ml water toe', 'Kook 2 eieren'
	]) assert.deepEqual(min(s), [], s);
});

test('de naam komt van het ingrediënt bij de tijd', () => {
	const ing = ['kipfilet', 'zilvervliesrijst', 'sperziebonen', 'aardappelen', 'ui'];
	const names = (...l) => cookTimes(l, ing).map((t) => t.name);
	assert.deepEqual(names('Kook de rijst 12 minuten', 'Kook de boontjes 8 minuten', 'Zet de kip 35 minuten in de oven', 'Kook de aardappels 20 minuten'), ['Rijst', 'Boontjes', 'Kip', 'Aardappels']);
	assert.deepEqual(names('Zet 30 minuten in de oven', 'Laat 20 minuten sudderen', 'Kook de linzen 20 minuten', 'Doe er 10 minuten iets mee'), ['Oven', 'Sudderen', 'Linzen', 'Stap 4']);
	assert.deepEqual(names('Kook de aardappels 15 minuten, voeg de ui toe en bak nog 5 minuten'), ['Aardappels', 'Ui']);
	assert.deepEqual(names('Doe de rijst in een pan. Kook 12 minuten.'), ['Rijst']);
	// "het in", "het nu": dat is geen naam.
	assert.deepEqual(names('Gaar het in 10 minuten onder de grill', 'Laat het nu 2 uur stoven', 'Laat het met de tijm 2 uur sudderen', 'Roerbak ze 2 minuten'), ['Grillen', 'Stoven', 'Sudderen', 'Roerbakken']);
	assert.deepEqual(names('Laat de saus 10 minuten inkoken', 'Laat ze 25 minuten in de saus koken'), ['Saus', 'Koken']);
	assert.deepEqual(names('Verwarm de oven 10 minuten voor'), ['Oven']);
});

test('rusten hoort bij de stap waar het over gaat', () => {
	const ing = ['kip', 'rijst', 'spitskool'];
	const t = cookTimes(['Zet de kip 35 minuten in de oven', 'Kook de rijst 12 minuten', 'Laat de kip 5 minuten rusten'], ing);
	assert.deepEqual(t.map((x) => x.after), [null, null, 0]);
	assert.equal(t[2].rest, true);
	// In dezelfde zin.
	assert.deepEqual(cookTimes(['Bak 30 minuten en laat 15 minuten afkoelen']).map((x) => [x.rest, x.after]), [[false, null], [true, 0]]);
	// Afkoelen zonder eigen tijd maakt het koken nog geen rusten.
	assert.equal(cookTimes(['Kook de eieren 9 minuten, laat afkoelen en pel ze'])[0].rest, false);
	assert.equal(cookTimes(['Kook de linzen 20 minuten en laat afkoelen'])[0].rest, false);
	// Iets anders dat uitlekt, en rusten zonder iets ervoor.
	assert.equal(cookTimes(['Bak 35 minuten', 'Laat de kool 10 minuten uitlekken'], ing)[1].after, null);
	assert.equal(cookTimes(['Laat het deeg 20 minuten rusten'])[0].after, null);
	// Een nacht of uren opstijven schuift niet aan bij de maaltijd van nu.
	assert.equal(cookTimes(['Kook 5 minuten', 'Laat 3 uur opstijven'])[1].after, null);
	assert.equal(cookTimes(['Rooster 70 minuten', 'Laat het vlees rusten, ongeveer 15 minuten'])[1].after, 0);
});

test('zo staat het op de knop', () => {
	const say = (l) => sayTime(cookTimes([l])[0]);
	assert.equal(say('kook 12 minuten'), '12 min');
	assert.equal(say('bak 20 tot 25 minuten'), '20-25 min');
	assert.equal(say('stoof 1 uur en 15 minuten'), '75 min');
	assert.equal(say('stoof 1,5 tot 2 uur'), '1 uur 30 min tot 2 uur');
	assert.equal(say('stoof 2 uur'), '2 uur');
	assert.equal(say('kook 45 seconden'), '45 sec');
	assert.equal(say('wacht 2 tot 3 uur'), '2-3 uur');
});

test('achter ⏱ staat de tijd die telt', () => {
	const t = (line, ing = []) => cookTimes([line], ing).map((x) => [x.name, sayTime(x)]);
	assert.deepEqual(t('Kook de rijst gaar. ⏱ 10 min', ['Rijst']), [['Rijst', '10 min']]);
	assert.deepEqual(t('Bak de ui glazig. ⏱ 3 min 30 sec', ['Ui']), [['Ui', '3 min 30 sec']]);
	assert.deepEqual(t('Bak de ui glazig. ⏱️ 3 minuten en 30 seconden', ['Ui']), [['Ui', '3 min 30 sec']]);
	assert.deepEqual(t('Stoof het vlees. ⏱ 1 uur 15 min', ['Vlees']), [['Vlees', '75 min']]);
	assert.deepEqual(t('Zet in de oven. ⏱ ca. 20-25 min'), [['Oven', '20-25 min']]);
	// Staat de tijd ook in de zin, dan komt er toch maar één timer.
	assert.deepEqual(t('Kook de rijst 10 minuten op laag vuur. ⏱ 10 min', ['Rijst']), [['Rijst', '10 min']]);
	assert.deepEqual(t('Roer elke 5 minuten door de rijst. ⏱ 30 min', ['Rijst']), [['Rijst', '30 min']]);
	assert.deepEqual(t('Kook de rijst. ⏱ 10 min. Bak de ui. ⏱ 5 min', ['Rijst', 'Ui']), [['Rijst', '10 min'], ['Ui', '5 min']]);
	// Zonder bruikbare tijd erachter telt de gewone tekst.
	assert.deepEqual(t('Kook de rijst 12 minuten ⏱', ['Rijst']), [['Rijst', '12 min']]);
	assert.deepEqual(t('Bereidingstijd: ⏱ 30 min'), []);
	assert.deepEqual(t('Verwarm het tweede bakje op 500 W. ⏱ 3 min 30 sec'), [['Warmen', '3 min 30 sec']]);
});

test('rusten met ⏱ volgt op de stap met hetzelfde ingrediënt', () => {
	const t = cookTimes(['Breng de rijst aan de kook. Zet het vuur laag en laat met deksel garen. ⏱ 10 min', 'Kook intussen de eieren. ⏱ 8 min', 'Zet het vuur onder de rijst uit en laat met deksel rusten. ⏱ 10 min'], ['Basmati rijst', 'Eieren']);
	assert.deepEqual(t.map((x) => [x.name, x.rest, x.after]), [['Rijst', false, null], ['Eieren', false, null], ['Rusten', true, 0]]);
});
