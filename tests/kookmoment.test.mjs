// Wanneer 'Gekookt' de groene knop wordt in plaats van 'Start koken'. Draaien: npm test
import test from 'node:test';
import assert from 'node:assert/strict';
import { likelyCooked } from '../src/lib/cookMoment.ts';

const at = (time) => new Date(`2027-01-02T${time}:00`);

test('twee uur na etenstijd', () => {
	assert.equal(likelyCooked('18:00', at('17:30')), false);
	assert.equal(likelyCooked('18:00', at('19:59')), false);
	assert.equal(likelyCooked('18:00', at('20:00')), true);
	assert.equal(likelyCooked('18:00:00', at('20:00')), true, 'zoals de database de tijd geeft');
	assert.equal(likelyCooked('19:30', at('21:00')), false, 'laat eten schuift mee');
	assert.equal(likelyCooked('19:30', at('21:30')), true);
	assert.equal(likelyCooked('23:00', at('23:59')), false);
});

test('wie net begonnen is, kookt nog', () => {
	assert.equal(likelyCooked('18:00', at('20:30'), at('20:10').toISOString()), false);
	assert.equal(likelyCooked('18:00', at('20:30'), at('17:15').toISOString()), true, 'vergeten af te sluiten');
});
