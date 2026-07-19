/* tracker.js — "Now vs history" chart for London Climate.
 * Self-hosted, dependency-free canvas renderer (site CSP is script-src 'self',
 * so no CDN / no inline script). Consumes /data/tracker.json (see build_tracker.py).
 */
'use strict';
(function () {
  var PALETTE = {
    ground: '#0c0f14', panel: '#141922', line: '#232c39', grid: 'rgba(255,255,255,.06)',
    ink: '#eef3f8', muted: '#8b97a6', faint: '#5f6b7a',
    cool: '#3b82c4', amber: '#f2a63b', hot: '#e94b35'
  };
  var MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  var MONTH_START_DOY = [1, 32, 60, 91, 121, 152, 182, 213, 244, 274, 305, 335];
  var METRIC_LABEL = { mean: 'Daily mean', max: 'Daily max (hottest)', min: 'Daily min (coldest)' };
  var WINDOW_LABEL = { last5: 'Last 5 years', last10: 'Last 10 years', normals: '1991–2020 normals', full: 'Full record' };
  var GRAN_LABEL = { daily: 'Daily', weekly: 'Weekly', monthly: 'Monthly' };

  var state = { metric: 'mean', window: 'full', gran: 'daily', records: false, prev: false, hoverX: null };
  var DATA = null, cv, ctx, tip, plot = null;

  function $(id) { return document.getElementById(id); }

  function boot() {
    cv = $('trk-canvas'); if (!cv) return;
    ctx = cv.getContext('2d');
    tip = $('trk-tip');
    fetch('/data/tracker.json', { cache: 'no-cache' })
      .then(function (r) { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); })
      .then(function (j) { DATA = j; init(); })
      .catch(function (e) {
        var m = $('trk-status');
        if (m) m.textContent = 'Could not load tracker data (' + e.message + ').';
      });
  }

  function init() {
    // headline
    var h = DATA.headline, hn = $('trk-headline');
    if (h && hn) {
      var sign = h.anomaly >= 0 ? '+' : '';
      hn.innerHTML =
        '<span class="trk-hl-big">' + sign + h.anomaly + '°C</span>' +
        '<span class="trk-hl-txt">week ' + h.week + (h.span ? ' (' + h.span + ')' : '') +
        ' ran <b>' + sign + h.anomaly + '°C</b> vs the 1991–2020 normal — ' + h.rank_text +
        ' <span class="trk-muted">(warmer than ' + h.pct_rank + '% of that week on record)</span></span>';
    }
    var meta = $('trk-meta');
    if (meta) meta.textContent = 'Current year ' + DATA.current_year + ', data to ' + DATA.as_of +
      ' · historical range ' + DATA.record_start + '–' + DATA.last_full_year +
      ' · primary series (ERA5 calibrated to Heathrow).';
    wireControls();
    var ro = ('ResizeObserver' in window) ? new ResizeObserver(draw) : null;
    if (ro) ro.observe(cv.parentNode); else window.addEventListener('resize', draw);
    cv.addEventListener('mousemove', onMove);
    cv.addEventListener('mouseleave', function () { state.hoverX = null; hideTip(); draw(); });
    draw();
  }

  function wireControls() {
    document.querySelectorAll('[data-trk]').forEach(function (el) {
      el.addEventListener('click', function () {
        var group = el.getAttribute('data-trk'), val = el.getAttribute('data-val');
        if (group === 'records' || group === 'prev') {
          state[group] = !state[group];
          el.classList.toggle('on', state[group]);
          el.setAttribute('aria-pressed', state[group] ? 'true' : 'false');
        } else {
          state[group] = val;
          document.querySelectorAll('[data-trk="' + group + '"]').forEach(function (s) {
            var on = s.getAttribute('data-val') === val;
            s.classList.toggle('on', on);
            s.setAttribute('aria-pressed', on ? 'true' : 'false');
          });
        }
        draw();
      });
    });
  }

  // ---- geometry / scales ----------------------------------------------------
  function series() {
    var g = DATA.granularities[state.gran];
    var m = g.metrics[state.metric];
    return { axis: g.axis, w: m.windows[state.window], m: m };
  }
  function domainMax() { return state.gran === 'daily' ? 365 : state.gran === 'weekly' ? 53 : 12; }

  function computeY(s) {
    var lo = Infinity, hi = -Infinity;
    function scan(a) { if (!a) return; for (var i = 0; i < a.length; i++) { var v = a[i]; if (v == null) continue; if (v < lo) lo = v; if (v > hi) hi = v; } }
    scan(s.w.p10); scan(s.w.p90); scan(s.w.min); scan(s.w.max);
    scan(s.m.this_year); if (state.prev) scan(s.m.prev_year);
    if (state.records) { scan(s.m.record_hi); scan(s.m.record_lo); }
    if (!isFinite(lo)) { lo = 0; hi = 30; }
    var pad = Math.max(1, (hi - lo) * 0.08);
    return { lo: Math.floor(lo - pad), hi: Math.ceil(hi + pad) };
  }

  function draw() {
    if (!DATA) return;
    var dpr = window.devicePixelRatio || 1;
    var rect = cv.getBoundingClientRect();
    var W = Math.max(320, rect.width), H = Math.max(300, rect.height);
    cv.width = W * dpr; cv.height = H * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, W, H);

    var s = series();
    var padL = 44, padR = 14, padT = 12, padB = 26;
    var pw = W - padL - padR, ph = H - padT - padB;
    var dMax = domainMax();
    var yr = computeY(s);
    plot = { padL: padL, padT: padT, pw: pw, ph: ph, dMax: dMax, yr: yr, axis: s.axis, s: s };

    var X = function (dx) { return padL + (dx - 1) / (dMax - 1) * pw; };
    var Y = function (v) { return padT + (yr.hi - v) / (yr.hi - yr.lo) * ph; };

    // y grid + labels
    ctx.font = '11px ui-monospace,Menlo,Consolas,monospace';
    ctx.textBaseline = 'middle';
    var stepY = niceStep((yr.hi - yr.lo) / 5);
    for (var v = Math.ceil(yr.lo / stepY) * stepY; v <= yr.hi; v += stepY) {
      var y = Y(v);
      ctx.strokeStyle = PALETTE.grid; ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(padL, y); ctx.lineTo(padL + pw, y); ctx.stroke();
      ctx.fillStyle = PALETTE.faint; ctx.textAlign = 'right';
      ctx.fillText(v + '°', padL - 6, y);
    }
    // x month ticks
    ctx.textAlign = 'center'; ctx.textBaseline = 'top';
    var ticks = monthTicks(dMax);
    for (var t = 0; t < ticks.length; t++) {
      var xx = X(ticks[t].x);
      ctx.strokeStyle = PALETTE.grid;
      ctx.beginPath(); ctx.moveTo(xx, padT); ctx.lineTo(xx, padT + ph); ctx.stroke();
      ctx.fillStyle = PALETTE.faint;
      ctx.fillText(ticks[t].label, xx, padT + ph + 6);
    }

    // outer min–max band (full/last10/last5 only)
    if (s.w.min && s.w.max) band(X, Y, s.axis, s.w.min, s.w.max, 'rgba(242,166,59,.10)');
    // inner p10–p90 band
    band(X, Y, s.axis, s.w.p10, s.w.p90, 'rgba(242,166,59,.22)');
    // climatological mean (dashed)
    line(X, Y, s.axis, s.w.mean, PALETTE.muted, 1.5, [5, 4]);
    // records
    if (state.records) {
      line(X, Y, s.axis, s.m.record_hi, 'rgba(233,75,53,.55)', 1, [2, 3]);
      line(X, Y, s.axis, s.m.record_lo, 'rgba(59,130,196,.55)', 1, [2, 3]);
    }
    // previous full year
    if (state.prev) line(X, Y, s.axis, s.m.prev_year, 'rgba(139,151,166,.85)', 1.4, null);
    // this year (bold)
    line(X, Y, s.axis, s.m.this_year, PALETTE.hot, 2.4, null);

    if (state.hoverX != null) hover(X, Y);
    drawLegend(W, padL, padT);
  }

  function band(X, Y, axis, lo, hi, fill) {
    if (!lo || !hi) return;
    ctx.fillStyle = fill; ctx.beginPath();
    var started = false, i;
    for (i = 0; i < axis.length; i++) {
      if (hi[i] == null) continue;
      var x = X(axis[i]), y = Y(hi[i]);
      if (!started) { ctx.moveTo(x, y); started = true; } else ctx.lineTo(x, y);
    }
    for (i = axis.length - 1; i >= 0; i--) {
      if (lo[i] == null) continue;
      ctx.lineTo(X(axis[i]), Y(lo[i]));
    }
    ctx.closePath(); ctx.fill();
  }

  function line(X, Y, axis, arr, color, width, dash) {
    if (!arr) return;
    ctx.strokeStyle = color; ctx.lineWidth = width;
    ctx.setLineDash(dash || []); ctx.lineJoin = 'round';
    ctx.beginPath();
    var pen = false;
    for (var i = 0; i < axis.length; i++) {
      if (arr[i] == null) { pen = false; continue; }
      var x = X(axis[i]), y = Y(arr[i]);
      if (!pen) { ctx.moveTo(x, y); pen = true; } else ctx.lineTo(x, y);
    }
    ctx.stroke(); ctx.setLineDash([]);
  }

  function drawLegend(W, padL, padT) {
    var items = [
      [PALETTE.hot, DATA.current_year + ' (this year)', 'line'],
      [PALETTE.muted, WINDOW_LABEL[state.window] + ' mean', 'dash'],
      ['rgba(242,166,59,.30)', '10th–90th pctile', 'box']
    ];
    if (state.prev) items.push([PALETTE.muted, DATA.last_full_year, 'thin']);
    if (state.records) items.push(['rgba(233,75,53,.6)', 'record high/low', 'dash']);
    ctx.font = '11px ui-monospace,Menlo,Consolas,monospace';
    ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
    var x = padL + 6, y = padT + 10;
    for (var i = 0; i < items.length; i++) {
      var it = items[i], tw = ctx.measureText(it[1]).width;
      ctx.strokeStyle = it[0]; ctx.fillStyle = it[0]; ctx.lineWidth = it[2] === 'thin' ? 1.4 : 2.4;
      if (it[2] === 'box') { ctx.fillRect(x, y - 5, 16, 10); }
      else { ctx.setLineDash(it[2] === 'dash' ? [4, 3] : []); ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + 16, y); ctx.stroke(); ctx.setLineDash([]); }
      ctx.fillStyle = PALETTE.muted; ctx.fillText(it[1], x + 21, y);
      x += 21 + tw + 16;
      if (x > W - 90) { x = padL + 6; y += 16; }
    }
  }

  // ---- interaction ----------------------------------------------------------
  function onMove(e) {
    if (!plot) return;
    var rect = cv.getBoundingClientRect();
    var px = e.clientX - rect.left;
    var dx = 1 + (px - plot.padL) / plot.pw * (plot.dMax - 1);
    // nearest axis index
    var axis = plot.axis, best = 0, bd = Infinity;
    for (var i = 0; i < axis.length; i++) { var d = Math.abs(axis[i] - dx); if (d < bd) { bd = d; best = i; } }
    state.hoverX = best; draw();
    showTip(e, best);
  }

  function hover(X, Y) {
    var i = state.hoverX, s = plot.s, x = X(s.axis[i]);
    ctx.strokeStyle = 'rgba(255,255,255,.28)'; ctx.lineWidth = 1; ctx.setLineDash([3, 3]);
    ctx.beginPath(); ctx.moveTo(x, plot.padT); ctx.lineTo(x, plot.padT + plot.ph); ctx.stroke(); ctx.setLineDash([]);
    dot(X, Y, s.axis[i], s.m.this_year[i], PALETTE.hot);
    dot(X, Y, s.axis[i], s.w.mean[i], PALETTE.muted);
  }
  function dot(X, Y, dx, v, c) { if (v == null) return; ctx.fillStyle = c; ctx.beginPath(); ctx.arc(X(dx), Y(v), 3, 0, 6.29); ctx.fill(); }

  function periodLabel(i) {
    var ax = plot.axis[i];
    if (state.gran === 'monthly') return MONTHS[ax - 1];
    if (state.gran === 'weekly') return 'Week ' + ax;
    // daily -> date within a non-leap year
    var m = 0; for (var k = 0; k < 12; k++) if (ax >= MONTH_START_DOY[k]) m = k;
    return (ax - MONTH_START_DOY[m] + 1) + ' ' + MONTHS[m];
  }

  function showTip(e, i) {
    var s = plot.s;
    var ty = s.m.this_year[i], mn = s.w.mean[i], lo = s.w.p10[i], hi = s.w.p90[i];
    var rows = '<div class="trk-tip-h">' + periodLabel(i) + '</div>';
    if (ty != null) rows += row(DATA.current_year, ty + '°', PALETTE.hot);
    rows += row(WINDOW_LABEL[state.window] + ' avg', (mn == null ? '—' : mn + '°'), PALETTE.muted);
    if (lo != null && hi != null) rows += row('typical range', lo + '–' + hi + '°', PALETTE.faint);
    if (state.records && s.m.record_hi[i] != null) rows += row('record high', s.m.record_hi[i] + '°', 'rgba(233,75,53,.85)');
    tip.innerHTML = rows; tip.style.display = 'block';
    var rect = cv.getBoundingClientRect();
    var left = e.clientX - rect.left + 14, top = e.clientY - rect.top + 12;
    if (left > rect.width - 150) left = e.clientX - rect.left - 150;
    tip.style.left = left + 'px'; tip.style.top = top + 'px';
  }
  function row(k, v, c) { return '<div class="trk-tip-r"><span style="color:' + c + '">●</span> ' + k + ' <b>' + v + '</b></div>'; }
  function hideTip() { if (tip) tip.style.display = 'none'; }

  // ---- helpers --------------------------------------------------------------
  function niceStep(raw) {
    var pow = Math.pow(10, Math.floor(Math.log(raw) / Math.LN10));
    var n = raw / pow;
    var m = n < 1.5 ? 1 : n < 3 ? 2 : n < 7 ? 5 : 10;
    return Math.max(1, m * pow);
  }
  function monthTicks(dMax) {
    var out = [];
    for (var m = 0; m < 12; m += (dMax === 12 ? 1 : (window.innerWidth < 620 ? 2 : 1))) {
      var x;
      if (dMax === 365) x = MONTH_START_DOY[m];
      else if (dMax === 53) x = Math.round((MONTH_START_DOY[m] - 1) / 7) + 1;
      else x = m + 1;
      out.push({ x: x, label: MONTHS[m] });
    }
    return out;
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})();
