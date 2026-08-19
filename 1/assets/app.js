/* ==========================================================================
   app.js — page wiring.

   Two words, equal weights, throughout. Sections 4 and 5 deliberately share
   one generated passage: the whole point of section 5 is that it asks a
   different question of the *same* draws.
   ========================================================================== */
(function () {
  'use strict';

  var $ = function (id) { return document.getElementById(id); };
  var WORDS = ['mat', 'rug'];
  var P = [0.5, 0.5];
  var themeHooks = [];

  var chip = function (w) {
    return '<span class="chip" data-slot="' + (w === 'mat' ? 1 : 2) + '">' + w + '</span>';
  };
  var pctf = function (v, d) { return (v * 100).toFixed(d === undefined ? 2 : d) + '%'; };

  /* --- theme ------------------------------------------------------------- */
  (function () {
    var root = document.documentElement, saved = null;
    try { saved = localStorage.getItem('wm-theme'); } catch (e) { /* private mode */ }
    if (saved) root.setAttribute('data-theme', saved);
    $('theme-toggle').addEventListener('click', function () {
      var cur = root.getAttribute('data-theme');
      var sysDark = matchMedia('(prefers-color-scheme: dark)').matches;
      var next = cur ? (cur === 'dark' ? 'light' : 'dark') : (sysDark ? 'light' : 'dark');
      root.setAttribute('data-theme', next);
      try { localStorage.setItem('wm-theme', next); } catch (e) { /* ignore */ }
      themeHooks.forEach(function (f) { f(); });
    });
    matchMedia('(prefers-color-scheme: dark)').addEventListener('change', function () {
      themeHooks.forEach(function (f) { f(); });
    });
  })();

  /* ======================================================================
     1 · Why this feels wrong — frozen scores vs redrawn scores
     ====================================================================== */
  (function () {
    var LEN = 48, seq = 0;

    function render() {
      var key = 'demo-key-' + seq;
      $('b2-key').textContent = 'key: "' + key + '"';

      /* Frozen: score both words once, at the empty prefix, and never again. */
      var s0 = window.WMRand.chainInit(key);
      var frozen = WORDS.map(function (w) { return window.WMRand.chainScore(s0, w); });
      var fw = WORDS[window.WM.select(P, frozen)];

      $('b2-frozen-scores').innerHTML =
        'mat ' + frozen[0].toFixed(4) + ' · rug ' + frozen[1].toFixed(4) +
        ' — <strong>' + fw + '</strong> is larger, and stays larger forever';
      $('b2-frozen-chips').innerHTML = new Array(LEN + 1).join('x').split('').map(function () { return chip(fw); }).join('');
      $('b2-frozen-count').innerHTML = '<strong>' + LEN + '</strong> × ' + fw + ' · <strong>0</strong> × ' +
        (fw === 'mat' ? 'rug' : 'mat') + ' — the passage has one word in it';

      /* Redrawn: the real scheme. */
      var g = window.WM.generate(key, WORDS, P, LEN);
      $('b2-fresh-chips').innerHTML = g.words.map(chip).join('');
      var m = g.words.filter(function (w) { return w === 'mat'; }).length;
      $('b2-fresh-count').innerHTML = '<strong>' + m + '</strong> × mat · <strong>' + (LEN - m) +
        '</strong> × rug — ' + pctf(m / LEN, 1) + ' / ' + pctf(1 - m / LEN, 1);
    }

    $('b2-regen').addEventListener('click', function () { seq++; render(); });
    window.Charts.legend($('b2-legend'), [
      { label: 'mat', color: 'var(--series-1)' },
      { label: 'rug', color: 'var(--series-2)' }
    ]);
    render();
  })();

  /* ======================================================================
     2 · The rule never sees which word is which
     ====================================================================== */
  (function () {
    var ROWS = 12, seq = 0, revealed = false;

    function render() {
      var g = window.WM.generate('anon-' + seq, WORDS, P, ROWS);
      var head = revealed
        ? '<span class="anon-h w1">mat</span><span class="anon-h w2">rug</span>'
        : '<span class="anon-h">word ?</span><span class="anon-h">word ?</span>';
      var body = g.all.map(function (pair, i) {
        var win = window.WM.select(P, pair);
        return '<div class="anon-row">' +
          '<span class="anon-i">' + (i + 1) + '</span>' +
          pair.map(function (r, j) {
            return '<span class="anon-cell' + (j === win ? ' is-win' : '') +
              (revealed ? ' s' + (j + 1) : '') + '">' + r.toFixed(4) + '</span>';
          }).join('') +
          '</div>';
      }).join('');
      var m = g.words.filter(function (w) { return w === 'mat'; }).length;
      $('b3-table').innerHTML =
        '<div class="anon-row anon-head"><span class="anon-i"></span>' + head + '</div>' + body +
        '<div class="anon-foot">' + (revealed
          ? 'over these 12 positions: ' + m + ' × mat, ' + (ROWS - m) + ' × rug'
          : 'the circled number is the winner — the labels are still hidden') + '</div>';
      $('b3-reveal').textContent = revealed ? 'Hide the labels' : 'Reveal the labels';
    }

    $('b3-reveal').addEventListener('click', function () { revealed = !revealed; render(); });
    $('b3-new').addEventListener('click', function () { seq++; revealed = false; render(); });
    render();
  })();

  /* ======================================================================
     3 · What about the exponent?
     ====================================================================== */
  (function () {
    var seq = 0;

    function render() {
      var s0 = window.WMRand.chainInit('exp-' + seq);
      var pts = WORDS.map(function (w, i) {
        var r = window.WMRand.chainScore(s0, w);
        return { name: w, slot: i + 1, hidden: r, derived: window.WM.derived(r, 0.5) };
      });
      window.Charts.orderPreserved($('b4-fig'), {
        label: 'Two hidden scores and the derived scores they map to; the arrows do not cross.',
        points: pts
      });
    }

    $('b4-redraw').addEventListener('click', function () { seq++; render(); });
    window.Charts.legend($('b4-legend'), [
      { label: 'mat', color: 'var(--series-1)' },
      { label: 'rug', color: 'var(--series-2)' }
    ]);
    themeHooks.push(render);
    render();
  })();

  /* ======================================================================
     4 + 5 · One passage, asked two different questions
     ====================================================================== */
  (function () {
    var N = 20000, BINS = 24;
    var G = window.WM.generate('hunter2', WORDS, P, N);

    /* --- 4 · the running share ------------------------------------------- */
    var pts = [], running = 0, seen = 0, next = 1, i;
    for (i = 0; i < N; i++) {
      if (G.words[i] === 'mat') running++;
      seen++;
      if (seen >= next || seen === N) {
        pts.push({ n: seen, share: running / seen });
        next = Math.max(seen + 1, Math.ceil(seen * 1.06));
      }
    }
    var finalShare = running / N;

    function renderTrace() {
      window.Charts.convergence($('b5-trace'), {
        label: 'Running share of the word "mat" against a fair-coin funnel, on a log scale.',
        n: N, points: pts
      });
    }
    window.Charts.legend($('b5-legend'), [
      { label: 'observed running share of mat', shape: 'line', color: 'var(--series-1)' },
      { label: 'the intended 50%', shape: 'tick', color: 'var(--text-primary)' },
      { label: 'where a fair coin lands 95% of the time', shape: 'band' }
    ]);
    $('b5-n').textContent = N.toLocaleString();
    $('b5-share').textContent = pctf(finalShare);
    $('b5-share-note').textContent = 'off by ' + ((finalShare - 0.5) * 100).toFixed(2) +
      ' pts · a fair coin misses by more than this about ' +
      Math.round(100 * (1 - erf(Math.abs(finalShare - 0.5) / (0.5 / Math.sqrt(N)) / Math.SQRT2))) + '% of the time';
    window.Charts.table($('b5-table'), ['Positions', 'Share of mat', 'Fair-coin range (±2σ)'],
      [10, 100, 1000, 5000, 20000].map(function (n) {
        var p = pts.reduce(function (a, b) { return Math.abs(b.n - n) < Math.abs(a.n - n) ? b : a; });
        return [p.n.toLocaleString(), pctf(p.share), '±' + (100 / Math.sqrt(p.n)).toFixed(2) + ' pts'];
      }));

    /* --- 5 · the same draws, a different question ------------------------ */
    var mat = running;
    function renderTurn() {
      window.Charts.columnsWithTarget($('b6-words'), {
        label: 'Share of each word selected across the passage, against the intended 50%.',
        yMax: 0.68,
        items: [
          { label: 'mat', slot: 1, observed: mat / N, intended: 0.5 },
          { label: 'rug', slot: 2, observed: (N - mat) / N, intended: 0.5 }
        ]
      });

      window.Charts.histogram($('b6-hidden'), {
        label: 'Distribution of the winning hidden score, against its exact density 2r.',
        bins: binOf(G.winnerHidden), slot: 1, yMax: 2.35,
        theory: window.WM.EXACT.winnerDensity, mean: window.WM.EXACT.winnerMean,
        meanLabel: 'mean 2/3', xLabel: 'hidden score of the winning word'
      });

      window.Charts.histogram($('b6-derived'), {
        label: 'Distribution of the winning derived score — flat.',
        bins: binOf(G.winnerDerived), slot: 1, yMax: 2.35,
        theory: window.WM.EXACT.derivedDensity, mean: window.WM.EXACT.derivedMean,
        meanLabel: 'mean 1/2', xLabel: 'derived score of the winning word'
      });
    }

    function binOf(arr) {
      var b = new Array(BINS).fill(0);
      for (var j = 0; j < arr.length; j++) b[Math.min(BINS - 1, Math.floor(arr[j] * BINS))]++;
      return b;
    }

    window.Charts.legend($('b6-legend-w'), [
      { label: 'observed share', color: 'var(--series-1)' },
      { label: 'the model’s intended 50%', shape: 'tick', color: 'var(--text-primary)' }
    ]);
    window.Charts.legend($('b6-legend-h'), [
      { label: 'observed density', color: 'var(--series-1)' },
      { label: 'exact density 2r', shape: 'exact' },
      { label: 'mean 2/3 — not 1/2', shape: 'tick', color: 'var(--text-primary)' }
    ]);
    window.Charts.legend($('b6-legend-d'), [
      { label: 'observed density', color: 'var(--series-1)' },
      { label: 'exact density 1 (uniform)', shape: 'exact' },
      { label: 'mean 1/2', shape: 'tick', color: 'var(--text-primary)' }
    ]);

    var mean = function (a) { return a.reduce(function (x, y) { return x + y; }, 0) / a.length; };
    window.Charts.table($('b6-words-table'), ['Word', 'Intended', 'Selected', 'Share', 'Gap (pts)'], [
      ['mat', '50.00%', mat.toLocaleString(), pctf(mat / N), ((mat / N - 0.5) * 100).toFixed(2)],
      ['rug', '50.00%', (N - mat).toLocaleString(), pctf((N - mat) / N), (((N - mat) / N - 0.5) * 100).toFixed(2)]
    ]);
    binTable($('b6-hidden-table'), binOf(G.winnerHidden), window.WM.EXACT.winnerDensity, mean(G.winnerHidden), 2 / 3);
    binTable($('b6-derived-table'), binOf(G.winnerDerived), window.WM.EXACT.derivedDensity, mean(G.winnerDerived), 0.5);

    function binTable(host, bins, theory, obsMean, exMean) {
      var total = bins.reduce(function (a, b) { return a + b; }, 0);
      window.Charts.table(host, ['Bin', 'Count', 'Observed density', 'Exact density'],
        bins.map(function (c, j) {
          return [(j / BINS).toFixed(3) + '–' + ((j + 1) / BINS).toFixed(3), c.toLocaleString(),
            (c / total * BINS).toFixed(3), theory((j + 0.5) / BINS).toFixed(3)];
        }).concat([['mean', total.toLocaleString(), obsMean.toFixed(4), exMean.toFixed(4)]]));
    }

    themeHooks.push(function () { renderTrace(); renderTurn(); });
    renderTrace();
    renderTurn();
  })();

  /* ======================================================================
     6 · Verification — the same text, read with two keys
     ====================================================================== */
  (function () {
    var GENKEY = 'hunter2', N = 200, pending = null;
    var PASS = window.WM.generate(GENKEY, WORDS, P, N);
    var RIGHT = window.WM.readScores(GENKEY, PASS.words);
    var matShare = PASS.words.filter(function (w) { return w === 'mat'; }).length / N;
    var wrongSeq = 0;

    var cum = function (rs) {
      var out = [0], t = 0;
      for (var i = 0; i < rs.length; i++) { t += window.WM.detectionTerm(rs[i]); out.push(t); }
      return out;
    };
    var mean = function (a) { return a.reduce(function (x, y) { return x + y; }, 0) / a.length; };
    var CUM_RIGHT = cum(RIGHT);

    function render() {
      var detKey = $('b7-detkey').value;
      var yours = window.WM.readScores(detKey, PASS.words);
      var cumYours = cum(yours);
      var isRight = detKey === GENKEY;
      var hi = window.WM.nullBand(N, 2).hi;

      $('b7-mean-right').textContent = mean(RIGHT).toFixed(3);
      $('b7-mean-your').textContent = mean(yours).toFixed(3);
      $('b7-mean-your-note').textContent = isRight
        ? 'same key, so the same reading'
        : 'uniform noise — prediction 0.500 ± 0.020';
      $('b7-share').textContent = pctf(matShare);
      $('b7-share-note').textContent = 'a fair coin gives 50.0% ± ' +
        (100 / Math.sqrt(N)).toFixed(1) + ' over ' + N + ' words — identical under either key';

      /* Call it at +4 sigma, not +2. The 2-sigma band is where unwatermarked
         text lands 95% of the time, so roughly 1 wrong key in 36 clears it by
         chance — measured at 2.74% over 200,000 wrong keys. At +4 sigma that
         drops to about 1 in 6,700 while the correct key still clears by +6.2. */
      var thr = window.WM.nullBand(N, 4).hi;
      var fires = cumYours[N] > thr;
      $('b7-verdict').className = 'verdict ' + (fires ? 'is-hit' : 'is-miss');
      $('b7-verdict').innerHTML = fires
        ? '<span class="verdict-icon" aria-hidden="true">✓</span><span><strong>Watermark detected.</strong> ' +
          'The detector’s key recovers scores averaging ' + mean(yours).toFixed(3) +
          ', and the cumulative score reaches ' + cumYours[N].toFixed(0) +
          ' — past the ' + thr.toFixed(0) + ' threshold, and ' +
          ((cumYours[N] - N) / Math.sqrt(N)).toFixed(1) + 'σ above what this passage would score ' +
          'if it were unwatermarked.</span>'
        : '<span class="verdict-icon" aria-hidden="true">○</span><span><strong>No signal.</strong> ' +
          'This key recovers scores averaging ' + mean(yours).toFixed(3) +
          ' — indistinguishable from noise. The cumulative score reaches ' + cumYours[N].toFixed(0) +
          ', short of the ' + thr.toFixed(0) + ' threshold.</span>';

      var series = [{ name: 'correct key', values: CUM_RIGHT, slot: 1 }];
      if (!isRight) series.push({ name: 'detector’s key', values: cumYours, slot: 2 });

      window.Charts.detection($('b7-chart'), {
        label: 'Cumulative detection score under each key, against the unwatermarked null band.',
        n: N, yMax: Math.max(CUM_RIGHT[N], cumYours[N], thr) * 1.14, series: series,
        threshold: thr, thresholdLabel: 'detection threshold (+4σ)'
      });

      window.Charts.legend($('b7-legend'), isRight
        ? [{ label: 'read with either key — they are the same key', shape: 'line', color: 'var(--series-1)' },
           { label: 'where unwatermarked text lands (n ± 2√n)', shape: 'band' },
           { label: 'detection threshold (+4σ)', shape: 'tick', color: 'var(--text-primary)' }]
        : [{ label: 'read with the correct key', shape: 'line', color: 'var(--series-1)' },
           { label: 'read with the detector’s key', shape: 'line', color: 'var(--series-2)' },
           { label: 'where unwatermarked text lands (n ± 2√n)', shape: 'band' },
           { label: 'detection threshold (+4σ)', shape: 'tick', color: 'var(--text-primary)' }]);

      $('b7-passage').innerHTML = PASS.words.map(function (w, i) {
        return '<span class="chip" data-slot="' + (w === 'mat' ? 1 : 2) + '" title="word ' + (i + 1) +
          '\ncorrect key: ' + RIGHT[i].toFixed(4) +
          '\ndetector’s key: ' + yours[i].toFixed(4) + '">' + w + '</span>';
      }).join('');

      window.Charts.table($('b7-table'),
        ['Words read', 'Correct key', 'Detector’s key', 'Null band top (+2σ)', 'Threshold (+4σ)'],
        [25, 50, 100, 150, 200].map(function (k) {
          return [k, CUM_RIGHT[k].toFixed(1), cumYours[k].toFixed(1),
            window.WM.nullBand(k, 2).hi.toFixed(1), window.WM.nullBand(k, 4).hi.toFixed(1)];
        }));

      $('b7-insight').innerHTML = '<strong>The words never moved.</strong> ' + pctf(matShare) +
        ' of this passage is "mat" no matter which key you point at it — an honest coin over ' + N +
        ' flips lands within ' + (100 / Math.sqrt(N)).toFixed(1) + ' points of 50% about 95% of the time, ' +
        'and section 4 watched that gap close to nothing over 20,000. The reader is getting exactly the ' +
        'text an honest coin would have given them. ' +
        'What changes between the two readings is only the sequence of hidden numbers behind the words: ' +
        'averaging ' + mean(RIGHT).toFixed(3) + ' under the key that wrote it, and ' + mean(yours).toFixed(3) +
        ' under ' + (isRight ? 'itself' : 'a key that did not') +
        '. The watermark is not in the text. It is in the relationship between the text and one particular key.';
    }

    function schedule() {
      if (pending) cancelAnimationFrame(pending);
      pending = requestAnimationFrame(function () { pending = null; render(); });
    }

    $('b7-detkey').addEventListener('input', schedule);
    $('b7-right').addEventListener('click', function () { $('b7-detkey').value = GENKEY; render(); });
    $('b7-wrong').addEventListener('click', function () {
      $('b7-detkey').value = 'guess' + (100 + (wrongSeq++ * 37) % 900);
      render();
    });
    themeHooks.push(render);
    render();
  })();

  /* Abramowitz & Stegun 7.1.26 — only used to phrase "how unlucky is this". */
  function erf(x) {
    var s = x < 0 ? -1 : 1; x = Math.abs(x);
    var t = 1 / (1 + 0.3275911 * x);
    var y = 1 - ((((1.061405429 * t - 1.453152027) * t + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-x * x);
    return s * y;
  }
})();
