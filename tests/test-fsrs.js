/* FSRS tests: node tests/test-fsrs.js */
'use strict';
const assert = require('assert');
const F = require('../js/fsrs.js');
const L = require('../js/leitner.js');

let passed = 0, failed = 0;
function test(name, fn) {
  try { fn(); passed++; console.log('  ok   ' + name); }
  catch (e) { failed++; console.log('  FAIL ' + name + '\n       ' + (e && e.stack || e)); }
}
const near = (a, b, eps) => assert.ok(Math.abs(a - b) <= (eps || 1e-9), a + ' vs ' + b);

test('recall probability is 90% after exactly S days, 100% at day 0, and falls over time', () => {
  near(F.retrievability(5, 5), 0.9);
  near(F.retrievability(0, 5), 1);
  assert.ok(F.retrievability(30, 5) < F.retrievability(10, 5));
});
test('the interval for 90% retention equals the stability; higher retention is shorter', () => {
  assert.strictEqual(F.interval(10, 0.9), 10);
  assert.ok(F.interval(10, 0.95) < 10 && F.interval(10, 0.8) > 10);
  assert.strictEqual(F.interval(0.01, 0.9), 1);
});
test('first review: initial stability comes straight from the weights; Easy > Good > Hard > Again', () => {
  const r = [1, 2, 3, 4].map((g) => F.review(null, g, 0, 0.9));
  near(r[2].s, 2.3065); near(r[3].s, 8.2956);
  assert.ok(r[0].s < r[1].s && r[1].s < r[2].s && r[2].s < r[3].s);
  assert.ok(r[0].d > r[2].d && r[2].d > r[3].d, 'harder grades make a harder card');
  assert.deepStrictEqual(r.map((x) => x.interval), [1, 1, 2, 8]);
});
test('remembering on time makes the interval grow; Easy grows more than Good, Hard less', () => {
  let st = F.review(null, 3, 0, 0.9), s0 = st.s;
  const hard = F.review(st, 2, st.interval, 0.9), good = F.review(st, 3, st.interval, 0.9), easy = F.review(st, 4, st.interval, 0.9);
  assert.ok(hard.s > s0 && hard.s < good.s && good.s < easy.s);
});
test('a card remembered later than planned gains more stability', () => {
  const st = { s: 10, d: 5 };
  assert.ok(F.review(st, 3, 30, 0.9).s > F.review(st, 3, 10, 0.9).s);
});
test('forgetting lowers stability (never raises it) and the card gets harder', () => {
  const st = { s: 20, d: 5 }, r = F.review(st, 1, 20, 0.9);
  assert.ok(r.s < st.s && r.d > st.d);
});
test('difficulty stays within 1..10', () => {
  let st = F.review(null, 1, 0, 0.9);
  for (let i = 0; i < 50; i++) st = F.review(st, 1, 3, 0.9);
  assert.ok(st.d <= 10 && st.d >= 1);
  st = F.review(null, 4, 0, 0.9);
  for (let i = 0; i < 50; i++) st = F.review(st, 4, 3, 0.9);
  assert.ok(st.d >= 1);
});
test('a review on the same day uses the gentle same-day rule and never shrinks a passed card', () => {
  const st = { s: 5, d: 5 };
  assert.ok(F.review(st, 3, 0, 0.9).s >= st.s);
});

// ---- through Leitner.answer
const S = L.normalizeSettings({ scheduler: 'fsrs' });
test('settings: scheduler and retention are validated', () => {
  assert.strictEqual(L.normalizeSettings({ scheduler: 'x' }).scheduler, 'leitner');
  assert.strictEqual(L.normalizeSettings({ retention: 5 }).retention, 0.97);
  assert.strictEqual(L.normalizeSettings({ retention: 'abc' }).retention, 0.9);
});
test('answer with FSRS: dates, box, history and lapses', () => {
  let e = L.newEntry({ word: 'w' }, '2026-01-01');
  e = L.answer(e, 3, S, '2026-01-01', '2026-01-01T08:00:00.000Z');
  assert.strictEqual(e.due, '2026-01-03');                 // 2 days
  assert.deepStrictEqual(Object.keys(e.fsrs), ['s', 'd', 'last']);
  assert.strictEqual(e.history[0].g, 3);
  assert.strictEqual(e.learned, false);
  e = L.answer(e, 4, S, '2026-01-03', '2026-01-03T08:00:00.000Z');
  assert.ok(e.due > '2026-01-10');
  assert.strictEqual(e.lapses, 0);
  e = L.answer(e, 1, S, e.due, '2026-02-01T08:00:00.000Z');
  assert.strictEqual(e.lapses, 1);
  assert.strictEqual(e.history.length, 3);
});
test('true/false still work with FSRS (Remembered = Good, Forgot = Again)', () => {
  const e = L.newEntry({ word: 'w' }, '2026-01-01');
  assert.strictEqual(L.answer(e, true, S, '2026-01-01').history[0].g, 3);
  assert.strictEqual(L.answer(e, false, S, '2026-01-01').history[0].g, 1);
});
test('a card reviewed with boxes continues from its box interval when FSRS is switched on', () => {
  let e = L.newEntry({ word: 'w' }, '2026-01-01');
  const B = L.normalizeSettings({});
  e = L.answer(e, true, B, '2026-01-01'); e = L.answer(e, true, B, e.due); e = L.answer(e, true, B, e.due); // box 4, 8 days
  const before = e.box, day = e.due;
  const f = L.answer(e, 3, S, day);
  assert.ok(f.fsrs.s > 4, 'stability starts from the 8-day interval, not from scratch');
  assert.ok(before >= 3 && f.box >= before);
});
test('Leitner behaviour is unchanged when the grade is Hard or Easy', () => {
  const B = L.normalizeSettings({});
  const e = L.newEntry({ word: 'w' }, '2026-01-01');
  assert.strictEqual(L.answer(e, 2, B, '2026-01-01').box, 2);
  assert.strictEqual(L.answer(e, 4, B, '2026-01-01').box, 2);
});
test('FSRS state survives a backup round trip and a bad value is dropped', () => {
  let e = L.answer(L.newEntry({ word: 'w' }, '2026-01-01'), 3, S, '2026-01-01');
  const b = L.parseBackup(JSON.stringify(L.toBackup([e], S, null, '2026-01-02T00:00:00.000Z')), '2026-01-02');
  assert.deepStrictEqual(b.entries[0].fsrs, e.fsrs);
  const bad = JSON.parse(JSON.stringify(L.toBackup([e], S, null))); bad.entries[0].fsrs = { s: 'x' };
  assert.strictEqual(L.parseBackup(JSON.stringify(bad), '2026-01-02').entries[0].fsrs, null);
  assert.strictEqual(L.resetProgress(e, '2026-01-05').fsrs, null);
});

console.log('\n' + passed + ' passed, ' + failed + ' failed');
process.exit(failed ? 1 : 0);
