/* ==========================================================================
   charts.js — a small SVG chart layer.

   House rules applied throughout:
     · bars capped at 24px, 4px rounded data-end, square at the baseline
     · 2px lines, >=8px markers, 2px surface gap between touching marks
     · solid hairline grid one step off the surface, never dashed
     · observed values are bars/lines; the exact prediction is a line or a
       tick, so the two are never told apart by hue alone
     · every chart has a hover layer and a table-view twin
   ========================================================================== */
(function (global) {
  'use strict';

  var NS = 'http://www.w3.org/2000/svg';

  function el(tag, attrs) {
    var n = document.createElementNS(NS, tag);
    if (attrs) for (var k in attrs) if (attrs[k] !== null && attrs[k] !== undefined) n.setAttribute(k, attrs[k]);
    return n;
  }
  function clear(host) { while (host.firstChild) host.removeChild(host.firstChild); }

  /* rounded data-end, square baseline */
  function barPath(x, y, w, h, r) {
    var rr = Math.min(r, w / 2, h);
    if (h <= 0.5) return 'M' + x + ',' + (y + h) + 'h' + w;
    return 'M' + x + ',' + (y + h) + 'V' + (y + rr) +
           'a' + rr + ',' + rr + ' 0 0 1 ' + rr + ',' + (-rr) +
           'h' + (w - 2 * rr) +
           'a' + rr + ',' + rr + ' 0 0 1 ' + rr + ',' + rr +
           'V' + (y + h) + 'Z';
  }

  function frame(host, opts) {
    clear(host);
    host.classList.add('svg-host');
    var W = opts.width || 640, H = opts.height || 260;
    var m = opts.margin || { t: 12, r: 16, b: 34, l: 44 };
    var svg = el('svg', { viewBox: '0 0 ' + W + ' ' + H, role: 'img' });
    if (opts.label) svg.setAttribute('aria-label', opts.label);
    host.appendChild(svg);
    var g = el('g', { transform: 'translate(' + m.l + ',' + m.t + ')' });
    svg.appendChild(g);
    return { svg: svg, g: g, W: W, H: H, m: m, iw: W - m.l - m.r, ih: H - m.t - m.b };
  }

  function tip(host) {
    var t = document.createElement('div');
    t.className = 'svg-tip'; t.hidden = true;
    host.appendChild(t);
    return {
      show: function (html, px, py) { t.innerHTML = html; t.style.left = px + '%'; t.style.top = py + '%'; t.hidden = false; },
      hide: function () { t.hidden = true; }
    };
  }

  function yAxis(f, yMax, ticks, fmtFn) {
    for (var i = 0; i <= ticks; i++) {
      var v = (yMax * i) / ticks;
      var y = f.ih - (v / yMax) * f.ih;
      f.g.appendChild(el('line', { x1: 0, y1: y, x2: f.iw, y2: y, class: i === 0 ? 'axis-line' : 'grid-line' }));
      var tx = el('text', { x: -8, y: y + 4, class: 'axis-text', 'text-anchor': 'end' });
      tx.textContent = fmtFn ? fmtFn(v) : v.toFixed(2);
      f.g.appendChild(tx);
    }
  }

  /* ======================================================================
     Order preservation: two number lines, hidden scores above, derived
     below, arrows between. The point of the figure is that the arrows
     never cross, so it stays deliberately bare.
     ====================================================================== */
  function orderPreserved(host, cfg) {
    var f = frame(host, { width: 600, height: 208, margin: { t: 30, r: 24, b: 30, l: 24 }, label: cfg.label });
    var TOP = 26, BOT = 122;
    var X = function (v) { return v * f.iw; };

    [[TOP, 'hidden score  r'], [BOT, 'derived score  r²']].forEach(function (row) {
      f.g.appendChild(el('line', { x1: 0, y1: row[0], x2: f.iw, y2: row[0], class: 'axis-line' }));
      for (var i = 0; i <= 4; i++) {
        var x = X(i / 4);
        f.g.appendChild(el('line', { x1: x, y1: row[0], x2: x, y2: row[0] + 5, class: 'axis-line' }));
        var t = el('text', { x: x, y: row[0] + 17, class: 'axis-text', 'text-anchor': 'middle' });
        t.textContent = (i / 4).toFixed(2); f.g.appendChild(t);
      }
      var lb = el('text', { x: 0, y: row[0] - 12, class: 'axis-title' });
      lb.textContent = row[1]; f.g.appendChild(lb);
    });

    /* arrows first, so the markers sit on top of them */
    cfg.points.forEach(function (p) {
      var x0 = X(p.hidden), x1 = X(p.derived);
      f.g.appendChild(el('path', {
        d: 'M' + x0 + ',' + (TOP + 22) + 'C' + x0 + ',' + (TOP + 58) + ' ' + x1 + ',' + (BOT - 56) + ' ' + x1 + ',' + (BOT - 10),
        fill: 'none', stroke: 'currentColor', 'stroke-width': 2, 'stroke-linecap': 'round',
        class: p.slot === 2 ? 'arrow-2' : 'arrow-1'
      }));
      f.g.appendChild(el('path', {
        d: 'M' + (x1 - 4) + ',' + (BOT - 12) + 'L' + x1 + ',' + (BOT - 5) + 'L' + (x1 + 4) + ',' + (BOT - 12),
        fill: 'none', stroke: 'currentColor', 'stroke-width': 2, 'stroke-linecap': 'round', 'stroke-linejoin': 'round',
        class: p.slot === 2 ? 'arrow-2' : 'arrow-1'
      }));
    });

    /* Value labels, decluttered in one dimension. Both markers crowd together
       whenever the two scores are close — and on the derived row they also
       crowd the left edge, because squaring drags everything toward zero. So
       labels are separated by the width they actually need and then slid back
       inside the plot, with a leader line wherever one had to leave its dot. */
    var CH = 6.4;   /* generous per-character advance at 11.5px in the UI sans */

    function labelRow(y, key, dy) {
      var items = cfg.points.map(function (p, i) {
        var txt = p[key].toFixed(4);
        return { i: i, txt: txt, w: txt.length * CH, dot: X(p[key]), slot: p.slot };
      }).sort(function (a, b) { return a.dot - b.dot; });

      var lo = items[0], hi = items[1];
      var need = (lo.w + hi.w) / 2 + 8;
      lo.x = lo.dot; hi.x = hi.dot;

      if (hi.x - lo.x < need) {
        var mid = (lo.dot + hi.dot) / 2;
        lo.x = mid - need / 2; hi.x = mid + need / 2;
      }
      if (lo.x - lo.w / 2 < 0) { lo.x = lo.w / 2; hi.x = Math.max(hi.x, lo.x + need); }
      if (hi.x + hi.w / 2 > f.iw) { hi.x = f.iw - hi.w / 2; lo.x = Math.min(lo.x, hi.x - need); }
      if (lo.x - lo.w / 2 < 0) lo.x = lo.w / 2;

      items.forEach(function (it) {
        if (Math.abs(it.x - it.dot) > 3) {
          f.g.appendChild(el('line', {
            x1: it.x, y1: y + dy + 3, x2: it.dot, y2: y + (dy < 0 ? -7 : 7),
            class: 'leader'
          }));
        }
        var t = el('text', { x: it.x, y: y + dy, class: 'label-text', 'text-anchor': 'middle' });
        t.textContent = it.txt;
        f.g.appendChild(t);
      });
    }

    cfg.points.forEach(function (p) {
      f.g.appendChild(el('circle', { cx: X(p.hidden), cy: TOP, r: 5.5,
        class: p.slot === 2 ? 'mark-2' : 'mark-1', stroke: 'var(--surface-1)', 'stroke-width': 2 }));
      f.g.appendChild(el('circle', { cx: X(p.derived), cy: BOT, r: 5.5,
        class: p.slot === 2 ? 'mark-2' : 'mark-1', stroke: 'var(--surface-1)', 'stroke-width': 2 }));
    });
    labelRow(TOP, 'hidden', -12);
    labelRow(BOT, 'derived', -12);
  }

  /* ======================================================================
     Running share against a fair-coin funnel. Log x, because all the
     interesting movement is in the first few hundred positions.
     ====================================================================== */
  function convergence(host, cfg) {
    var f = frame(host, { width: 640, height: 280, margin: { t: 16, r: 18, b: 46, l: 46 }, label: cfg.label });
    var tp = tip(host);
    var N = cfg.n, lo = Math.log10(1), hi = Math.log10(N);
    var X = function (i) { return ((Math.log10(Math.max(1, i)) - lo) / (hi - lo)) * f.iw; };
    var Y = function (v) { return f.ih - v * f.ih; };
    var i;

    for (i = 0; i <= 4; i++) {
      var v = i / 4;
      f.g.appendChild(el('line', { x1: 0, y1: Y(v), x2: f.iw, y2: Y(v), class: i === 0 ? 'axis-line' : 'grid-line' }));
      var yl = el('text', { x: -8, y: Y(v) + 4, class: 'axis-text', 'text-anchor': 'end' });
      yl.textContent = (v * 100).toFixed(0) + '%'; f.g.appendChild(yl);
    }

    /* the funnel: 0.5 +/- 2 * 0.5/sqrt(n), clipped to the axis */
    var up = '', dn = '', n;
    for (i = 0; i <= 240; i++) {
      n = Math.pow(10, lo + (hi - lo) * (i / 240));
      up += (i === 0 ? 'M' : 'L') + X(n).toFixed(2) + ',' + Y(Math.min(1, 0.5 + 1 / Math.sqrt(n))).toFixed(2);
    }
    for (i = 240; i >= 0; i--) {
      n = Math.pow(10, lo + (hi - lo) * (i / 240));
      dn += 'L' + X(n).toFixed(2) + ',' + Y(Math.max(0, 0.5 - 1 / Math.sqrt(n))).toFixed(2);
    }
    f.g.appendChild(el('path', { d: up + dn + 'Z', class: 'null-band' }));

    /* the intended 50%, as a tick-coloured rule so it is not a hue match */
    f.g.appendChild(el('line', { x1: 0, y1: Y(0.5), x2: f.iw, y2: Y(0.5), class: 'tick-target' }));

    var d = '';
    cfg.points.forEach(function (p, j) { d += (j === 0 ? 'M' : 'L') + X(p.n).toFixed(2) + ',' + Y(p.share).toFixed(2); });
    f.g.appendChild(el('path', { d: d, class: 'line-1' }));

    var lastP = cfg.points[cfg.points.length - 1];
    f.g.appendChild(el('circle', { cx: X(lastP.n), cy: Y(lastP.share), r: 4.5, class: 'mark-1',
      stroke: 'var(--surface-1)', 'stroke-width': 2 }));

    for (i = 0; i <= Math.floor(hi); i++) {
      var xv = Math.pow(10, i);
      if (xv > N) break;
      var xl = el('text', { x: X(xv), y: f.ih + 18, class: 'axis-text', 'text-anchor': 'middle' });
      xl.textContent = xv >= 1000 ? (xv / 1000) + 'k' : String(xv); f.g.appendChild(xl);
    }
    var xt = el('text', { x: f.iw / 2, y: f.ih + 38, class: 'axis-title', 'text-anchor': 'middle' });
    xt.textContent = 'positions written (log scale)'; f.g.appendChild(xt);

    var hit = el('rect', { x: 0, y: 0, width: f.iw, height: f.ih, class: 'hit' });
    hit.addEventListener('mousemove', function (ev) {
      var bb = f.svg.getBoundingClientRect();
      var px = Math.max(0, Math.min(1, ((ev.clientX - bb.left) / bb.width * f.W - f.m.l) / f.iw));
      var target = Math.pow(10, lo + (hi - lo) * px);
      var best = cfg.points[0];
      for (var j = 0; j < cfg.points.length; j++)
        if (Math.abs(Math.log10(cfg.points[j].n) - Math.log10(target)) < Math.abs(Math.log10(best.n) - Math.log10(target))) best = cfg.points[j];
      tp.show('<b>' + best.n.toLocaleString() + ' positions</b><br>mat ' + (best.share * 100).toFixed(2) + '%' +
        '<br>fair range ±' + (100 / Math.sqrt(best.n)).toFixed(2) + ' pts',
        ((f.m.l + X(best.n)) / f.W) * 100, ((f.m.t + Y(best.share)) / f.H) * 100);
    });
    hit.addEventListener('mouseleave', tp.hide);
    f.g.appendChild(hit);
  }

  /* ======================================================================
     Histogram with an exact-density overlay and a mean marker.
     ====================================================================== */
  function histogram(host, cfg) {
    var f = frame(host, { width: 460, height: 250, margin: { t: 22, r: 16, b: 48, l: 46 }, label: cfg.label });
    var tp = tip(host);
    var bins = cfg.bins, n = bins.length, total = 0, i;
    for (i = 0; i < n; i++) total += bins[i];
    var dens = bins.map(function (c) { return total ? (c / total) * n : 0; });
    var yMax = cfg.yMax || Math.max(1.35, Math.max.apply(null, dens) * 1.15);

    yAxis(f, yMax, 4, function (v) { return v.toFixed(1); });

    var band = f.iw / n, bw = Math.max(2, band - 2);
    dens.forEach(function (dv, j) {
      var h = (Math.min(dv, yMax) / yMax) * f.ih;
      if (h > 0) f.g.appendChild(el('path', {
        d: barPath(j * band + 1, f.ih - h, bw, h, 3), class: cfg.slot === 2 ? 'mark-2' : 'mark-1'
      }));
      var hit = el('rect', { x: j * band, y: 0, width: band, height: f.ih, class: 'hit' });
      hit.addEventListener('mouseenter', function () {
        tp.show('<b>' + (j / n).toFixed(3) + '–' + ((j + 1) / n).toFixed(3) + '</b><br>density ' + dv.toFixed(3) +
          (cfg.theory ? '<br>exact ' + cfg.theory((j + 0.5) / n).toFixed(3) : '') +
          '<br>' + bins[j].toLocaleString() + ' of ' + total.toLocaleString(),
          ((f.m.l + j * band + band / 2) / f.W) * 100, ((f.m.t + f.ih - h) / f.H) * 100);
      });
      hit.addEventListener('mouseleave', tp.hide);
      f.g.appendChild(hit);
    });

    if (cfg.theory) {
      var d = '';
      for (i = 0; i <= 100; i++) {
        var t = i / 100, yv = Math.min(cfg.theory(t), yMax);
        d += (i === 0 ? 'M' : 'L') + (t * f.iw).toFixed(2) + ',' + (f.ih - (yv / yMax) * f.ih).toFixed(2);
      }
      f.g.appendChild(el('path', { d: d, class: 'line-exact' }));
    }

    if (cfg.mean !== undefined) {
      var mx = cfg.mean * f.iw;
      f.g.appendChild(el('line', { x1: mx, y1: -6, x2: mx, y2: f.ih, class: 'tick-target' }));
      var ml = el('text', { x: mx, y: -11, class: 'label-text', 'text-anchor': 'middle' });
      ml.textContent = cfg.meanLabel || ('mean ' + cfg.mean.toFixed(3));
      f.g.appendChild(ml);
    }

    for (i = 0; i <= 4; i++) {
      var tv = i / 4;
      var xl = el('text', { x: tv * f.iw, y: f.ih + 18, class: 'axis-text', 'text-anchor': 'middle' });
      xl.textContent = tv.toFixed(2); f.g.appendChild(xl);
    }
    var xt = el('text', { x: f.iw / 2, y: f.ih + 38, class: 'axis-title', 'text-anchor': 'middle' });
    xt.textContent = cfg.xLabel || ''; f.g.appendChild(xt);
  }

  /* ======================================================================
     Columns with an intended-value tick.
     ====================================================================== */
  function columnsWithTarget(host, cfg) {
    var f = frame(host, { width: 400, height: 250, margin: { t: 18, r: 16, b: 46, l: 48 }, label: cfg.label });
    var tp = tip(host);
    var items = cfg.items, yMax = cfg.yMax || 1;
    yAxis(f, yMax, 4, function (v) { return (v * 100).toFixed(0) + '%'; });

    var band = f.iw / items.length, bw = Math.min(24, band - 26);
    items.forEach(function (d, i) {
      var cx = i * band + band / 2, x = cx - bw / 2;
      var h = (Math.min(d.observed, yMax) / yMax) * f.ih;
      if (d.observed > 0) f.g.appendChild(el('path', {
        d: barPath(x, f.ih - h, bw, h, 4), class: d.slot === 2 ? 'mark-2' : 'mark-1'
      }));
      var ty = f.ih - (Math.min(d.intended, yMax) / yMax) * f.ih;
      f.g.appendChild(el('line', { x1: cx - bw / 2 - 8, y1: ty, x2: cx + bw / 2 + 8, y2: ty, class: 'tick-target' }));

      var lab = el('text', { x: cx, y: f.ih + 19, class: 'axis-text', 'text-anchor': 'middle' });
      lab.textContent = d.label; f.g.appendChild(lab);
      var val = el('text', { x: cx, y: f.ih - h - 9, class: 'label-text', 'text-anchor': 'middle' });
      val.textContent = (d.observed * 100).toFixed(2) + '%'; f.g.appendChild(val);

      var hit = el('rect', { x: i * band, y: 0, width: band, height: f.ih, class: 'hit' });
      hit.addEventListener('mouseenter', function () {
        tp.show('<b>' + d.label + '</b><br>selected ' + (d.observed * 100).toFixed(2) + '%<br>intended ' +
          (d.intended * 100).toFixed(2) + '%<br>gap ' + ((d.observed - d.intended) * 100).toFixed(2) + ' pts',
          ((f.m.l + cx) / f.W) * 100, ((f.m.t + f.ih - h) / f.H) * 100);
      });
      hit.addEventListener('mouseleave', tp.hide);
      f.g.appendChild(hit);
    });
  }

  /* ======================================================================
     Cumulative detection score against the unwatermarked null band.
     ====================================================================== */
  function detection(host, cfg) {
    var f = frame(host, { width: 640, height: 280, margin: { t: 14, r: 16, b: 46, l: 56 }, label: cfg.label });
    var tp = tip(host);
    var n = cfg.n, yMax = cfg.yMax, i, j;
    var X = function (k) { return (k / n) * f.iw; };
    var Y = function (v) { return f.ih - (Math.max(0, Math.min(v, yMax)) / yMax) * f.ih; };

    yAxis(f, yMax, 4, function (v) { return v.toFixed(0); });

    var up = '', dn = '';
    for (i = 0; i <= n; i++) up += (i === 0 ? 'M' : 'L') + X(i).toFixed(2) + ',' + Y(global.WM.nullBand(i, 2).hi).toFixed(2);
    for (i = n; i >= 0; i--) dn += 'L' + X(i).toFixed(2) + ',' + Y(Math.max(0, global.WM.nullBand(i, 2).lo)).toFixed(2);
    f.g.appendChild(el('path', { d: up + dn + 'Z', class: 'null-band' }));

    /* The decision threshold, drawn in ink like every other exact quantity
       on the page. The band is where unwatermarked text usually lands; the
       threshold is where we are willing to call it. */
    if (cfg.threshold !== undefined) {
      var thy = Y(cfg.threshold);
      f.g.appendChild(el('line', { x1: 0, y1: thy, x2: f.iw, y2: thy, class: 'tick-target' }));
      var thl = el('text', { x: 2, y: thy - 8, class: 'label-text' });
      thl.textContent = cfg.thresholdLabel || 'threshold';
      f.g.appendChild(thl);
    }

    /* Direct end-labels only survive if the lines separate at the right
       edge. When they converge, stacking them would detach each label from
       its line, so drop them and let the legend + tooltip carry it. */
    var ends = cfg.series.map(function (s) { return Y(s.values[s.values.length - 1]); });
    var labelsFit = true;
    for (i = 0; i < ends.length; i++)
      for (j = i + 1; j < ends.length; j++)
        if (Math.abs(ends[i] - ends[j]) < 18) labelsFit = false;

    cfg.series.forEach(function (s, si) {
      var d = '';
      for (i = 0; i < s.values.length; i++) d += (i === 0 ? 'M' : 'L') + X(i).toFixed(2) + ',' + Y(s.values[i]).toFixed(2);
      f.g.appendChild(el('path', { d: d, class: s.slot === 2 ? 'line-2' : 'line-1' }));
      var last = s.values.length - 1;
      f.g.appendChild(el('circle', { cx: X(last), cy: ends[si], r: 4.5, class: s.slot === 2 ? 'mark-2' : 'mark-1',
        stroke: 'var(--surface-1)', 'stroke-width': 2 }));
      if (labelsFit) {
        var t2 = el('text', { x: X(last) - 9, y: ends[si] - 9, class: 'label-text', 'text-anchor': 'end' });
        t2.textContent = s.name + ' · ' + s.values[last].toFixed(0);
        f.g.appendChild(t2);
      }
    });

    var hit = el('rect', { x: 0, y: 0, width: f.iw, height: f.ih, class: 'hit' });
    hit.addEventListener('mousemove', function (ev) {
      var bb = f.svg.getBoundingClientRect();
      var frac = Math.max(0, Math.min(1, ((ev.clientX - bb.left) / bb.width * f.W - f.m.l) / f.iw));
      var idx = Math.round(frac * n);
      var rows = '<b>after ' + idx + ' words</b>';
      cfg.series.forEach(function (s) { if (s.values[idx] !== undefined) rows += '<br>' + s.name + ' ' + s.values[idx].toFixed(1); });
      rows += '<br>null band top ' + global.WM.nullBand(idx, 2).hi.toFixed(1);
      tp.show(rows, ((f.m.l + X(idx)) / f.W) * 100, ((f.m.t + f.ih * 0.3) / f.H) * 100);
    });
    hit.addEventListener('mouseleave', tp.hide);
    f.g.appendChild(hit);

    for (i = 0; i <= 4; i++) {
      var xl = el('text', { x: X(n * i / 4), y: f.ih + 18, class: 'axis-text', 'text-anchor': 'middle' });
      xl.textContent = Math.round(n * i / 4); f.g.appendChild(xl);
    }
    var xt = el('text', { x: f.iw / 2, y: f.ih + 38, class: 'axis-title', 'text-anchor': 'middle' });
    xt.textContent = 'words read by the detector'; f.g.appendChild(xt);
  }

  function legend(host, items) {
    host.innerHTML = items.map(function (it) {
      var cls = 'legend-key' + (it.shape === 'line' ? ' is-line' : it.shape === 'tick' ? ' is-tick' :
        it.shape === 'band' ? ' is-band' : it.shape === 'exact' ? ' is-line is-exact' : '');
      var style = it.color ? ' style="background:' + it.color + '"' : '';
      return '<span class="legend-item"><span class="' + cls + '"' + style + '></span>' + it.label + '</span>';
    }).join('');
  }

  function table(host, headers, rows) {
    host.innerHTML = '<div class="table-scroll"><table><thead><tr>' +
      headers.map(function (x) { return '<th>' + x + '</th>'; }).join('') +
      '</tr></thead><tbody>' +
      rows.map(function (r) { return '<tr>' + r.map(function (c) { return '<td>' + c + '</td>'; }).join('') + '</tr>'; }).join('') +
      '</tbody></table></div>';
  }

  global.Charts = {
    el: el, clear: clear, frame: frame, barPath: barPath,
    orderPreserved: orderPreserved,
    convergence: convergence,
    histogram: histogram,
    columnsWithTarget: columnsWithTarget,
    detection: detection,
    legend: legend, table: table
  };
})(window);
