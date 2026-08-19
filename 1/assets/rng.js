/* ==========================================================================
   rng.js — the keyed pseudorandom function.

   The watermark's hidden score is PRF(key, preceding words, candidate word).
   Two ways to evaluate it live here:

     prf(key, context, word)     literal-string form, used where the page
                                 shows the reader an actual key and context
                                 they can edit.

     chain*(...)                 the same function evaluated incrementally.
                                 "All preceding words" grows by one word per
                                 position, so re-hashing the whole prefix each
                                 time is O(n^2). Folding each word into a
                                 running state as it is appended keeps the
                                 semantics identical at O(1) per position,
                                 which is what makes a 20,000-position run
                                 feasible in a browser.

   A detector walks the same chain over the text it is given, so it can
   recompute the hidden score of every word that was actually written.
   ========================================================================== */
(function (global) {
  'use strict';

  function foldStr(h, s) {
    for (var i = 0; i < s.length; i++) {
      h = Math.imul(h ^ s.charCodeAt(i), 3432918353);
      h = (h << 13) | (h >>> 19);
    }
    return h >>> 0;
  }

  function mix32(x) {
    x = x >>> 0;
    x = Math.imul(x ^ (x >>> 16), 2246822507);
    x = Math.imul(x ^ (x >>> 13), 3266489909);
    return (x ^ (x >>> 16)) >>> 0;
  }

  /* sfc32 — small, fast, well-distributed */
  function sfc32(a, b, c, d) {
    return function () {
      a >>>= 0; b >>>= 0; c >>>= 0; d >>>= 0;
      var t = (a + b) | 0;
      a = b ^ (b >>> 9);
      b = (c + (c << 3)) | 0;
      c = (c << 21) | (c >>> 11);
      d = (d + 1) | 0;
      t = (t + d) | 0;
      c = (c + t) | 0;
      return (t >>> 0) / 4294967296;
    };
  }

  /* Never return exactly 0 or 1: the derived score and the detection
     statistic both blow up at the ends. */
  var LO = 1e-12, HI = 1 - 1e-12;

  function uniformFrom(h) {
    var a = mix32(h),
        b = mix32(a ^ 0x9e3779b9),
        c = mix32(b ^ 0x243f6a88),
        d = mix32(c ^ 0xb7e15162);
    var f = sfc32(a, b, c, d);
    for (var i = 0; i < 6; i++) f();
    return Math.min(HI, Math.max(LO, f()));
  }

  function prf(key, context, word) {
    return uniformFrom(foldStr(foldStr(foldStr(2166136261, key) ^ 0x5bf03635, context) ^ 0x85ebca6b, word));
  }

  /* --- incremental form ---------------------------------------------------
     chainInit  : state for an empty prefix under this key
     chainNext  : state after one more word is appended to the prefix
     chainScore : hidden score for a candidate word at the current position  */
  function chainInit(key) { return foldStr(2166136261, String(key)); }
  function chainNext(state, word) { return foldStr(state ^ 0x9e3779b9, ' ' + word); }
  function chainScore(state, word) { return uniformFrom(foldStr(state ^ 0x85ebca6b, word)); }

  /* Seeded stream for Monte Carlo that is not part of the scheme itself. */
  function makeRNG(seedStr) {
    var h = foldStr(2166136261, String(seedStr));
    var a = mix32(h), b = mix32(a ^ 0x9e3779b9), c = mix32(b ^ 0x243f6a88), d = mix32(c ^ 0xb7e15162);
    var f = sfc32(a, b, c, d);
    for (var i = 0; i < 12; i++) f();
    return f;
  }

  global.WMRand = {
    prf: prf,
    chainInit: chainInit,
    chainNext: chainNext,
    chainScore: chainScore,
    makeRNG: makeRNG
  };
})(window);
