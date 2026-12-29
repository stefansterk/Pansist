import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

// Alleen het leesdeel: de rest van het bestand gebruikt Svelte.
const src = readFileSync(new URL('../src/lib/controls.svelte.ts', import.meta.url), 'utf8');
const body = src.slice(src.indexOf('export function readControls'), src.indexOf('class Controls'));
const js = body.replace('export ', '').replace('(raw: string | null): { place: Place; hand: Hand }', '(raw)').replace(/let v: [^=]+=/, 'let v =');
const readControls = new Function(`${js}; return readControls;`)();

test('plek van de knoppen: standaard onderaan en rechts, en onzin telt niet', () => {
	const std = { place: 'onder', hand: 'rechts' };
	for (const raw of [null, '', 'null', '{kapot', '{}', '"boven"', '{"place":"midden","hand":3}']) assert.deepEqual(readControls(raw), std, String(raw));
	assert.deepEqual(readControls('{"place":"boven","hand":"links"}'), { place: 'boven', hand: 'links' });
	assert.deepEqual(readControls('{"hand":"links"}'), { place: 'onder', hand: 'links' });
});
