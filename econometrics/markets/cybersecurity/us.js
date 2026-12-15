/* US contracts view: monthly net federal obligations for PSC DJ01, a forecast from the training
   cutoff, and an expanding-window backtest. Loaded by cyber.js only once the series is published. */
(function () {
  'use strict';
  var NS = 'http://www.w3.org/2000/svg';
  var MINUS = '−';
  var MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  var MODELS = { snaive: 'Seasonal naive (benchmark)', ols: 'Trend + month least squares (challenger)', last: 'Last value (diagnostic)' };
  var MODEL_SHORT = { snaive: 'Seasonal naive', ols: 'Trend + month', last: 'Last value' };
  var LABEL = 'US federal DJ01 obligations';
  var esc = function (s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };
  var isNum = function (v) { return typeof v === 'number' && isFinite(v); };
  var mlab = function (m) { return MONTHS[+m.slice(5, 7) - 1] + ' ' + m.slice(0, 4); };
  var musd = function (v, d) { if (!isNum(v)) return '–'; return (v < 0 ? MINUS : '') + '$' + Math.abs(v / 1e6).toLocaleString('en-US', { minimumFractionDigits: d == null ? 1 : d, maximumFractionDigits: d == null ? 1 : d }) + 'M'; };
  var mm = function (v) { return isNum(v) ? v.toFixed(1) : '–'; };
  function el(name, attrs, parent) { var n = document.createElementNS(NS, name); for (var k in attrs) n.setAttribute(k, attrs[k]); if (parent) parent.appendChild(n); return n; }

  function parseCSV(text) {
    var lines = text.trim().split(/\r?\n/), head = lines[0].split(',');
    return lines.slice(1).map(function (l) { var c = l.split(','), o = {}; head.forEach(function (h, i) { o[h] = c[i]; }); return o; });
  }
  function parse(monthlyText, predText, manifest) {
    var monthly = parseCSV(monthlyText).map(function (r) { return { month: r.month, net: +r.net_usd, tx: +r.transaction_count, awards: +r.award_count, coverage: r.coverage }; });
    var seen = {};
    monthly.forEach(function (r) { if (seen[r.month]) throw new Error('duplicate month ' + r.month); seen[r.month] = 1; });
    var preds = parseCSV(predText).map(function (r) { return { origin: r.origin, target: r.target_month, h: +r.horizon, model: r.model, f: +r.forecast_usd, a: r.actual_usd === '' ? null : +r.actual_usd }; });
    var origins = []; preds.forEach(function (p) { if (origins.indexOf(p.origin) < 0) origins.push(p.origin); });
    origins.sort();
    return { monthly: monthly, preds: preds, origins: origins, cutoff: manifest.us_contracts.cutoff, scores: manifest.us_contracts.scores };
  }

  function path(us, origin, model, H) {
    return us.preds.filter(function (p) { return p.origin === origin && p.model === model && p.h <= H; }).sort(function (a, b) { return a.h - b.h; });
  }

  function chart(box, us, st, opts) {
    box.textContent = '';
    var backtest = !!st.origin;
    var origin = backtest ? st.origin : us.cutoff;
    var fc = path(us, origin, st.model, st.h);
    var obs = us.monthly;
    var allMonths = obs.map(function (r) { return r.month; });
    fc.forEach(function (p) { if (allMonths.indexOf(p.target) < 0) allMonths.push(p.target); });
    // show the last 48 months before the origin, and what follows it
    var oi = allMonths.indexOf(origin);
    var from = Math.max(0, oi - 47);
    var to = backtest ? Math.min(allMonths.length - 1, oi + st.h) : allMonths.length - 1;
    var months = allMonths.slice(from, to + 1);
    var W = Math.max(300, box.clientWidth), narrow = W < 560, H = narrow ? 260 : 340;
    var m = { t: 16, r: narrow ? 14 : 24, b: 30, l: 60 };
    var vals = [];
    obs.forEach(function (r) { if (months.indexOf(r.month) >= 0) vals.push(r.net); });
    fc.forEach(function (p) { vals.push(p.f); });
    var lo = Math.min(0, Math.min.apply(null, vals)), hi = Math.max.apply(null, vals);
    var raw = (hi - lo) / 4, mag = Math.pow(10, Math.floor(Math.log10(raw))), step = [1, 2, 2.5, 5, 10].map(function (k) { return k * mag; }).find(function (s) { return s >= raw; });
    lo = Math.floor(lo / step) * step; hi = Math.ceil(hi / step) * step;
    var X = function (mo) { return m.l + (months.indexOf(mo) / Math.max(1, months.length - 1)) * (W - m.l - m.r); };
    var Y = function (v) { return m.t + (1 - (v - lo) / (hi - lo)) * (H - m.t - m.b); };
    var svg = el('svg', { viewBox: '0 0 ' + W + ' ' + H, width: W, height: H, class: 'chart', role: 'img',
      'aria-label': (backtest ? 'Backtest from ' + mlab(origin) : 'Forecast from the training cutoff, ' + mlab(origin)) + ': ' + LABEL + ', monthly, with ' + MODEL_SHORT[st.model] + ' forecasts up to ' + st.h + ' months ahead. Values are in the table below.' }, box);
    for (var v = lo; v <= hi + step / 2; v += step) {
      el('line', { x1: m.l, x2: W - m.r, y1: Y(v), y2: Y(v), class: Math.abs(v) < 1e-9 ? 'zero' : 'grid' }, svg);
      var t = el('text', { x: m.l - 6, y: Y(v) + 4, 'text-anchor': 'end', class: 'tick' }, svg); t.textContent = (v < 0 ? MINUS : '') + '$' + Math.abs(v / 1e6).toFixed(0) + 'M';
    }
    var lab = narrow ? [months[0], origin, months[months.length - 1]] : months.filter(function (mo, i) { return mo.slice(5) === '01' || i === 0 || i === months.length - 1; });
    lab.forEach(function (mo, i) { var t = el('text', { x: X(mo), y: H - 10, 'text-anchor': i === 0 ? 'start' : i === lab.length - 1 ? 'end' : 'middle', class: 'tick' }, svg); t.textContent = narrow ? mlab(mo) : (mo.slice(5) === '01' ? mo.slice(0, 4) : mlab(mo)); });
    // observed up to the origin (black); in a backtest the actuals after it are revealed in grey
    var line = function (rows, cls) { var d = rows.map(function (r, i) { return (i ? 'L' : 'M') + X(r.month).toFixed(1) + ',' + Y(r.net).toFixed(1); }).join(''); if (d) el('path', { d: d, class: cls }, svg); };
    var before = obs.filter(function (r) { return months.indexOf(r.month) >= 0 && r.month <= origin; });
    var after = obs.filter(function (r) { return months.indexOf(r.month) >= 0 && r.month >= origin; });
    line(before, 'obs');
    if (backtest) { line(after, 'actual'); after.slice(1).forEach(function (r) { el('circle', { cx: X(r.month), cy: Y(r.net), r: 3, fill: '#fff', stroke: '#000', 'stroke-width': 1.5 }, svg); }); }
    // forecast path from the origin
    var o = obs.find(function (r) { return r.month === origin; });
    var fd = (o ? 'M' + X(origin).toFixed(1) + ',' + Y(o.net).toFixed(1) : '') + fc.map(function (p, i) { return ((o || i) ? 'L' : 'M') + X(p.target).toFixed(1) + ',' + Y(p.f).toFixed(1); }).join('');
    el('path', { d: fd, class: 'fc' }, svg);
    fc.forEach(function (p) { if ([1, 3, 6, 12].indexOf(p.h) >= 0) el('circle', { cx: X(p.target), cy: Y(p.f), r: 4, class: 'fcpt' }, svg); });
    // labelled vertical rule between observed and forecast
    el('line', { x1: X(origin), x2: X(origin), y1: m.t, y2: H - m.b, class: 'rule' }, svg);
    var rl = el('text', { x: X(origin) - 6, y: m.t + 10, 'text-anchor': 'end', class: 'rule-l' }, svg);
    rl.textContent = backtest ? 'Origin ' + mlab(origin) : 'Training cutoff ' + mlab(origin);
    var rr = el('text', { x: X(origin) + 6, y: m.t + 10, class: 'rule-l' }, svg);
    rr.textContent = backtest ? 'Forecast vs actual' : 'Forecast';
  }

  function table(us, st) {
    var origin = st.origin || us.cutoff, fc = path(us, origin, st.model, st.h);
    var rows = fc.map(function (p) { return '<tr><th scope="row">' + mlab(p.target) + '</th><td>' + p.h + '</td><td>' + musd(p.f) + '</td><td>' + (p.a === null ? '<span class="unit">not yet observed</span>' : musd(p.a)) + '</td><td>' + (p.a === null ? '–' : (p.f - p.a < 0 ? MINUS : '+') + '$' + Math.abs((p.f - p.a) / 1e6).toFixed(1) + 'M') + '</td></tr>'; }).join('');
    return '<table class="data" id="us-table"><caption class="vh">' + LABEL + ': ' + MODEL_SHORT[st.model] + ' forecasts from ' + mlab(origin) + '</caption><thead><tr><th scope="col">Target month</th><th scope="col">Months ahead</th><th scope="col">Forecast</th><th scope="col">Actual</th><th scope="col">Error</th></tr></thead><tbody>' + rows + '</tbody></table>';
  }

  function scoreTable(us, st) {
    var H = [1, 3, 6, 12];
    return '<table class="data" id="us-scores"><caption class="vh">Backtest errors by horizon, USD millions</caption><thead><tr><th scope="col">Months ahead</th><th scope="col">Test cases</th>' +
      ['snaive', 'ols', 'last'].map(function (k) { return '<th scope="col">' + MODEL_SHORT[k] + '<span class="unit">MAE / RMSE</span></th>'; }).join('') +
      '<th scope="col">Trend + month gain<span class="unit">vs seasonal naive</span></th><th scope="col">Rule picks</th></tr></thead><tbody>' +
      H.map(function (h) {
        var s = us.scores[String(h)]; if (!s) return '';
        var g = s.ols.gain;
        return '<tr' + (h === st.h ? ' class="on"' : '') + '><th scope="row">' + h + '</th><td>' + s.cases + (s.exploratory ? ' <span class="unit">exploratory</span>' : '') + '</td>' +
          ['snaive', 'ols', 'last'].map(function (k) { return '<td>' + mm(s[k].mae) + ' / ' + mm(s[k].rmse) + '</td>'; }).join('') +
          '<td>' + (g === null ? '–' : (g < 0 ? MINUS : '+') + Math.abs(g * 100).toFixed(1) + '%') + '</td><td>' + MODEL_SHORT[s.decision] + '</td></tr>';
      }).join('') + '</tbody></table>';
  }

  function csv(us, st, manifest) {
    var origin = st.origin || us.cutoff, fc = path(us, origin, st.model, st.h);
    var lines = ['series,month,kind,model,origin,horizon,usd,vintage,release_id'];
    us.monthly.forEach(function (r) { lines.push([LABEL, r.month, 'observed', '', '', '', r.net.toFixed(2), manifest.us_contracts.vintage, manifest.release_id].join(',')); });
    fc.forEach(function (p) { lines.push([LABEL, p.target, 'forecast', p.model, p.origin, p.h, p.f.toFixed(2), manifest.us_contracts.vintage, manifest.release_id].join(',')); });
    return lines.join('\n') + '\n';
  }

  function render(box, us, st, manifest, api) {
    var U = manifest.us_contracts, last = us.monthly[us.monthly.length - 1];
    var t12 = us.monthly.slice(-12).reduce(function (s, r) { return s + r.net; }, 0);
    var backtest = !!st.origin;
    var s = us.scores[String(st.h)];
    var built = manifest.built_utc.slice(0, 10);
    box.innerHTML =
      '<p class="scenario-tag" style="border-color:var(--ink-3)">' + esc(LABEL) + ': federal obligations, not cash payments, contract ceilings or vendor revenue</p>' +
      '<p class="cov">Monthly, ' + mlab(U.coverage.first_month) + ' to ' + mlab(U.coverage.last_month) + ' (' + U.coverage.months + ' months). Training cutoff ' + mlab(us.cutoff) + ' · release ' + esc(manifest.release_id) + ', built ' + esc(built) + ' · the newest ' + U.lag_days + ' days are left out while agencies report.</p>' +
      '<div class="stat-row"><div><b>' + musd(last.net) + '</b><span>' + mlab(last.month) + ', net obligations</span></div><div><b>' + musd(t12, 0) + '</b><span>last 12 months</span></div><div><b>' + last.tx.toLocaleString('en-US') + '</b><span>transactions in ' + mlab(last.month) + '</span></div></div>' +
      '<form class="us-controls" onsubmit="return false" aria-label="Forecast settings">' +
      '<div class="field"><label for="us-h">Forecast horizon</label><select id="us-h">' + [1, 3, 6, 12].map(function (h) { return '<option value="' + h + '"' + (h === st.h ? ' selected' : '') + '>' + h + (h === 1 ? ' month' : ' months') + '</option>'; }).join('') + '</select></div>' +
      '<div class="field"><label for="us-model">Model</label><select id="us-model">' + Object.keys(MODELS).map(function (k) { return '<option value="' + k + '"' + (k === st.model ? ' selected' : '') + '>' + MODELS[k] + '</option>'; }).join('') + '</select></div>' +
      '<div class="field"><label for="us-origin">Backtest</label><select id="us-origin"><option value="">Off: forecast from ' + mlab(us.cutoff) + '</option>' +
      us.origins.filter(function (o) { return o < us.cutoff; }).map(function (o) { return '<option value="' + o + '"' + (o === st.origin ? ' selected' : '') + '>Origin ' + mlab(o) + '</option>'; }).join('') + '</select></div>' +
      '<button type="button" class="linkbtn" id="us-csv">Download CSV</button></form>' +
      (backtest ? '<p class="notice" style="background:#eef4fc;border-left-color:#257de0">Backtest: the model sees data through ' + mlab(st.origin) + ' only; actuals after the rule are revealed for comparison. Scores are ' + esc(U.evaluation_label) + '.</p>' : '') +
      '<ul class="key" aria-hidden="true"><li><svg width="24" height="8"><line x1="0" y1="4" x2="24" y2="4" stroke="#000" stroke-width="2"/></svg>Observed</li>' +
      (backtest ? '<li><svg width="24" height="8"><line x1="0" y1="4" x2="24" y2="4" stroke="#000" stroke-width="1.5"/><circle cx="12" cy="4" r="3" fill="#fff" stroke="#000"/></svg>Actual, revealed</li>' : '') +
      '<li><svg width="24" height="8"><line x1="0" y1="4" x2="24" y2="4" stroke="#f47230" stroke-width="2" stroke-dasharray="6 4"/></svg>' + MODEL_SHORT[st.model] + ' forecast</li></ul>' +
      '<div class="chart-box" id="us-chart"></div>' +
      '<h3 style="margin:22px 0 4px;font-size:16px">' + (backtest ? 'Forecast and actual' : 'Forecast') + ', ' + MODEL_SHORT[st.model] + ', from ' + mlab(st.origin || us.cutoff) + '</h3>' +
      '<div class="tbl-wrap">' + table(us, st) + '</div>' +
      '<h3 style="margin:28px 0 4px;font-size:16px">How each model did in the backtest</h3>' +
      '<p class="note" style="margin:0 0 8px">Mean absolute error and root mean squared error in USD millions, by months ahead, over the same origins for every model (' + esc(U.evaluation_label) + '). ' +
      (s ? 'At ' + st.h + (st.h === 1 ? ' month' : ' months') + ' ahead, ' + s.cases + ' test cases; the selection rule ' + (s.decision === 'ols' ? 'picks the trend + month model' : 'keeps seasonal naive') + (s.exploratory ? ', but with fewer than 12 cases the comparison is exploratory' : '') + '.' : '') + '</p>' +
      '<div class="tbl-wrap">' + scoreTable(us, st) + '</div>' +
      '<p class="note">' + esc(manifest.us_contracts.build.decision_rule) + ' <a href="?view=methods#m-us">Methods</a>.</p>';
    chart(document.getElementById('us-chart'), us, st, {});
    var change = function () {
      st.h = +document.getElementById('us-h').value; st.model = document.getElementById('us-model').value; st.origin = document.getElementById('us-origin').value || null;
      api.push(); render(box, us, st, manifest, api);
      api.announce('Updated: ' + MODEL_SHORT[st.model] + ', ' + st.h + ' months ahead' + (st.origin ? ', backtest from ' + mlab(st.origin) : '') + '.');
    };
    ['us-h', 'us-model', 'us-origin'].forEach(function (id) { document.getElementById(id).addEventListener('change', function () { var f = document.activeElement && document.activeElement.id; change(); if (f) document.getElementById(f).focus(); }); });
    document.getElementById('us-csv').addEventListener('click', function () { api.download('us-federal-dj01-obligations_' + U.vintage + '_' + st.model + '.csv', csv(us, st, manifest)); });
  }

  window.CyberUS = { parse: parse, render: render };
})();
