/* The Race — Aaronson's exponential watermark, run as a footrace.
   No dependencies, no build step. Everything is computed live.

   The physical story, and the whole of the maths:

     speed     v_i = 10 p_i        m/s      the model's weight, and nothing else
     distance  L_i = -100 ln(r_i)  metres   how far out this runner's finish line
                                            sits — one distribution, same for all
     time      T_i = L_i / v_i = 10 (-ln r_i) / p_i  seconds   first home wins

   -ln(r) is Exp(1), so T_i is Exp(p_i/10), so the first one home is candidate i
   with probability exactly p_i. Two consequences the panels measure: the winning
   time is Exp(1/10) whatever the weights are (mean 10.0 s, always), and the
   winner's finish line averages 100 sum(p^2) metres out against a no-watermark 100 —
   that gap is the watermark.

   Aaronson's argmax r^(1/p) is the same ordering read backwards:
   r^(1/p) = e^(-T/10), so "largest score" and "shortest time" pick the same
   word. The diagram is this, drawn to scale. */
(function () {
'use strict';

/* ─────────────────────────── constants ─────────────────────────── */

const V_UNIT  = 10;                   // m/s at weight 1 — a world-class sprint
const D_UNIT  = 100;                  // metres per unit of draw, so finish lines average 100 m out
const R_MIN   = 0.01;                 // the track is drawn out to this worst draw…
const FIELD   = -D_UNIT * Math.log(R_MIN);   // …so it is 460.5 m wide, always
const NB      = 44;                   // histogram bins
const T_VIEW  = 50;                   // clock and winning-time domain, seconds
const L_VIEW  = FIELD;                // finish-line distance histogram domain, metres
const HUES    = [222, 168, 32, 340, 268];
const MIN_C   = 2, MAX_C = 5;
const SEP     = String.fromCharCode(31);   // unit separator for the hash input

const PRESETS = {
  equal2: [['mat',50], ['floor',50]],
  tilt2:  [['mat',75], ['floor',25]],
  three:  [['mat',60], ['floor',30], ['roof',10]],
  five:   [['mat',80], ['floor',40], ['roof',20], ['table',10], ['windowsill',10]],
  skew:   [['mat',96], ['floor',1], ['roof',1], ['table',1], ['windowsill',1]]
};

/* ───────────────────────────── state ───────────────────────────── */

const S = {
  cands: [],            // {word, w}
  r: null,              // last draws, or null
  winner: -1,
  trial: 0,
  total: 0,
  wins: [],
  binsT: new Float64Array(NB),   // winning time    — same shape whatever the weights
  binsL: new Float64Array(NB),   // winner's distance — the watermark signal
  hist: [],             // running share of wins, sampled log-spaced: {t, s[]}
  mark: 1,              // …the next race count worth recording
  sumT: 0,
  sumL: 0,
  auto: null
};

/* ───────────────────────────── helpers ─────────────────────────── */

const $  = s => document.querySelector(s);
const $$ = s => Array.prototype.slice.call(document.querySelectorAll(s));
const col = i => 'hsl(' + HUES[i % HUES.length] + ' var(--cs) var(--cl))';
const esc = s => String(s).replace(/[&<>"]/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));

/* ──────────────────────────── keyed PRNG ────────────────────────── */
/* FNV-1a over the (key, context, token) triple, then a strong 32-bit
   finaliser. Deterministic: same inputs -> same finish line, always. */

function hashStr(s, seed) {
  let h = seed >>> 0;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  return h >>> 0;
}
function mix32(x) {
  x ^= x >>> 16; x = Math.imul(x, 0x7feb352d);
  x ^= x >>> 15; x = Math.imul(x, 0x846ca68b);
  x ^= x >>> 16; return x >>> 0;
}
function draw01(key, ctx, token) {
  const s = key + SEP + ctx + SEP + token;
  // two independent 32-bit hashes, glued into a full 53-bit double
  const a = mix32(hashStr(s, 2166136261));
  const b = mix32(hashStr(s, 2166136261 ^ 0x9e3779b9));
  // +0.5 keeps the result strictly inside (0,1) so -ln r is always finite
  return ((a >>> 6) * 134217728 + (b >>> 5) + 0.5) / 9007199254740992;
}

/* ──────────────────────── the physical model ─────────────────────── */

function weights() {
  const sum = S.cands.reduce((a, c) => a + c.w, 0) || 1;
  return S.cands.map(c => c.w / sum);
}

/* the model's weight is how fast you run, and nothing else */
const speedOf = p => V_UNIT * p;                   // metres per second
/* one distance distribution, identical for every runner, blind to the speeds */
const distOf  = r => -D_UNIT * Math.log(r);        // metres to the line
/* time = distance / speed — the only expression that uses both. */
const timeOf  = (r, p) => distOf(r) / speedOf(p);  // seconds

/* mean winning time is 10.0 s for ANY weights and ANY number of runners */
const WIN_TIME_MEAN = D_UNIT / V_UNIT;
/* winners are near: their line averages 100 sum(p^2) m against the overall 100 */
const distMean = ps => D_UNIT * ps.reduce((a, p) => a + p * p, 0);
/* and the winners' distance density is f(L) = sum e^(-L/100p) / 100 */
const distDens = (L, ps) => ps.reduce((a, p) => a + Math.exp(-L / (D_UNIT * p)), 0) / D_UNIT;
/* the distribution every runner's distance comes from */
const bagDens  = L => Math.exp(-L / D_UNIT) / D_UNIT;

const fmtSpeed = v => (v >= 10 ? v.toFixed(0) : v >= 1 ? v.toFixed(1) : v.toFixed(2)) + ' m/s';
const fmtDist  = m => (m < 100 ? m.toFixed(1) : Math.round(m)) + ' m';
const fmtTime  = t => (t < 10 ? t.toFixed(2) : t < 100 ? t.toFixed(1) : t.toFixed(0)) + ' s';

function drawAll(t) {
  const key = $('#keyInput').value, ctx = $('#ctxInput').value;
  return S.cands.map(c => draw01(key, ctx + '#' + t, c.word));
}
function winnerOf(rs, ps) {
  let best = 0, bt = timeOf(rs[0], ps[0]);          // first to finish
  for (let i = 1; i < rs.length; i++) { const t = timeOf(rs[i], ps[i]); if (t < bt) { bt = t; best = i; } }
  return best;
}
function record(rs, ps) {
  const i = winnerOf(rs, ps);
  S.wins[i]++; S.total++;
  const t = timeOf(rs[i], ps[i]), L = distOf(rs[i]);
  S.sumT += t; S.sumL += L;
  let b = Math.floor(t / T_VIEW * NB); if (b >= 0 && b < NB) S.binsT[b]++;
  b = Math.floor(L / L_VIEW * NB);     if (b >= 0 && b < NB) S.binsL[b]++;
  if (S.total >= S.mark) snap();
  return i;
}
function resetTally() {
  S.total = 0; S.sumT = 0; S.sumL = 0; S.wins = S.cands.map(() => 0);
  S.binsT.fill(0); S.binsL.fill(0);
  S.hist = []; S.mark = 1;
}

/* One point on the convergence curve. Sampled geometrically — dense at the
   start where the share is still thrashing about, sparse later where it is
   only creeping — so ten thousand races cost about 160 points. */
function snap() {
  if (!S.total) return;
  const last = S.hist[S.hist.length - 1];
  if (last && last.t === S.total) return;
  S.hist.push({ t: S.total, s: S.wins.map(w => w / S.total) });
  S.mark = Math.max(Math.ceil(S.total * 1.06), S.total + 1);
}

/* ─────────────────────── candidate row rendering ────────────────── */

function renderCands() {
  const ps = weights();
  $('#cands').innerHTML = S.cands.map((c, i) => {
    const p = ps[i];
    const r = S.r ? S.r[i] : null;
    const dash = '<b>&mdash;</b>';
    const readout = r === null
      ? '<span class="readout"><span class="rline"><i>distance</i>' + dash + '</span>' +
        '<span class="rline"><i>time</i>' + dash + '</span></span>'
      : '<span class="readout' + (i === S.winner ? ' won' : '') + '">' +
          '<span class="rline"><i>distance</i><b>' + fmtDist(distOf(r)) + '</b></span>' +
          '<span class="rline"><i>time</i><b>' + fmtTime(timeOf(r, p)) + '</b>' +
            (i === S.winner ? '<em>1st</em>' : '') + '</span>' +
        '</span>';
    return '<div class="crow" style="--cc:' + col(i) + '" data-i="' + i + '">' +
      '<span class="swatch" style="background:' + col(i) + '"></span>' +
      '<input type="text" class="word" value="' + esc(c.word) + '" spellcheck="false" aria-label="candidate word">' +
      '<input type="range" class="wt" min="1" max="100" step="1" value="' + c.w + '" aria-label="weight">' +
      '<span class="wcell"><b class="pct">' + (p * 100).toFixed(1) + '%</b>' +
        '<i class="trk">' + fmtSpeed(speedOf(p)) + '</i></span>' +
      readout +
      '<button type="button" class="rm" title="remove"' + (S.cands.length <= MIN_C ? ' disabled' : '') + '>&times;</button>' +
    '</div>';
  }).join('');
  $('#addCand').disabled = S.cands.length >= MAX_C;
}

/* ───────────────────────── the race diagram ─────────────────────── */
/* Two axes, kept firmly apart.

   The lanes are SPACE, and every lane is the same lane: one metre scale for
   the whole track, the same markings in the same places, no handicap of any
   kind. What differs is how fast each runner covers it, and where its finish
   line happens to sit this time.

   The strip underneath is TIME. It is the only axis anything is compared on,
   and it is where first-past-the-post is decided. */

const VB_W = 1000, TRACK_X = 150, TRACK_W = VB_W - TRACK_X - 34;   // 816
const ROW = 80, TOP = 40;
const START = TRACK_X;                  // d = 0 and t = 0: everyone leaves here
const SCALE_Y = 26;                     // the shared metre scale, above the lanes

/* the track never changes length — it does not depend on the weights at all */
function geom() {
  const ps = weights();
  return {
    ps,
    fracD: m => m / FIELD,
    fracT: t => t / T_VIEW,
    /* ground covered in an average race: exactly the weight, in metres — this
       is what the speed bar under each lane is long */
    tenSec: i => speedOf(ps[i]) * WIN_TIME_MEAN
  };
}

function clampX(x) { return Math.max(START, Math.min(START + TRACK_W + 12, x)); }

/* the token label is wide; near the right edge it has to hang leftwards */
const LBL_FLIP = VB_W - 62;
function labelAnchor(x) { return x > LBL_FLIP ? ['end', -9] : ['middle', 0]; }

/* evenly spaced, round-numbered ticks — both axes here are linear */
function niceStep(span, want) {
  const raw = span / want, mag = Math.pow(10, Math.floor(Math.log(raw) / Math.LN10));
  const n = raw / mag;
  return (n <= 1 ? 1 : n <= 2 ? 2 : n <= 5 ? 5 : 10) * mag;
}

/* Where a runner stands after t seconds: speed x time, and nothing else.
   The draw is not in this expression — a runner's whole journey is set by the
   model's weight alone, which is why the runners always stand in exactly the
   ratio of the weights. */
const runOf = (p, t) => speedOf(p) * t;

/* the instant the first runner reaches its line — the race is frozen here */
function finishTime(rs, ps) {
  let bt = Infinity;
  for (let i = 0; i < rs.length; i++) {
    const t = timeOf(rs[i], ps[i]); if (t < bt) bt = t;
  }
  return bt;
}
function runnerX(g, i) {
  if (!S.r) return START;
  return clampX(START + g.fracD(runOf(g.ps[i], finishTime(S.r, g.ps))) * TRACK_W);
}

function renderRace() {
  const g = geom(), n = S.cands.length;
  const CK_Y = TOP + n * ROW + 32;            // the clock rail
  const H = CK_Y + 34;
  const svg = $('#race');
  svg.setAttribute('viewBox', '0 0 ' + VB_W + ' ' + H);

  /* a finish line past the end of the track fades out there */
  let out = '<defs><linearGradient id="fadeg" x1="0" x2="1">' +
            '<stop offset="0.86" stop-color="#fff"/><stop offset="1" stop-color="#000"/>' +
            '</linearGradient>' +
            '<mask id="fade"><rect x="0" y="0" width="' + VB_W + '" height="' + H + '" fill="url(#fadeg)"/></mask>' +
            '</defs>';

  /* ── the metre scale: ONE ruler, and it never moves ───────────────── */
  const dStep = niceStep(FIELD, 10);
  out += '<text x="4" y="' + (SCALE_Y + 4) + '" font-size="10.5" fill="var(--ink-2)" ' +
         'font-family="ui-monospace,Menlo,monospace">metres &#8594;</text>';
  out += '<line x1="' + START + '" x2="' + (START + TRACK_W) + '" y1="' + SCALE_Y + '" y2="' + SCALE_Y + '" ' +
         'stroke="var(--ink-3)" stroke-width="1.25"/>';
  for (let d = 0, k = 0; d <= FIELD * 1.0001 && k < 200; d += dStep, k++) {
    const px = START + g.fracD(d) * TRACK_W;
    out += '<line x1="' + px.toFixed(1) + '" x2="' + px.toFixed(1) + '" y1="' + SCALE_Y + '" y2="' +
           (SCALE_Y + 5) + '" stroke="var(--ink-3)" stroke-width="1.25"/>' +
           '<text x="' + px.toFixed(1) + '" y="' + (SCALE_Y - 6) + '" font-size="9.5" text-anchor="middle" ' +
           'fill="var(--ink-3)" font-family="ui-monospace,Menlo,monospace">' + Math.round(d) + '</text>';
  }

  /* the ground each runner has to cover this race: painted under the lanes */
  out += '<g id="tapefill"></g>';

  /* the start line: shared by every lane and by the clock */
  out += '<line x1="' + START + '" x2="' + START + '" y1="' + SCALE_Y + '" y2="' + (CK_Y + 7) + '" ' +
         'stroke="var(--rule-2)" stroke-width="1"/>';

  /* ── the lanes ────────────────────────────────────────────────────── */
  for (let i = 0; i < n; i++) {
    const y0 = TOP + i * ROW, p = g.ps[i], c = col(i);
    const laneT = y0 + 24, laneB = y0 + 44;

    out += '<g>';
    out += '<text x="4" y="' + (y0 + 27) + '" font-size="16.5" font-weight="600" fill="var(--ink)">' + esc(S.cands[i].word) + '</text>';
    out += '<text x="4" y="' + (y0 + 43) + '" font-size="10.5" fill="var(--ink-3)" font-family="ui-monospace,Menlo,monospace">' +
           fmtSpeed(speedOf(p)) + '</text>';
    /* the bridge between the number and the speed bar level with it */
    out += '<text x="4" y="' + (y0 + 60) + '" font-size="9" fill="var(--ink-3)" fill-opacity="0.8" ' +
           'font-family="ui-monospace,Menlo,monospace">' +
           (speedOf(p) * WIN_TIME_MEAN).toPrecision(2).replace(/\.0$/, '') + ' m in 10 s</text>';

    /* the lane. Identical for every runner: same length, same markings. */
    out += '<rect x="' + START + '" y="' + laneT + '" width="' + TRACK_W + '" height="20" rx="4" ' +
           'fill="none" stroke="var(--rule-2)" stroke-width="1"/>';

    /* THE SPEED, drawn to scale on a bar of its own BELOW the lane — never
       inside it, because inside the lane a shaded stretch reads as ground the
       runner has to cover, which this is not. Its length is how far it gets in
       ten seconds, i.e. the model's weight, off the same metre scale. */
    const sw = Math.max(1.5, Math.min(TRACK_W, g.fracD(g.tenSec(i)) * TRACK_W));
    out += '<rect x="' + START + '" y="' + (y0 + 55) + '" width="' + sw.toFixed(1) + '" height="5" rx="2.5" ' +
           'fill="' + c + '" fill-opacity="0.55"/>';
    /* an end cap, so the bar's length can be read off the scale precisely */
    out += '<rect x="' + (START + sw - 1).toFixed(1) + '" y="' + (y0 + 52) + '" width="2" height="11" fill="' + c + '"/>';

    /* Distance markings. Same scale, same step, same places — every lane. */
    const tg = [];
    for (let d = dStep / 2, k = 1; d <= FIELD * 1.0001 && k < 400; d += dStep / 2, k++) {
      const px = START + g.fracD(d) * TRACK_W;
      const maj = k % 2 === 0;
      tg.push('<line x1="' + px.toFixed(1) + '" x2="' + px.toFixed(1) + '" y1="' + (maj ? laneT + 4 : laneT + 12) +
              '" y2="' + laneB + '" stroke="var(--' + (maj ? 'tickmaj' : 'tick') + ')" stroke-width="' + (maj ? 1.2 : 1) + '"/>');
    }
    out += '<g>' + tg.join('') + '</g>';

    /* the runner — position set inline so the very first paint doesn't animate */
    const mx = runnerX(g, i);
    const anc = S.r ? labelAnchor(mx) : ['middle', 0];
    const at = S.r ? runOf(p, finishTime(S.r, g.ps)) : 0;
    out += '<g class="mark" data-i="' + i + '" style="transform:translateX(' + mx.toFixed(2) + 'px)" opacity="' + (S.r ? 1 : 0) + '">' +
             '<line x1="0" x2="0" y1="' + (y0 + 8) + '" y2="' + (y0 + 46) + '" stroke="' + c + '" stroke-width="2"/>' +
             '<circle cx="0" cy="' + (y0 + 8) + '" r="5.5" fill="' + c + '"/>' +
             '<circle class="halo" cx="0" cy="' + (y0 + 8) + '" r="9.5" fill="none" stroke="' + c + '" stroke-width="1.5" opacity="0"/>' +
             '<text class="mval" x="' + anc[1] + '" y="' + (y0 - 3) + '" font-size="9.5" ' +
               'text-anchor="' + anc[0] + '" fill="' + c + '" font-family="ui-monospace,Menlo,monospace">' +
               (S.r ? fmtDist(at) : '') + '</text>' +
           '</g>';
    out += '</g>';
  }

  /* ── the clock ────────────────────────────────────────────────────
     A separate strip, because a time is not a place on the track. This is the
     only axis the scheme compares anything on, and the leftmost stamp wins. */
  out += '<line x1="' + START + '" x2="' + (START + TRACK_W) + '" y1="' + CK_Y + '" y2="' + CK_Y + '" ' +
         'stroke="var(--ink-3)" stroke-width="1.25"/>';
  out += '<text x="4" y="' + (CK_Y + 4) + '" font-size="10.5" fill="var(--ink-2)" ' +
         'font-family="ui-monospace,Menlo,monospace">clock, seconds &#8594;</text>';

  const tStep = niceStep(T_VIEW, 10), dp = tStep < 1 ? 1 : 0;
  for (let t = 0, k = 0; t <= T_VIEW * 1.0001 && k < 60; t += tStep, k++) {
    const px = START + g.fracT(t) * TRACK_W;
    out += '<line x1="' + px.toFixed(1) + '" x2="' + px.toFixed(1) + '" y1="' + CK_Y + '" y2="' +
           (CK_Y + 6) + '" stroke="var(--ink-3)" stroke-width="1.25"/>' +
           '<text x="' + px.toFixed(1) + '" y="' + (CK_Y + 18) + '" font-size="9.5" ' +
           'text-anchor="middle" fill="var(--ink-3)" font-family="ui-monospace,Menlo,monospace">' +
           t.toFixed(dp) + '</text>';
  }

  /* the hand: sweeps out from zero alongside the runners and stops the instant
     the first one is home. Same seconds, same sweep — it IS the race clock. */
  out += '<g id="winline" opacity="0" style="transform:translateX(' + START + 'px)">' +
           '<line x1="0" x2="0" y1="' + (CK_Y - 22) + '" y2="' + (CK_Y + 7) + '" ' +
             'stroke="var(--accent)" stroke-width="1.5" stroke-dasharray="3 4"/>' +
           '<circle cx="0" cy="' + (CK_Y - 22) + '" r="3.5" fill="var(--accent)"/>' +
         '</g>';

  out += '<g id="tapes"></g><g id="stamps"></g>';

  svg.innerHTML = out;
  paintTapes();
  paintStamps();
  paintWinner(false);
}

/* The distance to cover, and the finish line at the end of it. Redrawn every
   race, because these are the only things in the picture the draw controls.
   The filled stretch goes in its own group under the lanes; the line and its
   label go on top, so nothing hides them. */
function paintTapes() {
  const box = $('#tapes'), bg = $('#tapefill');
  if (!box) return;
  if (!S.r) { box.innerHTML = ''; if (bg) bg.innerHTML = ''; return; }
  const g = geom(), n = S.cands.length;
  let out = '', fill = '';
  for (let i = 0; i < n; i++) {
    const y0 = TOP + i * ROW, laneT = y0 + 24, laneB = y0 + 44, c = col(i);
    const L = distOf(S.r[i]);

    /* THE DISTANCE, drawn to scale: the ground between the start line and this
       runner's finish line. This is the bar the lane is for. */
    const dw = Math.max(1, Math.min(TRACK_W, g.fracD(L) * TRACK_W));
    fill += '<rect x="' + START + '" y="' + laneT + '" width="' + dw.toFixed(1) + '" height="20" rx="4" ' +
            'fill="' + c + '" fill-opacity="0.13"/>';

    if (L > FIELD) {                    // a line further out than the track we draw
      out += '<text x="' + (START + TRACK_W + 4) + '" y="' + (y0 + 40) + '" font-size="14" fill="' + c + '">&#8250;</text>';
      continue;
    }
    const tx = START + g.fracD(L) * TRACK_W;
    const flip = tx > VB_W - 90;
    out += '<line x1="' + tx.toFixed(1) + '" x2="' + tx.toFixed(1) + '" y1="' + (laneT - 6) + '" y2="' + (laneB + 6) + '" ' +
           'stroke="' + c + '" stroke-width="2.5"/>' +
           '<path d="M' + tx.toFixed(1) + ' ' + (laneT - 6) + ' l 9 4 l -9 4 z" fill="' + c + '"/>' +
           '<text x="' + (tx + (flip ? -5 : 12)).toFixed(1) + '" y="' + (y0 + 15) + '" font-size="9" ' +
             'text-anchor="' + (flip ? 'end' : 'start') + '" fill="' + c + '" fill-opacity="0.85" ' +
             'font-family="ui-monospace,Menlo,monospace">' + fmtDist(L) + '</text>';
  }
  box.innerHTML = out;
  if (bg) bg.innerHTML = fill;
}

/* every runner's finishing time, marked on the shared clock */
function paintStamps() {
  const box = $('#stamps'); if (!box) return;
  if (!S.r) { box.innerHTML = ''; return; }
  const g = geom(), n = S.cands.length;
  const CK_Y = TOP + n * ROW + 32;
  let out = '';
  for (let i = 0; i < n; i++) {
    const t = timeOf(S.r[i], g.ps[i]);
    const px = clampX(START + g.fracT(t) * TRACK_W);
    const over = t > T_VIEW * 1.0001, win = i === S.winner, c = col(i);
    out += '<g opacity="' + (win ? 1 : 0.75) + '">' +
             '<path d="M' + px.toFixed(1) + ' ' + (CK_Y - 9) + ' l 4.5 4.5 l -4.5 4.5 l -4.5 -4.5 z" ' +
               'fill="' + (over ? 'none' : c) + '" stroke="' + c + '" stroke-width="1.2"/>';
    if (win) {
      /* set beside the stamp, not over it — the clock hand parks on this exact x */
      const flip = px > VB_W - 130;
      out += '<text x="' + (px + (flip ? -9 : 9)).toFixed(1) + '" y="' + (CK_Y - 14) + '" font-size="9.5" ' +
             'text-anchor="' + (flip ? 'end' : 'start') + '" ' +
             'fill="' + c + '" font-family="ui-monospace,Menlo,monospace">1st &#183; ' + fmtTime(t) + '</text>';
    }
    out += '</g>';
  }
  box.innerHTML = out;
}

/* move the runners (animated) instead of rebuilding the SVG. The transition is
   linear, so the tokens travel at a constant speed and all arrive together at
   the instant the winner finishes — which is exactly what happened. */
function moveMarks() {
  const g = geom();
  const els = $$('#race .mark');
  /* everyone back to the start line, instantly */
  els.forEach(el => {
    el.style.transition = 'none';
    el.style.transform = 'translateX(' + START + 'px)';
  });
  if (els.length && els[0].getBoundingClientRect) els[0].getBoundingClientRect();
  els.forEach(el => { el.style.transition = ''; });
  els.forEach(el => {
    const i = +el.dataset.i;
    if (!S.r || i >= S.r.length) return;
    el.setAttribute('opacity', '1');
    const mx = runnerX(g, i);
    el.style.transform = 'translateX(' + mx.toFixed(2) + 'px)';
    const tx = el.querySelector('.mval');
    if (tx) {
      const a = labelAnchor(mx);
      tx.setAttribute('text-anchor', a[0]); tx.setAttribute('x', a[1]);
      tx.textContent = fmtDist(runOf(g.ps[i], finishTime(S.r, g.ps)));
    }
  });
  paintTapes();
  paintStamps();
  paintWinner(true);
}

/* the winner: haloed on the track, and the hand parked on its finishing time */
function paintWinner(sweep) {
  const line = $('#winline');
  $$('#race .halo').forEach(h => h.setAttribute('opacity', '0'));
  if (!S.r || S.winner < 0) { if (line) line.setAttribute('opacity', '0'); return; }
  const g = geom();
  const x = clampX(START + g.fracT(timeOf(S.r[S.winner], g.ps[S.winner])) * TRACK_W);
  if (line) {
    line.setAttribute('opacity', '0.9');
    if (sweep) {
      line.style.transition = 'none';
      line.style.transform = 'translateX(' + START + 'px)';
      if (line.getBoundingClientRect) line.getBoundingClientRect();   // force a reflow
      line.style.transition = '';
    }
    line.style.transform = 'translateX(' + x.toFixed(2) + 'px)';
  }
  const mk = $('#race .mark[data-i="' + S.winner + '"] .halo');
  if (mk) mk.setAttribute('opacity', '0.9');
}

/* ───────────────────────────── tally ────────────────────────────── */

function renderTally() {
  const ps = weights();
  /* The axis is the whole of 0–100%, never fitted to the tallest bar: a weight
     of 50% has to look like half the track, or the picture is lying about the
     one number the panel exists to show. */
  const scale = 1;

  $('#tally').innerHTML = S.cands.map((c, i) => {
    const emp = S.total ? S.wins[i] / S.total : 0;
    return '<div class="trow">' +
      '<span class="tname">' + esc(c.word) + '</span>' +
      '<div class="tbar">' +
        '<div class="tfill" style="width:' + (emp / scale * 100).toFixed(2) + '%;background:' + col(i) + '"></div>' +
        '<div class="ttarget" style="left:' + (ps[i] / scale * 100).toFixed(2) + '%"></div>' +
      '</div>' +
      '<span class="tnum"><b>' + (S.total ? (emp * 100).toFixed(2) : '--') + '</b>' +
        '<span> / ' + (ps[i] * 100).toFixed(2) + '%</span></span>' +
    '</div>';
  }).join('') +
  '<div class="tfoot"><span class="tlegend"><i></i> model weight</span>' +
  '<span>' + S.total.toLocaleString() + ' races</span></div>';
}

/* ─────────────────────────── histograms ─────────────────────────── */

function canvasCtx(sel) {
  const cvs = $(sel); if (!cvs) return null;
  const rect = cvs.getBoundingClientRect();
  if (!rect.width) return null;
  const dpr = window.devicePixelRatio || 1;
  cvs.width = Math.round(rect.width * dpr); cvs.height = Math.round(rect.height * dpr);
  const ctx = cvs.getContext('2d');
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, rect.width, rect.height);
  const cs = getComputedStyle(document.documentElement);
  /* col() hands back a var()-based colour, which canvas cannot parse, so the
     saturation and lightness have to be resolved here */
  const cS = (cs.getPropertyValue('--cs') || '62%').trim();
  const cL = (cs.getPropertyValue('--cl') || '44%').trim();
  return {
    ctx, W: rect.width, H: rect.height,
    col: i => 'hsl(' + HUES[i % HUES.length] + ' ' + cS + ' ' + cL + ')',
    ink: cs.getPropertyValue('--ink-3').trim() || '#888',
    bar: cs.getPropertyValue('--hist').trim() || '#ccc',
    acc: cs.getPropertyValue('--accent').trim() || '#c33',
    fg:  cs.getPropertyValue('--ink').trim() || '#111'
  };
}

/* bars + theory curves over [0, dmax]; curves are {f, color, dash} */
function plot(o, bins, dmax, curves, yHint) {
  const { ctx, W, H } = o, PADB = 20, PADT = 8, plotH = H - PADB - PADT;
  const bw = dmax / NB, dens = new Array(NB);
  let maxD = 0;
  for (let i = 0; i < NB; i++) {
    dens[i] = S.total ? bins[i] / (S.total * bw) : 0;
    if (dens[i] > maxD) maxD = dens[i];
  }
  const yMax = Math.max((S.total ? maxD : (yHint || 1)), yHint || 0) * 1.08 || 1;
  const py = d => PADT + plotH - (d / yMax) * plotH;

  ctx.strokeStyle = o.ink; ctx.globalAlpha = 0.35; ctx.lineWidth = 1;
  ctx.beginPath(); ctx.moveTo(0, H - PADB + 0.5); ctx.lineTo(W, H - PADB + 0.5); ctx.stroke();
  ctx.globalAlpha = 1;

  if (!S.total) {
    ctx.fillStyle = o.ink; ctx.font = '12px ui-monospace, Menlo, monospace'; ctx.textAlign = 'center';
    ctx.fillText('do a race to collect results', W / 2, H / 2);
  } else {
    ctx.fillStyle = o.bar;
    for (let i = 0; i < NB; i++) {
      if (!dens[i]) continue;
      const x0 = i * bw / dmax * W, x1 = (i + 1) * bw / dmax * W, y = py(dens[i]);
      ctx.fillRect(x0 + 0.5, y, Math.max(1, x1 - x0 - 1), H - PADB - y);
    }
  }
  for (const c of curves) {
    ctx.save();
    ctx.strokeStyle = c.color; ctx.lineWidth = c.dash ? 1.5 : 2;
    if (c.dash) ctx.setLineDash(c.dash);
    ctx.beginPath();
    for (let s = 0; s <= 160; s++) {
      const v = s / 160 * dmax, X = s / 160 * W, Y = py(c.f(v));
      if (s) ctx.lineTo(X, Y); else ctx.moveTo(X, Y);
    }
    ctx.stroke(); ctx.restore();
  }
  return { py, PADB, PADT };
}

function axisEnds(o, right) {
  const { ctx, W, H } = o;
  ctx.font = '10px ui-monospace, Menlo, monospace'; ctx.fillStyle = o.ink;
  ctx.textAlign = 'left';  ctx.fillText('0', 2, H - 6);
  ctx.textAlign = 'right'; ctx.fillText(right, W - 2, H - 6);
}

/* panel 1, second chart — the running share of wins against the weights it is
   meant to reproduce. Log x, because the interesting part spans the first race
   and the ten-thousandth, and the whole story is the gap closing. */
function drawHistShare() {
  const o = canvasCtx('#histS'); if (!o) return;
  const { ctx, W, H } = o, PADB = 15, PADT = 6;
  const plotH = H - PADB - PADT;
  const ps = weights();
  const tMax = Math.max(100, S.total);
  const lg = Math.log(tMax);
  const px = t => Math.log(Math.max(1, t)) / lg * W;
  /* 0 to 100%, like the bars above: half the weight, half the height */
  const py = v => PADT + plotH - Math.max(0, Math.min(v, 1)) * plotH;

  /* one rule per decade, so the flattening is legible as a scale, not a shape */
  ctx.font = '9.5px ui-monospace, Menlo, monospace';
  for (let d = 1; d <= tMax * 1.0001; d *= 10) {
    const x = px(d);
    ctx.strokeStyle = o.ink; ctx.globalAlpha = 0.16; ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(x + 0.5, PADT); ctx.lineTo(x + 0.5, H - PADB); ctx.stroke();
    ctx.globalAlpha = 1; ctx.fillStyle = o.ink;
    /* the first and last labels would hang off the ends, so they tuck inwards */
    const edge = x > W - 14 ? 'right' : d === 1 ? 'left' : 'center';
    ctx.textAlign = edge;
    ctx.fillText(d >= 1000 ? (d / 1000) + 'k' : String(d),
                 x + (edge === 'left' ? 1 : edge === 'right' ? -1 : 0), H - 3);
  }
  ctx.strokeStyle = o.ink; ctx.globalAlpha = 0.35; ctx.lineWidth = 1;
  ctx.beginPath(); ctx.moveTo(0, H - PADB + 0.5); ctx.lineTo(W, H - PADB + 0.5); ctx.stroke();
  ctx.globalAlpha = 1;

  /* the weights: where each curve has to end up */
  for (let i = 0; i < ps.length; i++) {
    ctx.strokeStyle = o.col(i); ctx.globalAlpha = 0.6; ctx.lineWidth = 1;
    ctx.setLineDash([3, 3]);
    ctx.beginPath(); ctx.moveTo(0, py(ps[i])); ctx.lineTo(W, py(ps[i])); ctx.stroke();
    ctx.setLineDash([]); ctx.globalAlpha = 1;
  }

  if (!S.hist.length) {
    ctx.fillStyle = o.ink; ctx.font = '12px ui-monospace, Menlo, monospace'; ctx.textAlign = 'center';
    ctx.fillText('do races to see the curves', W / 2, H / 2);
    return;
  }

  /* the running share. Clipped: the first few races throw it off the top, and
     that is the point — it has to come down to the dashes. */
  ctx.save();
  ctx.beginPath(); ctx.rect(0, PADT - 1, W, plotH + 2); ctx.clip();
  for (let i = 0; i < ps.length; i++) {
    ctx.strokeStyle = o.col(i); ctx.lineWidth = 1.6; ctx.beginPath();
    for (let k = 0; k < S.hist.length; k++) {
      const h = S.hist[k];
      if (i >= h.s.length) continue;
      const X = px(h.t), Y = py(h.s[i]);
      if (k) ctx.lineTo(X, Y); else ctx.moveTo(X, Y);
    }
    ctx.stroke();
  }
  ctx.restore();
}

/* panel 2 — the winning time. Exp(1) no matter how the weights are set, and no
   matter how many runners there are: mean 1.00 s, always. */
function drawHistTime() {
  const obs = S.total ? S.sumT / S.total : null;
  $('#timeStat').innerHTML =
    '<div class="stat"><span class="statnum">' + (obs === null ? '—' : obs.toFixed(2) + ' s') + '</span>' +
    '<span class="statlab">mean winning time</span></div>' +
    '<div class="statcol">' +
      '<div><span class="k">calculated</span><span class="v">' + WIN_TIME_MEAN.toFixed(2) + ' s</span></div>' +
      '<div><span class="k">for all weights</span><span class="v">' + WIN_TIME_MEAN.toFixed(2) + ' s</span></div>' +
    '</div>';

  const o = canvasCtx('#histT'); if (!o) return;
  plot(o, S.binsT, T_VIEW, [{ f: t => Math.exp(-t / WIN_TIME_MEAN) / WIN_TIME_MEAN, color: o.acc }],
       1 / WIN_TIME_MEAN);
  axisEnds(o, T_VIEW + ' s');
  o.ctx.fillStyle = o.acc; o.ctx.textAlign = 'right'; o.ctx.font = '10px ui-monospace, Menlo, monospace';
  o.ctx.fillText('always the same curve', o.W - 4, 19);
}

/* panel 3 — the winner's distance against the distribution every runner uses.
   The gap between the two curves is the watermark. */
function drawHistDraw() {
  const ps = weights();
  const tMean = distMean(ps);
  const obs = S.total ? S.sumL / S.total : null;
  /* with no watermark the emitted word's distance is one more value from the
     distribution: mean 100 m, s.d. 100 m. The simplest possible detector. */
  const z = S.total ? (1 - obs / D_UNIT) * Math.sqrt(S.total) : null;

  $('#drawStat').innerHTML =
    '<div class="stat"><span class="statnum">' + (obs === null ? '—' : obs.toFixed(1) + ' m') + '</span>' +
    '<span class="statlab">mean distance of winners</span></div>' +
    '<div class="statcol">' +
      '<div><span class="k">all distances</span><span class="v">' + D_UNIT.toFixed(1) + ' m</span></div>' +
      '<div><span class="k">calculated</span><span class="v">' + tMean.toFixed(1) + ' m</span></div>' +
      '<div><span class="k">z value</span><span class="v' + (z !== null && z > 4 ? ' hot' : '') + '">' +
        (z === null ? '—' : (z > 0 ? '+' : '') + z.toFixed(1)) + '</span></div>' +
    '</div>';

  const o = canvasCtx('#histD'); if (!o) return;
  plot(o, S.binsL, L_VIEW, [
    { f: L => bagDens(L), color: o.ink, dash: [3, 3] },
    { f: L => distDens(L, ps), color: o.acc }
  ], Math.max(bagDens(0), distDens(0, ps)));

  const { ctx, W, H } = o, PADB = 20, PADT = 8;
  const rule = (v, color, dash, label, row) => {
    const frac = v / L_VIEW;
    ctx.save(); ctx.strokeStyle = color; ctx.lineWidth = 1.5; ctx.setLineDash(dash);
    ctx.beginPath(); ctx.moveTo(frac * W, PADT); ctx.lineTo(frac * W, H - PADB); ctx.stroke();
    ctx.restore();
    ctx.fillStyle = color; ctx.font = '9.5px ui-monospace, Menlo, monospace';
    ctx.textAlign = frac > 0.6 ? 'right' : 'left';
    /* the two rules sit close together, so they get a line each */
    ctx.fillText(label, frac * W + (frac > 0.6 ? -4 : 4), PADT + 9 + (row || 0) * 12);
  };
  rule(D_UNIT, o.ink, [3, 3], 'mean of all distances 100 m', 0);
  if (obs !== null) rule(obs, o.fg, [], 'winners ' + obs.toFixed(0) + ' m', 1);
  axisEnds(o, Math.round(L_VIEW) + ' m');
}

function drawHists() { drawHistShare(); drawHistTime(); drawHistDraw(); }

/* ──────────────────────── running the race ──────────────────────── */

function roll(n) {
  const ps = weights();
  let last = null, w = -1;
  for (let k = 0; k < (n || 1); k++) {
    last = drawAll(S.trial++);
    w = record(last, ps);
  }
  S.r = last; S.winner = w;
  snap();
  moveMarks(); renderCands(); renderTally(); drawHists();
}

function setAuto(on) {
  if (S.auto) { clearInterval(S.auto); S.auto = null; }
  if (on) S.auto = setInterval(() => roll(1), 900);
  $('#autoBtn').classList.toggle('live', !!S.auto);
  $('#autoBtn').textContent = S.auto ? 'Stop' : 'Auto';
}

/* ──────────────────────── config changes ────────────────────────── */

function redrawAll() { renderCands(); renderRace(); renderTally(); drawHists(); }

function configChanged() {           // the distribution moved, so the tally is stale
  resetTally(); S.r = null; S.winner = -1; redrawAll();
}

function applyPreset(name) {
  const p = PRESETS[name];
  if (!p) return;
  S.cands = p.map(x => ({ word: x[0], w: x[1] }));
  configChanged();
}

/* ────────────────────────────── events ──────────────────────────── */

document.addEventListener('click', e => {
  const b = e.target.closest && e.target.closest('button');
  if (!b) return;

  if (b.dataset.preset) {
    setAuto(false);
    applyPreset(b.dataset.preset);
    if (b.classList.contains('jump')) $('#lab').scrollIntoView({ behavior: 'smooth', block: 'start' });
    return;
  }
  if (b.id === 'rollBtn')  { setAuto(false); roll(1); return; }
  if (b.id === 'autoBtn')  { setAuto(!S.auto); return; }
  if (b.id === 'run1k')    { setAuto(false); roll(1000); return; }
  if (b.id === 'run10k')   { setAuto(false); roll(10000); return; }
  if (b.id === 'resetBtn') { setAuto(false); resetTally(); S.r = null; S.winner = -1; redrawAll(); return; }
  if (b.id === 'addCand') {
    if (S.cands.length >= MAX_C) return;
    const used = S.cands.map(c => c.word);
    const pool = ['mat','floor','roof','table','windowsill','lawn','stairs'];
    const w = pool.find(x => used.indexOf(x) < 0) || ('word' + S.cands.length);
    S.cands.push({ word: w, w: 20 });
    configChanged(); return;
  }
  if (b.classList.contains('rm')) {
    if (S.cands.length <= MIN_C) return;
    S.cands.splice(+b.closest('.crow').dataset.i, 1);
    configChanged(); return;
  }
  if (b.id === 'themeBtn') {
    const cur = document.documentElement.getAttribute('data-theme');
    const dark = cur ? cur === 'dark'
                     : window.matchMedia('(prefers-color-scheme: dark)').matches;
    document.documentElement.setAttribute('data-theme', dark ? 'light' : 'dark');
    drawHists(); return;
  }
});

$('#cands').addEventListener('input', e => {
  const row = e.target.closest('.crow'); if (!row) return;
  const i = +row.dataset.i;
  let keepDraws;
  if (e.target.classList.contains('wt')) {
    /* A weight only changes a speed. The finish lines are a function of (key,
       context, word) and have never heard of it, so every line on screen stays
       exactly where it was — which is the thing worth watching. */
    S.cands[i].w = +e.target.value;
    keepDraws = true;
  } else if (e.target.classList.contains('word')) {
    S.cands[i].word = e.target.value;      // a new word means a brand new finish line
    keepDraws = false;
  } else return;

  setAuto(false);
  resetTally();                            // the distribution moved; the tally is stale
  if (!keepDraws) { S.r = null; S.winner = -1; }
  const ps = weights();
  if (S.r) S.winner = winnerOf(S.r, ps);   // a new speed can hand the race to someone else
  renderRace(); renderTally(); drawHists();
  $$('.crow').forEach((r2, j) => {
    r2.querySelector('.pct').textContent = (ps[j] * 100).toFixed(1) + '%';
    r2.querySelector('.trk').textContent = fmtSpeed(speedOf(ps[j]));
    const ro = r2.querySelector('.readout');
    if (S.r) {
      ro.innerHTML = '<span class="rline"><i>distance</i><b>' + fmtDist(distOf(S.r[j])) + '</b></span>' +
                     '<span class="rline"><i>time</i><b>' + fmtTime(timeOf(S.r[j], ps[j])) + '</b>' +
                       (j === S.winner ? '<em>1st</em>' : '') + '</span>';
      ro.classList.toggle('won', j === S.winner);
    } else {
      ro.innerHTML = '<span class="rline"><i>distance</i><b>&mdash;</b></span>' +
                     '<span class="rline"><i>time</i><b>&mdash;</b></span>';
      ro.classList.remove('won');
    }
  });
});

['#keyInput', '#ctxInput'].forEach(sel => {
  $(sel).addEventListener('input', () => {   // same speeds, brand new finish lines
    setAuto(false);
    S.r = null; S.winner = -1;
    renderCands();
    $$('#race .mark').forEach(el => el.setAttribute('opacity', '0'));
    paintWinner(false);
  });
});

window.addEventListener('resize', drawHists);
if (window.matchMedia) {
  const mq = window.matchMedia('(prefers-color-scheme: dark)');
  if (mq.addEventListener) mq.addEventListener('change', drawHists);
  else if (mq.addListener) mq.addListener(drawHists);
}

/* ─────────────────────────────── boot ───────────────────────────── */

applyPreset('equal2');

})();
