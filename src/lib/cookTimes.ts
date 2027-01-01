import { plainStep, readMark } from './stepMarks.ts';

/**
 * Haalt de tijden uit de stappen van een recept: "kook de rijst 12 minuten", "een half uur", "20-25 min", "een minuut of tien".
 * Alleen tijden waar je op wacht. "Elke 5 minuten roeren" of "de laatste 5 minuten" is geen wachttijd, en daar komt dus geen timer bij.
 * Staat er "⏱ 10 min" in een stap, zoals je eigen AI het opschrijft, dan telt alleen de tijd daarachter.
 */
export type CookTime = {
	/** Regel in de bereiding, en de hoeveelste tijd in die regel. */
	step: number;
	n: number;
	/** In seconden; max alleen bij "20-25 minuten". */
	seconds: number;
	max: number | null;
	/** Korte naam voor bij de klok. */
	name: string;
	/** Rusten, afkoelen, opstijven: gebeurt na een eerdere stap, terwijl je verder niets hoeft te doen. */
	rest: boolean;
	/** De plek in de lijst van de tijd waar dit op volgt, bij rusten. */
	after: number | null;
};

const WORDS: Record<string, number> = { een: 1, één: 1, twee: 2, drie: 3, vier: 4, vijf: 5, zes: 6, zeven: 7, acht: 8, negen: 9, tien: 10, elf: 11, twaalf: 12, dertien: 13, veertien: 14, vijftien: 15, twintig: 20, vijfentwintig: 25, dertig: 30, vijfendertig: 35, veertig: 40, vijfenveertig: 45, vijftig: 50, zestig: 60, negentig: 90, anderhalf: 1.5, anderhalve: 1.5 };
const FRACTIONS: Record<string, number> = { '½': 0.5, '¼': 0.25, '¾': 0.75, '⅓': 1 / 3 };
const NUM = `(?:\\d+(?:[.,]\\d+)?(?: ?[½¼¾])?|[½¼¾]|(?:${Object.keys(WORDS).sort((a, b) => b.length - a.length).join('|')})(?![a-zéè]))`;
const UNIT = '(?:minuut(?:je)?s?|minuten|minuutjes?|min(?![a-zéè])\\.?|uur(?:tje)?s?|uren|u(?![a-zéè])|kwartier(?:tje)?s?|seconden?|sec(?![a-zéè])\\.?)';
const TO = '(?: ?(?:-|–|—|/) ?| (?:tot|à|a|of|en) )';
/** "een minuut of tien" is tien minuten, "een half uur" en "anderhalf uur" zijn vaste uitdrukkingen. */
const TIME = new RegExp(
	[
		`(?<![a-zéè\\d])(?<idiomUnit>een (?:minuut|uur|kwartier)(?:tje)?) of (?<idiom>${NUM}(?:${TO}${NUM})?)(?! (?:${UNIT}))`,
		'(?<![a-zéè])(?<quarters>drie ?kwartier(?:tje)?|driekwart uur)',
		'(?<![a-zéè])(?<onehalf>anderhalf uur(?:tje)?)',
		`(?<![a-zéè])(?<halfmin>(?:een )?halve minuut)`,
		`(?<![a-zéè])(?<half>(?:een |één )?half ?uur(?:tje)?)(?:${TO}(?<halfTo>drie ?kwartier|driekwart uur|een uur|1 uur))?`,
		`(?<![a-zéè\\d.,])(?<h>${NUM}) ?(?:uur|u)(?:tje)?(?: en| ?,)? ?(?<m>\\d+|een kwartier|${NUM}) ?(?:minuten|min(?![a-zéè])\\.?|(?<=kwartier))`,
		`(?<![a-zéè\\d.,])(?<a>${NUM})(?: ?(?<u1>${UNIT}))?${TO}(?<b>${NUM}) ?(?<ub>${UNIT})`,
		`(?<![a-zéè\\d.,])(?<v>${NUM}) ?(?<u>${UNIT})`,
		'(?<![a-zéè])(?<quarter>(?:een )?kwartier(?:tje)?)'
	].join('|'),
	'giu'
);

const num = (s: string): number => {
	const t = s.trim().toLowerCase();
	if (t in WORDS) return WORDS[t];
	const f = t.match(/[½¼¾⅓]/)?.[0];
	const whole = parseFloat(t.replace(/ ?[½¼¾⅓]/, '').replace(',', '.'));
	return (isNaN(whole) ? 0 : whole) + (f ? FRACTIONS[f] : 0);
};
const secondsOf = (u: string) => (/^u/i.test(u) ? 3600 : /^kw/i.test(u) ? 900 : /^s/i.test(u) ? 1 : 60);

/** Langer dan dit wordt geen timer: een nacht in de koelkast of een week laten trekken. */
const LONGEST = 12 * 3600;
const REST = /\b(rust|rusten|uitrusten|narusten|afkoelen|koelen|opstijven|stollen|nagaren|uitwasemen|uitdampen|droogstomen|uitlekken|intrekken)\b/i;
/** Rusten dat langer duurt dan dit hoort niet bij de maaltijd van nu, zoals vier uur opstijven. */
const REST_MAX = 30 * 60;

/** Zinnen van een regel, met hun plek. Een punt in "ca." of "min." is geen einde. */
function sentences(line: string): { from: number; text: string }[] {
	const out: { from: number; text: string }[] = [];
	let from = 0;
	for (const m of line.matchAll(/(?<!\b(?:ca|min|sec|evt|bijv|st|el|tl|gr|ong|max))[.!?;](?=\s|$)/gi)) {
		out.push({ from, text: line.slice(from, m.index + 1) });
		from = m.index + 1;
	}
	if (from < line.length) out.push({ from, text: line.slice(from) });
	return out;
}

/** Is dit een tijd waar je op wacht? before en after zijn de rest van dezelfde zin. */
function waits(before: string, after: string): boolean {
	// "Elke 5 minuten roeren", "om de 10 minuten": hoe vaak, niet hoe lang.
	if (/\b(elke|iedere|elk|om de|per)\s+(paar\s+)?$/i.test(before)) return false;
	// "De laatste 5 minuten meebakken", "5 minuten voor het einde", "binnen 2 uur opeten".
	if (/\b(laatste|eerste|binnen|uiterlijk|hooguit nog|resterende)\s+(ca\.?\s+|circa\s+|ongeveer\s+)?$/i.test(before)) return false;
	if (/^\s*(voor|vóór|voordat|vóórdat|voor dat)\s+(het\s+(einde|eind|serveren|eten|opdienen)|de\s+(rijst|pasta|kook)|je\b|dat\b|serveren)/i.test(after)) return false;
	if (/^\s*(van tevoren|vooraf|eerder|houdbaar|goed te bewaren)/i.test(after)) return false;
	if (/\b(houdbaar|bewaar|bewaren|invriezen|ingevroren)\b/i.test(before + after) && !/\b(kook|bak|stoof|rooster|sudder)/i.test(before)) return false;
	return true;
}

const VERBS: [RegExp, string][] = [
	[/voorverwarm|verwarm (de|je) oven/i, 'Oven'],
	[/\brijzen\b/i, 'Rijzen'],
	[/marineer|marineren/i, 'Marineren'],
	[/\b(week|weken|wellen)\b/i, 'Weken'],
	[/koelkast|vriezer/i, 'Koelkast'],
	[/airfryer/i, 'Airfryer'],
	[/magnetron/i, 'Magnetron'],
	[/\boven\b|ovenschaal|bakplaat/i, 'Oven'],
	[/stoof|stoven/i, 'Stoven'],
	[/smoor|smoren/i, 'Smoren'],
	[/roerbak/i, 'Roerbakken'],
	[/sudder|pruttel|zachtjes|laag vuur|inkoken/i, 'Sudderen'],
	[/stoom|stomen/i, 'Stomen'],
	[/\bgril/i, 'Grillen'],
	[/rooster/i, 'Roosteren'],
	[/kneed|kneden/i, 'Kneden'],
	[/fruit\b|fruiten/i, 'Fruiten'],
	[/braad|braden/i, 'Braden'],
	[/\bbak(?!jes?\b)|gebakken/i, 'Bakken'],
	[/\bkook|koken/i, 'Koken'],
	[/trekken/i, 'Trekken'],
	[/warm/i, 'Warmen'],
	[/\broer/i, 'Roeren'],
	[/\bstaan\b/i, 'Laten staan']
];
/** Woorden die niets zeggen over wat er in de pan ligt. */
const DULL = new Set('water olie olijfolie boter zout peper bouillon deksel vuur pan koekenpan schaal ovenschaal mengsel geheel ingredienten ingrediënten rest stuk stukken stukjes blokjes plakjes ringen kant kanten zijde keer beetje scheut snuf eetlepel theelepel graden minuten minuut uur hoog laag middelhoog matig tijd moment porties goudbruin gaar tafel bord bodem rand kom een het dit dat deze ongeveer hier circa minstens nog daarna alles beide andere eerste tweede derde bakje bakjes helft laagje pannetje bovenkant onderkant geheel folie kook bakplaat oven lepel bakpapier grill reepjes in op met nu dan af om zo er al te voor naar uit tot door langzaam rustig zacht'.split(' '));
const plain = (s: string) => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
/** Enkelvoud en meervoud gelijk: aardappels, aardappelen en aardappeltjes zijn allemaal aardappel. */
export const stemOf = (w: string) => plain(w).replace(/(tjes|jes|tje|je)$/, '').replace(/(en|s)$/, '').replace(/([^aeiou])\1$/, '$1').replace(/([aeou])\1([^aeiou])$/, '$1$2').replace(/v$/, 'f').replace(/z$/, 's');

/** De woorden uit de ingrediënten waaraan je ze in de tekst herkent: "verse spinazie (600 g)" geeft spinazie. */
function keywords(ingredients: string[]): Map<string, string> {
	const out = new Map<string, string>();
	for (const i of ingredients) {
		const words = i.replace(/\(.*?\)|,.*$/g, ' ').split(/[^\p{L}-]+/u).filter((w) => w.length > 1 && !DULL.has(plain(w)));
		// Het laatste woord zegt meestal wat het is, maar "kip uit de diepvries" niet: dan telt ook het eerste.
		for (const w of [words.at(-1), words[0]]) if (w) out.set(stemOf(w), w);
	}
	return out;
}
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** Staat dit woord bij de ingrediënten? "kool" past ook bij spitskool, en "boontjes" bij sperziebonen. */
function known(w: string, words: Map<string, string>): string | null {
	if (w.length < 2 || DULL.has(plain(w))) return null;
	const t = stemOf(w);
	if (words.has(t)) return t;
	if (t.length < 3) return null;
	for (const k of words.keys()) if (k.endsWith(t) || t.endsWith(k) && k.length > 3 || k.startsWith(t) || t.startsWith(k) && k.length > 3) return k;
	return null;
}
const split = (s: string) => s.split(/[^\p{L}-]+/u).filter(Boolean);
const LOOKS = /^(vers|ve(ga|gan|ggie|getarisch)|rod?e?|rood|gele?|geel|groene?|witte?|zwarte?|bruine?|grote?|kleine?|gedroogde?|gemalen|geraspte?|gesneden|gehakte?|gerookte?|bio(logisch)?e?|halve?|volkoren|magere?|volle?|naturel|fijne?|grove?|zoete?|milde?|jonge?|oude?|hele?|extra|gram|blik|pot|zak|bakje|pak|uit|met|van|voor)$/;
/**
 * Over welke ingrediënten deze tekst gaat. Hier telt elk woord van een ingrediënt mee, dus ook "saté" bij "Veggie saté in pindasaus",
 * maar niet hoe het eruitziet: "verse munt" en "verse spinazie" hebben niets met elkaar te maken.
 */
export function knownWords(text: string, ingredients: string[]): Set<string> {
	const words = new Map<string, string>();
	ingredients.forEach((i, at) => {
		for (const w of split(i.replace(/\(.*?\)|,.*$/g, ' '))) if (w.length > 2 && !DULL.has(plain(w)) && !LOOKS.test(plain(w)) && !words.has(stemOf(w))) words.set(stemOf(w), `${at}`);
	});
	return new Set(split(text).flatMap((w) => words.get(known(w, words) ?? '') ?? []));
}
const COOKING = /.*\b(kook|bak|braad|rooster|stoom|stoof|gril|fruit|week|blancheer|verwarm|smelt|frituur|kneed|marineer|laat|zet|leg|doe)\b/is;

/** Het stukje van de zin waar de tijd zelf in staat: "kook 9 minuten, laat afkoelen" gaat bij die 9 minuten niet over afkoelen. */
function around(before: string, after: string): string {
	const parts = before.split(/[,;:(]| en /);
	let own = parts.pop() ?? '';
	// "Laat het vlees rusten, ongeveer 10 minuten".
	while (parts.length && !split(own).some((w) => !DULL.has(plain(w)))) own = `${parts.pop()} ${own}`;
	return `${own} ${after.split(/[,;]| en | terwijl | tot(?:dat)? | zodat /)[0]}`;
}

/** Waar het over gaat: het eerste ingrediënt na het laatste werkwoord voor de tijd, en anders wat er gebeurt. */
function nameOf(before: string, after: string, earlier: string, rest: boolean, words: Map<string, string>, step: number): string {
	const clause = `${before} ${after}`;
	if (/voorverwarm|verwarm (de|je) oven/i.test(clause)) return 'Oven';
	if (rest) return 'Rusten';
	const first = (s: string) => split(s).find((w) => known(w, words));
	// Wat er alleen overheen gestrooid wordt, is niet wat er gaar moet worden.
	const main = before.split(/(?<=,)| en (?=\p{L}+ )/u).filter((p) => !/^\s*(be)?strooi/i.test(p)).join(' en ');
	const near = first(before.replace(COOKING, '')) ?? first(main) ?? first(after.split(/[,;]| en (?=\p{L}+ )/u)[0]);
	if (near) return cap(near.toLowerCase());
	const verb = (VERBS.find(([re]) => re.test(clause)) ?? VERBS.find(([re]) => re.test(earlier)))?.[1];
	if (verb && /^(Oven|Koelkast|Airfryer|Magnetron)$/.test(verb)) return verb;
	// Zonder bekend ingrediënt: "kook de linzen", "bak de uien". En anders iets uit de zin ervoor.
	const noun = main.match(/(?<!\b(?:in|met|door|op|onder|over|uit|van|bij)\s)\b(?:de|het)\s+(?:(?:groene|witte|rode|bruine|verse|gare|rauwe|gesneden|gehakte)\s+)?(\p{L}{2,14})/iu)?.[1];
	if (noun && !DULL.has(plain(noun))) return cap(noun.toLowerCase());
	const before2 = first(earlier);
	return before2 ? cap(before2.toLowerCase()) : (verb ?? `Stap ${step + 1}`);
}

/** Hoe lang, in seconden; max alleen bij "20-25 minuten". */
function spanOf(g: Record<string, string>): { min: number; max: number | null } {
	let min = 0;
	let max: number | null = null;
	if (g.idiom) {
		const u = secondsOf(g.idiomUnit.replace(/^een /i, ''));
		const [a, b] = g.idiom.split(new RegExp(TO, 'iu')).map(num);
		min = a * u;
		max = b ? b * u : null;
	} else if (g.quarters) min = 2700;
	else if (g.onehalf) min = 5400;
	else if (g.halfmin) min = 30;
	else if (g.half) {
		min = 1800;
		if (g.halfTo) max = /kwart/i.test(g.halfTo) ? 2700 : 3600;
	} else if (g.b) {
		const ub = secondsOf(g.ub);
		min = num(g.a) * (g.u1 ? secondsOf(g.u1) : ub);
		max = num(g.b) * ub;
	} else if (g.m) min = num(g.h) * 3600 + (/kwartier/i.test(g.m) ? 900 : num(g.m) * 60);
	else if (g.quarter) min = 900;
	else min = num(g.v) * secondsOf(g.u);
	return { min: Math.round(min), max: max === null || max <= min ? null : Math.round(max) };
}

/** "Bereidingstijd: 40 minuten" gaat over het hele recept. */
const WHOLE = /^\W*(totale\s+)?(bereidings|kook|oven|wacht|voorbereidings|rust)\s?-?(tijd|duur)\b|^\W*voorbereiding\s*:/i;
const MARK = /⏱\uFE0F?\s*(?:(?:ca\.?|circa|ongeveer|±)\s*)?/gu;
/** "3 min 30 sec" komt alleen achter ⏱ voor; in een gewone zin kunnen dat twee tijden zijn. */
const MIN_SEC = /^(\d+) ?(?:minuut|minuten|min\.?)(?: en)? ?(\d+) ?(?:seconden?|sec\.?)(?!\p{L})/iu;
/** De tijden achter ⏱, met de tekst ervoor en erachter. Leeg als er geen ⏱ met een tijd in de stap staat. */
function marked(line: string): { before: string; after: string; min: number; max: number | null }[] {
	const signs = [...line.matchAll(MARK)];
	let from = 0;
	return signs.flatMap((sign, i) => {
		const start = sign.index + sign[0].length;
		const text = line.slice(start, signs[i + 1]?.index);
		const both = text.match(MIN_SEC);
		const m = both ? null : text.matchAll(TIME).next().value;
		if (!both && m?.index !== 0) return [];
		const length = both ? both[0].length : m![0].length;
		const before = line.slice(from, sign.index);
		from = start + length;
		return [{ before, after: text.slice(length).replace(/[.!?].*$/s, ''), ...(both ? { min: Number(both[1]) * 60 + Number(both[2]), max: null } : spanOf(m!.groups!)) }];
	});
}

export function cookTimes(lines: string[], ingredients: string[] = []): CookTime[] {
	const steps = lines.map(plainStep);
	const words = keywords(ingredients);
	const out: CookTime[] = [];
	const about: Set<string>[] = [];
	steps.forEach((line, step) => {
		let n = 0;
		const push = (min: number, max: number | null, before: string, after: string, earlier: string, whole = false) => {
			if (min < 10 || min > LONGEST) return;
			const mine = around(before, after);
			const rest = REST.test(mine);
			const things = (t: string) => new Set(split(t).map((w) => known(w, words)).filter((w): w is string => !!w));
			let own = things(rest ? mine : `${before} ${after}`);
			if (rest && !own.size) own = things(before);
			if ((rest || whole) && !own.size) own = things(earlier);
			out.push({ step, n: n++, seconds: min, max, name: nameOf(before, after, earlier, rest, words, step), rest, after: null });
			about.push(own);
		};
		const marks = marked(line);
		if (marks.length) {
			for (const m of marks) {
				// Waar de tijd bij hoort, staat in de zin ervoor: "Laat de kip rusten. ⏱ 10 min".
				const said = sentences(m.before).map((s) => s.text.trim()).filter((s) => /\p{L}/u.test(s));
				const own = (said.pop() ?? '').replace(/[.!?;]+$/, '');
				if (WHOLE.test(own)) continue;
				push(m.min, m.max, own, m.after, said.join(' '), true);
			}
			return;
		}
		for (const s of sentences(line)) {
			// "Bereidingstijd: 40 minuten (exclusief 2 uur in de koelkast)" gaat over het hele recept.
			if (WHOLE.test(s.text)) continue;
			// Meer tijden in een zin: elke tijd hoort bij zijn eigen stuk.
			const found = [...s.text.matchAll(TIME)];
			found.forEach((m, k) => {
				const start = k ? found[k - 1].index + found[k - 1][0].length : 0;
				const before = s.text.slice(start, m.index);
				const after = s.text.slice(m.index + m[0].length, found[k + 1]?.index).replace(/,? (en|dan|daarna|vervolgens) .*$/i, (x) => (found[k + 1] ? '' : x));
				const { min, max } = spanOf(m.groups!);
				if (!waits(s.text.slice(0, m.index), s.text.slice(m.index + m[0].length))) return;
				push(min, max, before, after, line.slice(0, s.from));
			});
		}
	});
	// Rusten volgt op de laatste stap die over hetzelfde gaat ("laat de kip rusten" na de kip), en anders op de vorige.
	out.forEach((t, i) => {
		if (!t.rest || !i || t.seconds > REST_MAX) return;
		// Staat erbij waar deze stap op wacht, dan volgt het rusten op de tijd van die stap.
		const own = readMark(lines[t.step]);
		if (own) {
			t.after = out.findLastIndex((x, j) => j < i && own.includes(x.step));
			if (t.after < 0) t.after = null;
			return;
		}
		const nouns = [...about[i]];
		let at = -1;
		for (let j = i - 1; j >= 0 && at < 0; j--) if (nouns.some((w) => about[j].has(w))) at = j;
		// Gaat het over iets anders dan wat er al opstond, zoals kool die uitlekt, dan staat het op zichzelf.
		// Bij rusten na een stap zonder ingrediënt ("rooster 70 minuten") gaat het wel over die stap.
		const apart = nouns.length > 0 && (about[i - 1].size > 0 || /uitlekken/i.test(steps[t.step]));
		t.after = at >= 0 ? at : apart ? null : i - 1;
	});
	return out;
}

/** "12 min", "3 min 30 sec", "1 uur", "1 uur 15 min", "30 sec", en met een bovengrens "20-25 min". */
export function sayTime(t: Pick<CookTime, 'seconds' | 'max'>): string {
	const one = (s: number) => {
		if (s < 60) return `${s} sec`;
		if (s < 3600 && s % 60) return `${Math.floor(s / 60)} min ${s % 60} sec`;
		const m = Math.round(s / 60);
		if (m < 90 && m !== 60) return `${m} min`;
		const h = Math.floor(m / 60);
		return m % 60 ? `${h} uur ${m % 60} min` : `${h} uur`;
	};
	if (t.max === null) return one(t.seconds);
	const [a, b] = [one(t.seconds), one(t.max)];
	const unit = b.match(/ (sec|min|uur)$/)?.[0];
	return unit && a.endsWith(unit) ? `${a.slice(0, -unit.length)}-${b}` : `${a} tot ${b}`;
}
