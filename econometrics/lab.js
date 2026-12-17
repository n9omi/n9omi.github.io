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
    { id: "did", label: "Diff-in-diff", what: "Difference-in-differences: how far a series moved after an event, measured against a comparison series the event should not have touched.", did: true },
  ];
  // worked examples for the difference-in-differences model
  var DID_EX = [
    { id: "export-ban", label: "US crude export ban lifted, Dec 2015: WTI vs. Brent", s: "wti", cmp: "brent", ev: "2015-12", t: "log", win: 24, gt: 0 },
    { id: "ukraine-diesel", label: "Russia invades Ukraine, Feb 2022: diesel vs. gasoline", s: "diesel", cmp: "gasoline", ev: "2022-02", t: "log", win: 24, gt: 0 },
    { id: "ukraine-nickel", label: "Russia invades Ukraine, Feb 2022: nickel vs. copper", s: "nickel", cmp: "copper", ev: "2022-02", t: "log", win: 24, gt: 0 },
    { id: "cocoa", label: "West African cocoa harvest fails, Oct 2023: cocoa vs. coffee (trends not parallel)", s: "cocoa", cmp: "coffee", ev: "2023-10", t: "log", win: 24, gt: 0 },
  ];
  var MODEL = {}; MODELS.forEach(function (m) { MODEL[m.id] = m; });
  var DEFAULT = { s: "wti", t: "log", from: 2000, m: "arima", p: 1, d: 1, q: 1, c: 1, ar: "aic", tr: 1, x: ["gpr", "indpro"], L: 1, own: 1, vp: "aic", sv: 1, h: 12, w: 36, view: "10y", cmp: "brent", ev: "2015-12", win: 24, gt: 0 };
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
    $("sample-row").hidden = S.m === "did";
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
    else if (m === "did") h = didOpts();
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
    var rows = MODELS.filter(function (m) { return !m.did; }).map(function (m) {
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
        if (spreadModel(m.id)) row.range = mean.map(function (v, i) { return stepRange(m.id, th, v, vr[i], pr.mix ? pr.mix[k + i] : null); });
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
    if (S.m === "did") return computeDid();
    $("cmp-block").hidden = false; $("view").hidden = false;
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
    renderHeadline(ctx); renderMain(ctx); renderExtra(ctx); renderEstimates(ctx); renderStats(ctx); renderCompare(ctx); renderInterpret(ctx);
    var notes = [];
    if (smp.filled) notes.push(smp.filled + " missing month" + (smp.filled > 1 ? "s" : "") + " filled by interpolation");
    if (needsX(id) && smp.multi.end < smp.end) notes.push("this model's sample ends " + mLabel(mKey(smp.multi.end)) + ", the latest month every driver has");
    $("status").textContent = (notes.length ? "Note: " + notes.join("; ") + ". " : "") + "Fitted in " + Math.round(performance.now() - t0) + " ms.";
  }

  // one-month-ahead 95% range for the models that forecast spread: GARCH (normal) and the regime model (two-part mixture)
  var spreadModel = function (id) { return id === "garch" || id === "ms"; };
  function stepRange(id, th, mean, v, mix) {
    if (id === "ms") return [E.mixQuantile(mix, th.mu, th.sig2, 0.025), E.mixQuantile(mix, th.mu, th.sig2, 0.975)];
    var w = E.Z95 * Math.sqrt(v); return [mean - w, mean + w];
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
    var fm = vfmt(smp), spread = spreadModel(c.id), bands = [b95, b80], inRange = null;
    if (spread) {
      // what these models forecast is the width: show the one-month-ahead 95% range they gave each past month
      inRange = xs.map(function (m, i) { var j = from + i; return c.pr.mean[j] === null ? null : stepRange(c.id, c.th, c.pr.mean[j], c.pr.var[j], c.pr.mix ? c.pr.mix[j] : null); });
      bands.unshift({ lo: xs.map(function (m, i) { return [m, inRange[i] && inRange[i][0]]; }), hi: xs.map(function (m, i) { return [m, inRange[i] && inRange[i][1]]; }), color: FIT, opacity: 0.16 });
    }
    var series = [{ name: "Actual", color: INK, points: act, width: 1.6 }];
    if (c.id !== "rw") series.push({ name: spread ? "Expected change" : "One-step fit", color: FIT, points: fit, width: 1.3 });
    series.push({ name: "Forecast", color: FC, points: fcs });
    $("legend").innerHTML = '<li><i style="background:' + INK + '"></i>' + (smp.t === "log" ? "Actual (level)" : "Actual") + "</li>" +
      (spread ? '<li><i style="background:' + FIT + '"></i>Expected change, a month ahead</li><li><i class="band" style="background:' + FIT + ';opacity:.35"></i>Its 95% range</li>'
        : c.id !== "rw" ? '<li><i style="background:' + FIT + '"></i>One-month-ahead fit</li>' : "") +
      '<li><i style="background:' + FC + '"></i>Forecast</li><li><i class="band" style="background:' + FC + ';opacity:.35"></i>80% and 95% ranges</li>';
    pressed($("view"), "view", S.view);
    C.line($("main"), {
      kind: "date", height: 300, label: smp.s.name + ", " + (c.th.label || MODEL[c.id].label) + " fit and forecast",
      series: series, bands: bands, marker: { x: xs[xs.length - 1], label: "Forecast →" }, endLabels: false,
      zero: isChange(smp.t), fmt: fm, tickFmt: tickFmt(smp),
      tipExtra: function (x) {
        var k = fcm.indexOf(x), r;
        if (k >= 0) return '<span style="color:var(--ink-3)">95%: ' + fm(f(c.fc.lo95[k])) + " to " + fm(f(c.fc.hi95[k])) + "</span>";
        if (inRange && (r = inRange[xs.indexOf(x)])) return '<span style="color:var(--ink-3)">Expected 95% range: ' + fm(r[0]) + " to " + fm(r[1]) + "</span>";
        return "";
      },
    });
    var notes = [];
    notes.push(smp.s.name + ", " + modesFor(smp.s).filter(function (m) { return m[0] === smp.t; })[0][1].toLowerCase() + (isChange(smp.t) ? "" : ", " + smp.unit) +
      ", " + mLabel(months[0]) + " to " + mLabel(months[n - 1]) + " (" + n + " months).");
    if (smp.t === "log") notes.push("Modeled in logs, drawn in levels: the forecast line is the median.");
    if (c.id === "reg" && h < +S.h) notes.push("The regression forecasts only as far as its lagged drivers are known.");
    if (c.id === "garch") notes.push("GARCH holds the expected change at its estimated mean, " + chgFmt(c.th.mu, smp.unit, 2) + " a month, so the blue line is flat by design. What it forecasts is the width of the range: the shaded blue band, which widens after big moves.");
    if (c.id === "ms") notes.push("The expected change blends the two regime averages by the chance of each, so the blue line only dips when the turbulent regime looks likely. The shaded blue band, the range the model expected, widens in those spells.");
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
    c.diag = { lb: lb, jb: jb, ad: ad };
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
    var oosBands = [];
    if (row && row.range) oosBands.push({ lo: ms.map(function (m, i) { return [m, i < row.range.length ? row.range[i][0] : null]; }), hi: ms.map(function (m, i) { return [m, i < row.range.length ? row.range[i][1] : null]; }), color: FC, opacity: 0.16 });
    $("oos-title").textContent = "One-month-ahead forecasts in the test window";
    $("oos-legend").innerHTML = series.map(function (s) { return '<li><i style="background:' + s.color + '"></i>' + esc(s.name) + "</li>"; }).join("") +
      (oosBands.length ? '<li><i class="band" style="background:' + FC + ';opacity:.35"></i>' + esc(row.label) + " 95% range</li>" : "");
    C.line($("oos"), { kind: "date", height: 220, label: "Test-window forecasts", series: series, bands: oosBands, endLabels: false, zero: isChange(smp.t), fmt: fm, tickFmt: tickFmt(smp) });
  }

  // ------------------------------------------------------------ plain-language reading
  function renderInterpret(c) {
    var smp = c.smp, id = c.id, th = c.th, name = smp.s.name, t = smp.t, u = smp.unit, items = [];
    var first = c.months[0], last = c.months[c.months.length - 1], n = c.months.length;
    var fC = function (v) { return chgFmt(v, u, Math.abs(v) < 10 ? 2 : 1); };
    var pr = function (p) { return p < 0.001 ? "p < 0.001" : "p = " + N(p, 3); };
    var sigw = function (p) { return p < 0.05 ? "" : ", though not significant"; };
    var price = smp.s.kind === "price" && (smp.s.src === "eia" || smp.s.src === "imf");

    // 1. what is being modeled
    var what = {
      level: name + " as published, in " + smp.s.unit + ".",
      log: "the logarithm of " + name + ", so the model thinks in percentage moves. The chart converts its numbers back to " + smp.s.unit + ".",
      chg: smp.s.kind === "rate" ? "the change in " + name + " from one month to the next, in " + (u === "pp" ? "percentage points" : "points") + "."
        : "the percentage change in " + name + " from one month to the next.",
      yoy: "the change in " + name + " from the same month a year earlier. Neighboring months share eleven of their twelve months, so this series moves slowly and its errors run together.",
    }[t];
    items.push(["What is being modeled", "The model works on " + what + " The sample runs from " + mLabel(first) + " to " + mLabel(last) + ", " + n + " months."]);

    // 2. what the model assumes, and what it found
    var found = "";
    if (id === "rw") found = "It assumes nothing about next month can be predicted: the best guess is this month's value, and every surprise is permanent. That is why its 95% range widens month after month. Every other model is scored against it.";
    else if (id === "mean") found = "It assumes each month is a fresh draw around the long-run average, " + (isChange(t) ? fC(th.mu) : vfmt(smp, true)(disp(smp)(th.mu))) + ", whatever happened recently. " +
      (isChange(t) ? "For changes it is the yardstick every other model has to beat." : "In levels it ignores where the series is now, so it is rarely a good forecast.");
    else if (id === "trend") {
      var b = th.b[1], tp = th.params[1].p;
      found = t === "log" ? "On a straight line, " + name + " " + (b >= 0 ? "grew" : "fell") + " about " + N(Math.abs(b) * 100, 2) + "% a month, " + N(Math.abs(b) * 1200, 1) + "% a year, over the sample (" + pr(tp) + ")."
        : "On a straight line, the series " + (b >= 0 ? "rose" : "fell") + " about " + sig(Math.abs(b), 3) + " " + u + " a month over the sample (" + pr(tp) + ").";
      found += " A straight line assumes that pace carries on and ignores cycles and shocks. On a series that wanders, it can look far more certain than it is.";
    } else if (id === "ar") {
      var S1 = th.phi.reduce(function (a, v) { return a + v; }, 0);
      found = "Each month is a weighted mix of the last " + th.p + " month" + (th.p > 1 ? "s" : "") + (th.chosenBy ? ", a number picked by AIC" : "") + ". The weights add up to " + N(S1, 2) + ". ";
      found += S1 >= 0.98 ? "<b>That is close to 1: surprises barely fade</b>, so the series behaves almost like a random walk and the forecast moves only slowly away from the latest value."
        : S1 > 0 ? "<b>A surprise loses half its effect in about " + N(Math.log(0.5) / Math.log(S1), 1) + " months</b>, so the series is pulled back toward its average."
        : "<b>The weights are negative: a rise tends to be followed by a fall</b>, a zigzag.";
    } else if (id === "arima") {
      found = th.d === 0 ? "It models the series directly. " : th.d === 1 ? "It models the month-to-month change and adds the changes back up, so the series has no fixed level to return to. " : "It models the change in the change. ";
      var nn = function (v) { return Math.abs(v) < 0.005 ? "0.00" : N(v, 2).replace("-", "−"); };
      var ph = th.p ? th.phi[0] : 0;
      if (th.p && th.d === 0) found += "The first AR term is " + nn(ph) + (Math.abs(ph) < 0.05 ? ": close to zero, so last month's value says little about this month's"
        : ph >= 0.8 ? ": <b>highly persistent</b>, a high month tends to be followed by another high month" + (ph < 1 ? ", and a surprise loses half its effect in about " + N(Math.log(0.5) / Math.log(ph), 1) + " months" : "")
        : ph > 0 ? ": departures from the average fade fairly quickly" : ": <b>a zigzag</b>, a high month tends to be followed by a low one") + sigw(th.params[0].p) + ". ";
      else if (th.p) found += "The first AR term is " + nn(ph) + (Math.abs(ph) < 0.05 ? ": close to zero, so last month's move says little about this month's"
        : ph > 0 ? ": <b>momentum</b>, a rise tends to be followed by a further rise" : ": <b>reversal</b>, a rise tends to be partly undone the next month") + sigw(th.params[0].p) + ". ";
      if (th.q) found += "The first MA term is " + nn(th.theta[0]) + (Math.abs(th.theta[0]) < 0.05 ? ": close to zero, so last month's surprise barely carries over"
        : th.theta[0] > 0 ? ": part of last month's surprise carries into this month" : ": part of last month's surprise is taken back") + sigw(th.params[th.p].p) + ". ";
      if (th.d === 1 && th.params.length > th.p + th.q) found += "On average it drifts " + (t === "log" ? (th.mu >= 0 ? "up " : "down ") + N(Math.abs(th.mu) * 100, 2) + "% a month" : fC(th.mu) + " a month") + ". ";
    } else if (id === "ets") {
      found = "It keeps a running level that leans toward each new month with weight α = " + N(th.a, 2) + ". " +
        (th.a > 0.8 ? "<b>That is high: the level jumps to almost every new value</b>, which is what a series close to a random walk calls for."
          : th.a < 0.3 ? "<b>That is low: the level moves slowly</b> and treats most monthly swings as noise." : "That is in between: each new month moves the level part of the way.") +
        (th.trend ? " The trend weight β = " + N(th.b, 2) + " sets how quickly the slope adapts." : "");
    } else if (id === "reg") {
      var drv = th.params.filter(function (q) { return q.name !== "Constant" && q.name !== "Own value last month"; });
      found = drv.map(function (q) {
        var dn = esc(q.name.replace(/, \d+ months? earlier$/, "")), ago = S.L + " month" + (+S.L > 1 ? "s" : "") + " earlier";
        return (isChange(t) ? "A bigger rise in " + dn + " " + ago + " went with a <b>" + (q.est >= 0 ? "bigger" : "smaller") + "</b> change in " + name
          : "When " + dn + " was higher " + ago + ", " + name + " tended to be <b>" + (q.est >= 0 ? "higher" : "lower") + "</b>") + " (" + pr(q.p) + (q.p < 0.05 ? "" : ", not significant") + ").";
      }).join(" ");
      var own = th.params.filter(function (q) { return q.name === "Own value last month"; })[0];
      if (own) found += " Its own value last month has a weight of " + N(own.est, 2) + (own.est > 0.9 ? ", so most of the forecast is simply last month carried forward." : ".");
      found += " Together they account for " + N(100 * th.r2, 0) + "% of the variation in the sample (R²).";
    } else if (id === "var") {
      found = th.granger.map(function (g) {
        return "Past values of " + esc(g.name) + " <b>" + (g.p < 0.05 ? "do" : "do not") + "</b> help forecast " + name + " (" + pr(g.p) + ").";
      }).join(" ") + " The " + name + " equation accounts for " + N(100 * th.r2, 0) + "% of the variation in the sample (R²). The impulse responses show how a surprise in each variable feeds through over the following months.";
    } else if (id === "garch") {
      var lr = th.persistence < 1 ? Math.sqrt(th.om / (1 - th.persistence)) : NaN, now = c.fc.sd[0];
      found = "Right now the model expects a typical move of about ±" + N(now, 1) + (u === "%" ? "%" : " " + u) + " next month" +
        (isFinite(lr) ? ", <b>" + (now > lr * 1.1 ? "above" : now < lr * 0.9 ? "below" : "close to") + "</b> its long-run ±" + N(lr, 1) + (u === "%" ? "%" : " " + u) : "") + ". " +
        (th.persistence >= 1 ? "α + β = " + N(th.persistence, 2) + ", so in this fit a jump in volatility never fades."
          : (th.persistence >= 0.8 ? "<b>Volatility comes in spells:</b> α + β = " : "Volatility does not linger here: α + β = ") + N(th.persistence, 2) +
            ", so a jump in volatility loses half its excess " + (Math.log(0.5) / Math.log(th.persistence) < 1 ? "within a month." : "in about " + N(Math.log(0.5) / Math.log(th.persistence), 1) + " months.")) +
        " Its forecast of the change itself is just the average; what it adds is the width of the range.";
    } else if (id === "ms") {
      var un = u === "%" ? "%" : " " + u, sd1 = Math.sqrt(th.sig2[0]), sd2 = Math.sqrt(th.sig2[1]), pm = E.models.ms.probs(c.y, th).smooth, pNow = pm[pm.length - 1][1];
      found = "It sorts the months into two regimes. Regime 1 averages " + fC(th.mu[0]) + " a month with a typical swing of ±" + N(sd1, 1) + un + "; regime 2 averages " + fC(th.mu[1]) +
        " with ±" + N(sd2, 1) + un + ". Spells of regime 1 last about " + N(th.duration[0], 1) + " months on average, spells of regime 2 about " + N(th.duration[1], 1) + ". " +
        "<b>It puts a " + Math.round(100 * pNow) + "% chance on regime 2 in " + mLabel(last) + ".</b> The regimes are found by the model, not named in advance: check the chart to see which episodes they pick out.";
    }
    items.push(["What the model found", found]);

    // 3. the forecast
    var h = c.fc.mean.length, i = h - 1, f = disp(smp), fm = vfmt(smp, true), when = mLabel(mKey(mIndex(last) + h)), fct;
    if (id === "garch" || id === "ms") fct = "Its 95% range for next month runs from " + fC(c.fc.lo95[0]) + " to " + fC(c.fc.hi95[0]) + ". Read the range, not the center: these models are about how much " + name + " moves, not which way.";
    else if (isChange(t)) {
      var lo = c.fc.lo95[0], hi = c.fc.hi95[0];
      fct = "Next month's best guess is " + fC(c.fc.mean[0]) + ", with a 95% range of " + fC(lo) + " to " + fC(hi) + ". " +
        (lo < 0 && hi > 0 ? "<b>The range includes zero, so the model cannot say whether " + name + " will rise or fall</b>, only how far it is likely to move." : "<b>Even the edge of the range is " + (lo >= 0 ? "above" : "below") + " zero</b>, so the model is fairly sure of the direction.");
    } else {
      var mid = f(c.fc.mean[i]), l95 = f(c.fc.lo95[i]), h95 = f(c.fc.hi95[i]), latest = f(c.y[c.y.length - 1]);
      var rate = smp.s.kind === "rate", pts = rate ? (smp.s.unit === "%" ? " percentage points" : " points") : "";
      var below = rate ? mid - l95 : (1 - l95 / mid) * 100, above = rate ? h95 - mid : (h95 / mid - 1) * 100, chg = rate ? mid - latest : (mid / latest - 1) * 100;
      var near = rate ? Math.abs(chg) < 0.05 : Math.abs(chg) < 0.5;
      fct = "Best guess for " + when + ": " + fm(mid) + ", " + (near ? "about where it is now" : (chg > 0 ? "up " : "down ") + N(Math.abs(chg), rate ? 2 : 1) + (rate ? pts : "%") + " from the latest " + fm(latest)) + ". " +
        "The 95% range, " + fm(l95) + " to " + fm(h95) + ", runs <b>from " + (rate ? N(below, 2) + pts : N(below, 0) + "%") + " below to " + (rate ? N(above, 2) + pts : N(above, 0) + "%") + " above the best guess</b>: if the model is right, 19 times out of 20 the value lands inside it. " +
        "Uncertainty grows with the horizon, so the range for " + when + " is wider than for next month.";
    }
    items.push(["The forecast in plain terms", fct]);

    // 4. did it beat the yardstick?
    var cmp = c.cmp, bname = cmp.bench === "mean" ? "assuming the average change" : "assuming no change";
    if (!cmp.nTest) items.push(["Did it beat the simple yardstick?", "The sample is too short to hold back months for a test. Pick an earlier start."]);
    else {
      var row = cmp.rows.filter(function (r) { return r.id === id; })[0], txt = "";
      var winners = cmp.rows.filter(function (r) { return r.rel !== undefined && r.rel < 0 && r.dm && r.dm.p < 0.05; });
      if (!row || row.rmse === undefined) txt = "This model could not be tested here (" + (row ? row.off : "no result") + ").";
      else if (id === cmp.bench) txt = "This is the yardstick itself: " + bname + ".";
      else if (row.rel < 0 && row.dm && row.dm.p < 0.05) txt = "<b>Yes.</b> On the last " + row.nT + " months, which it never saw, its one-month-ahead forecasts were " + N(-row.rel, 1) + "% more accurate than " + bname + ", and a gap that size is unlikely to be luck.";
      else if (Math.abs(row.rel) < 1) txt = "<b>No better.</b> Its accuracy on the last " + row.nT + " months was within 1% of " + bname + (id === "ets" && th.a > 0.95 ? ": with α near 1, smoothing is the random walk in disguise." : ".");
      else if (row.rel < 0) txt = "<b>Barely.</b> It was " + N(-row.rel, 1) + "% more accurate than " + bname + " on the last " + row.nT + " months, but a gap that size could easily be luck.";
      else txt = "<b>No.</b> It was " + N(row.rel, 1) + "% less accurate than " + bname + " on the last " + row.nT + " months. For this series and period, the simple yardstick is the better forecast.";
      var others = winners.filter(function (r) { return r.id !== id; });
      if (!winners.length) txt += " No model on this page beat the yardstick by more than luck would allow. " +
        (price ? "For a traded price that is normal: if past prices reliably predicted next month, traders would already have acted on it, and the pattern would disappear." : "The series' own past says little about next month beyond what the yardstick already uses.");
      else if (others.length) txt += (id === cmp.bench ? " Models that beat it by more than luck: " : " Other models that beat the yardstick by more than luck: ") + others.map(function (r) { return esc(r.label) + " (" + N(-r.rel, 1) + "%)"; }).join(", ") + ".";
      var ls = cmp.rows.filter(function (r) { return r.ls !== undefined; }).sort(function (a, b) { return b.ls - a.ls; })[0];
      if (ls && ls.id === id && id !== cmp.bench) txt += " It also has the best log score, so it gets the width of its range right more often than the others: useful if you care about risk, not only the central guess.";
      items.push(["Did it beat the simple yardstick?", txt]);
    }

    // 5. diagnostics
    var d = c.diag || {}, dx = [];
    if (d.lb) dx.push(d.lb.p < 0.05 ? "<b>Its errors still follow a pattern</b> (Ljung–Box " + pr(d.lb.p) + "): something predictable is left over, so more lags or another model may do better."
      : "Its errors look like noise (Ljung–Box " + pr(d.lb.p) + "): it has used what the series' own past can tell it.");
    if (d.jb) dx.push(d.jb.p >= 0.05 ? "Its surprises are roughly bell-shaped, so the 95% range can be taken at face value."
      : d.jb.kurt > 3.5 ? "<b>Big surprises are more common than a bell curve allows</b> (kurtosis " + N(d.jb.kurt, 1) + " against 3 for a bell curve), so the 95% range is probably too narrow in turbulent months" + (MODEL[id].ret ? ", even after the model lets volatility change" : "") + "."
      : "<b>Its surprises are lopsided or flatter than a bell curve</b> (skew " + N(d.jb.skew, 2).replace("-", "−") + ", kurtosis " + N(d.jb.kurt, 1) + "), so treat the 95% range as approximate.");
    if (d.ad) {
      var stat = d.ad.p < 0.05;
      dx.push(!isChange(t) ? (stat ? "The series tends to return to a stable average (ADF " + pr(d.ad.p) + "), so modeling it in levels is reasonable."
          : "<b>The series has no fixed average to return to</b> (ADF " + pr(d.ad.p) + "). Models in levels can look precise and mislead; a random walk, ARIMA with d = 1, or a change transform is safer" +
            (id === "rw" || (id === "arima" && th.d >= 1) ? ", and this model already works that way." : "."))
        : (stat ? "In changes the series is stable (ADF " + pr(d.ad.p) + "), which is what these models assume." : "Even its changes wander (ADF " + pr(d.ad.p) + "), so treat the results with extra caution."));
    }
    items.push(["Is the model missing something?", dx.join(" ")]);

    // 6. inference
    var can = "how predictable " + name + " has been with this model since " + mLabel(first) + ", and a plausible range for the next " + h + " month" + (h > 1 ? "s" : "") + " if that period is a fair guide";
    if (id === "reg" || id === "var") can += ", and whether the drivers carried information ahead of time";
    var cannot = "why " + name + " moves: a forecasting model finds patterns, not causes.";
    if (id === "reg" || id === "var") cannot += " A driver that helps forecast may not cause the move; both can respond to something else. Granger tests are about prediction, not causation.";
    cannot += " The ranges also leave out the chance that the model itself is wrong, or that a shock unlike anything in the sample arrives.";
    if (h > 1) cannot += " The test scores one-month-ahead forecasts only, so the " + h + "-month forecast is less tested than it looks.";
    items.push(["What you can and cannot infer", "<b>You can infer</b> " + can + ". <b>You cannot infer</b> " + cannot]);

    $("interp").innerHTML = items.map(function (it) { return "<dt>" + it[0] + "</dt><dd>" + it[1] + "</dd>"; }).join("");
  }

  // ------------------------------------------------------------ difference-in-differences
  function didOpts() {
    var s = BY[S.s], cur = S.cmp;
    var ex = '<label class="ex">Example <select data-ex="1"><option value="">Pick one…</option>' + DID_EX.map(function (x) {
      var on = x.s === S.s && x.cmp === S.cmp && x.ev === S.ev;
      return '<option value="' + x.id + '"' + (on ? " selected" : "") + ">" + esc(x.label) + "</option>";
    }).join("") + "</select></label>";
    var cmp = '<label>Compared with <select data-opt="cmp">';
    D.sources.forEach(function (src) {
      var list = D.series.filter(function (x) { return x.src === src.id && x.id !== S.s && x.kind === s.kind; });
      if (!list.length) return;
      cmp += '<optgroup label="' + esc(src.name) + '">' + list.map(function (x) {
        return '<option value="' + x.id + '"' + (x.id === cur ? " selected" : "") + ">" + esc(x.name) + "</option>";
      }).join("") + "</optgroup>";
    });
    cmp += "</select></label>";
    var last = mKey(mIndex(s.start) + s.v.length - 1);
    var ev = '<label>Event month <input type="month" data-opt="ev" value="' + esc(S.ev) + '" min="' + mKey(mIndex(s.start) + 13) + '" max="' + last + '"></label>';
    return ex + cmp + ev + sel("win", "Months each side", [12, 24, 36, 60], S.win) + chk("gt", "Let the gap trend", S.gt);
  }
  function pickComparison(s) {
    var same = D.series.filter(function (x) { return x.id !== s.id && x.kind === s.kind; });
    return (same.filter(function (x) { return x.src === s.src; })[0] || same[0]).id;
  }

  function computeDid() {
    var t0 = performance.now(), notes = [];
    $("cmp-block").hidden = true; $("view").hidden = true;
    var s = BY[S.s];
    if (!BY[S.cmp] || S.cmp === S.s || BY[S.cmp].kind !== s.kind) { S.cmp = pickComparison(s); writeHash(); renderControls(); }
    var c = BY[S.cmp], t = modeOf(s, S.t);
    if (t === "level" && s.unit !== c.unit) {
      S.t = "log"; t = "log"; writeHash(); renderControls();
      notes.push("switched to log levels: the two series are in different units, so their gap is compared in percent");
    }
    var A = transform(s, t), B = transform(c, t);
    var m0 = Math.max(A.m[0], B.m[0]), m1 = Math.min(A.m[A.m.length - 1], B.m[B.m.length - 1]), yT = [], yC = [];
    for (var m = m0; m <= m1; m++) { yT.push(A.v[m - A.m[0]]); yC.push(B.v[m - B.m[0]]); }
    var e = /^\d{4}-\d{2}$/.test(S.ev) ? mIndex(S.ev) : NaN;
    if (!isFinite(e) || e - m0 < 12 || m1 - e < 2) {
      $("out").hidden = true;
      $("status").textContent = "Pick an event month with at least 12 months of data for both series before it and 3 after: between " + mLabel(mKey(m0 + 12)) + " and " + mLabel(mKey(m1 - 2)) + ".";
      return;
    }
    var r = E.did(yT, yC, e - m0, +S.win, +S.win, { trend: !!+S.gt });
    var ctx = { s: s, c: c, t: t, r: r, m0: m0, e: e, sc: t === "log" ? 100 : 1, unit: t === "log" ? "%" : unitOf(s, t) };
    ctx.month = function (row) { return mKey(m0 + row.i); };
    $("out").hidden = false;
    didHeadline(ctx); didMain(ctx); didExtra(ctx); didEstimates(ctx); didStats(ctx); didInterpret(ctx);
    if (r.nPre < +S.win) notes.push("only " + r.nPre + " months before the event are available");
    if (r.nPost < +S.win) notes.push("only " + r.nPost + " months from the event are available so far");
    if (A.filled + B.filled) notes.push((A.filled + B.filled) + " missing month" + (A.filled + B.filled > 1 ? "s" : "") + " filled by interpolation");
    $("status").textContent = (notes.length ? "Note: " + notes.join("; ") + ". " : "") + "Fitted in " + Math.round(performance.now() - t0) + " ms.";
  }

  // an effect or a gap in display units: percent for log levels, the series' own units otherwise
  function dFmt(c, v, signed) {
    var x = v * c.sc, sign = signed === false ? "" : x > 0 ? "+" : x < 0 ? "−" : "", a = Math.abs(x);
    if (c.t === "level" && c.s.kind === "price") return sign + money(a, c.unit, true);
    var dd = a < 1 ? 2 : a < 100 ? 1 : 0;
    if (isChange(c.t) && c.unit === "%") return sign + N(a, dd) + " pp"; // a gap between two growth rates is in percentage points
    return sign + N(a, dd) + (c.unit === "%" ? "%" : " " + c.unit);
  }
  // in text, log effects become exact percent changes; charts and the table stay in log points × 100
  function pFmt(c, v, signed) {
    if (c.t !== "log") return dFmt(c, v, signed);
    var x = (Math.exp(v) - 1) * 100, a = Math.abs(x), sign = signed === false ? "" : x > 0 ? "+" : x < 0 ? "−" : "";
    return sign + N(a, a < 1 ? 2 : a < 100 ? 1 : 0) + "%";
  }
  function cFmt(c, v) { // v already in display units (log points × 100 for logs)
    if (c.t !== "log") return dFmt(c, v / c.sc);
    return (v > 0 ? "+" : v < 0 ? "−" : "") + N(Math.abs(v), Math.abs(v) < 10 ? 1 : 0) + " pts";
  }
  function tFmt(c, v, signed) { return c.t === "log" ? N(v * 100, 2).replace("-", "−") : dFmt(c, v, signed); }
  function evLabel(c) {
    var ex = DID_EX.filter(function (x) { return x.s === S.s && x.cmp === S.cmp && x.ev === S.ev; })[0];
    return ex ? ex.label.split(":")[0] : mLabel(mKey(c.e));
  }
  function pq(p) { return !isFinite(p) ? "p = –" : p < 0.001 ? "p < 0.001" : "p = " + N(p, 3); }
  function trendsOk(r) { return r.pretrend.p >= 0.05; }

  function didHeadline(c) {
    var r = c.r, T = c.s.name, Cn = c.c.name, when = mLabel(mKey(c.e)), txt;
    if (c.t === "log") {
      var pct = (Math.exp(r.est) - 1) * 100, lo = (Math.exp(r.lo) - 1) * 100, hi = (Math.exp(r.hi) - 1) * 100;
      txt = "From " + when + ", " + T + " ran " + N(Math.abs(pct), 1) + "% " + (pct >= 0 ? "higher" : "lower") + " relative to " + Cn +
        (r.trend ? " than the gap's pre-event trend implied" : " than in the " + r.nPre + " months before") + " (95% range " + chgFmt(lo, "%", 1) + " to " + chgFmt(hi, "%", 1) + ").";
    } else {
      txt = "From " + when + ", " + T + " moved " + pFmt(c, r.est) + " relative to " + Cn + (isChange(c.t) ? " a month on average" : " on average") +
        ", against " + (r.trend ? "the gap's pre-event trend" : "the gap in the " + r.nPre + " months before") + " (95% range " + pFmt(c, r.lo) + " to " + pFmt(c, r.hi) + ").";
    }
    $("headline").textContent = txt;
    var pt = r.pretrend, sub = r.p < 0.05 ? "A shift that size is unlikely to be chance (" + pq(r.p) + "). " : "A shift that size could be chance (" + pq(r.p) + "). ";
    if (r.trend) sub += "The model lets the gap keep the trend it had, so the effect is the break from that line.";
    else sub += trendsOk(r) ? "Before the event the gap held roughly steady (drift " + pFmt(c, pt.slope) + " a month, " + pq(pt.p) + "), which is what the method needs."
      : "But before the event the gap was already moving " + pFmt(c, pt.slope) + " a month (" + pq(pt.p) + "), so the trends weren’t parallel: try “Let the gap trend”.";
    $("subline").textContent = sub;
  }

  function didMain(c) {
    var r = c.r, pre = r.rows.filter(function (x) { return !x.post; });
    var mT = E.mean(pre.map(function (x) { return x.yT; })), mC = E.mean(pre.map(function (x) { return x.yC; }));
    var pts = function (key, base) { return r.rows.map(function (x) { return [c.month(x), (x[key] - base) * c.sc]; }); };
    $("legend").innerHTML = '<li><i style="background:' + FIT + '"></i>' + esc(c.s.name) + '</li><li><i style="background:' + FC + '"></i>' + esc(c.c.name) + " (comparison)</li>";
    var fm = function (v) { return cFmt(c, v); };
    C.line($("main"), {
      kind: "date", height: 300, label: c.s.name + " and " + c.c.name + " around " + mLabel(mKey(c.e)), endLabels: false, zero: true,
      series: [{ name: c.s.name, color: FIT, points: pts("yT", mT) }, { name: c.c.name, color: FC, points: pts("yC", mC) }],
      marker: { x: mKey(c.e), label: "Event" }, fmt: fm, tickFmt: function (v) { return N(v, Math.abs(v) >= 10 || v % 1 === 0 ? 0 : 1).replace("-", "−"); },
    });
    $("main-note").textContent = "Each series as a change from its own average in the " + r.nPre + " months before " + mLabel(mKey(c.e)) +
      (c.t === "log" ? ", in log points × 100 (close to percent for small moves)" : isChange(c.t) ? ", in " + (c.unit === "%" ? "percentage points" : c.unit) + " of " + (c.t === "yoy" ? "year-over-year" : "monthly") + " change" : ", in " + c.unit) +
      ". Before the event the two lines should move together. After it, the average distance between them is the estimated effect" +
      (r.trend ? ", before allowing for the gap's trend; the chart below measures from the trend line." : ".");
  }

  function didExtra(c) {
    var r = c.r, band = E.Z95 * r.preSd * c.sc;
    var xs = r.rows.map(function (x) { return String(x.k); });
    var pts = r.rows.map(function (x, j) { return [String(x.k), r.dev[j] * c.sc]; });
    $("extra").hidden = false; $("granger").innerHTML = "";
    $("extra-title").textContent = "The gap, month by month, against what it would have been";
    $("extra-read").textContent = "The gap between the two series minus " + (r.trend ? "its trend line" : "its average") + " before the event. Before the event the points should stay inside the shaded band, the range the gap moved in then; after it, they show the effect building or fading. " +
      "A placebo event " + Math.abs(r.placebo.k) + " months before the real one finds " + pFmt(c, r.placebo.est) + " (" + pq(r.placebo.p) + ")" + (r.placebo.p < 0.05 ? ", an effect where there should be none." : ", nothing beyond chance, as it should.");
    $("extra-legend").innerHTML = '<li><i style="background:' + FIT + '"></i>Gap minus ' + (r.trend ? "pre-event trend" : "pre-event average") + '</li><li><i class="band" style="background:' + RW + ';opacity:.35"></i>95% of pre-event months</li>';
    C.line($("extra-chart"), {
      kind: "cat", height: 220, label: "Event study: the gap relative to its pre-event level, by month from the event", endLabels: false, zero: true,
      series: [{ name: "Gap", color: FIT, points: pts }],
      bands: [{ lo: xs.map(function (x) { return [x, -band]; }), hi: xs.map(function (x) { return [x, band]; }), color: RW, opacity: 0.18 }],
      marker: { x: "0", label: "Event" }, fmt: function (v) { return cFmt(c, v); }, xFmt: function (x) { return x.replace("-", "−"); }, tickFmt: function (v) { return N(v, Math.abs(v) >= 10 || v % 1 === 0 ? 0 : 1).replace("-", "−"); },
      tipX: function (x) { var k = +x; return k === 0 ? "Event month" : Math.abs(k) + " month" + (Math.abs(k) > 1 ? "s" : "") + (k < 0 ? " before" : " after"); },
    });
  }

  function didEstimates(c) {
    var r = c.r, t = $("est");
    t.tHead.innerHTML = '<tr><th scope="col">Parameter</th><th scope="col">Estimate</th><th scope="col">Std. error</th><th scope="col">t</th><th scope="col">p</th></tr>';
    t.tBodies[0].innerHTML = r.params.map(function (p) {
      var isEff = /^Effect/.test(p.name);
      return '<tr><th scope="row" style="font-weight:' + (isEff ? 700 : 400) + '">' + esc(p.name) + "</th><td>" + tFmt(c, p.est) + "</td><td>" + tFmt(c, p.se, false) + "</td><td>" +
        N(p.t, 2).replace("-", "−") + "</td><td" + (p.p < 0.05 ? ' class="sig"' : "") + ">" + pfmt(p.p) + "</td></tr>";
    }).join("");
    $("est-lede").textContent = "Least squares on the monthly gap, " + c.s.name + " minus " + c.c.name + ", on a constant" + (r.trend ? ", months from the event" : "") +
      " and an after-the-event indicator. Newey–West standard errors with " + r.hacLags + " lags." + (c.t === "log" ? " In log points × 100: close to percent for small effects, smaller than the percent change for big ones." : "");
    $("est-note").textContent = "Bold p-values are below 0.05. With two series, this equals a two-way fixed-effects regression with series and month effects.";
  }

  function didStats(c) {
    var r = c.r, lb = r.resid.length > 30 ? E.ljungBox(r.resid, 12, 0) : null;
    var rows = [
      ["Months used", r.nPre + " before, " + r.nPost + " from the event", mLabel(c.month(r.rows[0])) + " to " + mLabel(c.month(r.rows[r.rows.length - 1]))],
      ["R²", N(r.r2, 3)],
      ["Pre-event drift in the gap", pFmt(c, r.pretrend.slope) + " a month, " + pq(r.pretrend.p), trendsOk(r) ? "consistent with parallel trends" : "trends not parallel before the event"],
      ["Placebo event, " + Math.abs(r.placebo.k) + " months early", pFmt(c, r.placebo.est) + ", " + pq(r.placebo.p), r.placebo.p < 0.05 ? "finds an effect where there should be none" : "no effect, as it should"],
      ["Residual standard deviation", c.t === "log" ? N(Math.sqrt(r.s2) * 100, 1) + " log points × 100" : dFmt(c, Math.sqrt(r.s2), false)],
    ];
    if (lb) rows.push(["Ljung–Box, 12 lags", pq(lb.p), lb.p < 0.05 ? "autocorrelated, which the Newey–West errors allow for" : "no autocorrelation detected"]);
    $("stats").innerHTML = rows.map(function (x) { return "<dt>" + x[0] + "</dt><dd>" + x[1] + (x[2] ? "<small>" + x[2] + "</small>" : "") + "</dd>"; }).join("");
    var ac = E.acf(r.resid, 24), b = 1.96 / Math.sqrt(r.resid.length), out = ac.filter(function (v) { return Math.abs(v) > b; }).length;
    $("acf-read").textContent = "Residuals of the gap regression. " + out + " of 24 lags outside ±" + N(b, 2) + " (5% band). Monthly gaps usually carry over from month to month; the standard errors allow for it.";
    C.bars($("acf"), {
      height: 130, label: "Residual autocorrelation by lag", fmt: function (v) { return N(v, 2).replace("-", "−"); },
      points: ac.map(function (v, i) { return [String(i + 1), v, Math.abs(v) > b ? "" : "within band"]; }), xFmt: function (x) { return x; },
    });
  }

  function didInterpret(c) {
    var r = c.r, T = c.s.name, Cn = c.c.name, when = mLabel(mKey(c.e)), mm = r.means, items = [];
    var what = c.t === "log" ? "the logarithm of each price, so the gap between them is a percentage"
      : c.t === "level" ? "each series as published, in " + c.unit + ", so the gap is in those units"
      : "each series' " + (c.t === "yoy" ? "change from a year earlier" : "change from the month before") + ", so the effect is on its pace of change";
    items.push(["What is being compared", "The event: " + esc(evLabel(c)) + ". " + T + " is the series it should affect; " + Cn + " is the comparison it should leave alone. The model uses " + what +
      ". It compares the " + r.nPre + " months before " + when + " with the " + r.nPost + " months from it."]);
    var gapTxt = function (g) {
      if (c.t !== "log") return pFmt(c, g);
      var p = (Math.exp(g) - 1) * 100; return N(Math.abs(p), 1) + "% " + (p >= 0 ? "above" : "below") + " " + Cn;
    };
    var sameUnit = c.s.unit === c.c.unit || c.t !== "log";
    if (!sameUnit) items.push(["What the model found", T + " and " + Cn + " are priced in different units (" + c.s.unit + " and " + c.c.unit + "), so the size of the gap between them means nothing on its own; what matters is how it changed. " +
      "<b>From " + when + " the gap moved " + pFmt(c, r.est) + " in " + T + "’s favor" + (r.est < 0 ? " (that is, against it)" : "") + ", the difference-in-differences estimate of the event's effect</b>" + (r.trend ? ", measured against the trend the gap was already on" : "") + ". It only means that if the checks below hold."]);
    else items.push(["What the model found", "Before the event " + T + " averaged " + gapTxt(mm.preGap) + (c.t === "log" ? "" : " relative to " + Cn) + "; from " + when + " it averaged " + gapTxt(mm.postGap) +
      (c.t === "log" ? "" : " relative to " + Cn) + ". <b>The change in that gap, " + pFmt(c, r.est) + ", is the difference-in-differences estimate of the event's effect on " + T + "</b>" +
      (r.trend ? ", measured against the trend the gap was already on" : "") + ". It only means that if the checks below hold."]);
    var pt = r.pretrend, pl = r.placebo;
    items.push(["Were the trends parallel before?", (trendsOk(r) ? "Before the event the gap drifted " + pFmt(c, pt.slope) + " a month, which is not distinguishable from zero (" + pq(pt.p) + "). <b>That supports the key assumption</b>: without the event, the two would have kept moving together."
      : "<b>No.</b> The gap was already moving " + pFmt(c, pt.slope) + " a month before the event (" + pq(pt.p) + "), so part of what looks like an effect may be that drift carrying on." +
        (r.trend ? " The model is allowing for it, which helps if the drift was a straight line." : " Turn on “Let the gap trend” to measure the effect against that line instead.")) +
      " A placebo event " + Math.abs(pl.k) + " months early " + (pl.p < 0.05 ? "<b>finds an “effect” of " + pFmt(c, pl.est) + " (" + pq(pl.p) + ") where there should be none</b>, a warning that the gap moves this much on its own."
        : "finds nothing beyond chance (" + pFmt(c, pl.est) + ", " + pq(pl.p) + "), as it should.")]);
    items.push(["Is it bigger than chance?", (r.p < 0.05 ? "<b>Yes, at the 5% level</b> (" + pq(r.p) + "; 95% range " + pFmt(c, r.lo) + " to " + pFmt(c, r.hi) + ")."
      : "<b>Not at the 5% level</b> (" + pq(r.p) + "; the 95% range, " + pFmt(c, r.lo) + " to " + pFmt(c, r.hi) + ", includes zero).") +
      " With one series and one comparison, the standard errors only capture month-to-month noise in the gap. They can’t capture the chance that something else hit one series and not the other, so treat the range as a lower bound on the uncertainty."]);
    items.push(["What you can and cannot infer", "<b>You can infer</b> how much the gap between " + T + " and " + Cn + " changed after " + when + ", and whether that change stands out from how the gap moved before. " +
      "<b>You can read it as the event's effect only if</b> the two series would otherwise have moved in parallel, nothing else hit one of them but not the other at the same time, and the event left " + Cn + " alone. " +
      "If the event moved " + Cn + " too, in the same direction, the estimate understates the effect. <b>You cannot infer</b> what would happen after another event, or that the effect lasts beyond the months shown."]);
    $("interp").innerHTML = items.map(function (it) { return "<dt>" + it[0] + "</dt><dd>" + it[1] + "</dd>"; }).join("");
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
    else if (el.dataset.ex !== undefined) {
      var ex = DID_EX.filter(function (x) { return x.id === el.value; })[0];
      if (ex) { S.s = ex.s; S.cmp = ex.cmp; S.ev = ex.ev; S.t = ex.t; S.win = ex.win; S.gt = ex.gt; run(); }
    }
    else if (el.dataset.opt === "cmp" || el.dataset.opt === "ev") {
      if (el.dataset.opt === "ev" && !/^\d{4}-\d{2}$/.test(el.value)) return;
      S[el.dataset.opt] = el.value; run();
    }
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
