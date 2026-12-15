/* Event-study engine for /econometrics/events/. No dependencies, no DOM: the page
   (events.js) draws what this computes, and reference.py checks it from Python.

   For each firm a market model r = a + b·m is fitted by least squares on its
   home-market index over an estimation window that ends where the event window
   starts (day -10), so the two never overlap. Abnormal returns are the firm's return
   minus the model's prediction; days are counted in each firm's own trading days,
   with day 0 the first trading day on or after the event date. */
(function (global) {
  "use strict";

  var PRE = 10, POST = 20;                 // event window: days -10 to +20
  var WINDOWS = [[-1, 1], [0, 1], [0, 5], [-5, 5], [0, 10], [-10, 10], [0, 20]];
  var TRIM = 0.10;                         // trimmed mean: 10% off each tail
  var PLACEBO_FROM = "2022-03-01", PLACEBO_TO = "2026-05-01", PLACEBO_GAP = 45;

  /* ---------- distributions ---------- */
  function lgamma(x) {
    var g = 7, c = [0.99999999999980993, 676.5203681218851, -1259.1392167224028, 771.32342877765313,
      -176.61503916999185, 12.507343278686905, -0.13857109526572012, 9.9843695780195716e-6, 1.5056327351493116e-7];
    if (x < 0.5) return Math.log(Math.PI / Math.sin(Math.PI * x)) - lgamma(1 - x);
    x -= 1;
    var a = c[0], t = x + g + 0.5;
    for (var i = 1; i < 9; i++) a += c[i] / (x + i);
    return 0.5 * Math.log(2 * Math.PI) + (x + 0.5) * Math.log(t) - t + Math.log(a);
  }
  function betacf(a, b, x) {
    var qab = a + b, qap = a + 1, qam = a - 1, c = 1, d = 1 - qab * x / qap;
    if (Math.abs(d) < 1e-300) d = 1e-300;
    d = 1 / d;
    var h = d;
    for (var m = 1; m <= 300; m++) {
      var m2 = 2 * m, aa = m * (b - m) * x / ((qam + m2) * (a + m2));
      d = 1 + aa * d; if (Math.abs(d) < 1e-300) d = 1e-300;
      c = 1 + aa / c; if (Math.abs(c) < 1e-300) c = 1e-300;
      d = 1 / d; h *= d * c;
      aa = -(a + m) * (qab + m) * x / ((a + m2) * (qap + m2));
      d = 1 + aa * d; if (Math.abs(d) < 1e-300) d = 1e-300;
      c = 1 + aa / c; if (Math.abs(c) < 1e-300) c = 1e-300;
      d = 1 / d;
      var del = d * c;
      h *= del;
      if (Math.abs(del - 1) < 1e-14) break;
    }
    return h;
  }
  function ibeta(x, a, b) {          // regularized incomplete beta I_x(a, b)
    if (x <= 0) return 0;
    if (x >= 1) return 1;
    var bt = Math.exp(lgamma(a + b) - lgamma(a) - lgamma(b) + a * Math.log(x) + b * Math.log(1 - x));
    return x < (a + 1) / (a + b + 2) ? bt * betacf(a, b, x) / a : 1 - bt * betacf(b, a, 1 - x) / b;
  }
  function tTwoSided(t, df) {        // P(|T| >= |t|)
    if (!isFinite(t)) return isNaN(t) ? NaN : 0;
    return ibeta(df / (df + t * t), df / 2, 0.5);
  }
  function normTwoSided(z) {         // P(|Z| >= |z|), via erfc
    var x = Math.abs(z) / Math.SQRT2, t = 1 / (1 + 0.5 * x);
    var y = t * Math.exp(-x * x - 1.26551223 + t * (1.00002368 + t * (0.37409196 + t * (0.09678418 +
      t * (-0.18628806 + t * (0.27886807 + t * (-1.13520398 + t * (1.48851587 + t * (-0.82215223 + t * 0.17087277)))))))));
    return y;                          // erfc(x) = P(|Z| >= |z|); accurate to about 1e-7
  }

  /* ---------- cross-sectional statistics ---------- */
  function sorted(v) { return v.slice().sort(function (a, b) { return a - b; }); }
  function meanOf(v) { var s = 0; for (var i = 0; i < v.length; i++) s += v[i]; return s / v.length; }
  function varOf(v, m) { var s = 0; for (var i = 0; i < v.length; i++) s += (v[i] - m) * (v[i] - m); return s / (v.length - 1); }
  function median(v) { var s = sorted(v), n = s.length; return n % 2 ? s[(n - 1) / 2] : (s[n / 2 - 1] + s[n / 2]) / 2; }
  function quantile(s, q) {         // s sorted; linear interpolation, as numpy's default
    var h = (s.length - 1) * q, lo = Math.floor(h);
    return lo + 1 < s.length ? s[lo] + (h - lo) * (s[lo + 1] - s[lo]) : s[lo];
  }

  function yuen(v) {                 // one-sample Yuen test of the trimmed mean against 0
    var s = sorted(v), n = s.length, g = Math.floor(TRIM * n), h = n - 2 * g;
    var tm = meanOf(s.slice(g, n - g));
    var w = s.map(function (x, i) { return i < g ? s[g] : i >= n - g ? s[n - g - 1] : x; });
    var sw2 = varOf(w, meanOf(w));
    var se = Math.sqrt((n - 1) * sw2 / (h * (h - 1)));
    return { tmean: tm, p: tTwoSided(tm / se, h - 1) };
  }

  function wilcoxon(v) {             // signed-rank test, normal approximation, zeros dropped
    var a = v.filter(function (x) { return x !== 0; }), n = a.length;
    if (n < 2) return NaN;
    var idx = a.map(function (x, i) { return i; }).sort(function (i, j) { return Math.abs(a[i]) - Math.abs(a[j]); });
    var ranks = new Array(n), ties = 0;
    for (var i = 0; i < n;) {
      var j = i;
      while (j + 1 < n && Math.abs(a[idx[j + 1]]) === Math.abs(a[idx[i]])) j++;
      var r = (i + j) / 2 + 1, t = j - i + 1;
      for (var k = i; k <= j; k++) ranks[idx[k]] = r;
      if (t > 1) ties += t * t * t - t;
      i = j + 1;
    }
    var wp = 0;
    for (i = 0; i < n; i++) if (a[i] > 0) wp += ranks[i];
    var mn = n * (n + 1) / 4, sd = Math.sqrt(n * (n + 1) * (2 * n + 1) / 24 - ties / 48);
    var T = Math.min(wp, n * (n + 1) / 2 - wp);
    var d = T > mn ? 0.5 : T < mn ? -0.5 : 0;
    return normTwoSided((T - mn - d) / sd);
  }

  function summary(v) {
    var n = v.length, m = meanOf(v), se = Math.sqrt(varOf(v, m) / n), y = yuen(v);
    var pos = v.filter(function (x) { return x > 0; }).length / n;
    return { n: n, mean: m, se: se, p: tTwoSided(m / se, n - 1), tmean: y.tmean, p_tmean: y.p,
             median: median(v), p_median: wilcoxon(v), pos: pos };
  }

  /* ---------- data ---------- */
  function ord(day) { var p = day.split("-"); return Date.UTC(+p[0], +p[1] - 1, +p[2]) / 864e5; }
  function lowerBound(arr, x) { var lo = 0, hi = arr.length; while (lo < hi) { var mid = (lo + hi) >> 1; if (arr[mid] < x) lo = mid + 1; else hi = mid; } return lo; }

  /* data.json -> firms with their own trading days and prefix sums */
  function prepare(data) {
    var days = data.days, ords = days.map(ord);
    var firms = data.firms.map(function (f) {
      var ix = data.indexes[f.ix].r, pos = [], y = [], x = [];
      for (var i = 0; i < f.r.length; i++) {
        if (f.r[i] === null || ix[i] === null) continue;
        pos.push(i); y.push(f.r[i] / 1e4); x.push(ix[i] / 1e4);
      }
      var n = pos.length, cx = new Float64Array(n + 1), cy = new Float64Array(n + 1),
          cxx = new Float64Array(n + 1), cxy = new Float64Array(n + 1), od = new Float64Array(n);
      for (i = 0; i < n; i++) {
        cx[i + 1] = cx[i] + x[i]; cy[i + 1] = cy[i] + y[i];
        cxx[i + 1] = cxx[i] + x[i] * x[i]; cxy[i + 1] = cxy[i] + x[i] * y[i];
        od[i] = ords[pos[i]];
      }
      return { s: f.s, n: f.n, u: f.u, c: f.c, cn: f.cn, reg: f.reg, seg: f.seg || null, ix: f.ix,
               pos: pos, y: y, x: x, cx: cx, cy: cy, cxx: cxx, cxy: cxy, od: od };
    });
    return { days: days, ords: ords, firms: firms, events: data.events, indexes: data.indexes, built: data.built };
  }

  /* Day-0 position in the firm's own days, or -1 if it can't be used on this date. */
  function setup(D, F, target, L) {
    var k0 = lowerBound(F.pos, target), n = F.pos.length, lo = k0 - PRE - L;
    if (lo < 0 || k0 + POST >= n) return -1;
    // No long trading halts: at most 1.75 calendar days per trading day in the
    // estimation window (a year of 250 days is about 365), 60 days for the event window.
    if (F.od[k0 - PRE - 1] - F.od[lo] > 1.75 * L || F.od[k0 + POST] - F.od[k0 - PRE] > 60) return -1;
    return k0;
  }

  function coefs(F, k0, L, model) {
    if (model === "raw") return [0, 0];
    if (model === "madj") return [0, 1];
    var lo = k0 - PRE - L, hi = k0 - PRE;
    var sx = F.cx[hi] - F.cx[lo], sy = F.cy[hi] - F.cy[lo];
    var sxx = F.cxx[hi] - F.cxx[lo] - sx * sx / L, sxy = F.cxy[hi] - F.cxy[lo] - sx * sy / L;
    var b = sxx > 0 ? sxy / sxx : 0;
    return [(sy - b * sx) / L, b];
  }

  /* One event: abnormal returns for every usable firm in the universe. */
  function run(D, opts) {
    var target = lowerBound(D.days, opts.date), rows = [];
    D.firms.forEach(function (F) {
      if (F.u !== opts.u) return;
      var k0 = setup(D, F, target, opts.L);
      if (k0 < 0) return;
      var ab = coefs(F, k0, opts.L, opts.model), ar = [], est = [];
      for (var k = k0 - PRE; k <= k0 + POST; k++) ar.push(F.y[k] - (ab[0] + ab[1] * F.x[k]));
      for (k = k0 - PRE - opts.L; k < k0 - PRE; k++) est.push(F.y[k] - (ab[0] + ab[1] * F.x[k]));
      rows.push({ F: F, ar: ar, est: est, a: ab[0], b: ab[1], day0: D.days[F.pos[k0]] });
    });
    return rows;
  }

  function car(ar, w) { var s = 0; for (var t = w[0]; t <= w[1]; t++) s += ar[t + PRE]; return s; }

  /* Mean CAR path from day -10, with a 95% band from the cross-section. */
  function path(rows) {
    var out = [];
    for (var t = -PRE; t <= POST; t++) {
      var v = rows.map(function (r) { return car(r.ar, [-PRE, t]); });
      var m = meanOf(v), se = v.length > 1 ? Math.sqrt(varOf(v, m) / v.length) : 0;
      out.push({ t: t, mean: m, lo: m - 1.96 * se, hi: m + 1.96 * se });
    }
    return out;
  }

  /* Brown and Warner's (1985) crude dependence adjustment: judge the portfolio's
     CAR against the day-to-day spread of the portfolio's own abnormal return in
     the estimation window, which carries whatever the firms have in common. */
  function dependenceAdjusted(rows, w, L) {
    var port = [];
    for (var j = 0; j < L; j++) {
      var s = 0;
      for (var i = 0; i < rows.length; i++) s += rows[i].est[j];
      port.push(s / rows.length);
    }
    var sd = Math.sqrt(varOf(port, meanOf(port))), K = w[1] - w[0] + 1;
    var m = meanOf(rows.map(function (r) { return car(r.ar, w); }));
    return tTwoSided(m / (sd * Math.sqrt(K)), L - 1);
  }

  /* Placebo: rerun the same design on every other trading day from March 2022 to
     April 2026, more than 45 days from any event studied here, and see how often an
     ordinary day gives a mean CAR at least as large. */
  function placebo(D, opts, w) {
    var skip = D.events.map(function (e) { return ord(e.date); });
    var from = lowerBound(D.days, PLACEBO_FROM), to = lowerBound(D.days, PLACEBO_TO);
    var firms = D.firms.filter(function (F) { return F.u === opts.u; });
    var means = [], paths = [];
    for (var i = from; i < to; i++) {
      var o = D.ords[i], near = false;
      for (var e = 0; e < skip.length; e++) if (Math.abs(o - skip[e]) <= PLACEBO_GAP) { near = true; break; }
      if (near) continue;
      var tot = 0, cnt = 0, pth = new Float64Array(PRE + POST + 1);
      for (var f = 0; f < firms.length; f++) {
        var F = firms[f], k0 = setup(D, F, i, opts.L);
        if (k0 < 0) continue;
        var ab = coefs(F, k0, opts.L, opts.model);
        var s = k0 + w[0], en = k0 + w[1] + 1;
        tot += (F.cy[en] - F.cy[s]) - (ab[0] * (en - s) + ab[1] * (F.cx[en] - F.cx[s]));
        var base = k0 - PRE;
        for (var t = 0; t <= PRE + POST; t++) {
          var hi = base + t + 1;
          pth[t] += (F.cy[hi] - F.cy[base]) - (ab[0] * (t + 1) + ab[1] * (F.cx[hi] - F.cx[base]));
        }
        cnt++;
      }
      if (cnt < 10) continue;
      means.push(tot / cnt);
      for (t = 0; t <= PRE + POST; t++) pth[t] /= cnt;
      paths.push(pth);
    }
    var env = [];
    for (var t2 = 0; t2 <= PRE + POST; t2++) {
      var col = sorted(paths.map(function (p) { return p[t2]; }));
      env.push({ t: t2 - PRE, lo: quantile(col, 0.025), hi: quantile(col, 0.975) });
    }
    return { means: means, sortedMeans: sorted(means), envelope: env };
  }

  function placeboP(pl, actual) {
    var a = Math.abs(actual), k = 0;
    for (var i = 0; i < pl.means.length; i++) if (Math.abs(pl.means[i]) >= a - 1e-12) k++;
    return k / pl.means.length;
  }

  function groupKey(F, by) {
    if (by === "region") return F.reg;
    if (by === "europe") return F.reg === "Europe" ? "Europe" : "Elsewhere";
    if (by === "segment") return F.seg;
    if (by === "country") return F.cn;
    return "All";
  }

  function groups(rows, by, w, minN) {
    var g = {};
    rows.forEach(function (r) { var k = groupKey(r.F, by); (g[k] = g[k] || []).push(r); });
    return Object.keys(g).filter(function (k) { return g[k].length >= (minN || 3); }).map(function (k) {
      return { key: k, rows: g[k], stats: summary(g[k].map(function (r) { return car(r.ar, w); })), path: path(g[k]) };
    }).sort(function (a, b) { return b.rows.length - a.rows.length || (a.key < b.key ? -1 : 1); });
  }

  /* Everything the page shows for one choice of settings. */
  function study(D, opts) {
    var rows = run(D, opts);
    if (rows.length < 5) return { rows: rows, n: rows.length };
    var w = opts.w;
    var windows = WINDOWS.map(function (win) {
      var s = summary(rows.map(function (r) { return car(r.ar, win); }));
      s.w = win; s.p_dep = dependenceAdjusted(rows, win, opts.L);
      return s;
    });
    var main = summary(rows.map(function (r) { return car(r.ar, w); }));
    main.w = w; main.p_dep = dependenceAdjusted(rows, w, opts.L);
    return { rows: rows, n: rows.length, windows: windows, main: main, path: path(rows) };
  }

  var api = { PRE: PRE, POST: POST, WINDOWS: WINDOWS, prepare: prepare, run: run, study: study, car: car,
              path: path, summary: summary, placebo: placebo, placeboP: placeboP, groups: groups,
              dependenceAdjusted: dependenceAdjusted, tTwoSided: tTwoSided, normTwoSided: normTwoSided,
              median: median, quantile: quantile, lowerBound: lowerBound };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else global.EventEngine = api;
})(this);
