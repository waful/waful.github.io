/* Fair Rulers — Aaronson exponential-scheme watermark, visualised.
   No dependencies, no build step. Everything is computed live.

   Both views are anchored at the right and both pick the RIGHTMOST mark:
     bounded : y = r^(1/p)   in [0,1)
     log     : s = ln(r)/p   in (-inf, 0], drawn as distance LEFT of the anchor
   s = ln(y) is monotone increasing, so the two views agree on every winner. */
(function () {
'use strict';

/* ─────────────────────────── constants ─────────────────────────── */

const R_MIN   = 0.01;                 // rulers are engraved down to this hidden value
const E_MAX   = -Math.log(R_MIN);     // …so a ruler's drawn length is E_MAX / p
const MAX_RAT = 14;                   // longest drawn ruler, in units of the shortest
const NB      = 44;                   // histogram bins
const D_MAX   = 6;                    // histogram domain for the anchor distance
const HUES    = [222, 168, 32, 340, 268];
const MIN_C   = 2, MAX_C = 5;
const SEP     = String.fromCharCode(31);   // unit separator for the hash input

const TICKS = [
  {r:0.98}, {r:0.95}, {r:0.9,  L:'.9'}, {r:0.85}, {r:0.8}, {r:0.7}, {r:0.6},
  {r:0.5,  L:'.5'}, {r:0.4}, {r:0.3}, {r:0.25}, {r:0.2,  L:'.2'}, {r:0.15},
  {r:0.1,  L:'.1'}, {r:0.07}, {r:0.05, L:'.05'}, {r:0.03}, {r:0.02, L:'.02'},
  {r:0.015}, {r:0.01, L:'.01'}
];

const PRESETS = {
  equal2: [['mat',50], ['floor',50]],
  tilt2:  [['mat',75], ['floor',25]],
  three:  [['mat',60], ['floor',30], ['roof',10]],
  five:   [['mat',80], ['floor',40], ['roof',20], ['table',10], ['windowsill',10]],
  skew:   [['mat',70], ['floor',10], ['roof',10], ['table',5], ['windowsill',5]]
};

/* ───────────────────────────── state ───────────────────────────── */

const S = {
  cands: [],            // {word, w}
  view: 'log',
  r: null,              // last hidden scores, or null
  winner: -1,
  trial: 0,
  total: 0,
  wins: [],
  binsDist: new Float64Array(NB),   // winning mark's distance from the anchor
  binsBnd:  new Float64Array(NB),   // winning mark's bounded position
  binsHid:  new Float64Array(NB),   // winner's HIDDEN score — the watermark signal
  sumHid: 0,
  auto: null
};

/* ───────────────────────────── helpers ─────────────────────────── */

const $  = s => document.querySelector(s);
const $$ = s => Array.prototype.slice.call(document.querySelectorAll(s));
const col = i => 'hsl(' + HUES[i % HUES.length] + ' var(--cs) var(--cl))';
const esc = s => String(s).replace(/[&<>"]/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));

function nf(x) {
  if (!isFinite(x)) return 'inf';
  const r = Math.round(x * 10) / 10;
  return Math.abs(r - Math.round(r)) < 1e-9 ? String(Math.round(r)) : r.toFixed(1);
}

/* ──────────────────────────── keyed PRNG ────────────────────────── */
/* FNV-1a over the (key, context, token) triple, then a strong 32-bit
   finaliser. Deterministic: same inputs -> same hidden score, always. */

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
function hidden(key, ctx, token) {
  const s = key + SEP + ctx + SEP + token;
  // two independent 32-bit hashes, glued into a full 53-bit double
  const a = mix32(hashStr(s, 2166136261));
  const b = mix32(hashStr(s, 2166136261 ^ 0x9e3779b9));
  // +0.5 keeps the result strictly inside (0,1) so -ln r is always finite
  return ((a >>> 6) * 134217728 + (b >>> 5) + 0.5) / 9007199254740992;
}

/* ──────────────────────────── the maths ─────────────────────────── */

function weights() {
  const sum = S.cands.reduce((a, c) => a + c.w, 0) || 1;
  return S.cands.map(c => c.w / sum);
}
/* canonical derived score: y = r^(1/p), CDF y^p. Highest wins. */
const yOf = (r, p) => Math.pow(r, 1 / p);
/* the same ordering on the log ruler, as distance LEFT of the anchor: -ln(y) ~ Exp(p) */
const dOf = (r, p) => -Math.log(r) / p;

/* winner's hidden score is U^p given that i won, so E[r] = sum p/(1+p) … */
const hidMean = ps => ps.reduce((a, p) => a + p / (1 + p), 0);
/* … and its density is f(r) = sum r^(1/p - 1) */
const hidDens = (r, ps) => ps.reduce((a, p) => a + Math.pow(r, 1 / p - 1), 0);

function drawHidden(t) {
  const key = $('#keyInput').value, ctx = $('#ctxInput').value;
  return S.cands.map(c => hidden(key, ctx + '#' + t, c.word));
}
function winnerOf(rs, ps) {
  let best = 0, bd = dOf(rs[0], ps[0]);          // smallest anchor distance = rightmost
  for (let i = 1; i < rs.length; i++) { const d = dOf(rs[i], ps[i]); if (d < bd) { bd = d; best = i; } }
  return best;
}
function record(rs, ps) {
  const w = winnerOf(rs, ps);
  S.wins[w]++; S.total++;
  let b = Math.floor(dOf(rs[w], ps[w]) / D_MAX * NB);
  if (b >= 0 && b < NB) S.binsDist[b]++;
  b = Math.floor(yOf(rs[w], ps[w]) * NB);
  if (b >= 0 && b < NB) S.binsBnd[b]++;
  b = Math.floor(rs[w] * NB);
  if (b >= 0 && b < NB) S.binsHid[b]++;
  S.sumHid += rs[w];
  return w;
}
function resetTally() {
  S.total = 0; S.sumHid = 0; S.wins = S.cands.map(() => 0);
  S.binsDist.fill(0); S.binsBnd.fill(0); S.binsHid.fill(0);
}

/* ─────────────────────── candidate row rendering ────────────────── */

function renderCands() {
  const ps = weights();
  $('#cands').innerHTML = S.cands.map((c, i) => {
    const p = ps[i];
    const r = S.r ? S.r[i] : null;
    const readout = r === null
      ? '<span class="readout">&nbsp;</span>'
      : '<span class="readout' + (i === S.winner ? ' won' : '') + '">hidden <b>' + r.toFixed(4) + '</b> &rarr; ' +
        (S.view === 'log' ? '<b>' + dOf(r, p).toFixed(3) + '</b> left'
                          : 'y <b>' + yOf(r, p).toFixed(4) + '</b>') + '</span>';
    return '<div class="crow" style="--cc:' + col(i) + '" data-i="' + i + '">' +
      '<span class="swatch" style="background:' + col(i) + '"></span>' +
      '<input type="text" class="word" value="' + esc(c.word) + '" spellcheck="false" aria-label="candidate word">' +
      '<input type="range" class="wt" min="1" max="100" step="1" value="' + c.w + '" aria-label="weight">' +
      '<span class="pct">' + (p * 100).toFixed(1) + '%</span>' +
      readout +
      '<button type="button" class="rm" title="remove"' + (S.cands.length <= MIN_C ? ' disabled' : '') + '>&times;</button>' +
    '</div>';
  }).join('');
  $('#addCand').disabled = S.cands.length >= MAX_C;
}

/* ────────────────────────── ruler rendering ─────────────────────── */

const VB_W = 1000, TRACK_X = 150, TRACK_W = VB_W - TRACK_X - 34;
const ROW = 84, TOP = 32, BOT = 18;
const ANCHOR = TRACK_X + TRACK_W;                 // r = 1 sits here, in both views

/* Geometry for the current view. frac() is the fraction of the track measured
   from its LEFT edge; frac = 1 means sitting on the anchor. Highest wins. */
function geom() {
  const ps = weights();
  if (S.view === 'bounded') {
    return { ps, frac: (r, i) => yOf(r, ps[i]), lenFrac: () => 1, clipped: () => false };
  }
  const lens = ps.map(p => E_MAX / p);
  const lmin = Math.min.apply(null, lens);
  const viewLen = Math.min(Math.max.apply(null, lens), lmin * MAX_RAT);
  return {
    ps,
    frac: (r, i) => 1 - dOf(r, ps[i]) / viewLen,
    lenFrac: i => Math.min(1, lens[i] / viewLen),
    clipped: i => lens[i] > viewLen * 1.0001
  };
}

function clampX(x) {
  return Math.max(TRACK_X - 14, Math.min(ANCHOR, x));
}

function renderRulers() {
  const g = geom(), n = S.cands.length, H = TOP + n * ROW + BOT;
  const svg = $('#rulers');
  const pmaxAll = Math.max.apply(null, g.ps);
  svg.setAttribute('viewBox', '0 0 ' + VB_W + ' ' + H);

  /* long rulers run off the LEFT edge, so the fade lives there */
  let out = '<defs><linearGradient id="fadeg" x1="0" x2="1">' +
            '<stop offset="0" stop-color="#000"/><stop offset="0.14" stop-color="#fff"/>' +
            '</linearGradient>' +
            '<mask id="fade"><rect x="0" y="0" width="' + VB_W + '" height="' + H + '" fill="url(#fadeg)"/></mask>' +
            '</defs>';

  /* the anchor: r = 1 on every ruler, the line the marks race towards */
  out += '<line x1="' + ANCHOR + '" x2="' + ANCHOR + '" y1="' + (TOP - 14) + '" y2="' + (H - BOT + 4) + '" ' +
         'stroke="var(--rule-2)" stroke-width="1"/>' +
         '<text x="' + ANCHOR + '" y="' + (TOP - 19) + '" font-size="10" text-anchor="middle" ' +
         'fill="var(--ink-3)" font-family="ui-monospace,Menlo,monospace">r = 1</text>' +
         '<text x="' + (ANCHOR - 44) + '" y="' + (TOP - 19) + '" font-size="10" text-anchor="end" ' +
         'fill="var(--ink-3)" font-family="ui-monospace,Menlo,monospace">rightmost wins &#8594;</text>';

  /* winner guide line */
  out += '<line id="winline" x1="0" x2="0" y1="' + (TOP - 14) + '" y2="' + (H - BOT + 4) + '" ' +
         'stroke="var(--accent)" stroke-width="1.5" stroke-dasharray="3 4" opacity="0" ' +
         'style="transform:translateX(0px)"/>';

  for (let i = 0; i < n; i++) {
    const y0 = TOP + i * ROW, p = g.ps[i], c = col(i);
    const barW = Math.max(6, g.lenFrac(i) * TRACK_W);
    const barX = ANCHOR - barW;
    const clip = g.clipped(i);
    const meta = S.view === 'log'
      ? 'p ' + p.toFixed(3) + '  len ×' + nf(pmaxAll / p)
      : 'p ' + p.toFixed(3) + '  y = r^' + nf(1 / p);

    out += '<g>';
    out += '<text x="4" y="' + (y0 + 27) + '" font-size="16.5" font-weight="600" fill="var(--ink)">' + esc(S.cands[i].word) + '</text>';
    out += '<text x="4" y="' + (y0 + 44) + '" font-size="10.5" fill="var(--ink-3)" font-family="ui-monospace,Menlo,monospace">' + meta + '</text>';

    /* faint rail, so a short ruler stays visually tied to its label */
    out += '<line x1="' + TRACK_X + '" x2="' + ANCHOR + '" y1="' + (y0 + 34) + '" y2="' + (y0 + 34) + '" ' +
           'stroke="var(--rule)" stroke-width="1"/>';

    /* the ruler body, hung from the anchor */
    out += '<rect x="' + barX.toFixed(1) + '" y="' + (y0 + 24) + '" width="' + barW.toFixed(1) + '" height="20" rx="4" ' +
           'fill="' + c + '" fill-opacity="0.14" stroke="' + c + '" stroke-opacity="0.5"' +
           (clip ? ' mask="url(#fade)"' : '') + '/>';
    out += '<line x1="' + ANCHOR + '" x2="' + ANCHOR + '" y1="' + (y0 + 20) + '" y2="' + (y0 + 48) + '" stroke="' + c + '" stroke-width="2"/>';

    /* the engraving — walked from the anchor outwards, i.e. right to left */
    let lastT = 1e9, lastL = 1e9;
    const tg = [];
    for (let k = 0; k < TICKS.length; k++) {
      const t = TICKS[k], px = TRACK_X + g.frac(t.r, i) * TRACK_W;
      if (px < barX - 0.5 || px > ANCHOR) continue;
      if (lastT - px < 4.5 && !t.L) continue;
      lastT = px;
      const maj = !!t.L;
      tg.push('<line x1="' + px.toFixed(1) + '" x2="' + px.toFixed(1) + '" y1="' + (y0 + 44) + '" y2="' +
              (y0 + (maj ? 53 : 49)) + '" stroke="var(--' + (maj ? 'tickmaj' : 'tick') + ')" stroke-width="' + (maj ? 1.4 : 1) + '"/>');
      if (maj && lastL - px > 20) {
        lastL = px;
        tg.push('<text x="' + px.toFixed(1) + '" y="' + (y0 + 65) + '" font-size="9.5" text-anchor="middle" ' +
                'fill="var(--ink-3)" font-family="ui-monospace,Menlo,monospace">' + t.L + '</text>');
      }
    }
    out += '<g' + (clip ? ' mask="url(#fade)"' : '') + '>' + tg.join('') + '</g>';
    if (clip) {
      out += '<text x="' + (TRACK_X - 12) + '" y="' + (y0 + 40) + '" font-size="14" fill="var(--ink-3)">&#8249;</text>';
    }

    /* the mark — position is set inline so the first paint doesn't animate */
    const mx = S.r ? clampX(TRACK_X + g.frac(S.r[i], i) * TRACK_W) : ANCHOR;
    out += '<g class="mark" data-i="' + i + '" style="transform:translateX(' + mx.toFixed(2) + 'px)" opacity="' + (S.r ? 1 : 0) + '">' +
             '<line x1="0" x2="0" y1="' + (y0 + 8) + '" y2="' + (y0 + 46) + '" stroke="' + c + '" stroke-width="2"/>' +
             '<circle cx="0" cy="' + (y0 + 8) + '" r="5.5" fill="' + c + '"/>' +
             '<circle class="halo" cx="0" cy="' + (y0 + 8) + '" r="9.5" fill="none" stroke="' + c + '" stroke-width="1.5" opacity="0"/>' +
           '</g>';
    out += '</g>';
  }

  svg.innerHTML = out;
  paintWinner();
  $('#rulerCap').innerHTML = S.view === 'log'
    ? 'Every ruler hangs from the anchor at <code>r = 1</code> and measures leftward. Same engraving on ' +
      'each, only the <em>scale</em> differs. <strong>Rightmost mark wins.</strong>'
    : 'Every ruler spans the same <code>[0,1)</code>, still anchored at <code>r = 1</code>. Only the ' +
      '<em>engraving</em> differs. <strong>Rightmost mark wins.</strong>';
  renderRatio(g);
}

/* move existing marks (animated) instead of rebuilding the SVG */
function moveMarks() {
  const g = geom();
  $$('#rulers .mark').forEach(el => {
    const i = +el.dataset.i;
    if (!S.r || i >= S.r.length) return;
    el.setAttribute('opacity', '1');
    el.style.transform = 'translateX(' + clampX(TRACK_X + g.frac(S.r[i], i) * TRACK_W).toFixed(2) + 'px)';
  });
  paintWinner();
}

function paintWinner() {
  const line = $('#winline');
  $$('#rulers .halo').forEach(h => h.setAttribute('opacity', '0'));
  if (!S.r || S.winner < 0) { if (line) line.setAttribute('opacity', '0'); return; }
  const g = geom();
  const x = clampX(TRACK_X + g.frac(S.r[S.winner], S.winner) * TRACK_W);
  if (line) { line.setAttribute('opacity', '0.85'); line.style.transform = 'translateX(' + x.toFixed(2) + 'px)'; }
  const mk = $('#rulers .mark[data-i="' + S.winner + '"] .halo');
  if (mk) mk.setAttribute('opacity', '0.9');
}

function renderRatio(g) {
  const ps = g.ps, pmax = Math.max.apply(null, ps), pmin = Math.min.apply(null, ps);
  const L = ps.map(p => pmax / p);   // ruler-length ratios, shortest = 1
  const O = ps.map(p => p / pmin);   // win-odds ratios,     longest  = 1
  $('#ratioline').innerHTML =
    '<b>lengths</b> ' + L.map(nf).join(' : ') +
    ' &nbsp; <b>odds</b> ' + O.map(nf).join(' : ') +
    ' &nbsp; <span class="pin">length × odds = ' + nf(pmax / pmin) + ' for every ruler</span>';
}

/* ───────────────────────────── tally ────────────────────────────── */

function renderTally() {
  const ps = weights();
  let scale = 0;
  for (let i = 0; i < ps.length; i++) {
    scale = Math.max(scale, ps[i], S.total ? S.wins[i] / S.total : 0);
  }
  scale = Math.max(scale * 1.12, 0.08);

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
  '<span>' + S.total.toLocaleString() + ' rolls</span></div>';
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
  return {
    ctx, W: rect.width, H: rect.height,
    ink: cs.getPropertyValue('--ink-3').trim() || '#888',
    bar: cs.getPropertyValue('--hist').trim() || '#ccc',
    acc: cs.getPropertyValue('--accent').trim() || '#c33',
    fg:  cs.getPropertyValue('--ink').trim() || '#111'
  };
}

/* shared bar + theory-curve plotter. mapX turns a domain value into a pixel. */
function plot(o, bins, dom, mapX, curve, yHint) {
  const { ctx, W, H } = o, PADB = 20, PADT = 8, plotH = H - PADB - PADT;
  const bw = dom / NB, dens = new Array(NB);
  let maxD = 0;
  for (let i = 0; i < NB; i++) {
    dens[i] = S.total ? bins[i] / (S.total * bw) : 0;
    if (dens[i] > maxD) maxD = dens[i];
  }
  const yMax = Math.max(1.25, (S.total ? maxD : (yHint || 1)) * 1.08);
  const py = d => PADT + plotH - (d / yMax) * plotH;

  ctx.strokeStyle = o.ink; ctx.globalAlpha = 0.35; ctx.lineWidth = 1;
  ctx.beginPath(); ctx.moveTo(0, H - PADB + 0.5); ctx.lineTo(W, H - PADB + 0.5); ctx.stroke();
  ctx.globalAlpha = 1;

  if (!S.total) {
    ctx.fillStyle = o.ink; ctx.font = '12px ui-monospace, Menlo, monospace'; ctx.textAlign = 'center';
    ctx.fillText('roll to collect samples', W / 2, H / 2);
  } else {
    ctx.fillStyle = o.bar;
    for (let i = 0; i < NB; i++) {
      if (!dens[i]) continue;
      const a = mapX(i * bw), b = mapX((i + 1) * bw);
      const x0 = Math.min(a, b), x1 = Math.max(a, b), y = py(dens[i]);
      ctx.fillRect(x0 + 0.5, y, Math.max(1, x1 - x0 - 1), H - PADB - y);
    }
  }
  ctx.strokeStyle = o.acc; ctx.lineWidth = 2; ctx.beginPath();
  for (let s = 0; s <= 160; s++) {
    const v = s / 160 * dom, X = mapX(v), Y = py(curve(v));
    if (s) ctx.lineTo(X, Y); else ctx.moveTo(X, Y);
  }
  ctx.stroke();
  return { py, PADB, PADT };
}

/* panel 2 — where the winning mark ends up. Weight-free in both views. */
function drawHistPos() {
  const isLog = S.view === 'log';
  $('#histTitle').innerHTML = isLog
    ? 'Winning mark <span class="mini">distance from the anchor</span>'
    : 'Winning mark <span class="mini">position y</span>';
  $('#histCap').innerHTML = isLog
    ? 'The minimum of Exp(p<sub>1</sub>)&hellip;Exp(p<sub>n</sub>) with &Sigma;p = 1 is <strong>Exp(1)</strong> &mdash; no p<sub>i</sub> appears in it. Move the sliders and re-run: this shape will not move.'
    : 'The highest derived score is <strong>Uniform[0,1)</strong>, flat whatever the weights are. That is why no renormalisation is ever needed.';

  const o = canvasCtx('#hist'); if (!o) return;
  const dom = isLog ? D_MAX : 1;
  /* the log view bins the anchor DISTANCE, drawn mirrored so the anchor is on the right */
  const mapX = isLog ? (v => o.W - v / dom * o.W) : (v => v / dom * o.W);
  const curve = isLog ? (v => Math.exp(-v)) : (() => 1);
  plot(o, isLog ? S.binsDist : S.binsBnd, dom, mapX, curve, 1);

  const { ctx, W, H } = o;
  ctx.font = '10px ui-monospace, Menlo, monospace'; ctx.fillStyle = o.ink;
  ctx.textAlign = 'left';  ctx.fillText(isLog ? String(D_MAX) + ' left' : '0', 2, H - 6);
  ctx.textAlign = 'right'; ctx.fillText(isLog ? 'anchor' : '1', W - 2, H - 6);
  ctx.fillStyle = o.acc;   ctx.fillText(isLog ? 'Exp(1)' : 'Uniform[0,1)', W - 4, 19);
}

/* panel 3 — the winner's HIDDEN score. This is the watermark itself. */
function drawHistHid() {
  const ps = weights();
  const tMean = hidMean(ps);
  const obs   = S.total ? S.sumHid / S.total : null;
  /* with no watermark the emitted token's hidden score would be Uniform[0,1):
     mean 1/2, variance 1/12. This is the simplest possible detector.        */
  const z = S.total ? (obs - 0.5) * Math.sqrt(12 * S.total) : null;

  $('#hidStat').innerHTML =
    '<div class="stat"><span class="statnum">' + (obs === null ? '—' : obs.toFixed(4)) + '</span>' +
    '<span class="statlab">observed mean</span></div>' +
    '<div class="statcol">' +
      '<div><span class="k">no watermark</span><span class="v">0.5000</span></div>' +
      '<div><span class="k">theory</span><span class="v">' + tMean.toFixed(4) + '</span></div>' +
      '<div><span class="k">z vs. null</span><span class="v' + (z !== null && z > 4 ? ' hot' : '') + '">' +
        (z === null ? '—' : (z > 0 ? '+' : '') + z.toFixed(1)) + '</span></div>' +
    '</div>';

  $('#hid2Cap').innerHTML =
    'Given that <em>i</em> won, its hidden score is U<sup>p<sub>i</sub></sup>, so the density is ' +
    '<strong>f(r) = &Sigma; r<sup>(1/p<sub>i</sub>)&minus;1</sup></strong> and the mean is ' +
    '<strong>&Sigma; p<sub>i</sub>/(1+p<sub>i</sub>)</strong> &mdash; strictly above &frac12; for any weights. ' +
    'Push one word towards certainty and watch it collapse to 0.5: that is why low-entropy text cannot be watermarked.';

  const o = canvasCtx('#hist2'); if (!o) return;
  plot(o, S.binsHid, 1, v => v * o.W, v => hidDens(v, ps), hidDens(1, ps));

  const { ctx, W, H } = o, PADB = 20, PADT = 8;
  const rule = (frac, color, dash, label) => {
    ctx.save(); ctx.strokeStyle = color; ctx.lineWidth = 1.5; ctx.setLineDash(dash);
    ctx.beginPath(); ctx.moveTo(frac * W, PADT); ctx.lineTo(frac * W, H - PADB); ctx.stroke();
    ctx.restore();
    ctx.fillStyle = color; ctx.font = '9.5px ui-monospace, Menlo, monospace';
    ctx.textAlign = frac > 0.72 ? 'right' : 'left';
    ctx.fillText(label, frac * W + (frac > 0.72 ? -4 : 4), PADT + 9);
  };
  rule(0.5, o.ink, [3, 3], '0.5 = no watermark');
  if (obs !== null) rule(obs, o.fg, [], 'mean ' + obs.toFixed(3));

  ctx.font = '10px ui-monospace, Menlo, monospace'; ctx.fillStyle = o.ink;
  ctx.textAlign = 'left';  ctx.fillText('0', 2, H - 6);
  ctx.textAlign = 'right'; ctx.fillText('1', W - 2, H - 6);
}

function drawHists() { drawHistPos(); drawHistHid(); }

/* ──────────────────────────── rolling ───────────────────────────── */

function roll(n) {
  const ps = weights();
  let last = null, w = -1;
  for (let k = 0; k < (n || 1); k++) {
    last = drawHidden(S.trial++);
    w = record(last, ps);
  }
  S.r = last; S.winner = w;
  moveMarks(); renderCands(); renderTally(); drawHists();
}

function setAuto(on) {
  if (S.auto) { clearInterval(S.auto); S.auto = null; }
  if (on) S.auto = setInterval(() => roll(1), 700);
  $('#autoBtn').classList.toggle('live', !!S.auto);
  $('#autoBtn').textContent = S.auto ? 'Stop' : 'Auto';
}

/* ──────────────────────── config changes ────────────────────────── */

function redrawAll() { renderCands(); renderRulers(); renderTally(); drawHists(); }

function configChanged() {           // the distribution moved, so the tally is stale
  resetTally(); S.r = null; S.winner = -1; redrawAll();
}

function applyPreset(name) {
  const p = PRESETS[name];
  if (!p) return;
  S.cands = p.map(x => ({ word: x[0], w: x[1] }));
  configChanged();
}

function syncViewSeg() {
  $$('#viewSeg button').forEach(x => x.classList.toggle('on', x.dataset.view === S.view));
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
  if (b.dataset.view) {
    S.view = b.dataset.view;
    syncViewSeg();
    redrawAll();                     // the tally survives: same experiment, new axis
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
  if (e.target.classList.contains('wt')) {
    S.cands[i].w = +e.target.value;
  } else if (e.target.classList.contains('word')) {
    S.cands[i].word = e.target.value;      // a new token means brand new hidden scores
  } else return;
  setAuto(false);
  resetTally(); S.r = null; S.winner = -1;
  renderRulers(); renderTally(); drawHists();
  const ps = weights();
  $$('.crow').forEach((r2, j) => {
    r2.querySelector('.pct').textContent = (ps[j] * 100).toFixed(1) + '%';
    const ro = r2.querySelector('.readout');
    ro.innerHTML = '&nbsp;'; ro.classList.remove('won');
  });
});

['#keyInput', '#ctxInput'].forEach(sel => {
  $(sel).addEventListener('input', () => {   // same distribution, just a fresh stream
    setAuto(false);
    S.r = null; S.winner = -1;
    renderCands();
    $$('#rulers .mark').forEach(el => el.setAttribute('opacity', '0'));
    paintWinner();
  });
});

window.addEventListener('resize', drawHists);
if (window.matchMedia) {
  const mq = window.matchMedia('(prefers-color-scheme: dark)');
  if (mq.addEventListener) mq.addEventListener('change', drawHists);
  else if (mq.addListener) mq.addListener(drawHists);
}

/* ─────────────────────────────── boot ───────────────────────────── */

syncViewSeg();
applyPreset('equal2');

})();
