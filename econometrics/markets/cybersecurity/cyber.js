/* The economics of cybersecurity: a global scenario calculator and a backtested US federal series.
   Data in ./data/ (built by ../cyber-build/). Native controls, an SVG chart and a matching table. */
(function () {
  'use strict';
  var $ = function (s, r) { return (r || document).querySelector(s); };
  var $$ = function (s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); };
  var MINUS = '−';
  var NS = 'http://www.w3.org/2000/svg';
  var reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  var esc = function (s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };
  var isNum = function (v) { return typeof v === 'number' && isFinite(v); };

  // ---------------------------------------------------------------- state and defaults
  var DEF = { view: 'global', end: 2031, low: 6, base: 10, high: 14, model: 'snaive', h: 12, origin: null, show: 'chart' };
  var st = {};
  var sc = null, manifest = null;     // scenarios.json, manifest.json
  var lastValid = null;               // the last set of rates that passed validation
  var activeYear = null;
  var us = null;                      // US series once loaded
  var PATHS = [['low', 'Low'], ['base', 'Base'], ['high', 'High']];

  var bn = function (v, d) { return '$' + v.toFixed(d == null ? 0 : d) + 'B'; };
  var signedBn = function (v) { return (v < 0 ? MINUS : '+') + '$' + Math.abs(v).toFixed(0) + 'B'; };
  var pct = function (v) { return (v < 0 ? MINUS : '') + Math.abs(v).toFixed(1).replace(/\.0$/, '') + '%'; };
  var proj = function (g, t) { return sc.anchor_usd_bn * Math.pow(1 + g / 100, t - sc.anchor_year); };

  function announce(t) { var a = $('#announce'); a.textContent = ''; setTimeout(function () { a.textContent = t; }, 30); }
  function notice(t) { var n = $('#notice'); n.textContent = t || ''; n.hidden = !t; }

  // ---------------------------------------------------------------- URL
  function validRate(v) { return isNum(v) && v >= -20 && v <= 40 && Math.abs(v * 10 - Math.round(v * 10)) < 1e-9; }
  function readURL() {
    var q = new URLSearchParams(location.search), o = {}, bad = [];
    var v = q.get('view'); if (v) { if (['global', 'us', 'methods'].indexOf(v) >= 0) o.view = v; else bad.push('view'); }
    var e = q.get('end'); if (e) { var n = +e; if (n >= 2027 && n <= 2035 && n === Math.round(n)) o.end = n; else bad.push('end year'); }
    var rates = {};
    PATHS.forEach(function (p) { var r = q.get(p[0]); if (r !== null) { var x = +r; if (r.trim() !== '' && validRate(x)) rates[p[0]] = x; else bad.push(p[1].toLowerCase() + ' rate'); } });
    var merged = { low: 'low' in rates ? rates.low : DEF.low, base: 'base' in rates ? rates.base : DEF.base, high: 'high' in rates ? rates.high : DEF.high };
    if (merged.low <= merged.base && merged.base <= merged.high) { o.low = merged.low; o.base = merged.base; o.high = merged.high; }
    else if (Object.keys(rates).length) bad.push('rates (low must not exceed base, nor base exceed high)');
    var m = q.get('model'); if (m) { if (['snaive', 'ols', 'last'].indexOf(m) >= 0) o.model = m; else bad.push('model'); }
    var h = q.get('h'); if (h) { if (['1', '3', '6', '12'].indexOf(h) >= 0) o.h = +h; else bad.push('horizon'); }
    var og = q.get('origin'); if (og) { if (/^\d{4}-\d\d$/.test(og)) o.origin = og; else bad.push('backtest origin'); }
    o.release = q.get('release');
    return { o: o, bad: bad };
  }
  function urlNow() {
    var q = new URLSearchParams();
    q.set('view', st.view); q.set('end', st.end); q.set('low', st.low); q.set('base', st.base); q.set('high', st.high);
    if (us) { q.set('model', st.model); q.set('h', st.h); if (st.origin) q.set('origin', st.origin); }
    if (manifest) q.set('release', manifest.release_id);
    return location.pathname + '?' + q.toString() + location.hash;
  }
  function push() { var u = urlNow(); if (u !== location.pathname + location.search + location.hash) history.pushState(null, '', u); }

  // ---------------------------------------------------------------- global: controls
  function fillControls() {
    var end = $('#end');
    end.innerHTML = '';
    for (var y = 2027; y <= 2035; y++) { var o = document.createElement('option'); o.value = y; o.textContent = y; end.appendChild(o); }
    end.value = st.end;
    PATHS.forEach(function (p) { var i = $('#r-' + p[0]); i.value = st[p[0]]; i.removeAttribute('aria-invalid'); $('#e-' + p[0]).textContent = ''; });
  }
  // read the three inputs; return the rates, or null with the errors shown beside the fields
  function readRates() {
    var vals = {}, ok = true;
    PATHS.forEach(function (p) {
      var i = $('#r-' + p[0]), e = $('#e-' + p[0]), raw = i.value.trim(), x = +raw, msg = '';
      if (raw === '' || !isFinite(x)) msg = 'Enter a rate, for example 10.';
      else if (x < -20 || x > 40) msg = 'Use a rate from ' + MINUS + '20 to 40.';
      else if (Math.abs(x * 10 - Math.round(x * 10)) > 1e-9) msg = 'Use steps of 0.1 point.';
      e.textContent = msg; if (msg) { i.setAttribute('aria-invalid', 'true'); ok = false; } else { i.removeAttribute('aria-invalid'); vals[p[0]] = Math.round(x * 10) / 10; }
    });
    if (!ok) return null;
    if (vals.low > vals.base) { $('#e-low').textContent = 'Low must not be above base (' + pct(vals.base) + ').'; $('#r-low').setAttribute('aria-invalid', 'true'); return null; }
    if (vals.base > vals.high) { $('#e-high').textContent = 'High must not be below base (' + pct(vals.base) + ').'; $('#r-high').setAttribute('aria-invalid', 'true'); return null; }
    return vals;
  }
  function onRatesInput(committed) {
    var v = readRates();
    if (!v) { if (committed) announce('Not updated: fix the marked field. The chart still shows the last valid assumptions.'); return; }
    st.low = v.low; st.base = v.base; st.high = v.high; lastValid = v;
    renderGlobal();
    if (committed) { push(); announce('Updated. ' + headlineText()); }
  }

  // ---------------------------------------------------------------- global: numbers
  function years() { var a = []; for (var y = sc.anchor_year; y <= st.end; y++) a.push(y); return a; }
  function rows() {
    return years().map(function (y) { return { year: y, low: proj(st.low, y), base: proj(st.base, y), high: proj(st.high, y) }; });
  }
  function headlineText() {
    var b = proj(st.base, st.end);
    return 'Base path ' + bn(b) + ' in ' + st.end + ', ' + signedBn(b - sc.anchor_usd_bn) + ' from ' + sc.anchor_year + ' (' + pct(st.base) + ' a year).';
  }

  // ---------------------------------------------------------------- global: chart
  function el(name, attrs, parent) { var n = document.createElementNS(NS, name); for (var k in attrs) n.setAttribute(k, attrs[k]); if (parent) parent.appendChild(n); return n; }
  function ticks(hi) {
    var raw = hi / 4, mag = Math.pow(10, Math.floor(Math.log10(raw))), step = [1, 2, 2.5, 5, 10].map(function (k) { return k * mag; }).find(function (s) { return s >= raw; });
    var t = []; for (var v = 0; v <= hi + 1e-9; v += step) t.push(v);
    if (t[t.length - 1] < hi) t.push(t[t.length - 1] + step);
    return t;
  }
  function renderChart() {
    var box = $('#g-chart'); box.textContent = '';
    var data = rows(), ys = years();
    var narrow = box.clientWidth < 520;
    var W = Math.max(300, box.clientWidth), H = narrow ? 260 : 340;
    var m = { t: 14, r: narrow ? 116 : 132, b: 28, l: 52 };
    var lo = Math.min(0, Math.min.apply(null, data.map(function (r) { return r.low; })));
    var hi = Math.max.apply(null, data.map(function (r) { return r.high; }));
    var tk = ticks(hi);
    var top = tk[tk.length - 1];
    var X = function (y) { return m.l + (ys.length < 2 ? 0 : (y - ys[0]) / (ys[ys.length - 1] - ys[0])) * (W - m.l - m.r); };
    var Y = function (v) { return m.t + (1 - (v - lo) / (top - lo)) * (H - m.t - m.b); };
    var svg = el('svg', { viewBox: '0 0 ' + W + ' ' + H, width: W, height: H, class: 'chart', 'aria-hidden': 'true' }, box);
    tk.forEach(function (t) {
      el('line', { x1: m.l, x2: W - m.r, y1: Y(t), y2: Y(t), class: t === 0 ? 'zero' : 'grid' }, svg);
      var l = el('text', { x: m.l - 6, y: Y(t) + 4, 'text-anchor': 'end', class: 'tick' }, svg); l.textContent = '$' + t + 'B';
    });
    var xl = narrow ? [ys[0], ys[ys.length - 1]] : ys;
    xl.forEach(function (y, i) {
      var l = el('text', { x: X(y), y: H - 8, 'text-anchor': narrow ? (i === 0 ? 'start' : 'end') : 'middle', class: 'tick' }, svg); l.textContent = y;
    });
    // active-year hairline under the lines
    if (activeYear !== null) el('line', { x1: X(activeYear), x2: X(activeYear), y1: m.t, y2: H - m.b, class: 'act' }, svg);
    PATHS.slice().reverse().forEach(function (p) {
      var d = data.map(function (r, i) { return (i ? 'L' : 'M') + X(r.year).toFixed(1) + ',' + Y(r[p[0]]).toFixed(1); }).join('');
      el('path', { d: d, class: 'pl ' + p[0] }, svg);
    });
    if (activeYear !== null) {
      var r = data.find(function (x) { return x.year === activeYear; });
      PATHS.forEach(function (p) { el('circle', { cx: X(activeYear), cy: Y(r[p[0]]), r: 4.5, class: 'apt', style: 'fill:var(--c-' + p[0] + ')' }, svg); });
    }
    // end labels: rate and value; paths with the same rate share one label
    var last = data[data.length - 1], groups = [];
    PATHS.forEach(function (p) {
      var g = groups.find(function (x) { return x.rate === st[p[0]]; });
      if (g) g.names.push(p[1]); else groups.push({ rate: st[p[0]], v: last[p[0]], names: [p[1]] });
    });
    groups.sort(function (a, b) { return b.v - a.v; });
    var placed = [];
    groups.forEach(function (g) {
      var y = Y(g.v) + 4;
      placed.forEach(function (py) { if (Math.abs(py - y) < 15) y = py + 15; });
      placed.push(y);
      var t = el('text', { x: X(last.year) + 8, y: y, class: 'elab' }, svg);
      t.textContent = (g.names.length > 1 ? '' : g.names[0] + ' ') + pct(g.rate) + ' ' + bn(g.v);
      // paths with the same rate coincide: one label names them all
      if (g.names.length > 1) { var t2 = el('text', { x: X(last.year) + 8, y: y + 13, class: 'elab' }, svg); t2.textContent = g.names.join(' and '); placed.push(y + 13); }
    });
    // hit areas: tap or click a year
    ys.forEach(function (y) {
      var w = (W - m.l - m.r) / Math.max(1, ys.length - 1);
      var r = el('rect', { x: X(y) - w / 2, y: m.t, width: w, height: H - m.t - m.b, class: 'hit', 'data-year': y }, svg);
      r.addEventListener('click', function () { setActive(y); });
    });
  }
  function setActive(y) {
    activeYear = y;
    renderChart();
    var r = rows().find(function (x) { return x.year === y; });
    $('#g-readout').textContent = y + ': low ' + bn(r.low, 1) + ' (' + pct(st.low) + '), base ' + bn(r.base, 1) + ' (' + pct(st.base) + '), high ' + bn(r.high, 1) + ' (' + pct(st.high) + ').';
  }
  function chartKeys(e) {
    var ys = years(), i = activeYear === null ? ys.length - 1 : ys.indexOf(activeYear);
    if (e.key === 'ArrowRight' || e.key === 'ArrowUp') i = Math.min(ys.length - 1, i + 1);
    else if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') i = Math.max(0, i - 1);
    else if (e.key === 'Home') i = 0; else if (e.key === 'End') i = ys.length - 1; else return;
    e.preventDefault(); setActive(ys[i]);
  }

  // ---------------------------------------------------------------- global: table and CSV
  function renderTable() {
    var data = rows();
    $('#g-table-wrap').innerHTML = '<table class="data" id="g-table"><caption class="vh">Projected annual spending by path, USD billions</caption><thead><tr><th scope="col">Year</th>' +
      PATHS.map(function (p) { return '<th scope="col">' + p[1] + ' (' + pct(st[p[0]]) + ')<span class="unit">USD billions</span></th>'; }).join('') + '</tr></thead><tbody>' +
      data.map(function (r) { return '<tr' + (r.year === activeYear ? ' class="on"' : '') + '><th scope="row">' + r.year + (r.year === sc.anchor_year ? ' <span class="unit">estimate</span>' : '') + '</th>' + PATHS.map(function (p) { return '<td>' + r[p[0]].toFixed(2) + '</td>'; }).join('') + '</tr>'; }).join('') +
      '</tbody></table>';
  }
  function csvGlobal() {
    var lines = ['year,path,growth_pct,projected_usd_bn'];
    rows().forEach(function (r) { PATHS.forEach(function (p) { lines.push([r.year, p[0], st[p[0]], r[p[0]].toFixed(6)].join(',')); }); });
    return lines.join('\n') + '\n';
  }
  function download(name, text) {
    var a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([text], { type: 'text/csv;charset=utf-8' }));
    a.download = name; document.body.appendChild(a); a.click();
    setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 0);
  }

  function renderGlobal() {
    var b = proj(st.base, st.end);
    $('#g-headline').innerHTML = 'Base path <b>' + bn(b) + '</b> in ' + st.end + ' <span class="muted">/ ' + signedBn(b - sc.anchor_usd_bn) + ' from ' + sc.anchor_year + '</span>';
    if (activeYear === null || activeYear > st.end) activeYear = st.end;
    renderChart(); renderTable(); setActive(activeYear);
    var showT = st.show === 'table';
    $('#g-chart').hidden = showT; $('#g-readout').hidden = showT; $('#g-table-wrap').hidden = !showT;
    $$('[data-show]').forEach(function (bt) { bt.setAttribute('aria-pressed', String(bt.dataset.show === st.show)); });
  }

  // ---------------------------------------------------------------- methods
  function renderMethods() {
    var tb = $('#m-check tbody');
    tb.innerHTML = DEF_RATES().map(function (g) { return '<tr><th scope="row">' + pct(g) + ' a year</th>' + [2027, 2031, 2035].map(function (y) { return '<td>$' + proj(g, y).toFixed(2) + 'B</td>'; }).join('') + '</tr>'; }).join('');
    var u = manifest.us_contracts || {};
    var box = $('#m-us-build');
    if (!u.build) { box.innerHTML = '<p><b>Status.</b> ' + esc(u.note || 'The monthly series is being reconciled and backtested before it is published.') + '</p>'; return; }
    var B = u.build, C = u.checks || {};
    var MN = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
    var ml = function (m) { return MN[+m.slice(5, 7) - 1] + ' ' + m.slice(0, 4); };
    var srcs = (B.start_sources || []).map(function (x) { return '<a href="' + esc(x[0]) + '">' + esc(x[1]) + '</a>'; }).join('; ');
    box.innerHTML = '<p><b>Build.</b> Prime contract transactions for all agencies, by month of action date, from ' + esc(ml(B.first_month)) + ' through the last eligible month, ' + esc(ml(B.last_month)) +
      '. PSC is trimmed, upper-cased and matched exactly to DJ01; signed obligations are summed in dollars, so deobligations stay in. Transactions and distinct awards are counted separately. Identical duplicate rows are collapsed; rows that share a key but disagree are set aside. Distinct modifications to one award are kept.</p>' +
      '<p><b>Start.</b> ' + esc(B.start_rule) + (srcs ? ' Sources: ' + srcs + '.' : '') + '</p>' +
      '<p><b>Reporting lag.</b> ' + esc(B.lag_rule) + '</p>' +
      '<p><b>Reconciliation.</b> ' + esc(B.reconciliation) + (C.reconciliation_monthly_max_abs_diff_usd === 0 ? ' In vintage ' + esc(u.vintage) + ' every month and fiscal year matched to the cent. ' : ' Largest monthly gap: $' + esc(C.reconciliation_monthly_max_abs_diff_usd) + '. ') +
        (C.identical_duplicates_collapsed || 0) + ' duplicate rows collapsed, ' + (C.conflicting_versions_count || 0) + ' conflicting versions set aside, ' + ((C.negative_months || []).length) + ' negative months.</p>' +
      (C.exceptions_note ? '<p><b>Exceptions.</b> ' + esc(C.exceptions_note) + '</p>' : '') +
      '<p><b>Revisions.</b> ' + esc(B.revisions) + '</p>' +
      '<p><b>Evaluation.</b> ' + esc(B.evaluation) + '</p>' +
      '<p><b>Models.</b> Seasonal naive predicts the value from twelve months before the target month, which keeps September’s fiscal-year-end effect. The challenger is least squares in USD millions on an intercept, a linear time trend and eleven calendar-month indicators (January is the reference), refit at every origin; negative predictions are kept because net obligations can reverse. The last value is a diagnostic baseline. Scores are mean absolute error and root mean squared error in USD millions by horizon, and relative gain = 1 − MAE(model) / MAE(benchmark), left blank if the benchmark’s MAE is zero.</p>' +
      '<p><b>Selection rule.</b> ' + esc(B.decision_rule) + '</p>';
  }
  function DEF_RATES() { return sc.rates_pct; }

  // ---------------------------------------------------------------- US contracts (see us.js section below)
  function renderUS() {
    var box = $('#us-body');
    var u = manifest.us_contracts || {};
    if (u.status !== 'published') {
      box.innerHTML = '<div class="research"><p><b>Research note: US federal obligations for IT security and compliance services.</b></p>' +
        '<p>' + esc(u.note || 'This view will show monthly net US federal obligations for one service category, PSC DJ01, with a forecast and a backtest.') + '</p>' +
        '<p>Nothing is plotted until the series has been reconciled and backtested. No placeholder numbers are shown.</p>' +
        '<p><a href="?view=methods#m-us">How the series will be built</a></p></div>';
      return;
    }
    if (!us) { box.innerHTML = '<p class="status">Loading the federal series…</p>'; loadUS().then(function () { if (st.view === 'us') renderUS(); }).catch(function (e) { usFail(e); }); return; }
    window.CyberUS.render(box, us, st, manifest, { push: push, announce: announce, download: download });
  }
  function usFail(e) {
    var u = manifest.us_contracts || {};
    $('#us-body').innerHTML = '<div class="research" role="alert"><p>The federal series didn’t load (' + esc(e.message) + ').</p>' +
      (u.cutoff ? '<p>Last published release: ' + esc(manifest.release_id) + ', data through ' + esc(u.cutoff) + '.</p>' : '') +
      '<p><button type="button" class="btn" id="us-retry">Retry</button></p></div>';
    $('#us-retry').onclick = function () { us = null; renderUS(); };
  }
  function getText(u) { return fetch(u, { cache: 'no-cache' }).then(function (r) { if (!r.ok) throw new Error(u + ': HTTP ' + r.status); return r.text(); }); }
  function loadUS() {
    var scr = window.CyberUS ? Promise.resolve() : new Promise(function (res, rej) { var s = document.createElement('script'); s.src = 'us.js'; s.onload = res; s.onerror = function () { rej(new Error('us.js')); }; document.head.appendChild(s); });
    return Promise.all([scr, getText('data/monthly.csv'), getText('data/predictions.csv')]).then(function (a) {
      us = window.CyberUS.parse(a[1], a[2], manifest);
      if (!st.origin || us.origins.indexOf(st.origin) < 0) st.origin = null;
    });
  }

  // ---------------------------------------------------------------- views
  function render() {
    $$('.views a').forEach(function (a) { if (a.dataset.view === st.view) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current'); });
    ['global', 'us', 'methods'].forEach(function (v) { $('#v-' + v).hidden = v !== st.view; });
    if (st.view === 'global') renderGlobal();
    else if (st.view === 'us') renderUS();
    else renderMethods();
  }

  function apply(first) {
    var r = readURL(), msgs = [];
    st = Object.assign({}, DEF, { low: sc.rates_pct[0], base: sc.rates_pct[1], high: sc.rates_pct[2], end: sc.end_year }, r.o, { show: st.show || 'chart' });
    if (r.bad.length) msgs.push('Some settings in the link weren’t valid (' + r.bad.join(', ') + '), so the defaults are used for them.');
    if (first && r.o.release && r.o.release !== manifest.release_id) msgs.push('The link was made with release ' + r.o.release + ', which is no longer available. It shows release ' + manifest.release_id + ' instead.');
    notice(msgs.join(' '));
    fillControls();
    lastValid = { low: st.low, base: st.base, high: st.high };
    activeYear = st.end;
    if (first) history.replaceState(null, '', urlNow());
    render();
  }

  function wire() {
    $$('.views a').forEach(function (a) { a.addEventListener('click', function (e) { e.preventDefault(); st.view = a.dataset.view; history.pushState(null, '', urlNow().replace(location.hash, '')); render(); }); });
    $('#end').addEventListener('change', function () { st.end = +$('#end').value; activeYear = st.end; renderGlobal(); push(); announce('Updated. ' + headlineText()); });
    PATHS.forEach(function (p) {
      var i = $('#r-' + p[0]);
      i.addEventListener('input', function () { onRatesInput(false); });
      i.addEventListener('change', function () { onRatesInput(true); });
    });
    $('#reset').addEventListener('click', function () {
      st.end = sc.end_year; st.low = sc.rates_pct[0]; st.base = sc.rates_pct[1]; st.high = sc.rates_pct[2]; activeYear = st.end;
      fillControls(); renderGlobal(); push(); announce('Assumptions reset. ' + headlineText());
    });
    $('#g-csv').addEventListener('click', function () { download('cybersecurity_global_scenarios_' + sc.anchor_year + '-' + st.end + '.csv', csvGlobal()); });
    $$('[data-show]').forEach(function (bt) { bt.addEventListener('click', function () { st.show = bt.dataset.show; renderGlobal(); }); });
    var gc = $('#g-chart');
    gc.tabIndex = 0; gc.classList.add('chart-focus'); gc.setAttribute('role', 'group');
    gc.setAttribute('aria-label', 'Scenario chart. Use the left and right arrow keys to read each year; the values are read out below the chart and are also in the table.');
    gc.addEventListener('keydown', chartKeys);
    $('#rail-toggle').addEventListener('click', function () {
      var f = $('#assume'), open = !f.classList.contains('open');
      f.classList.toggle('open', open); this.setAttribute('aria-expanded', String(open));
      this.textContent = open ? 'Hide assumptions' : 'Edit growth assumptions';
      if (open) $('#end').focus();
    });
    $('#share').addEventListener('click', function () {
      var url = location.origin + urlNow();
      var done = function (t) { notice(t); announce(t); };
      if (navigator.clipboard && window.isSecureContext) navigator.clipboard.writeText(url).then(function () { done('Link copied: ' + url); }, function () { done(url); });
      else done(url);
    });
    window.addEventListener('popstate', function () { apply(false); });
    $('.skip').addEventListener('click', function (e) {
      e.preventDefault();
      if (st.view === 'global') { st.show = 'table'; renderGlobal(); }
      var t = $(st.view === 'global' ? '#g-table' : st.view === 'us' ? '#us-table' : '#m-check');
      if (t) { t.tabIndex = -1; t.focus(); t.scrollIntoView({ block: 'start', behavior: reduceMotion ? 'auto' : 'smooth' }); }
    });
    var rt; window.addEventListener('resize', function () { clearTimeout(rt); rt = setTimeout(function () { if (st.view === 'global') renderChart(); else if (st.view === 'us' && us) renderUS(); }, 120); });
  }

  function getJSON(u) { return fetch(u, { cache: 'no-cache' }).then(function (r) { if (!r.ok) throw new Error(u + ': HTTP ' + r.status); return r.json(); }); }
  Promise.all([getJSON('data/scenarios.json'), getJSON('data/manifest.json')]).then(function (a) {
    sc = a[0]; manifest = a[1];
    $('#anchor').textContent = bn(sc.anchor_usd_bn);
    $('#anchor-src').innerHTML = 'Gartner estimate, published ' + esc(sc.source_date_label) + ' (<a href="' + esc(sc.source_url) + '">source</a>)';
    st = {};
    wire(); apply(true);
  }).catch(function (e) {
    var main = $('#v-global');
    main.innerHTML = '<div class="research" role="alert"><p>The scenario data didn’t load (' + esc(e.message) + '). Nothing is shown rather than placeholder numbers.</p><p><button type="button" class="btn" onclick="location.reload()">Retry</button></p></div>';
  });
})();
