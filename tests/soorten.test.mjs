// Producten en gerechten herkennen aan hun naam. Draaien: npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { betterKind, categoryFromName, guessCategory } from '../src/lib/categorize.ts';
import { groupsFromName, groupsOf } from '../src/lib/dishGroups.ts';

const KINDS = {
	sauzen: ['Olijfolie', 'Extra Virgin Olive Oil', 'Mayonaise', '100% Plant Based Mayo', 'Plantaardige pesto verde', 'Pastasaus funghi', 'Zonnebloemolie, Biologische', 'Bakken zonder palmolie', 'Sojasaus', 'Balsamicoazijn', 'Knoflooksaus', 'Tahin'],
	beleg: ['100% Pindakaas met stukjes, Biologisch', 'Brood spread', 'Sandwichspread', 'Hagelslag puur', 'Aardbeienjam jam', 'Honing', 'Appelstroop'],
	conserven: ['Tomato Passata', 'Witte bonen', 'Witte bonen in tomatensaus', 'Vegetarische knaks', 'Tonijn in zonnebloemolie', 'Tomatenpuree', 'Kokosmelk', 'Tomatensoep', 'Augurken', 'Appelmoes zonder suiker'],
	kruiden: ['Italiaanse kruiden', 'Zeezout', 'Zwarte peper', 'Paprikapoeder', 'Tarwebloem', 'Bakpoeder', 'Rietsuiker', 'Groentebouillon', 'Kippenbouillon', 'Volkoren meel'],
	verzorging: ['Shampoo', 'Tandpasta', 'Handzeep', 'Zonnebrand factor 50', 'Luiers maat 4'],
	huishouden: ['Wc-papier', 'Afwasmiddel', 'Vuilniszakken', 'Groene zeep', 'Bakpapier', 'Kattenbakvulling'],
	groente: ['Kastanje Champignons', 'Rode uien', 'Pers sinaasappelen', 'Organic Vine Tomatoes', 'Biologische Komkommer', 'Paprika', 'Zoete aardappel', 'Verse basilicum', 'Sperziebonen', 'IJsbergsla', 'Bloemkool', 'Sjalotjes'],
	zuivel: ['Plantaardige kruidencrème', 'Halfvolle melk', 'Yoghurt met honing', 'Biologische eieren', 'Kaas Jong Belegen', 'Kookroom', 'Kaas met komijn', 'Roomboter ongezouten'],
	droog: ['Ravioli ai funghi porcini', 'Basmati bio rijst', 'Haverrijst', 'Spaghetti', 'Havermout', 'Rode linzen'],
	brood: ['Tortilla Volkoren', 'Wit Brood', 'Rijstwafels naturel', 'Volkoren crackers'],
	vlees: ['Plantaardige filet amercain', 'Kipfilet', 'Rundergehakt', 'Vegetarische burgers', 'Rookworst', 'Tofu naturel'],
	snoep: ['Paprika chips', 'Chips naturel zout', 'Melkchocolade', 'Ontbijtkoek', 'Speculaasjes koekjes', 'Zoute drop'],
	drinken: ['Cola Regular', 'Cola zonder suiker', 'Appelsap', 'Koffiebonen', 'Groene thee', 'Mineraalwater', 'Bier'],
	diepvries: ['Diepvries spinazie', 'Vissticks', 'Vanille roomijs']
};
for (const [kind, list] of Object.entries(KINDS)) test(`soort: ${kind}`, () => { for (const n of list) assert.equal(categoryFromName(n), kind, n); });

test('labels van Open Food Facts', () => {
	assert.equal(guessCategory(['en:plant-based-foods', 'en:vegetable-fats', 'en:olive-oils'], 'Classico'), 'sauzen');
	assert.equal(guessCategory(['en:spreads', 'en:nut-butters'], 'Met stukjes'), 'beleg');
	assert.equal(guessCategory(['en:spreads', 'en:dairies', 'en:butters'], 'Ongezouten'), 'zuivel');
	assert.equal(guessCategory(['en:sauces', 'en:tomato-sauces'], 'Tomato passata'), 'conserven');
	assert.equal(guessCategory(['en:cereals-and-their-products', 'en:flours'], 'Tarwe'), 'kruiden');
	assert.equal(guessCategory(['en:meats', 'en:sausages'], 'Vegetarische knaks'), 'conserven');
	assert.equal(guessCategory([], 'PERDERA Moni'), 'overig');
});
test('bestaande producten: alleen een voorstel als het echt beter past', () => {
	assert.equal(betterKind({ name: 'Olijfolie', category: 'conserven' }), 'sauzen');
	assert.equal(betterKind({ name: 'Rode uien', category: 'overig' }), 'groente');
	assert.equal(betterKind({ name: 'Shampoo', category: 'huishouden' }), 'verzorging');
	assert.equal(betterKind({ name: 'Witte bonen', category: 'conserven' }), null);
	assert.equal(betterKind({ name: 'Paprika', category: 'diepvries' }), null, 'eigen keuze blijft');
	assert.equal(betterKind({ name: 'Iets raars', category: 'overig' }), null);
});
test('groepen van gerechten', () => {
	const g = { 'Tomatensoep': ['soep'], 'Bloemkoolsoep uit de oven': ['soep', 'oven'], 'Lasagne bolognese': ['oven'], 'Boerenkoolstamppot': ['stamppot'], 'Nasi goreng': ['pan'], 'Thaise curry': ['pan'], 'Griekse salade met kipspiesjes': ['salade', 'bbq'], 'Broodje burger': [], 'Boven Digoel': [], 'Spaghetti': [] };
	for (const [n, want] of Object.entries(g)) assert.deepEqual(groupsFromName(n), want, n);
	assert.deepEqual(groupsOf({ name: 'Tomatensoep', groups: [] }), [], 'bewust geen');
	assert.deepEqual(groupsOf({ name: 'Tomatensoep', groups: null }), ['soep']);
});

test('dieet uit de naam: vegetarisch is niet vanzelf plantaardig', async () => {
	const { guessDiet } = await import('../src/lib/categorize.ts');
	assert.equal(guessDiet([], 'diepvries', 'Mora Veggie saté vegetarisch'), 'vega');
	assert.equal(guessDiet([], 'conserven', 'Vegetarische knaks'), 'vega');
	assert.equal(guessDiet([], 'diepvries', 'Veggie gehakt'), 'vega');
	assert.equal(guessDiet(['en:vegan'], 'diepvries', 'Vegetarische saté'), 'vegan');
	assert.equal(guessDiet([], 'diepvries', 'Vegan nuggets'), 'vegan');
	assert.equal(guessDiet([], 'diepvries', 'Plantaardige vegetarische burger'), 'vegan');
	assert.equal(guessDiet([], 'groente', 'Paprika'), 'vegan');
	assert.equal(guessDiet([], 'vlees', 'Kipfilet'), 'vlees');
});
