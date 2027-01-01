// Energiespartipps: Handrechnung, Grenzen, alle Profile. Ohne Python.
import assert from 'node:assert/strict';
import { base, rank, combined, heatPrice, showerKwh, split, fromCalc, QUIZ, HEAT_M2, TIPS } from '../public/js/tips-model.js';

const p = { persons: 3, area: 140, age: 'mid', heating: 'gas', pv: false };
const near = (a, b, tol = 0.01) => assert.ok(Math.abs(a - b) <= tol * Math.abs(b), `${a} ≠ ${b}`);
const save = (q, id) => rank(q).find((t) => t.id === id)?.save;

near(heatPrice('gas'), 0.14 / 0.9);
near(showerKwh(), 1.954); // 60 l · 28 K · 1,163 Wh
near(base(p).heat, 140 * 130 * 0.14 / 0.9);
near(save(p, 'temp'), 169.9);
near(save(p, 'head'), 1.954 * 260 * 3 * 0.5 * 0.14 / 0.9);
near(save(p, 'led'), 57);
near(save({ ...p, pv: true }, 'noon'), 47.84);
assert.equal(save(p, 'noon'), undefined);
assert.equal(save({ ...p, age: 'new' }, 'attic'), undefined);
assert.equal(save({ ...p, heating: 'hp' }, 'pump'), undefined);
// zwei Heiztipps zusammen: 1 − 0,94·0,95
near(combined(p, ['temp', 'air']), base(p).heat * (1 - 0.94 * 0.95));
assert.equal(combined(p, []), 0);
// bekannte Heizkosten ersetzen die Schätzung, Strom bleibt
near(base({ ...p, bill: 2000 }).heat + base({ ...p, bill: 2000 }).dhw, 2000);
assert.equal(base({ ...p, bill: 2000 }).el, base(p).el);
near(save({ ...p, bill: 2000 }, 'temp') / save(p, 'temp'), 2000 / (base(p).heat + base(p).dhw));

// Top 3, Rest nach Aufwand, Erledigtes extra: kein Tipp doppelt oder verloren
const S = split(rank(p), new Set(['attic']));
assert.deepEqual(S.top.map((t) => t.id), rank(p).filter((t) => t.id !== 'attic').slice(0, 3).map((t) => t.id));
assert.deepEqual(S.had.map((t) => t.id), ['attic']);
assert.ok(S.groups.every((g, e) => g.every((t) => t.effort === e)));
assert.equal(S.top.length + S.had.length + S.groups.flat().length, rank(p).length);
// Übernahme aus dem Rechner
assert.deepEqual(fromCalc({ area: 423, U: 0.283, persons: '4', heating: 'hp' }), { area: 423, age: 'new', persons: 4, heating: 'hp' });
assert.deepEqual([1, 0.6, 0.4, 0.25].map((U) => fromCalc({ U }).age), ['old', 'mid', 'ren', 'new']);
for (const x of [null, {}, { area: 'x', U: 0, persons: 9, heating: 'toString' }]) assert.deepEqual(fromCalc(x), {});

let n = 0;
for (const persons of [1, 2, 3, 4, 5, 6]) for (const area of [40, 140, 400]) for (const age of Object.keys(HEAT_M2))
  for (const heating of ['gas', 'oil', 'pellets', 'district', 'hp', 'direct']) for (const pv of [false, true]) {
    const q = { persons, area, age, heating, pv }, r = rank(q), all = combined(q, r.map((t) => t.id));
    assert.ok(r.every((t, i) => t.save > 0 && (!i || r[i - 1].save >= t.save)));
    assert.ok(all <= r.reduce((a, t) => a + t.save, 0) + 1e-9 && all < 0.6 * base(q).total, JSON.stringify(q) + all / base(q).total);
    n++;
  }
assert.deepEqual(QUIZ.map((q) => q.win), [0, 1, 0, 1, 0]);
assert.equal(new Set(TIPS.map((t) => t.id)).size, TIPS.length);
console.log(`Tipps ok (${n} Profile). Beispiel: ${Math.round(base(p).total)} €/a, ` + rank(p).map((t) => `${t.id} ${Math.round(t.save)}`).join(', '));
