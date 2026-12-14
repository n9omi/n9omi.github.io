/* Model lab for /econometrics/. Data: data.json (built by build.py).
   Models: /assets/econ.js. Charts: /assets/charts.js. The settings live in the URL hash,
   so any view can be linked. */
(function () {
  "use strict";
  var E = window.Econ, C = window.Charts, N = C.fmtNum;
  var $ = function (id) { return document.getElementById(id); };
  var esc = function (s) { return String(s).replace(/[&<>"]/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]; }); };

  var MODELS = [
    { id: "rw", label: "Random walk", what: "Next month equals this month. The benchmark for levels." },
    { id: "mean", label: "Mean", what: "A constant: the sample average. The benchmark for changes." },
    { id: "trend", label: "Linear trend", what: "A straight line through time, by least squares." },
    { id: "ar", label: "AR", what: "Autoregression: this month as a weighted sum of recent months." },
    { id: "arima", label: "ARIMA", what: "Differences the series d times, then models it with p autoregressive and q moving-average terms." },
    { id: "ets", label: "Smoothing", what: "Exponential smoothing: a running level (and trend) that leans toward each new observation." },
    { id: "reg", label: "Regression", what: "The target on drivers from earlier months, with standard errors robust to autocorrelation." },
    { id: "var", label: "VAR", what: "Vector autoregression: the target and its drivers forecast each other." },
    { id: "garch", label: "GARCH", what: "Volatility that clusters: big moves make the next month's range wider.", ret: true },
    { id: "ms", label: "Markov switching", what: "Two regimes, calm and turbulent, each with its own mean and volatility.", ret: true },
  ];
  var MODEL = {}; MODELS.forEach(function (m) { MODEL[m.id] = m; });
  var DEFAULT = { s: "wti", t: "log", from: 2000, m: "arima", p: 1, d: 1, q: 1, c: 1, ar: "aic", tr: 1, x: ["gpr", "indpro"], L: 1, own: 1, vp: "aic", sv: 1, h: 12, w: 36, view: "10y" };
  var S = JSON.parse(JSON.stringify(DEFAULT));
  var D = null, BY = {};
  var INK = "#222", FIT = "var(--series-1)", FC = "var(--series-2)", RW = "#9a9a9a";

  // ------------------------------------------------------------ months
  function mIndex(m) { return +m.slice(0, 4) * 12 + (+m.slice(5, 7) - 1); }
  function mKey(i) { return Math.floor(i / 12) + "-" + ("0" + (i % 12 + 1)).slice(-2); }
  function mLabel(m) { return C.fmtDay(m); }

  // ------------------------------------------------------------ transforms
  function modesFor(s) {
    return s.kind === "rate"
      ? [["level", "Level"], ["chg", "Monthly change"], ["yoy", "12-month change"]]
      : [["level", "Level"], ["log", "Log level"], ["chg", "Monthly % change"], ["yoy", "Year-over-year % change"]];
  }
  function modeOf(s, t) { if (s.kind === "rate" && t === "log") return "level"; return t; }
  function isChange(t) { return t === "chg" || t === "yoy"; }
  function unitOf(s, t) {
    t = modeOf(s, t);
    if (!isChange(t)) return s.unit;
    if (s.kind === "rate") return s.unit === "%" ? "pp" : "pts";
    return "%";
  }
  /* Months and values of a series, with single gaps (up to 3 months) filled by straight lines. */
  function raw(s) {
    var start = mIndex(s.start), v = s.v.slice(), filled = 0;
    for (var i = 1; i < v.length - 1; i++) {
      if (v[i] !== null) continue;
      var j = i; while (j < v.length && v[j] === null) j++;
      if (j < v.length && j - i <= 3 && v[i - 1] !== null) {
        for (var k = i; k < j; k++) { v[k] = v[i - 1] + (v[j] - v[i - 1]) * (k - i + 1) / (j - i + 1); filled++; }
      }
      i = j;
    }
    return { start: start, v: v, filled: filled };
  }
  function transform(s, t) {
    t = modeOf(s, t);
    var r = raw(s), out = [], months = [];
    for (var i = 0; i < r.v.length; i++) {
      var x = r.v[i], y = null;
      if (x === null) { out.push(null); months.push(r.start + i); continue; }
      if (t === "level") y = x;
      else if (t === "log") y = Math.log(x);
      else {
        var lag = t === "chg" ? 1 : 12, p = i - lag >= 0 ? r.v[i - lag] : null;
        if (p !== null) y = s.kind === "rate" ? x - p : 100 * Math.log(x / p);
      }
      out.push(y); months.push(r.start + i);
    }
    // keep the last unbroken run
    var end = out.length - 1; while (end >= 0 && out[end] === null) end--;
    var st = end; while (st > 0 && out[st - 1] !== null) st--;
    return { m: months.slice(st, end + 1), v: out.slice(st, end + 1), filled: r.filled };
  }

  // ------------------------------------------------------------ formatting
  function digitsFor(v) { var a = Math.abs(v); return a >= 1000 ? 0 : a >= 100 ? 1 : a >= 1 ? 2 : 3; }
  function sig(v, n) {
    if (v === null || v === undefined || !isFinite(v)) return "–";
    if (v === 0) return "0";
    var d = Math.max(0, Math.min(6, (n || 3) - 1 - Math.floor(Math.log10(Math.abs(v)))));
    return N(v, d).replace("-", "−");
  }
  function money(v, unit, round) {
    var a = Math.abs(v), d = round ? (a >= 10 ? 0 : a >= 1 ? 2 : 3) : digitsFor(v), s = N(v, d).replace("-", "−");
    if (unit.indexOf("$/") === 0) return "$" + s + unit.slice(1);
    if (unit.indexOf("¢/") === 0) return s + "¢" + unit.slice(1);
    if (unit === "%") return s + "%";
    if (/=/.test(unit)) return s + " (index, " + unit + ")";
    return s + " " + unit;
  }
  function chgFmt(v, unit, dd) { var s = (v > 0 ? "+" : v < 0 ? "−" : "") + N(Math.abs(v), dd === undefined ? 1 : dd); return unit === "%" ? s + "%" : s + " " + unit; }
  function pfmt(p) { return !isFinite(p) ? "–" : p < 0.001 ? "<0.001" : N(p, 3); }

  // ------------------------------------------------------------ state <-> hash
  function readHash() {
    var h = location.hash.slice(1); if (!h) return;
    if (!/(^|&)d=/.test(h) && /(^|&)t=(chg|yoy)(&|$)/.test(h)) S.d = 0; // ARIMA on changes needs no differencing
    h.split("&").forEach(function (kv) {
      var p = kv.split("="), k = p[0], v = decodeURIComponent(p[1] || "");
      if (!(k in DEFAULT)) return;
      if (k === "x") S.x = v ? v.split(",").slice(0, 3) : [];
      else if (typeof DEFAULT[k] === "number" && v !== "aic") S[k] = +v;
      else S[k] = v;
    });
  }
  function writeHash() {
    var parts = Object.keys(DEFAULT).map(function (k) { return k + "=" + encodeURIComponent(k === "x" ? S.x.join(",") : S[k]); });
    history.replaceState(null, "", "#" + parts.join("&"));
  }

  // ------------------------------------------------------------ controls
  function pressed(box, attr, val) {
    Array.prototype.forEach.call(box.querySelectorAll("button"), function (b) { b.setAttribute("aria-pressed", String(b.dataset[attr] === String(val))); });
  }
  function renderControls() {
    var s = BY[S.s], src = D.sources.filter(function (x) { return x.id === s.src; })[0];
    $("src").innerHTML = D.sources.map(function (x) { return '<button type="button" data-src="' + x.id + '">' + esc(x.name) + "</button>"; }).join("");
    pressed($("src"), "src", s.src);
    $("src-what").innerHTML = esc(src.long) + (src.via ? ", via " + src.via : "") + '. <a href="' + src.url + '">Source</a>';
    $("series").innerHTML = D.series.filter(function (x) { return x.src === s.src; }).map(function (x) {
      return '<option value="' + x.id + '"' + (x.id === S.s ? " selected" : "") + ">" + esc(x.name) + "</option>";
    }).join("");
    var last = mKey(mIndex(s.start) + s.v.length - 1);
    $("series-what").textContent = s.unit + " · " + mLabel(s.start) + " to " + mLabel(last) + (s.daily ? " · monthly average of daily data" : "") + " · " + s.code + (D.stale.indexOf(s.id) >= 0 ? " · not updated today" : "");
    var t = modeOf(s, S.t);
    $("tf").innerHTML = modesFor(s).map(function (m) { return '<button type="button" data-tf="' + m[0] + '">' + m[1] + "</button>"; }).join("");
    pressed($("tf"), "tf", t);
    var first = Math.max(+s.start.slice(0, 4) + (t === "yoy" ? 1 : 0), 1985), lastY = +last.slice(0, 4) - 8, html = "";
    if (S.from < first) S.from = first; if (S.from > lastY) S.from = lastY;
    for (var y = first; y <= lastY; y++) html += '<option value="' + y + '"' + (y === +S.from ? " selected" : "") + ">" + y + "</option>";
    $("from").innerHTML = html;
    $("h").value = String(S.h); $("w").value = String(S.w);
    $("model").innerHTML = MODELS.map(function (m) {
      var off = m.ret && !isChange(t);
      return '<button type="button" data-model="' + m.id + '"' + (off ? ' title="Needs a change transform"' : "") + ">" + m.label + "</button>";
    }).join("");
    pressed($("model"), "model", S.m);
    $("model-what").textContent = MODEL[S.m].what + (MODEL[S.m].ret && !isChange(t) ? " Needs a change transform, so it is using monthly changes." : "");
    renderOpts();
  }
  function sel(id, label, opts, val) {
    return '<label>' + label + ' <select data-opt="' + id + '">' + opts.map(function (o) {
      var v = Array.isArray(o) ? o[0] : o, l = Array.isArray(o) ? o[1] : o;
      return '<option value="' + v + '"' + (String(v) === String(val) ? " selected" : "") + ">" + l + "</option>";
    }).join("") + "</select></label>";
  }
  function chk(id, label, val, dis) { return '<label><input type="checkbox" data-opt="' + id + '"' + (val ? " checked" : "") + (dis ? " disabled" : "") + ">" + label + "</label>"; }
  function driverSelect(i) {
    var cur = S.x[i] || "", html = '<label>Driver ' + (i + 1) + ' <select data-driver="' + i + '"><option value="">None</option>';
    D.sources.forEach(function (src) {
      html += '<optgroup label="' + esc(src.name) + '">';
      D.series.filter(function (x) { return x.src === src.id && x.id !== S.s; }).forEach(function (x) {
        html += '<option value="' + x.id + '"' + (x.id === cur ? " selected" : "") + ">" + esc(x.name) + "</option>";
      });
      html += "</optgroup>";
    });
    return html + "</select></label>";
  }
  function renderOpts() {
    var m = S.m, h = "", lags = [["aic", "by AIC"]];
    if (m === "ar") { for (var i = 1; i <= 12; i++) lags.push([i, i]); h = sel("ar", "Lags", lags, S.ar); }
    else if (m === "arima") {
      h = sel("p", "p", [0, 1, 2, 3], S.p) + sel("d", "d", [0, 1, 2], S.d) + sel("q", "q", [0, 1, 2, 3], S.q) +
        chk("c", S.d === 1 ? "Drift" : "Constant", S.c && S.d < 2, S.d >= 2);
    } else if (m === "ets") h = chk("tr", "Trend (Holt)", S.tr);
    else if (m === "reg" || m === "var") {
      h = driverSelect(0) + driverSelect(1) + driverSelect(2);
      if (m === "reg") h += sel("L", "Drivers from", [[1, "1 month earlier"], [2, "2 months earlier"], [3, "3 months earlier"]], S.L) + chk("own", "Own last value", S.own);
      else { var v = [["aic", "by AIC"]]; for (i = 1; i <= 6; i++) v.push([i, i]); h += sel("vp", "Lags", v, S.vp); }
    } else if (m === "ms") h = chk("sv", "Each regime has its own volatility", S.sv);
    $("opts").innerHTML = h || '<span class="what">None for this model.</span>';
  }

  // ------------------------------------------------------------ sample
  function drivers() {
    var seen = {}; return S.x.filter(function (id) { if (!id || id === S.s || seen[id] || !BY[id]) return false; seen[id] = 1; return true; });
  }
  function buildSample() {
    var s = BY[S.s], t = modeOf(s, S.t), ids = drivers();
    var tgt = transform(s, t), dx = ids.map(function (id) { return { id: id, s: BY[id], tr: transform(BY[id], t) }; });
    var end = tgt.m[tgt.m.length - 1], end2 = end;
    dx.forEach(function (d) { end2 = Math.min(end2, d.tr.m[d.tr.m.length - 1]); });
    var start = Math.max(tgt.m[0], mIndex(S.from + "-01"));
    var slice = function (tr, a, b) { return tr.v.slice(a - tr.m[0], b - tr.m[0] + 1); };
    var y = slice(tgt, start, end), months = []; for (var i = start; i <= end; i++) months.push(i);
    var start2 = start; dx.forEach(function (d) { start2 = Math.max(start2, d.tr.m[0]); });
    var multi = dx.length ? { start: start2, end: end2, y: slice(tgt, start2, end2), X: dx.map(function (d) { return slice(d.tr, start2, end2); }), names: dx.map(function (d) { return d.s.name; }) } : null;
    var filled = tgt.filled; dx.forEach(function (d) { filled += d.tr.filled; });
    return { s: s, t: t, unit: unitOf(s, t), y: y, months: months, start: start, end: end, multi: multi, ids: ids, filled: filled };
  }
  function modelOpts(id, smp, X) {
    if (id === "ar") return { p: S.ar === "aic" ? "aic" : +S.ar };
    if (id === "arima") return { p: +S.p, d: +S.d, q: +S.q, constant: !!+S.c && +S.d < 2 };
    if (id === "ets") return { trend: !!+S.tr };
    if (id === "reg") return { X: X, names: smp.multi.names, lag: +S.L, own: !!+S.own };
    if (id === "var") return { X: X, names: smp.multi.names, target: smp.s.name, p: S.vp === "aic" ? "aic" : +S.vp };
    if (id === "ms") return { switchVar: !!+S.sv };
    return {};
  }
  var needsX = function (id) { return id === "reg" || id === "var"; };

  // ------------------------------------------------------------ evaluation
  function benchOf(t) { return isChange(t) ? "mean" : "rw"; }
  function compare(smp) {
    var y = smp.y, n = y.length, nTest = Math.min(+S.w, n - 60);
    if (nTest < 12) return { rows: [], nTest: 0 };
    var testStart = n - nTest, actual = y.slice(testStart);
    var rows = MODELS.map(function (m) {
      var row = { id: m.id, label: m.label };
      if (needsX(m.id) && !smp.multi) { row.off = "pick a driver"; return row; }
      if (m.ret && !isChange(smp.t)) { row.off = "needs a change transform"; return row; }
      try {
        // drivers can end before the target: then the test covers the first nT months of the window
        var nT = needsX(m.id) ? nTest - (smp.end - smp.multi.end) : nTest;
        if (nT < 12) { row.off = "drivers end too early for the test window"; return row; }
        var yy = needsX(m.id) ? smp.multi.y : y, X = needsX(m.id) ? smp.multi.X : null, k = yy.length - nT;
        if (k < 48) { row.off = "too little data before the test window"; return row; }
        var th = E.models[m.id].estimate(yy.slice(0, k), modelOpts(m.id, smp, X && X.map(function (x) { return x.slice(0, k); })));
        var pr = E.models[m.id].predict(yy, th, { X: X });
        var mean = pr.mean.slice(k), vr = pr.var.slice(k), act = actual.slice(0, nT);
        if (mean.some(function (v) { return v === null || !isFinite(v); })) { row.off = "couldn’t forecast"; return row; }
        row.err = act.map(function (v, i) { return v - mean[i]; });
        row.mean = mean; row.nT = nT; row.label = th.label && m.id !== "garch" ? th.label : m.label;
        row.rmse = Math.sqrt(E.mean(row.err.map(function (e) { return e * e; })));
        row.mae = E.mean(row.err.map(Math.abs));
        row.ls = E.logScore(act, { mean: mean, var: vr }, pr.mix ? pr.mix.slice(k) : null, th);
      } catch (e) { row.off = "couldn’t fit"; }
      return row;
    });
    var benchId = benchOf(smp.t), bench = rows.filter(function (r) { return r.id === benchId; })[0];
    rows.forEach(function (r) {
      if (r.rmse === undefined || !bench || bench.rmse === undefined) return;
      var be = bench.err.slice(0, r.err.length), brmse = Math.sqrt(E.mean(be.map(function (e) { return e * e; })));
      r.rel = (r.rmse / brmse - 1) * 100;
      r.dm = r.id === benchId ? null : E.dieboldMariano(r.err, be);
    });
    return { rows: rows, nTest: nTest, testStart: testStart, actual: actual, rwMean: y.slice(testStart - 1, n - 1), bench: benchId };
  }

  // ------------------------------------------------------------ main
  var busy = 0;
  function run() {
    writeHash(); renderControls();
    var token = ++busy;
    $("status").textContent = "Fitting…";
    setTimeout(function () { if (token === busy) { try { compute(); } catch (e) { $("status").textContent = "Couldn’t fit this model to this series: " + e.message; console.error(e); } } }, 20);
  }

  function compute() {
    var smp = buildSample(), id = S.m, t0 = performance.now();
    // GARCH and regime models need changes: switch the transform rather than refuse
    if (MODEL[id].ret && !isChange(smp.t)) { S.t = "chg"; S.d = 0; writeHash(); renderControls(); smp = buildSample(); }
    if (needsX(id) && !smp.multi) { $("status").textContent = "Pick at least one driver for this model."; $("out").hidden = true; return; }
    var y = needsX(id) ? smp.multi.y : smp.y, X = needsX(id) ? smp.multi.X : null;
    var mStart = needsX(id) ? smp.multi.start : smp.start, months = y.map(function (_, i) { return mKey(mStart + i); });
    if (y.length < 60) { $("status").textContent = "Fewer than 60 months in this sample. Pick an earlier start."; $("out").hidden = true; return; }
    var model = E.models[id], th = model.estimate(y, modelOpts(id, smp, X)), pr = model.predict(y, th, { X: X }), h = +S.h;
    var fc = model.forecast(y, th, h, { X: X });
    var cmp = compare(smp);
    var resid = [], std = MODEL[id].ret;
    y.forEach(function (v, i) { if (pr.mean[i] !== null && pr.var[i] !== null) resid.push(std ? (v - pr.mean[i]) / Math.sqrt(pr.var[i]) : v - pr.mean[i]); });
    var ctx = { smp: smp, id: id, th: th, pr: pr, fc: fc, y: y, X: X, months: months, resid: resid, cmp: cmp };
    $("out").hidden = false;
    renderHeadline(ctx); renderMain(ctx); renderExtra(ctx); renderEstimates(ctx); renderStats(ctx); renderCompare(ctx);
    var notes = [];
    if (smp.filled) notes.push(smp.filled + " missing month" + (smp.filled > 1 ? "s" : "") + " filled by interpolation");
    if (needsX(id) && smp.multi.end < smp.end) notes.push("this model's sample ends " + mLabel(mKey(smp.multi.end)) + ", the latest month every driver has");
    $("status").textContent = (notes.length ? "Note: " + notes.join("; ") + ". " : "") + "Fitted in " + Math.round(performance.now() - t0) + " ms.";
  }

  // display scale: log models are drawn in levels
  function disp(smp) { return smp.t === "log" ? Math.exp : function (v) { return v; }; }
  function vfmt(smp, round) {
    var u = smp.unit;
    if (isChange(smp.t)) return function (v) { return chgFmt(v, u, Math.abs(v) < 10 ? 2 : 1); };
    return function (v) { return money(v, u, round); };
  }
  function tickFmt(smp) {
    return function (v) { var a = Math.abs(v); return N(v, a >= 100 || v % 1 === 0 ? 0 : a >= 10 ? 1 : 2).replace("-", "−"); };
  }

  function renderHeadline(c) {
    var smp = c.smp, f = disp(smp), fm = vfmt(smp, true), name = smp.s.name, lab = c.th.label || MODEL[c.id].label, last = c.months[c.months.length - 1];
    var h = c.fc.mean.length, i = h - 1, when = mLabel(mKey(mIndex(last) + h)), next = mLabel(mKey(mIndex(last) + 1));
    var txt;
    if (c.id === "garch") {
      var lr = c.th.persistence < 1 ? Math.sqrt(c.th.om / (1 - c.th.persistence)) : NaN;
      txt = lab + " expects " + name + " to move by about " + chgFmt(c.fc.sd[0], smp.unit, 1).replace("+", "") + " (one standard deviation) in " + next +
        (isFinite(lr) ? ", against a long-run " + chgFmt(lr, smp.unit, 1).replace("+", "") + " a month." : ".");
    } else if (c.id === "ms") {
      var pm = E.models.ms.probs(c.y, c.th).smooth, pNow = pm[pm.length - 1][1];
      txt = "The regime model puts a " + Math.round(100 * pNow) + "% chance on " + name + " being in its turbulent regime in " + mLabel(last) +
        " and " + Math.round(100 * c.fc.prob2[0]) + "% in " + next + ".";
    } else if (isChange(smp.t)) {
      txt = lab + " forecasts " + name + " at " + fm(c.fc.mean[0]) + " in " + next + " (" + (smp.t === "yoy" ? "against a year earlier" : "month over month") +
        "), with a 95% range of " + fm(c.fc.lo95[0]) + " to " + fm(c.fc.hi95[0]) + ".";
    } else {
      txt = lab + " puts " + name + " at " + fm(f(c.fc.mean[i])) + " in " + when + ", with a 95% range of " + fm(f(c.fc.lo95[i])) + " to " + fm(f(c.fc.hi95[i])) + ".";
      if (c.id === "reg" && h < +S.h) txt = lab + " can see " + h + " month" + (h > 1 ? "s" : "") + " ahead with drivers lagged " + S.L + ": " + name + " at " + fm(f(c.fc.mean[i])) + " in " + when + " (95% range " + fm(f(c.fc.lo95[i])) + " to " + fm(f(c.fc.hi95[i])) + ").";
    }
    $("headline").textContent = txt;
    var row = c.cmp.rows.filter(function (r) { return r.id === c.id; })[0], sub = "";
    var bname = c.cmp.bench === "mean" ? "the historical mean" : "a random walk";
    if (row && row.rmse !== undefined && c.id !== c.cmp.bench) {
      var better = row.rel < 0, dmp = row.dm ? row.dm.p : NaN;
      sub = "On the last " + row.nT + " months, which it never saw, its one-month-ahead forecasts were " + N(Math.abs(row.rel), 1) + "% " + (better ? "more" : "less") +
        " accurate than " + bname + " (RMSE). " + (isFinite(dmp) ? (dmp < 0.05 ? "That gap is unlikely to be chance (Diebold–Mariano p = " + pfmt(dmp) + ")." : "A gap that size could be chance (Diebold–Mariano p = " + pfmt(dmp) + ").") : "");
    } else if (row && c.id === c.cmp.bench) sub = c.id === "rw" ? "The benchmark for levels: no change from the last month. Every other model is scored against it below."
      : "The benchmark for changes: the average change before the test window. Every other model is scored against it below.";
    $("subline").textContent = sub;
  }

  function renderMain(c) {
    var smp = c.smp, f = disp(smp), months = c.months, n = months.length, h = c.fc.mean.length;
    var from = S.view === "all" ? 0 : Math.max(0, n - 120), xs = months.slice(from), fcm = [];
    for (var j = 1; j <= h; j++) fcm.push(mKey(mIndex(months[n - 1]) + j));
    var all = xs.concat(fcm);
    var act = xs.map(function (m, i) { return [m, f(c.y[from + i])]; }).concat(fcm.map(function (m) { return [m, null]; }));
    var fit = xs.map(function (m, i) { var v = c.pr.mean[from + i]; return [m, v === null ? null : f(v)]; }).concat(fcm.map(function (m) { return [m, null]; }));
    var lastV = f(c.y[n - 1]);
    var fcs = all.map(function (m) { return [m, null]; });
    fcs[xs.length - 1] = [xs[xs.length - 1], lastV];
    fcm.forEach(function (m, k) { fcs[xs.length + k] = [m, f(c.fc.mean[k])]; });
    var band = function (lo, hi) {
      var L = [[xs[xs.length - 1], lastV]], H = [[xs[xs.length - 1], lastV]];
      fcm.forEach(function (m, k) { L.push([m, f(c.fc[lo][k])]); H.push([m, f(c.fc[hi][k])]); });
      return { lo: L, hi: H };
    };
    var b95 = band("lo95", "hi95"), b80 = band("lo80", "hi80");
    b95.color = b80.color = FC; b95.opacity = 0.13; b80.opacity = 0.22;
    var fm = vfmt(smp);
    var series = [{ name: "Actual", color: INK, points: act, width: 1.6 }];
    if (c.id !== "rw") series.push({ name: c.id === "garch" || c.id === "ms" ? "Expected (one step)" : "One-step fit", color: FIT, points: fit, width: 1.3 });
    series.push({ name: "Forecast", color: FC, points: fcs });
    $("legend").innerHTML = '<li><i style="background:' + INK + '"></i>' + (smp.t === "log" ? "Actual (level)" : "Actual") + "</li>" +
      (c.id !== "rw" ? '<li><i style="background:' + FIT + '"></i>One-month-ahead fit</li>' : "") +
      '<li><i style="background:' + FC + '"></i>Forecast</li><li><i class="band" style="background:' + FC + ';opacity:.35"></i>80% and 95% ranges</li>';
    pressed($("view"), "view", S.view);
    C.line($("main"), {
      kind: "date", height: 300, label: smp.s.name + ", " + (c.th.label || MODEL[c.id].label) + " fit and forecast",
      series: series, bands: [b95, b80], marker: { x: xs[xs.length - 1], label: "Forecast →" }, endLabels: false,
      zero: isChange(smp.t), fmt: fm, tickFmt: tickFmt(smp),
      tipExtra: function (x) {
        var k = fcm.indexOf(x); if (k < 0) return "";
        return '<span style="color:var(--ink-3)">95%: ' + fm(f(c.fc.lo95[k])) + " to " + fm(f(c.fc.hi95[k])) + "</span>";
      },
    });
    var notes = [];
    notes.push(smp.s.name + ", " + modesFor(smp.s).filter(function (m) { return m[0] === smp.t; })[0][1].toLowerCase() + (isChange(smp.t) ? "" : ", " + smp.unit) +
      ", " + mLabel(months[0]) + " to " + mLabel(months[n - 1]) + " (" + n + " months).");
    if (smp.t === "log") notes.push("Modeled in logs, drawn in levels: the forecast line is the median.");
    if (c.id === "reg" && h < +S.h) notes.push("The regression forecasts only as far as its lagged drivers are known.");
    $("main-note").textContent = notes.join(" ");
  }

  function renderExtra(c) {
    var box = $("extra"), smp = c.smp, months = c.months, n = months.length;
    $("granger").innerHTML = ""; $("extra-legend").innerHTML = "";
    if (c.id === "garch") {
      var vol = E.models.garch.condVol(c.y, c.th), from = S.view === "all" ? 0 : Math.max(0, n - 120);
      var xs = months.slice(from), fcm = c.fc.sd.map(function (_, j) { return mKey(mIndex(months[n - 1]) + j + 1); });
      box.hidden = false;
      $("extra-title").textContent = "Volatility, month by month";
      $("extra-read").textContent = "One standard deviation of the monthly change, as the model saw it coming. Persistence α + β = " + N(c.th.persistence, 2) +
        (c.th.persistence > 0.9 ? ": shocks fade slowly." : c.th.persistence > 0.5 ? ": shocks fade within months." : ": shocks fade fast.") +
        (c.th.atBound ? " One weight sits at zero, so it has no standard error." : "");
      C.line($("extra-chart"), {
        kind: "date", height: 170, label: "Conditional volatility", endLabels: false, zero: true,
        series: [{ name: "Volatility", color: FIT, points: xs.map(function (m, i) { return [m, vol[from + i]]; }).concat(fcm.map(function (m) { return [m, null]; })) },
          { name: "Forecast", color: FC, points: xs.map(function (m, i) { return [m, i === xs.length - 1 ? vol[n - 1] : null]; }).concat(fcm.map(function (m, j) { return [m, c.fc.sd[j]]; })) }],
        fmt: function (v) { return N(v, 1) + (smp.unit === "%" ? "%" : " " + smp.unit); }, tickFmt: function (v) { return N(v, 0); },
      });
    } else if (c.id === "ms") {
      var pr = E.models.ms.probs(c.y, c.th).smooth, from2 = S.view === "all" ? 0 : Math.max(0, n - 120), xs2 = months.slice(from2);
      var fcm2 = c.fc.prob2.map(function (_, j) { return mKey(mIndex(months[n - 1]) + j + 1); });
      box.hidden = false;
      $("extra-title").textContent = "Chance of the turbulent regime";
      var t = c.th;
      $("extra-read").textContent = "Regime 1 averages " + chgFmt(t.mu[0], smp.unit, 2) + " a month with a standard deviation of " + N(Math.sqrt(t.sig2[0]), 1) +
        "; regime 2 averages " + chgFmt(t.mu[1], smp.unit, 2) + " with " + N(Math.sqrt(t.sig2[1]), 1) + ". Spells last about " + N(t.duration[0], 0) + " and " + N(t.duration[1], 0) +
        " months on average. Smoothed probabilities use the whole sample; the forecast uses data to " + mLabel(months[n - 1]) + ".";
      C.line($("extra-chart"), {
        kind: "date", height: 170, label: "Probability of regime 2", endLabels: false, yDomain: [0, 100],
        series: [{ name: "Regime 2", color: "var(--down)", points: xs2.map(function (m, i) { return [m, 100 * pr[from2 + i][1]]; }).concat(fcm2.map(function (m) { return [m, null]; })) },
          { name: "Forecast", color: FC, points: xs2.map(function (m, i) { return [m, i === xs2.length - 1 ? 100 * pr[n - 1][1] : null]; }).concat(fcm2.map(function (m, j) { return [m, 100 * c.fc.prob2[j]]; })) }],
        fmt: function (v) { return N(v, 0) + "%"; }, tickFmt: function (v) { return N(v, 0) + "%"; },
      });
    } else if (c.id === "var") {
      var irf = E.models.var.irf(c.th, 25), cols = ["var(--series-1)", "var(--series-3)", "var(--series-4)", INK];
      box.hidden = false;
      $("extra-title").textContent = "How " + smp.s.name + " responds to a shock";
      $("extra-read").textContent = "Response to a one-standard-deviation surprise in each variable, months after the shock (Cholesky: drivers ordered first, " + smp.s.name + " last).";
      var labels = []; for (var k = 0; k <= 24; k++) labels.push(String(k));
      $("extra-legend").innerHTML = irf.map(function (r, i) { return '<li><i style="background:' + cols[i % cols.length] + '"></i>Shock to ' + esc(r.shock) + "</li>"; }).join("");
      C.line($("extra-chart"), {
        kind: "cat", height: 200, label: "Impulse responses", zero: true, endLabels: false,
        series: irf.map(function (r, i) { return { name: r.shock, color: cols[i % cols.length], points: r.resp.map(function (v, j) { return [labels[j], v]; }) }; }),
        fmt: function (v) { return chgFmt(v, smp.unit, 2); }, tickFmt: tickFmt(smp), tipX: function (x) { return x + " months after"; },
      });
      $("granger").innerHTML = c.th.granger.map(function (g) {
        return "<li>Do " + esc(g.name) + "’s lags help forecast " + esc(smp.s.name) + "? Granger F = " + N(g.F, 2) + ", p = " + pfmt(g.p) +
          (g.p < 0.05 ? ' <span class="sig">yes, at 5%</span>' : " — not at 5%") + "</li>";
      }).join("");
    } else box.hidden = true;
  }

  function renderEstimates(c) {
    var th = c.th, se = th.params.some(function (p) { return p.se !== undefined; });
    var t = $("est");
    t.tHead.innerHTML = "<tr><th scope=\"col\">Parameter</th><th scope=\"col\">Estimate</th>" + (se ? "<th scope=\"col\">Std. error</th><th scope=\"col\">t</th><th scope=\"col\">p</th>" : "") + "</tr>";
    t.tBodies[0].innerHTML = th.params.length ? th.params.map(function (p) {
      return "<tr><th scope=\"row\" style=\"font-weight:400\">" + esc(p.name) + "</th><td>" + sig(p.est, 4) + "</td>" +
        (se ? "<td>" + sig(p.se, 3) + "</td><td>" + (isFinite(p.t) ? N(p.t, 2).replace("-", "−") : "–") + "</td><td" + (p.p < 0.05 ? ' class="sig"' : "") + ">" + pfmt(p.p) + "</td>" : "") + "</tr>";
    }).join("") : '<tr><td colspan="5" style="text-align:left;color:var(--ink-3)">No parameters to estimate beyond the variance.</td></tr>';
    var lede = {
      rw: "Nothing to estimate: the forecast is the last value.", mean: "The sample average.", trend: "Least squares on a constant and time.",
      ar: (th.chosenBy ? "Lags chosen by AIC: " + th.p + ". " : "") + "Least squares on the last " + th.p + " month" + (th.p > 1 ? "s" : "") + ".",
      arima: "Conditional sum of squares. AR terms carry momentum or mean reversion; MA terms carry last month's surprise.",
      ets: "Weights near 1 follow each new month closely; near 0, the level barely moves.",
      reg: "Newey–West standard errors with " + (th.hacLags || 0) + " lags. R² = " + N(th.r2 || 0, 3) + ".",
      var: "The " + c.smp.s.name + " equation" + (th.chosenBy ? ", lags chosen by AIC: " + th.p : "") + ". R² = " + N(th.r2 || 0, 3) + ".",
      garch: "Maximum likelihood, normal errors. Mean and ω in the units of the series (ω in squared units).",
      ms: "Maximum likelihood. Variances in squared units of the series.",
    }[c.id];
    $("est-lede").textContent = lede;
    $("est-note").textContent = se ? "Bold p-values are below 0.05." : "";
  }

  function renderStats(c) {
    var th = c.th, n = th.nobs, k = th.k || th.kpar, ll = th.ll, std = MODEL[c.id].ret;
    var aic = -2 * ll + 2 * k, bic = -2 * ll + k * Math.log(n);
    var dfAdj = c.id === "arima" ? th.p + th.q : c.id === "ar" ? th.p : 0;
    var r = c.resid, lb = r.length > 30 ? E.ljungBox(r, 12, dfAdj) : null, jb = E.jarqueBera(r), ad = E.adf(c.smp.y);
    var rows = [
      ["Observations used", N(n, 0)],
      ["Log-likelihood", N(ll, 1).replace("-", "−")],
      ["AIC / BIC", N(aic, 1).replace("-", "−") + " / " + N(bic, 1).replace("-", "−"), "lower is better, same data only"],
    ];
    if (th.s2 !== undefined && !std) rows.push(["Residual standard deviation", sig(Math.sqrt(th.s2), 3)]);
    if (th.r2 !== undefined) rows.push(["R²", N(th.r2, 3)]);
    if (lb) rows.push(["Ljung–Box, 12 lags", "p = " + pfmt(lb.p), lb.p < 0.05 ? "autocorrelation left in the " + (std ? "standardized " : "") + "residuals" : "no autocorrelation detected"]);
    rows.push(["Jarque–Bera", "p = " + pfmt(jb.p), jb.p < 0.05 ? "fat tails or skew (kurtosis " + N(jb.kurt, 1) + ")" : "consistent with normal"]);
    rows.push(["ADF unit-root test on the series", N(ad.stat, 2).replace("-", "−") + ", p = " + pfmt(ad.p),
      ad.p < 0.05 ? "stationary at 5%" : "can’t rule out a unit root: consider differencing"]);
    $("stats").innerHTML = rows.map(function (r) { return "<dt>" + r[0] + "</dt><dd>" + r[1] + (r[2] ? "<small>" + r[2] + "</small>" : "") + "</dd>"; }).join("");
    var ac = E.acf(r, 24), band = 1.96 / Math.sqrt(r.length), out = ac.filter(function (v) { return Math.abs(v) > band; }).length;
    $("acf-read").textContent = (std ? "Standardized residuals. " : "") + out + " of 24 lags outside ±" + N(band, 2) + " (5% band); about 1 is expected by chance.";
    C.bars($("acf"), {
      height: 130, label: "Residual autocorrelation by lag", fmt: function (v) { return N(v, 2).replace("-", "−"); },
      points: ac.map(function (v, i) { return [String(i + 1), v, Math.abs(v) > band ? "" : "within band"]; }), xFmt: function (x) { return x; },
    });
  }

  function renderCompare(c) {
    var cmp = c.cmp, smp = c.smp, scale = smp.t === "log" ? 100 : 1;
    if (!cmp.nTest) { $("cmp-lede").textContent = "The sample is too short to hold back a test window."; $("cmp").tBodies[0].innerHTML = ""; $("oos").textContent = ""; return; }
    var a = mKey(smp.end - cmp.nTest + 1), b = mKey(smp.end);
    $("cmp-lede").textContent = "Each model estimated on data before " + mLabel(a) + ", then asked for one-month-ahead forecasts from " + mLabel(a) + " to " + mLabel(b) +
      " with its parameters held fixed. Select a model to fit it.";
    var unit = smp.t === "log" ? "log points × 100 (≈ %)" : smp.unit;
    var t = $("cmp");
    var bname = cmp.bench === "mean" ? "historical mean" : "random walk";
    t.tHead.innerHTML = '<tr><th scope="col">Model</th><th scope="col">RMSE</th><th scope="col">MAE</th><th scope="col">Vs ' + bname + '</th><th scope="col">Diebold–Mariano p</th><th scope="col">Log score</th></tr>';
    var rows = cmp.rows.slice().sort(function (x, y) {
      if (x.rmse === undefined) return 1; if (y.rmse === undefined) return -1; return x.rmse - y.rmse;
    });
    var bestLs = Math.max.apply(null, rows.filter(function (r) { return r.ls !== undefined; }).map(function (r) { return r.ls; }));
    t.tBodies[0].innerHTML = rows.map(function (r) {
      var on = r.id === c.id ? ' class="on"' : "", btn = '<button type="button" class="pick" data-model="' + r.id + '">' + esc(r.label) + "</button>";
      if (r.rmse === undefined) return '<tr class="off"><th scope="row" style="font-weight:400">' + btn + '</th><td colspan="5" style="text-align:left">' + esc(r.off) + "</td></tr>";
      var rel = r.id === cmp.bench || r.rel === undefined ? "–" : '<span class="' + (r.rel < 0 ? "better" : "worse") + '">' + (r.rel > 0 ? "+" : "−") + N(Math.abs(r.rel), 1) + "%</span>";
      var part = r.nT < cmp.nTest ? '<small style="display:block;color:var(--ink-3)">first ' + r.nT + " of " + cmp.nTest + " months</small>" : "";
      return "<tr" + on + '><th scope="row" style="font-weight:400">' + btn + part + "</th><td>" + sig(r.rmse * scale, 3) + "</td><td>" + sig(r.mae * scale, 3) + "</td><td>" + rel + "</td><td>" +
        (r.dm ? pfmt(r.dm.p) : "–") + "</td><td" + (r.ls === bestLs ? ' class="sig"' : "") + ">" + N(r.ls - (scale === 100 ? Math.log(100) : 0), 2).replace("-", "−") + "</td></tr>";
    }).join("");
    $("cmp-note").textContent = "RMSE and MAE in " + unit + ". Vs " + bname + ": change in RMSE on the same months, green when lower" +
      (cmp.bench === "mean" ? " (for changes the fair yardstick is the average change; repeating last month's change, the random walk, is a weak one)" : "") + ". Diebold–Mariano p below 0.05 means the difference in accuracy is unlikely to be chance. " +
      "Log score: higher is better; it also rewards getting the width of the forecast right (best in bold).";
    // test-window chart: actual, the chosen model, the random walk
    var row = cmp.rows.filter(function (r) { return r.id === c.id; })[0], f = disp(smp), fm = vfmt(smp);
    var ms = cmp.actual.map(function (_, i) { return mKey(smp.end - cmp.nTest + 1 + i); });
    var bench = cmp.rows.filter(function (r) { return r.id === cmp.bench; })[0];
    var series = [{ name: "Actual", color: INK, points: ms.map(function (m, i) { return [m, f(cmp.actual[i])]; }), width: 1.6 }];
    if (bench && bench.mean) series.push({ name: bench.label, color: RW, dash: "4 3", points: ms.map(function (m, i) { return [m, f(bench.mean[i])]; }) });
    if (row && row.mean && c.id !== cmp.bench) series.push({ name: row.label, color: FC, points: ms.map(function (m, i) { return [m, i < row.mean.length ? f(row.mean[i]) : null]; }) });
    $("oos-title").textContent = "One-month-ahead forecasts in the test window";
    $("oos-legend").innerHTML = series.map(function (s) { return '<li><i style="background:' + s.color + '"></i>' + esc(s.name) + "</li>"; }).join("");
    C.line($("oos"), { kind: "date", height: 220, label: "Test-window forecasts", series: series, endLabels: false, zero: isChange(smp.t), fmt: fm, tickFmt: tickFmt(smp) });
  }

  // ------------------------------------------------------------ events
  document.addEventListener("click", function (e) {
    var b = e.target.closest("button"); if (!b || b.disabled) return;
    if (b.dataset.src) {
      if (BY[S.s].src === b.dataset.src) return;
      S.s = D.series.filter(function (x) { return x.src === b.dataset.src; })[0].id;
      var s = BY[S.s]; if (s.kind === "rate" && S.t === "log") S.t = "level";
      run();
    } else if (b.dataset.tf) {
      S.t = b.dataset.tf;
      if (S.m === "arima") { S.d = isChange(S.t) ? 0 : 1; }
      if (MODEL[S.m].ret && !isChange(S.t)) S.m = "arima";
      run();
    } else if (b.dataset.model) {
      S.m = b.dataset.model;
      if (b.classList.contains("pick")) $("headline").scrollIntoView({ behavior: "smooth", block: "start" });
      run();
    } else if (b.dataset.view) { S.view = b.dataset.view; run(); }
  });
  document.addEventListener("change", function (e) {
    var el = e.target;
    if (el.id === "series") { S.s = el.value; if (BY[S.s].kind === "rate" && S.t === "log") S.t = "level"; S.x = S.x.filter(function (x) { return x !== S.s; }); run(); }
    else if (el.id === "from") { S.from = +el.value; run(); }
    else if (el.id === "h") { S.h = +el.value; run(); }
    else if (el.id === "w") { S.w = +el.value; run(); }
    else if (el.dataset.driver !== undefined) { var i = +el.dataset.driver, x = S.x.slice(); while (x.length < 3) x.push(""); x[i] = el.value; S.x = x.filter(Boolean); run(); }
    else if (el.dataset.opt) {
      var k = el.dataset.opt;
      S[k] = el.type === "checkbox" ? (el.checked ? 1 : 0) : (el.value === "aic" ? "aic" : +el.value);
      run();
    }
  });

  fetch("/econometrics/data.json", { cache: "no-cache" })
    .then(function (r) { if (!r.ok) throw new Error(r.status); return r.json(); })
    .then(function (d) {
      D = d; d.series.forEach(function (s) { BY[s.id] = s; });
      readHash();
      if (!BY[S.s]) S.s = DEFAULT.s;
      if (!MODEL[S.m]) S.m = DEFAULT.m;
      $("asof").textContent = d.series.length + " monthly series from " + d.sources.length + " open sources. Data refreshed " + C.fmtDay(d.built.slice(0, 10)) + ".";
      run();
    })
    .catch(function (e) { $("asof").textContent = "The data didn’t load. Reload the page, or open data.json from Sources and methods."; console.error(e); });
})();
