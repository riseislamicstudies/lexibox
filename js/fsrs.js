/*!
 * fsrs.js - the FSRS-6 memory model (Free Spaced Repetition Scheduler), pure functions, no DOM.
 * Each card has a stability S (days until recall drops to 90%) and a difficulty D (1..10).
 * Default weights are the published FSRS-6 defaults (py-fsrs / open-spaced-repetition).
 * Grades: 1 Again, 2 Hard, 3 Good, 4 Easy. No fuzzing, so results are reproducible.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.Fsrs = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var W = [0.212, 1.2931, 2.3065, 8.2956, 6.4133, 0.8334, 3.0194, 0.001, 1.8722, 0.1666, 0.796,
    1.4835, 0.0614, 0.2629, 1.6483, 0.6014, 1.8729, 0.5425, 0.0912, 0.0658, 0.1542];
  var S_MIN = 0.001, MAX_INTERVAL = 36500;

  function clamp(x, lo, hi) { return Math.min(Math.max(x, lo), hi); }
  function decay(w) { return -w[20]; }
  function factor(w) { return Math.pow(0.9, 1 / decay(w)) - 1; }

  // Probability of recalling a card after `days`, given its stability.
  function retrievability(days, s, w) {
    w = w || W;
    return Math.pow(1 + factor(w) * days / s, decay(w));
  }

  // Days until the probability of recall falls to `retention`.
  function interval(s, retention, w, maxInterval) {
    w = w || W;
    var d = s / factor(w) * (Math.pow(retention, 1 / decay(w)) - 1);
    return clamp(Math.round(d), 1, maxInterval || MAX_INTERVAL);
  }

  function initialStability(g, w) { return Math.max(w[g - 1], S_MIN); }
  function initialDifficultyRaw(g, w) { return w[4] - Math.exp(w[5] * (g - 1)) + 1; }
  function initialDifficulty(g, w) { return clamp(initialDifficultyRaw(g, w), 1, 10); }

  function nextDifficulty(d, g, w) {
    var delta = -w[6] * (g - 3);
    var damped = d + delta * (10 - d) / 9;
    return clamp(w[7] * initialDifficultyRaw(4, w) + (1 - w[7]) * damped, 1, 10);
  }

  function recallStability(d, s, r, g, w) {
    var hard = g === 2 ? w[15] : 1, easy = g === 4 ? w[16] : 1;
    return s * (1 + Math.exp(w[8]) * (11 - d) * Math.pow(s, -w[9]) * (Math.exp(w[10] * (1 - r)) - 1) * hard * easy);
  }

  function forgetStability(d, s, r, w) {
    var v = w[11] * Math.pow(d, -w[12]) * (Math.pow(s + 1, w[13]) - 1) * Math.exp(w[14] * (1 - r));
    return Math.min(v, s);
  }

  // Reviews on the same day as the last one use a gentler formula.
  function sameDayStability(s, g, w) {
    var v = s * Math.exp(w[17] * (g - 3 + w[18])) * Math.pow(s, -w[19]);
    return g >= 3 ? Math.max(v, s) : v;
  }

  /*
   * One review. `state` is {s, d} or null for a card never reviewed; `elapsed` is whole days since the
   * last review. Returns the new {s, d} and the number of days until the next review.
   */
  function review(state, grade, elapsed, retention, opts) {
    opts = opts || {};
    var w = opts.weights || W;
    var s, d;
    if (!state) {
      s = initialStability(grade, w);
      d = initialDifficulty(grade, w);
    } else {
      d = nextDifficulty(state.d, grade, w);
      if (elapsed < 1) s = sameDayStability(state.s, grade, w);
      else {
        var r = retrievability(elapsed, state.s, w);
        s = grade === 1 ? forgetStability(state.d, state.s, r, w) : recallStability(state.d, state.s, r, grade, w);
      }
      s = Math.max(s, S_MIN);
    }
    return { s: s, d: d, interval: interval(s, retention, w, opts.maxInterval) };
  }

  return {
    DEFAULT_WEIGHTS: W, retrievability: retrievability, interval: interval,
    initialDifficulty: initialDifficulty, review: review
  };
});
