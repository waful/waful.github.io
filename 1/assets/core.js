/* ==========================================================================
   core.js — the watermarking scheme, for the two-word equal-weight case.

   The rule, in full:
     hidden score   r_i = PRF(key, preceding words, word_i)      uniform (0,1)
     derived score  s_i = r_i^(1/p_i)
     selection      argmax_i s_i

   Comparisons run in log space. r^(1/p) underflows to 0 once 1/p is large,
   which would manufacture ties between numbers that are not tied;
   log s = ln(r)/p is exactly monotone in s, so argmax is unaffected.
   ========================================================================== */
(function (global) {
  'use strict';

  function derived(r, p) { return Math.pow(r, 1 / p); }
  function logDerived(r, p) { return Math.log(r) / p; }

  function select(weights, hidden) {
    var best = -Infinity, bestIdx = 0;
    for (var i = 0; i < weights.length; i++) {
      var v = logDerived(hidden[i], weights[i]);
      if (v > best) { best = v; bestIdx = i; }
    }
    return bestIdx;
  }

  /* --- generation ---------------------------------------------------------
     Writes a passage. The context fed to the PRF at each position is the
     actual sequence of words already written, exactly as the scheme
     specifies. Returns the words plus, for the page's own use, the hidden
     scores that were on the table at each step. */
  function generate(key, words, weights, n) {
    var state = global.WMRand.chainInit(key);
    var out = { words: [], winnerHidden: [], winnerDerived: [], all: [] };
    for (var i = 0; i < n; i++) {
      var hidden = [];
      for (var j = 0; j < words.length; j++) hidden.push(global.WMRand.chainScore(state, words[j]));
      var w = select(weights, hidden);
      out.words.push(words[w]);
      out.winnerHidden.push(hidden[w]);
      out.winnerDerived.push(derived(hidden[w], weights[w]));
      out.all.push(hidden);
      state = global.WMRand.chainNext(state, words[w]);
    }
    return out;
  }

  /* --- detection ----------------------------------------------------------
     A detector sees the TEXT and a key, nothing else. It walks the same
     chain and recomputes the hidden score of the word that was actually
     written at each position. With the right key those scores run high;
     with any other key they are indistinguishable from uniform noise. */
  function readScores(key, wordsWritten) {
    var state = global.WMRand.chainInit(key);
    var out = [];
    for (var i = 0; i < wordsWritten.length; i++) {
      out.push(global.WMRand.chainScore(state, wordsWritten[i]));
      state = global.WMRand.chainNext(state, wordsWritten[i]);
    }
    return out;
  }

  /* Per-token detection score. Under no watermark r is uniform and
     -ln(1-r) is Exponential(1), so n tokens sum to mean n, s.d. sqrt(n).
     Under the watermark, two equal-weight words give exactly 3/2 per token. */
  function detectionTerm(r) { return -Math.log(1 - r); }
  function nullBand(n, sigmas) {
    var s = sigmas === undefined ? 2 : sigmas;
    return { mean: n, lo: n - s * Math.sqrt(n), hi: n + s * Math.sqrt(n) };
  }

  /* Exact results for the equal-weight two-word case, used as overlays. */
  var EXACT = {
    wordShare: 0.5,               /* P(either word) */
    winnerMean: 2 / 3,            /* E[max of two uniforms] */
    winnerDensity: function (t) { return 2 * t; },   /* density of the max */
    derivedMean: 0.5,             /* the winner's derived score is Uniform */
    derivedDensity: function () { return 1; },
    detectPerToken: 1.5,          /* E[-ln(1-r)] with the key */
    nullPerToken: 1               /* ...and without it */
  };

  global.WM = {
    derived: derived,
    logDerived: logDerived,
    select: select,
    generate: generate,
    readScores: readScores,
    detectionTerm: detectionTerm,
    nullBand: nullBand,
    EXACT: EXACT
  };
})(window);
