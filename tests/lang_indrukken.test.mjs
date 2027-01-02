// Lang indrukken als snelle weg naast een gewone tik. Draaien: npm test
import test from 'node:test';
import assert from 'node:assert/strict';
import { hold, HOLD_MS } from '../src/lib/hold.ts';

function setup(t) {
	t.mock.timers.enable({ apis: ['setTimeout'] });
	globalThis.window = new EventTarget();
	t.after(() => delete globalThis.window);
	const el = new EventTarget();
	let n = 0;
	const off = hold(() => n++)(el);
	const send = (target, type, o = {}) => { const e = Object.assign(new Event(type, { cancelable: true }), { button: 0, isPrimary: true, clientX: 0, clientY: 0, ...o }); target.dispatchEvent(e); return e; };
	return { el, off, send, count: () => n };
}

test('een gewone tik doet niets extra', (t) => {
	const s = setup(t);
	s.send(s.el, 'pointerdown');
	t.mock.timers.tick(HOLD_MS - 1);
	s.send(s.el, 'pointerup');
	t.mock.timers.tick(HOLD_MS);
	assert.equal(s.count(), 0);
	assert.equal(s.send(window, 'click').defaultPrevented, false);
});

test('lang indrukken vraagt één keer, en het loslaten telt niet als tik', (t) => {
	const s = setup(t);
	s.send(s.el, 'pointerdown');
	t.mock.timers.tick(HOLD_MS);
	assert.equal(s.count(), 1);
	s.send(window, 'pointerup');
	assert.equal(s.send(window, 'click').defaultPrevented, true);
	t.mock.timers.tick(100);
	assert.equal(s.send(window, 'click').defaultPrevented, false, 'de volgende tik werkt weer');
});

test('scrollen, een rechterklik en opruimen breken het af', (t) => {
	const s = setup(t);
	s.send(s.el, 'pointerdown');
	s.send(s.el, 'pointermove', { clientY: 20 });
	t.mock.timers.tick(HOLD_MS);
	s.send(s.el, 'pointerdown', { button: 2 });
	t.mock.timers.tick(HOLD_MS);
	s.send(s.el, 'pointerdown');
	s.off();
	t.mock.timers.tick(HOLD_MS);
	assert.equal(s.count(), 0);
});
