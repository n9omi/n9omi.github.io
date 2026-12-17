/* Econ: small time-series econometrics for the browser, no dependencies.
   Used by /econometrics/. Runs in Node too (module.exports), so the
   estimates can be checked against statsmodels and arch.

   Every model follows the same pattern:
     estimate(y, opts)      -> theta, the parameters, fitted on y
     predict(y, theta, opt) -> one-step-ahead {mean, var} for every t, with theta held fixed
     forecast(y, theta, h)  -> h-step-ahead {mean, lo80, hi80, lo95, hi95} from the end of y
   In-sample fitted values are one-step predictions; pseudo out-of-sample forecasts run the
   same recursion with parameters estimated on the training months only. */
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.Econ = factory();
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";
  var LN2PI = Math.log(2 * Math.PI);
  var Z80 = 1.2815515655446004, Z95 = 1.959963984540054;

  // ------------------------------------------------------------ linear algebra
  function zeros(r, c) { var m = []; for (var i = 0; i < r; i++) { m.push(new Array(c).fill(0)); } return m; }
  function transpose(A) { return A[0].map(function (_, j) { return A.map(function (r) { return r[j]; }); }); }
  function matmul(A, B) {
    var n = A.length, m = B[0].length, k = B.length, C = zeros(n, m);
    for (var i = 0; i < n; i++) for (var p = 0; p < k; p++) { var a = A[i][p]; if (a === 0) continue; for (var j = 0; j < m; j++) C[i][j] += a * B[p][j]; }
    return C;
  }
  function inv(A) {
    var n = A.length, M = A.map(function (r, i) { var e = new Array(n).fill(0); e[i] = 1; return r.slice().concat(e); });
    for (var c = 0; c < n; c++) {
      var piv = c;
      for (var r = c + 1; r < n; r++) if (Math.abs(M[r][c]) > Math.abs(M[piv][c])) piv = r;
      if (Math.abs(M[piv][c]) < 1e-300) throw new Error("singular matrix");
      var t = M[c]; M[c] = M[piv]; M[piv] = t;
      var d = M[c][c];
      for (var j = 0; j < 2 * n; j++) M[c][j] /= d;
      for (r = 0; r < n; r++) {
        if (r === c) continue;
        var f = M[r][c];
        if (f !== 0) for (j = 0; j < 2 * n; j++) M[r][j] -= f * M[c][j];
      }
    }
    return M.map(function (r) { return r.slice(n); });
  }
  function cholesky(A) {
    var n = A.length, L = zeros(n, n);
    for (var i = 0; i < n; i++) for (var j = 0; j <= i; j++) {
      var s = A[i][j];
      for (var k = 0; k < j; k++) s -= L[i][k] * L[j][k];
      L[i][j] = i === j ? Math.sqrt(Math.max(s, 0)) : s / L[j][j];
    }
    return L;
  }
  function sum(a) { var s = 0; for (var i = 0; i < a.length; i++) s += a[i]; return s; }
  function mean(a) { return sum(a) / a.length; }
  function variance(a, ddof) { var m = mean(a), s = 0; for (var i = 0; i < a.length; i++) s += (a[i] - m) * (a[i] - m); return s / (a.length - (ddof || 0)); }

  // ------------------------------------------------------------ distributions
  function lgamma(x) {
    var c = [76.18009172947146, -86.50532032941677, 24.01409824083091, -1.231739572450155, 0.1208650973866179e-2, -0.5395239384953e-5];
    var y = x, t = x + 5.5; t -= (x + 0.5) * Math.log(t);
    var s = 1.000000000190015;
    for (var j = 0; j < 6; j++) s += c[j] / ++y;
    return -t + Math.log(2.5066282746310005 * s / x);
  }
  function gammp(a, x) { // regularized lower incomplete gamma
    if (x <= 0) return 0;
    var gln = lgamma(a), i, del, s;
    if (x < a + 1) {
      var ap = a; s = del = 1 / a;
      for (i = 0; i < 1000; i++) { ap++; del *= x / ap; s += del; if (Math.abs(del) < Math.abs(s) * 1e-15) break; }
      return s * Math.exp(-x + a * Math.log(x) - gln);
    }
    var b = x + 1 - a, c = 1 / 1e-300, d = 1 / b, h = d, an;
    for (i = 1; i < 1000; i++) {
      an = -i * (i - a); b += 2;
      d = an * d + b; if (Math.abs(d) < 1e-300) d = 1e-300;
      c = b + an / c; if (Math.abs(c) < 1e-300) c = 1e-300;
      d = 1 / d; del = d * c; h *= del;
      if (Math.abs(del - 1) < 1e-15) break;
    }
    return 1 - Math.exp(-x + a * Math.log(x) - gln) * h;
  }
  function betacf(a, b, x) {
    var qab = a + b, qap = a + 1, qam = a - 1, c = 1, d = 1 - qab * x / qap;
    if (Math.abs(d) < 1e-300) d = 1e-300;
    d = 1 / d; var h = d;
    for (var m = 1; m <= 1000; m++) {
      var m2 = 2 * m, aa = m * (b - m) * x / ((qam + m2) * (a + m2));
      d = 1 + aa * d; if (Math.abs(d) < 1e-300) d = 1e-300; c = 1 + aa / c; if (Math.abs(c) < 1e-300) c = 1e-300;
      d = 1 / d; h *= d * c;
      aa = -(a + m) * (qab + m) * x / ((a + m2) * (qap + m2));
      d = 1 + aa * d; if (Math.abs(d) < 1e-300) d = 1e-300; c = 1 + aa / c; if (Math.abs(c) < 1e-300) c = 1e-300;
      d = 1 / d; var del = d * c; h *= del;
      if (Math.abs(del - 1) < 1e-15) break;
    }
    return h;
  }
  function betai(a, b, x) { // regularized incomplete beta
    if (x <= 0) return 0; if (x >= 1) return 1;
    var bt = Math.exp(lgamma(a + b) - lgamma(a) - lgamma(b) + a * Math.log(x) + b * Math.log(1 - x));
    return x < (a + 1) / (a + b + 2) ? bt * betacf(a, b, x) / a : 1 - bt * betacf(b, a, 1 - x) / b;
  }
  function normCdf(z) { // via the incomplete gamma: erf(x) = P(1/2, x^2)
    var e = gammp(0.5, z * z / 2);
    return z >= 0 ? 0.5 + 0.5 * e : 0.5 - 0.5 * e;
  }
  function normPdf(x, m, v) { return Math.exp(-0.5 * (x - m) * (x - m) / v) / Math.sqrt(2 * Math.PI * v); }
  function tCdf(t, df) { var p = 0.5 * betai(df / 2, 0.5, df / (df + t * t)); return t > 0 ? 1 - p : p; }
  function tPval(t, df) { return betai(df / 2, 0.5, df / (df + t * t)); } // two-sided
  function fPval(F, d1, d2) { return F <= 0 ? 1 : 1 - betai(d1 / 2, d2 / 2, d1 * F / (d1 * F + d2)); }
  function chi2Pval(x, k) { return x <= 0 ? 1 : 1 - gammp(k / 2, x / 2); }

  // ------------------------------------------------------------ optimizer
  /* Nelder–Mead with adaptive coefficients (Gao and Han 2012), restarted once from the best point. */
  function nelderMead(f, x0, opt) {
    opt = opt || {};
    var n = x0.length, maxIter = opt.maxIter || 400 * n, tol = opt.tol || 1e-10;
    var a = 1, g = 1 + 2 / n, r = 0.75 - 1 / (2 * n), s = 1 - 1 / n;
    function run(start) {
      var simplex = [start.slice()], i, j;
      for (i = 0; i < n; i++) { var p = start.slice(); p[i] = p[i] !== 0 ? p[i] * 1.05 + (opt.step || 0) : 0.00025 + (opt.step || 0.05); simplex.push(p); }
      var vals = simplex.map(safe);
      for (var it = 0; it < maxIter; it++) {
        var order = vals.map(function (v, k) { return k; }).sort(function (u, v) { return vals[u] - vals[v]; });
        simplex = order.map(function (k) { return simplex[k]; }); vals = order.map(function (k) { return vals[k]; });
        if (Math.abs(vals[n] - vals[0]) <= tol * (Math.abs(vals[0]) + 1e-12) && it > 5) break;
        var c = new Array(n).fill(0);
        for (i = 0; i < n; i++) for (j = 0; j < n; j++) c[j] += simplex[i][j] / n;
        var xr = c.map(function (cj, k) { return cj + a * (cj - simplex[n][k]); }), fr = safe(xr);
        if (fr < vals[0]) {
          var xe = c.map(function (cj, k) { return cj + g * (xr[k] - cj); }), fe = safe(xe);
          if (fe < fr) { simplex[n] = xe; vals[n] = fe; } else { simplex[n] = xr; vals[n] = fr; }
        } else if (fr < vals[n - 1]) { simplex[n] = xr; vals[n] = fr; }
        else {
          var outside = fr < vals[n], xc = outside ? c.map(function (cj, k) { return cj + r * (xr[k] - cj); }) : c.map(function (cj, k) { return cj - r * (cj - simplex[n][k]); });
          var fc = safe(xc);
          if (fc < (outside ? fr : vals[n])) { simplex[n] = xc; vals[n] = fc; }
          else for (i = 1; i <= n; i++) { simplex[i] = simplex[i].map(function (v, k) { return simplex[0][k] + s * (v - simplex[0][k]); }); vals[i] = safe(simplex[i]); }
        }
      }
      var best = 0; for (i = 1; i <= n; i++) if (vals[i] < vals[best]) best = i;
      return { x: simplex[best], f: vals[best] };
    }
    function safe(x) { var v = f(x); return isFinite(v) ? v : 1e300; }
    var res = run(x0), res2 = run(res.x);
    return res2.f <= res.f ? res2 : res;
  }

  /* Numerical Hessian of f at x (central differences). */
  function hessian(f, x) {
    var n = x.length, H = zeros(n, n), h = x.map(function (v) { return 1e-4 * Math.max(Math.abs(v), 1e-2); });
    var f0 = f(x);
    function at(i, di, j, dj) { var y = x.slice(); y[i] += di; if (j !== null) y[j] += dj; return f(y); }
    for (var i = 0; i < n; i++) {
      H[i][i] = (at(i, h[i], null) - 2 * f0 + at(i, -h[i], null)) / (h[i] * h[i]);
      for (var j = 0; j < i; j++) {
        H[i][j] = H[j][i] = (at(i, h[i], j, h[j]) - at(i, h[i], j, -h[j]) - at(i, -h[i], j, h[j]) + at(i, -h[i], j, -h[j])) / (4 * h[i] * h[j]);
      }
    }
    return H;
  }
  /* Standard errors from the observed information, -inverse Hessian of the log-likelihood.
     free (optional) marks the parameters to include; one stuck at a bound gets no standard
     error and is held fixed. */
  function mleSE(ll, x, free) {
    var idx = x.map(function (_, i) { return i; }).filter(function (i) { return !free || free[i]; });
    var sub = function (z) { var full = x.slice(); idx.forEach(function (i, k) { full[i] = z[k]; }); return ll(full); };
    var out = x.map(function () { return NaN; });
    try {
      var H = hessian(sub, idx.map(function (i) { return x[i]; })), C = inv(H.map(function (r) { return r.map(function (v) { return -v; }); }));
      idx.forEach(function (i, k) { if (C[k][k] > 0) out[i] = Math.sqrt(C[k][k]); });
    } catch (e) { /* singular: leave NaN */ }
    return out;
  }
  var logistic = function (u) { return 1 / (1 + Math.exp(-u)); };
  var logit = function (p) { return Math.log(p / (1 - p)); };

  // ------------------------------------------------------------ regression
  /* OLS of y on the columns of X. hac: Newey–West lags (Bartlett kernel, no small-sample
     correction, as statsmodels' default). */
  function ols(y, X, opt) {
    opt = opt || {};
    var n = y.length, k = X[0].length, Xt = transpose(X), XtXi = inv(matmul(Xt, X));
    var Xty = Xt.map(function (col) { var s = 0; for (var i = 0; i < n; i++) s += col[i] * y[i]; return s; });
    var beta = XtXi.map(function (r) { return sum(r.map(function (v, j) { return v * Xty[j]; })); });
    var fitted = X.map(function (r) { return sum(r.map(function (v, j) { return v * beta[j]; })); });
    var resid = y.map(function (v, i) { return v - fitted[i]; });
    var ssr = sum(resid.map(function (e) { return e * e; })), s2 = ssr / (n - k), ym = mean(y);
    var sst = sum(y.map(function (v) { return (v - ym) * (v - ym); }));
    var cov;
    if (opt.hac !== undefined) {
      var L = opt.hac, S = zeros(k, k), i, a, b;
      for (i = 0; i < n; i++) for (a = 0; a < k; a++) for (b = 0; b < k; b++) S[a][b] += resid[i] * resid[i] * X[i][a] * X[i][b];
      for (var l = 1; l <= L; l++) {
        var w = 1 - l / (L + 1);
        for (i = l; i < n; i++) {
          var ee = resid[i] * resid[i - l];
          for (a = 0; a < k; a++) for (b = 0; b < k; b++) S[a][b] += w * ee * (X[i][a] * X[i - l][b] + X[i - l][a] * X[i][b]);
        }
      }
      cov = matmul(matmul(XtXi, S), XtXi);
    } else cov = XtXi.map(function (r) { return r.map(function (v) { return v * s2; }); });
    var se = cov.map(function (r, i) { return Math.sqrt(r[i]); });
    var ll = -n / 2 * (LN2PI + Math.log(ssr / n) + 1);
    return {
      beta: beta, se: se, t: beta.map(function (b, i) { return b / se[i]; }),
      p: beta.map(function (b, i) { return tPval(b / se[i], n - k); }), cov: cov, XtXi: XtXi,
      fitted: fitted, resid: resid, ssr: ssr, s2: s2, n: n, k: k, ll: ll,
      r2: 1 - ssr / sst, r2adj: 1 - (ssr / (n - k)) / (sst / (n - 1)),
    };
  }
  function nwLags(n) { return Math.floor(4 * Math.pow(n / 100, 2 / 9)); }

  // ------------------------------------------------------------ diagnostics
  function acf(x, nlags) {
    var n = x.length, m = mean(x), c0 = 0, out = [];
    for (var i = 0; i < n; i++) c0 += (x[i] - m) * (x[i] - m);
    for (var k = 1; k <= nlags; k++) {
      var c = 0;
      for (i = k; i < n; i++) c += (x[i] - m) * (x[i - k] - m);
      out.push(c / c0);
    }
    return out;
  }
  function ljungBox(x, m, dfAdj) {
    var n = x.length, r = acf(x, m), q = 0;
    for (var k = 1; k <= m; k++) q += r[k - 1] * r[k - 1] / (n - k);
    q *= n * (n + 2);
    var df = Math.max(1, m - (dfAdj || 0));
    return { q: q, df: df, p: chi2Pval(q, df) };
  }
  function jarqueBera(x) {
    var n = x.length, m = mean(x), m2 = 0, m3 = 0, m4 = 0;
    for (var i = 0; i < n; i++) { var d = x[i] - m; m2 += d * d; m3 += d * d * d; m4 += d * d * d * d; }
    m2 /= n; m3 /= n; m4 /= n;
    var S = m3 / Math.pow(m2, 1.5), K = m4 / (m2 * m2), jb = n / 6 * (S * S + (K - 3) * (K - 3) / 4);
    return { jb: jb, skew: S, kurt: K, p: chi2Pval(jb, 2) };
  }
  /* Augmented Dickey–Fuller with a constant; lag length by AIC, as statsmodels' adfuller. */
  function adf(y, maxlag) {
    var n = y.length;
    if (maxlag === undefined) maxlag = Math.ceil(12 * Math.pow(n / 100, 0.25));
    maxlag = Math.min(maxlag, Math.floor(n / 2) - 2);
    var dy = []; for (var i = 1; i < n; i++) dy.push(y[i] - y[i - 1]);
    function reg(p, start) {
      var Y = [], X = [];
      for (var t = start; t < dy.length; t++) {
        var row = [1, y[t]];
        for (var j = 1; j <= p; j++) row.push(dy[t - j]);
        Y.push(dy[t]); X.push(row);
      }
      return ols(Y, X);
    }
    var best = 0, bestAic = Infinity;
    for (var p = 0; p <= maxlag; p++) {
      var r = reg(p, maxlag), aic = -2 * r.ll + 2 * r.k;
      if (aic < bestAic) { bestAic = aic; best = p; }
    }
    var fit = reg(best, best), stat = fit.t[1], nobs = fit.n;
    var crit = [[-3.43035, -6.5393, -16.786, -79.433], [-2.86154, -2.8903, -4.234, -40.04], [-2.56677, -1.5384, -2.809, 0]]
      .map(function (c) { return c[0] + c[1] / nobs + c[2] / (nobs * nobs) + c[3] / (nobs * nobs * nobs); });
    var pval;
    if (stat > 2.74) pval = 1; else if (stat < -18.83) pval = 0;
    else {
      var c = stat <= -1.61 ? [2.1659, 1.4412, 0.038269] : [1.7339, 0.93202, -0.12745, -0.010368], z = 0;
      for (var k = c.length - 1; k >= 0; k--) z = z * stat + c[k];
      pval = normCdf(z);
    }
    return { stat: stat, p: pval, lags: best, nobs: nobs, crit: { "1%": crit[0], "5%": crit[1], "10%": crit[2] } };
  }

  // ------------------------------------------------------------ helpers shared by models
  function gaussLL(e, v) { return -0.5 * (LN2PI + Math.log(v) + e * e / v); }
  function bands(mean, sd) {
    return {
      mean: mean,
      lo80: mean.map(function (m, i) { return m - Z80 * sd[i]; }), hi80: mean.map(function (m, i) { return m + Z80 * sd[i]; }),
      lo95: mean.map(function (m, i) { return m - Z95 * sd[i]; }), hi95: mean.map(function (m, i) { return m + Z95 * sd[i]; }),
      sd: sd,
    };
  }
  function psiWeights(phi, theta, h) { // MA(inf) weights of an ARMA
    var psi = [1];
    for (var j = 1; j < h; j++) {
      var v = j <= theta.length ? theta[j - 1] : 0;
      for (var i = 1; i <= Math.min(j, phi.length); i++) v += phi[i - 1] * psi[j - i];
      psi.push(v);
    }
    return psi;
  }
  function cumVar(psi, s2) { var out = [], acc = 0; for (var j = 0; j < psi.length; j++) { acc += psi[j] * psi[j]; out.push(Math.sqrt(acc * s2)); } return out; }
  function nulls(n) { return new Array(n).fill(null); }
  function param(name, est, se, df) {
    var t = est / se;
    return { name: name, est: est, se: se, t: isFinite(t) ? t : NaN, p: isFinite(t) ? (df ? tPval(t, df) : 2 * (1 - normCdf(Math.abs(t)))) : NaN };
  }

  // ------------------------------------------------------------ models
  var models = {};

  /* No change: next month equals this month. */
  models.rw = {
    name: "Random walk", short: "Random walk",
    estimate: function (y) {
      var d = []; for (var i = 1; i < y.length; i++) d.push(y[i] - y[i - 1]);
      var s2 = sum(d.map(function (v) { return v * v; })) / d.length;
      var ll = sum(d.map(function (e) { return gaussLL(e, s2); }));
      return { s2: s2, params: [], ll: ll, k: 1, nobs: d.length };
    },
    predict: function (y, th) {
      return { mean: y.map(function (v, i) { return i ? y[i - 1] : null; }), var: y.map(function (v, i) { return i ? th.s2 : null; }) };
    },
    forecast: function (y, th, h) {
      var last = y[y.length - 1], m = [], sd = [];
      for (var j = 1; j <= h; j++) { m.push(last); sd.push(Math.sqrt(j * th.s2)); }
      return bands(m, sd);
    },
  };

  /* Constant mean. */
  models.mean = {
    name: "Historical mean", short: "Mean",
    estimate: function (y) {
      var m = mean(y), s2 = variance(y, 1), n = y.length;
      var ll = sum(y.map(function (v) { return gaussLL(v - m, variance(y, 0)); }));
      return { mu: m, s2: s2, n: n, params: [param("Mean", m, Math.sqrt(s2 / n), n - 1)], ll: ll, k: 2, nobs: n };
    },
    predict: function (y, th) { return { mean: y.map(function () { return th.mu; }), var: y.map(function () { return th.s2; }) }; },
    forecast: function (y, th, h) {
      var m = [], sd = []; for (var j = 1; j <= h; j++) { m.push(th.mu); sd.push(Math.sqrt(th.s2 * (1 + 1 / th.n))); }
      return bands(m, sd);
    },
  };

  /* Linear time trend by OLS. */
  models.trend = {
    name: "Linear trend", short: "Trend",
    estimate: function (y) {
      var X = y.map(function (_, t) { return [1, t]; }), r = ols(y, X);
      return {
        b: r.beta, s2: r.s2, XtXi: r.XtXi, n: y.length,
        params: [param("Intercept", r.beta[0], r.se[0], r.n - 2), param("Trend per month", r.beta[1], r.se[1], r.n - 2)],
        ll: r.ll, k: 3, nobs: r.n, r2: r.r2,
      };
    },
    predict: function (y, th) { return { mean: y.map(function (_, t) { return th.b[0] + th.b[1] * t; }), var: y.map(function () { return th.s2; }) }; },
    forecast: function (y, th, h) {
      var m = [], sd = [], T = y.length;
      for (var j = 0; j < h; j++) {
        var t = T + j, x = [1, t], q = 0;
        for (var a = 0; a < 2; a++) for (var b = 0; b < 2; b++) q += x[a] * th.XtXi[a][b] * x[b];
        m.push(th.b[0] + th.b[1] * t); sd.push(Math.sqrt(th.s2 * (1 + q)));
      }
      return bands(m, sd);
    },
  };

  /* AR(p) with a constant, by OLS on the lags. opt.p = "aic" picks p from 1 to 12. */
  function arDesign(y, p, start) {
    var Y = [], X = [];
    for (var t = start; t < y.length; t++) { var row = [1]; for (var j = 1; j <= p; j++) row.push(y[t - j]); Y.push(y[t]); X.push(row); }
    return { Y: Y, X: X };
  }
  models.ar = {
    name: "Autoregression", short: "AR",
    estimate: function (y, opt) {
      var p = opt && opt.p, chosenBy = null;
      if (!p || p === "aic") {
        var maxp = 12, best = 1, bestAic = Infinity;
        for (var q = 1; q <= maxp; q++) {
          var d0 = arDesign(y, q, maxp), r0 = ols(d0.Y, d0.X), aic = -2 * r0.ll + 2 * (q + 2);
          if (aic < bestAic) { bestAic = aic; best = q; }
        }
        p = best; chosenBy = "AIC";
      }
      var d = arDesign(y, p, p), r = ols(d.Y, d.X);
      var params = [param("Constant", r.beta[0], r.se[0], r.n - r.k)];
      for (var j = 1; j <= p; j++) params.push(param("Lag " + j, r.beta[j], r.se[j], r.n - r.k));
      return { p: p, chosenBy: chosenBy, c: r.beta[0], phi: r.beta.slice(1), s2: r.ssr / r.n, params: params, ll: r.ll, k: p + 2, nobs: r.n, r2: r.r2, label: "AR(" + p + ")" };
    },
    predict: function (y, th) {
      var m = nulls(y.length), v = nulls(y.length);
      for (var t = th.p; t < y.length; t++) { var s = th.c; for (var j = 1; j <= th.p; j++) s += th.phi[j - 1] * y[t - j]; m[t] = s; v[t] = th.s2; }
      return { mean: m, var: v };
    },
    forecast: function (y, th, h) {
      var hist = y.slice(), m = [];
      for (var j = 0; j < h; j++) { var s = th.c, T = hist.length; for (var i = 1; i <= th.p; i++) s += th.phi[i - 1] * hist[T - i]; hist.push(s); m.push(s); }
      return bands(m, cumVar(psiWeights(th.phi, [], h), th.s2));
    },
  };

  /* ARIMA(p,d,q) by conditional sum of squares. Stationarity and invertibility are enforced
     by estimating partial autocorrelations, as statsmodels does. */
  function pacfToCoef(r) { // Durbin–Levinson: partial autocorrelations -> AR coefficients
    var phi = [];
    for (var k = 0; k < r.length; k++) {
      var next = phi.slice();
      next.push(r[k]);
      for (var j = 0; j < k; j++) next[j] = phi[j] - r[k] * phi[k - 1 - j];
      phi = next;
    }
    return phi;
  }
  function coefToPacf(phi) { // the inverse, for start values
    var a = phi.slice(), r = new Array(a.length);
    for (var k = a.length - 1; k >= 0; k--) {
      r[k] = a[k];
      if (Math.abs(r[k]) >= 1) return null;
      var prev = [];
      for (var j = 0; j < k; j++) prev.push((a[j] + r[k] * a[k - 1 - j]) / (1 - r[k] * r[k]));
      a = prev;
    }
    return r;
  }
  function diffn(y, d) { var w = y.slice(); for (var k = 0; k < d; k++) { var nw = []; for (var i = 1; i < w.length; i++) nw.push(w[i] - w[i - 1]); w = nw; } return w; }
  function armaResid(w, mu, phi, theta) {
    var p = phi.length, q = theta.length, e = new Array(w.length).fill(0), ssr = 0;
    for (var t = p; t < w.length; t++) {
      var pred = mu;
      for (var i = 1; i <= p; i++) pred += phi[i - 1] * (w[t - i] - mu);
      for (var j = 1; j <= q; j++) if (t - j >= p) pred += theta[j - 1] * e[t - j];
      e[t] = w[t] - pred; ssr += e[t] * e[t];
    }
    return { e: e, ssr: ssr, n: w.length - p };
  }
  models.arima = {
    name: "ARIMA", short: "ARIMA",
    estimate: function (y, opt) {
      var p = opt.p | 0, d = opt.d | 0, q = opt.q | 0, useMu = opt.constant !== false && d < 2;
      var w = diffn(y, d);
      // start values: Hannan–Rissanen (long AR for the shocks, then OLS on lags of w and e)
      var mu0 = useMu ? mean(w) : 0, phi0 = new Array(p).fill(0), th0 = new Array(q).fill(0);
      if (p + q > 0) {
        try {
          var L = Math.min(Math.max(p + q + 4, 8), Math.floor(w.length / 4)), dc = w.map(function (v) { return v - mu0; });
          var la = arDesign(dc, L, L), lr = ols(la.Y, la.X), eh = nulls(L).concat(lr.resid), m = Math.max(p, q) + L;
          var Y = [], X = [];
          for (var t = m; t < w.length; t++) {
            var row = [];
            for (var i = 1; i <= p; i++) row.push(dc[t - i]);
            for (var j = 1; j <= q; j++) row.push(eh[t - j]);
            Y.push(dc[t]); X.push(row);
          }
          var hr = ols(Y, X);
          phi0 = hr.beta.slice(0, p); th0 = hr.beta.slice(p);
        } catch (err) { /* keep zeros */ }
      }
      var rp = p ? coefToPacf(phi0) : [], rq = q ? coefToPacf(th0.map(function (v) { return -v; })) : [];
      if (!rp) rp = new Array(p).fill(0.1);
      if (!rq) rq = new Array(q).fill(0.1);
      var clip = function (v) { return Math.max(-0.95, Math.min(0.95, v)); };
      var atanh = function (v) { v = clip(v); return 0.5 * Math.log((1 + v) / (1 - v)); };
      var sc = Math.sqrt(variance(w, 1)) || 1;
      var x0 = rp.map(atanh).concat(rq.map(atanh));
      if (useMu) x0.push(mu0 / sc);
      function unpack(x) {
        var phi = p ? pacfToCoef(x.slice(0, p).map(Math.tanh)) : [];
        var theta = q ? pacfToCoef(x.slice(p, p + q).map(Math.tanh)).map(function (v) { return -v; }) : [];
        return { phi: phi, theta: theta, mu: useMu ? x[p + q] * sc : 0 };
      }
      var obj = function (x) { var u = unpack(x); return armaResid(w, u.mu, u.phi, u.theta).ssr; };
      var res = p + q + (useMu ? 1 : 0) > 0 ? nelderMead(obj, x0, { tol: 1e-12 }) : { x: [] };
      var u = unpack(res.x), fit = armaResid(w, u.mu, u.phi, u.theta), n = fit.n, s2 = fit.ssr / n;
      var ll = -n / 2 * (LN2PI + Math.log(s2) + 1);
      // standard errors: concentrated CSS log-likelihood in the natural parameters
      var nat = u.phi.concat(u.theta).concat(useMu ? [u.mu] : []);
      var llNat = function (v) {
        var f = armaResid(w, useMu ? v[p + q] : 0, v.slice(0, p), v.slice(p, p + q));
        return -f.n / 2 * (LN2PI + Math.log(f.ssr / f.n) + 1);
      };
      var se = nat.length ? mleSE(llNat, nat) : [];
      var params = [];
      for (var i2 = 0; i2 < p; i2++) params.push(param("AR " + (i2 + 1), u.phi[i2], se[i2]));
      for (var j2 = 0; j2 < q; j2++) params.push(param("MA " + (j2 + 1), u.theta[j2], se[p + j2]));
      if (useMu) params.push(param(d ? "Drift (mean change)" : "Mean", u.mu, se[p + q]));
      return { p: p, d: d, q: q, mu: u.mu, phi: u.phi, theta: u.theta, s2: s2, params: params, ll: ll, k: p + q + (useMu ? 1 : 0) + 1, nobs: n, label: "ARIMA(" + p + "," + d + "," + q + ")" };
    },
    predict: function (y, th) {
      var w = diffn(y, th.d), f = armaResid(w, th.mu, th.phi, th.theta), m = nulls(y.length), v = nulls(y.length);
      for (var t = th.p; t < w.length; t++) { var yi = t + th.d; m[yi] = y[yi] - f.e[t]; v[yi] = th.s2; }
      return { mean: m, var: v };
    },
    forecast: function (y, th, h) {
      var w = diffn(y, th.d), f = armaResid(w, th.mu, th.phi, th.theta), ww = w.slice(), ee = f.e.slice();
      for (var j = 0; j < h; j++) {
        var T = ww.length, s = th.mu;
        for (var i = 1; i <= th.p; i++) s += th.phi[i - 1] * (ww[T - i] - th.mu);
        for (var k = 1; k <= th.theta.length; k++) s += th.theta[k - 1] * (ee[T - k] || 0);
        ww.push(s); ee.push(0);
      }
      // integrate back to the level of y
      var levels = [y.slice()];
      for (var dd = 1; dd <= th.d; dd++) levels.push(diffn(y, dd));
      var fw = ww.slice(w.length);
      for (dd = th.d; dd >= 1; dd--) {
        var base = levels[dd - 1], last = base[base.length - 1], out = [];
        for (j = 0; j < h; j++) { last += fw[j]; out.push(last); }
        fw = out;
      }
      // psi weights of phi(B)(1-B)^d: multiplying by (1-B) maps coefficients a_i to a_i - a_{i-1}, with a_0 = -1
      var ar = th.phi.slice();
      for (dd = 0; dd < th.d; dd++) { var nar = []; for (i = 0; i <= ar.length; i++) nar.push((i < ar.length ? ar[i] : 0) - (i === 0 ? -1 : ar[i - 1])); ar = nar; }
      return bands(fw, cumVar(psiWeights(ar, th.theta, h), th.s2));
    },
  };

  /* Exponential smoothing: simple (level) or Holt (level and trend), weights by least squares. */
  function holtRun(y, a, b, trend) {
    var n = y.length, m = nulls(n), lvl, tr, ssr = 0, start;
    if (trend) { lvl = y[1]; tr = y[1] - y[0]; start = 2; } else { lvl = y[0]; tr = 0; start = 1; }
    for (var t = start; t < n; t++) {
      var f = lvl + tr; m[t] = f;
      var e = y[t] - f; ssr += e * e;
      var nl = lvl + tr + a * e;
      if (trend) tr = tr + a * b * e;
      lvl = nl;
    }
    return { mean: m, ssr: ssr, n: n - start, level: lvl, trend: tr };
  }
  models.ets = {
    name: "Exponential smoothing", short: "Smoothing",
    estimate: function (y, opt) {
      var trend = !!(opt && opt.trend);
      var obj = function (x) { return holtRun(y, logistic(x[0]), trend ? logistic(x[1]) : 0, trend).ssr; };
      var res = nelderMead(obj, trend ? [logit(0.5), logit(0.1)] : [logit(0.5)], { tol: 1e-12 });
      var a = logistic(res.x[0]), b = trend ? logistic(res.x[1]) : 0, run = holtRun(y, a, b, trend), s2 = run.ssr / run.n;
      var params = [{ name: "Level weight (α)", est: a }];
      if (trend) params.push({ name: "Trend weight (β)", est: b });
      return { trend: trend, a: a, b: b, s2: s2, params: params, ll: -run.n / 2 * (LN2PI + Math.log(s2) + 1), k: (trend ? 2 : 1) + 1, nobs: run.n, label: trend ? "Holt (level and trend)" : "Simple exponential smoothing" };
    },
    predict: function (y, th) { var r = holtRun(y, th.a, th.b, th.trend); return { mean: r.mean, var: r.mean.map(function (v) { return v === null ? null : th.s2; }) }; },
    forecast: function (y, th, h) {
      var r = holtRun(y, th.a, th.b, th.trend), m = [], psi = [1];
      for (var j = 1; j <= h; j++) { m.push(r.level + j * r.trend); if (j < h) psi.push(th.a + th.a * th.b * j); }
      return bands(m, cumVar(psi, th.s2));
    },
  };

  /* Predictive regression on drivers lagged L months, optionally with last month's own value. */
  models.reg = {
    name: "Regression on drivers", short: "Regression",
    estimate: function (y, opt) {
      var X = opt.X, L = opt.lag || 1, own = !!opt.own, names = opt.names, k = X.length, start = Math.max(L, own ? 1 : 0);
      var Y = [], D = [];
      for (var t = start; t < y.length; t++) {
        var row = [1];
        for (var j = 0; j < k; j++) row.push(X[j][t - L]);
        if (own) row.push(y[t - 1]);
        Y.push(y[t]); D.push(row);
      }
      var lags = nwLags(Y.length), r = ols(Y, D, { hac: lags });
      var params = [param("Constant", r.beta[0], r.se[0], r.n - r.k)];
      for (j = 0; j < k; j++) params.push(param(names[j] + ", " + L + " month" + (L > 1 ? "s" : "") + " earlier", r.beta[j + 1], r.se[j + 1], r.n - r.k));
      if (own) params.push(param("Own value last month", r.beta[k + 1], r.se[k + 1], r.n - r.k));
      return { beta: r.beta, L: L, own: own, k: k, start: start, s2: r.ssr / r.n, params: params, ll: r.ll, kpar: r.k + 1, nobs: r.n, r2: r.r2, r2adj: r.r2adj, hacLags: lags, X: X, label: "Regression" };
    },
    predict: function (y, th, opt) {
      var X = (opt && opt.X) || th.X, m = nulls(y.length), v = nulls(y.length);
      for (var t = th.start; t < y.length; t++) {
        var s = th.beta[0];
        for (var j = 0; j < th.k; j++) s += th.beta[j + 1] * X[j][t - th.L];
        if (th.own) s += th.beta[th.k + 1] * y[t - 1];
        m[t] = s; v[t] = th.s2;
      }
      return { mean: m, var: v };
    },
    forecast: function (y, th, h, opt) { // only as far ahead as the lagged drivers are known
      var X = (opt && opt.X) || th.X, T = y.length, hist = y.slice(), m = [], H = Math.min(h, th.L);
      for (var j = 0; j < H; j++) {
        var t = T + j, s = th.beta[0];
        for (var i = 0; i < th.k; i++) s += th.beta[i + 1] * X[i][t - th.L];
        if (th.own) s += th.beta[th.k + 1] * hist[t - 1];
        hist.push(s); m.push(s);
      }
      var phi = th.own ? [th.beta[th.k + 1]] : [];
      return bands(m, cumVar(psiWeights(phi, [], H), th.s2));
    },
  };

  /* VAR(p): the target and up to three drivers, each equation by OLS. */
  models.var = {
    name: "Vector autoregression", short: "VAR",
    estimate: function (y, opt) {
      var Z = [y].concat(opt.X), names = [opt.target || "Target"].concat(opt.names), K = Z.length, p = opt.p, chosenBy = null;
      function fitP(pp, start) {
        var rows = [], Ys = Z.map(function () { return []; });
        for (var t = start; t < y.length; t++) {
          var row = [1];
          for (var l = 1; l <= pp; l++) for (var k = 0; k < K; k++) row.push(Z[k][t - l]);
          rows.push(row);
          for (k = 0; k < K; k++) Ys[k].push(Z[k][t]);
        }
        return { X: rows, eq: Ys.map(function (Yk) { return ols(Yk, rows); }) };
      }
      if (!p || p === "aic") {
        var best = 1, bestAic = Infinity, maxp = 6;
        for (var q = 1; q <= maxp; q++) {
          var f = fitP(q, maxp), n0 = f.X.length;
          var S = zeros(K, K);
          for (var a = 0; a < K; a++) for (var b = 0; b < K; b++) { var s = 0; for (var i = 0; i < n0; i++) s += f.eq[a].resid[i] * f.eq[b].resid[i]; S[a][b] = s / n0; }
          var det = 1, Lc = cholesky(S); for (a = 0; a < K; a++) det *= Lc[a][a] * Lc[a][a];
          var aic = Math.log(det) + 2 * q * K * K / n0;
          if (aic < bestAic) { bestAic = aic; best = q; }
        }
        p = best; chosenBy = "AIC";
      }
      var fit = fitP(p, p), n = fit.X.length, eq = fit.eq;
      var Sig = zeros(K, K);
      for (var a2 = 0; a2 < K; a2++) for (var b2 = 0; b2 < K; b2++) { var s2 = 0; for (var i2 = 0; i2 < n; i2++) s2 += eq[a2].resid[i2] * eq[b2].resid[i2]; Sig[a2][b2] = s2 / (n - (1 + K * p)); }
      var coef = eq.map(function (e) { return e.beta; }); // coef[k] = [c, (lag1: z0..zK-1), (lag2: ...), ...]
      var e0 = eq[0], params = [param("Constant", e0.beta[0], e0.se[0], n - e0.k)];
      for (var l = 1; l <= p; l++) for (var k = 0; k < K; k++) { var idx = 1 + (l - 1) * K + k; params.push(param(names[k] + ", lag " + l, e0.beta[idx], e0.se[idx], n - e0.k)); }
      // Granger causality: do the lags of driver k help predict the target?
      var granger = [];
      for (k = 1; k < K; k++) {
        var keep = []; for (var c = 0; c < fit.X[0].length; c++) { var isK = c > 0 && (c - 1) % K === k; if (!isK) keep.push(c); }
        var rr = ols(fit.X.map(function () { return 0; }).map(function (_, r) { return Z[0][r + p]; }), fit.X.map(function (row) { return keep.map(function (c2) { return row[c2]; }); }));
        var F = ((rr.ssr - e0.ssr) / p) / (e0.ssr / (n - e0.k));
        granger.push({ name: names[k], F: F, df1: p, df2: n - e0.k, p: fPval(F, p, n - e0.k) });
      }
      var s2y = e0.ssr / n;
      return { p: p, K: K, names: names, coef: coef, Sig: Sig, s2: s2y, params: params, granger: granger, ll: e0.ll, k: e0.k + 1, nobs: n, r2: e0.r2, chosenBy: chosenBy, X: opt.X, label: "VAR(" + p + ")" };
    },
    predict: function (y, th, opt) {
      var Z = [y].concat((opt && opt.X) || th.X), m = nulls(y.length), v = nulls(y.length), c = th.coef[0];
      for (var t = th.p; t < y.length; t++) {
        var s = c[0];
        for (var l = 1; l <= th.p; l++) for (var k = 0; k < th.K; k++) s += c[1 + (l - 1) * th.K + k] * Z[k][t - l];
        m[t] = s; v[t] = th.s2;
      }
      return { mean: m, var: v };
    },
    forecast: function (y, th, h, opt) {
      var Z = [y].concat((opt && opt.X) || th.X).map(function (z) { return z.slice(); }), K = th.K, p = th.p, T = y.length, m = [];
      for (var j = 0; j < h; j++) {
        var nxt = [];
        for (var e = 0; e < K; e++) {
          var c = th.coef[e], s = c[0];
          for (var l = 1; l <= p; l++) for (var k = 0; k < K; k++) s += c[1 + (l - 1) * K + k] * Z[k][T + j - l];
          nxt.push(s);
        }
        for (e = 0; e < K; e++) Z[e].push(nxt[e]);
        m.push(nxt[0]);
      }
      var Psi = varPsi(th, h), sd = [], acc = 0;
      for (j = 0; j < h; j++) {
        var PS = matmul(matmul(Psi[j], th.Sig), transpose(Psi[j]));
        acc += PS[0][0]; sd.push(Math.sqrt(acc));
      }
      return bands(m, sd);
    },
    /* Response of the target to a one-standard-deviation orthogonal shock in each variable
       (Cholesky, drivers ordered first, the target last). */
    irf: function (th, h) {
      var K = th.K, order = []; for (var k = 1; k < K; k++) order.push(k); order.push(0);
      var P = order.map(function (a) { return order.map(function (b) { return th.Sig[a][b]; }); }), L = cholesky(P);
      var Psi = varPsi(th, h), out = [];
      for (var s = 0; s < K; s++) { // shock to order[s]
        var resp = [];
        for (var j = 0; j < h; j++) { var v = 0; for (var a = 0; a < K; a++) v += Psi[j][0][order[a]] * L[a][s]; resp.push(v); }
        out.push({ shock: th.names[order[s]], resp: resp });
      }
      return out;
    },
  };
  function varPsi(th, h) {
    var K = th.K, p = th.p, A = [];
    for (var l = 1; l <= p; l++) A.push(th.coef.map(function (c) { var r = []; for (var k = 0; k < K; k++) r.push(c[1 + (l - 1) * K + k]); return r; }));
    var I = zeros(K, K); for (var i = 0; i < K; i++) I[i][i] = 1;
    var Psi = [I];
    for (var j = 1; j < h; j++) {
      var M = zeros(K, K);
      for (l = 1; l <= Math.min(j, p); l++) { var t = matmul(A[l - 1], Psi[j - l]); for (var a = 0; a < K; a++) for (var b = 0; b < K; b++) M[a][b] += t[a][b]; }
      Psi.push(M);
    }
    return Psi;
  }

  /* GARCH(1,1) with a constant mean and normal errors; variance starts from the backcast
     arch uses (exponentially weighted squared residuals, decay 0.94, first 75 observations). */
  function garchBackcast(y) {
    var m = mean(y), tau = Math.min(75, y.length), w = 0, bc = 0;
    for (var i = 0; i < tau; i++) { var wi = Math.pow(0.94, i); w += wi; bc += wi * (y[i] - m) * (y[i] - m); }
    return bc / w;
  }
  function garchRun(y, mu, om, al, be, bc) {
    var n = y.length;
    var s2 = new Array(n), ll = 0, prevE2 = bc, prevS2 = bc;
    for (var t = 0; t < n; t++) {
      s2[t] = om + al * prevE2 + be * prevS2;
      var e = y[t] - mu;
      ll += gaussLL(e, s2[t]);
      prevE2 = e * e; prevS2 = s2[t];
    }
    return { s2: s2, ll: ll, lastE2: prevE2, lastS2: prevS2 };
  }
  models.garch = {
    name: "GARCH(1,1)", short: "GARCH", needsReturns: true,
    estimate: function (y) {
      var v = variance(y, 0), m0 = mean(y), bc = garchBackcast(y);
      function unpack(x) { var pers = 0.9999 * logistic(x[2]), sh = logistic(x[3]); return [x[0], Math.exp(x[1]), pers * sh, pers * (1 - sh)]; }
      var obj = function (x) { var u = unpack(x); return -garchRun(y, u[0], u[1], u[2], u[3], bc).ll; };
      var best = null;
      [[0.9, 0.1], [0.95, 0.05], [0.7, 0.3]].forEach(function (st) {
        var x0 = [m0, Math.log(v * (1 - st[0])), logit(st[0] / 0.9999), logit(st[1])];
        var r = nelderMead(obj, x0, { tol: 1e-12 });
        if (!best || r.f < best.f) best = r;
      });
      var u = unpack(best.x), ll = -best.f;
      var free = [true, true, u[2] > 1e-6, u[3] > 1e-6];
      var se = mleSE(function (z) { return z[1] <= 0 || z[2] < 0 || z[3] < 0 ? -1e300 : garchRun(y, z[0], z[1], z[2], z[3], bc).ll; }, u, free);
      var params = [param("Mean", u[0], se[0]), param("ω (constant)", u[1], se[1]), param("α (last shock)", u[2], se[2]), param("β (last variance)", u[3], se[3])];
      return { mu: u[0], om: u[1], al: u[2], be: u[3], bc: bc, params: params, atBound: !free[2] || !free[3], ll: ll, k: 4, nobs: y.length, persistence: u[2] + u[3], label: "GARCH(1,1)" };
    },
    predict: function (y, th) { var r = garchRun(y, th.mu, th.om, th.al, th.be, th.bc); return { mean: y.map(function () { return th.mu; }), var: r.s2 }; },
    forecast: function (y, th, h) {
      var r = garchRun(y, th.mu, th.om, th.al, th.be, th.bc), v = th.om + th.al * r.lastE2 + th.be * r.lastS2, m = [], sd = [];
      for (var j = 0; j < h; j++) { m.push(th.mu); sd.push(Math.sqrt(v)); v = th.om + (th.al + th.be) * v; }
      return bands(m, sd);
    },
    condVol: function (y, th) { return garchRun(y, th.mu, th.om, th.al, th.be, th.bc).s2.map(Math.sqrt); },
  };

  /* Two-regime Markov switching mean (and variance), Hamilton filter and Kim smoother. */
  function msRun(y, mu, sig2, P, smooth) {
    var n = y.length, p11 = P[0], p22 = P[1];
    var pi1 = (1 - p22) / (2 - p11 - p22), xi = [pi1, 1 - pi1], ll = 0;
    var pred = [], filt = [], dens = [];
    for (var t = 0; t < n; t++) {
      var a = t === 0 ? xi : [filt[t - 1][0] * p11 + filt[t - 1][1] * (1 - p22), filt[t - 1][0] * (1 - p11) + filt[t - 1][1] * p22];
      pred.push(a);
      var f1 = normPdf(y[t], mu[0], sig2[0]), f2 = normPdf(y[t], mu[1], sig2[1]), ft = a[0] * f1 + a[1] * f2;
      ll += Math.log(Math.max(ft, 1e-300)); dens.push(ft);
      filt.push([a[0] * f1 / ft, a[1] * f2 / ft]);
    }
    var sm = null;
    if (smooth) {
      sm = new Array(n); sm[n - 1] = filt[n - 1];
      for (t = n - 2; t >= 0; t--) {
        var r1 = sm[t + 1][0] / pred[t + 1][0], r2 = sm[t + 1][1] / pred[t + 1][1];
        var s1 = filt[t][0] * (p11 * r1 + (1 - p11) * r2), s2 = filt[t][1] * ((1 - p22) * r1 + p22 * r2);
        sm[t] = [s1 / (s1 + s2), s2 / (s1 + s2)];
      }
    }
    return { ll: ll, pred: pred, filt: filt, smooth: sm };
  }
  models.ms = {
    name: "Markov switching", short: "Regimes", needsReturns: true,
    estimate: function (y, opt) {
      var sv = !opt || opt.switchVar !== false, m = mean(y), sd = Math.sqrt(variance(y, 0));
      function unpack(x) {
        var s1 = Math.exp(x[2]), s2 = sv ? Math.exp(x[3]) : s1;
        return { mu: [x[0], x[1]], sig2: [s1, s2], P: [logistic(x[sv ? 4 : 3]), logistic(x[sv ? 5 : 4])] };
      }
      var obj = function (x) { var u = unpack(x); return -msRun(y, u.mu, u.sig2, u.P).ll; };
      var best = null;
      [[0.5, -1, 0.6, 2.0], [0.2, -0.5, 0.8, 1.5], [0.8, -2, 0.5, 3.0]].forEach(function (st) {
        var x0 = [m + st[0] * sd, m + st[1] * sd, Math.log(Math.pow(st[2] * sd, 2))];
        if (sv) x0.push(Math.log(Math.pow(st[3] * sd, 2)));
        x0.push(logit(0.95), logit(0.85));
        var r = nelderMead(obj, x0, { tol: 1e-12, maxIter: 4000 });
        if (!best || r.f < best.f) best = r;
      });
      var u = unpack(best.x);
      // label regime 2 as the more volatile one (or the lower mean when variances are shared)
      var swap = sv ? u.sig2[0] > u.sig2[1] : u.mu[0] < u.mu[1];
      if (swap) u = { mu: [u.mu[1], u.mu[0]], sig2: [u.sig2[1], u.sig2[0]], P: [u.P[1], u.P[0]] };
      var nat = sv ? [u.mu[0], u.mu[1], u.sig2[0], u.sig2[1], u.P[0], u.P[1]] : [u.mu[0], u.mu[1], u.sig2[0], u.P[0], u.P[1]];
      var llNat = function (z) {
        var s2 = sv ? [z[2], z[3]] : [z[2], z[2]], P = sv ? [z[4], z[5]] : [z[3], z[4]];
        if (s2[0] <= 0 || s2[1] <= 0 || P[0] <= 0 || P[0] >= 1 || P[1] <= 0 || P[1] >= 1) return -1e300;
        return msRun(y, [z[0], z[1]], s2, P).ll;
      };
      var se = mleSE(llNat, nat);
      var params = [param("Mean, regime 1", u.mu[0], se[0]), param("Mean, regime 2", u.mu[1], se[1])];
      if (sv) { params.push(param("Variance, regime 1", u.sig2[0], se[2]), param("Variance, regime 2", u.sig2[1], se[3])); }
      else params.push(param("Variance", u.sig2[0], se[2]));
      var o = sv ? 4 : 3;
      params.push(param("Stay in regime 1", u.P[0], se[o]), param("Stay in regime 2", u.P[1], se[o + 1]));
      return { mu: u.mu, sig2: u.sig2, P: u.P, sv: sv, params: params, ll: -best.f, k: nat.length, nobs: y.length, label: "Markov switching, 2 regimes",
        duration: [1 / (1 - u.P[0]), 1 / (1 - u.P[1])] };
    },
    predict: function (y, th) {
      var r = msRun(y, th.mu, th.sig2, th.P), m = [], v = [];
      r.pred.forEach(function (a) {
        var mm = a[0] * th.mu[0] + a[1] * th.mu[1];
        m.push(mm); v.push(a[0] * (th.sig2[0] + th.mu[0] * th.mu[0]) + a[1] * (th.sig2[1] + th.mu[1] * th.mu[1]) - mm * mm);
      });
      return { mean: m, var: v, mix: r.pred };
    },
    forecast: function (y, th, h) {
      var r = msRun(y, th.mu, th.sig2, th.P), xi = r.filt[r.filt.length - 1], out = { mean: [], lo80: [], hi80: [], lo95: [], hi95: [], sd: [], prob2: [] };
      for (var j = 0; j < h; j++) {
        xi = [xi[0] * th.P[0] + xi[1] * (1 - th.P[1]), xi[0] * (1 - th.P[0]) + xi[1] * th.P[1]];
        var mm = xi[0] * th.mu[0] + xi[1] * th.mu[1];
        out.mean.push(mm); out.prob2.push(xi[1]);
        out.sd.push(Math.sqrt(xi[0] * (th.sig2[0] + th.mu[0] * th.mu[0]) + xi[1] * (th.sig2[1] + th.mu[1] * th.mu[1]) - mm * mm));
        var q = function (pr) { return mixQuantile(xi, th.mu, th.sig2, pr); };
        out.lo80.push(q(0.1)); out.hi80.push(q(0.9)); out.lo95.push(q(0.025)); out.hi95.push(q(0.975));
      }
      return out;
    },
    probs: function (y, th) { return msRun(y, th.mu, th.sig2, th.P, true); },
  };
  function mixCdf(x, w, mu, s2) { return w[0] * normCdf((x - mu[0]) / Math.sqrt(s2[0])) + w[1] * normCdf((x - mu[1]) / Math.sqrt(s2[1])); }
  function mixQuantile(w, mu, s2, p) {
    var lo = Math.min(mu[0] - 8 * Math.sqrt(s2[0]), mu[1] - 8 * Math.sqrt(s2[1])), hi = Math.max(mu[0] + 8 * Math.sqrt(s2[0]), mu[1] + 8 * Math.sqrt(s2[1]));
    for (var i = 0; i < 80; i++) { var mid = (lo + hi) / 2; if (mixCdf(mid, w, mu, s2) < p) lo = mid; else hi = mid; }
    return (lo + hi) / 2;
  }

  // ------------------------------------------------------------ difference-in-differences
  /* Two-series difference-in-differences around one event. yT (the series the event should
     affect) and yC (a comparison it should not) are aligned arrays, nulls allowed; e is the index
     of the first treated month; pre and post are the months used on each side. The gap
     g_t = yT_t − yC_t is regressed on a constant and Post_t (plus months-from-event if
     opt.trend), with Newey–West standard errors. With two series the coefficient on Post is
     the 2×2 DiD and equals the two-way fixed-effects estimate (series and month effects). */
  function tQuantile(p, df) {
    var lo = -50, hi = 50;
    for (var i = 0; i < 100; i++) { var mid = (lo + hi) / 2; if (tCdf(mid, df) < p) lo = mid; else hi = mid; }
    return (lo + hi) / 2;
  }
  function did(yT, yC, e, pre, post, opt) {
    opt = opt || {};
    var rows = [];
    for (var t = e - pre; t < e + post; t++) {
      if (t < 0 || t >= yT.length || t >= yC.length) continue;
      if (yT[t] === null || yC[t] === null || !isFinite(yT[t]) || !isFinite(yC[t])) continue;
      rows.push({ i: t, k: t - e, g: yT[t] - yC[t], post: t >= e ? 1 : 0, yT: yT[t], yC: yC[t] });
    }
    var preRows = rows.filter(function (r) { return !r.post; }), postRows = rows.filter(function (r) { return r.post; });
    if (preRows.length < 12 || postRows.length < 3) throw new Error("needs at least 12 months before the event and 3 after");
    var tr = !!opt.trend, di = tr ? 2 : 1, design = function (r, p) { return tr ? [1, r.k, p] : [1, p]; };
    var g = rows.map(function (r) { return r.g; }), L = nwLags(rows.length);
    var r = ols(g, rows.map(function (x) { return design(x, x.post); }), { hac: L }), df = r.n - r.k;
    var params = [param(tr ? "Gap at the event, before any effect" : "Gap before the event (average)", r.beta[0], r.se[0], df)];
    if (tr) params.push(param("Gap trend, per month", r.beta[1], r.se[1], df));
    params.push(param("Effect (difference-in-differences)", r.beta[di], r.se[di], df));
    var tq = tQuantile(0.975, df);
    // what the gap would have been without the event: the pre-event average, or the fitted trend line
    var cf = rows.map(function (x) { return r.beta[0] + (tr ? r.beta[1] * x.k : 0); });
    var dev = rows.map(function (x, j) { return x.g - cf[j]; });
    var preDev = dev.slice(0, preRows.length), preSd = Math.sqrt(mean(preDev.map(function (v) { return v * v; })));
    // parallel trends: did the gap already drift before the event?
    var pt = ols(preRows.map(function (x) { return x.g; }), preRows.map(function (x) { return [1, x.k]; }), { hac: nwLags(preRows.length) });
    // placebo: pretend the event came halfway through the months before it
    var half = Math.floor(preRows.length / 2);
    var pl = ols(preRows.map(function (x) { return x.g; }), preRows.map(function (x, j) { return design(x, j >= half ? 1 : 0); }), { hac: nwLags(preRows.length) });
    var avg = function (a, f) { return mean(a.map(f)); };
    return {
      rows: rows, nPre: preRows.length, nPost: postRows.length, trend: tr, hacLags: L,
      est: r.beta[di], se: r.se[di], t: r.t[di], p: r.p[di], df: df, lo: r.beta[di] - tq * r.se[di], hi: r.beta[di] + tq * r.se[di],
      params: params, cf: cf, dev: dev, preSd: preSd, resid: r.resid, r2: r.r2, ll: r.ll, k: r.k, nobs: r.n, s2: r.ssr / r.n,
      pretrend: { slope: pt.beta[1], se: pt.se[1], p: pt.p[1] },
      placebo: { est: pl.beta[di], se: pl.se[di], p: pl.p[di], k: preRows[half].k, i: preRows[half].i },
      means: {
        preT: avg(preRows, function (x) { return x.yT; }), preC: avg(preRows, function (x) { return x.yC; }),
        postT: avg(postRows, function (x) { return x.yT; }), postC: avg(postRows, function (x) { return x.yC; }),
        preGap: avg(preRows, function (x) { return x.g; }), postGap: avg(postRows, function (x) { return x.g; }),
      },
    };
  }

  // ------------------------------------------------------------ evaluation
  /* Diebold–Mariano test on squared errors (one step ahead), with the Harvey–Leybourne–Newbold
     small-sample correction. Negative statistic: model a is more accurate than b. */
  function dieboldMariano(ea, eb) {
    var d = ea.map(function (e, i) { return e * e - eb[i] * eb[i]; }), n = d.length, dm = mean(d), v = variance(d, 0) / n;
    if (!(v > 0)) return { stat: NaN, p: NaN };
    var stat = dm / Math.sqrt(v) * Math.sqrt((n - 1) / n);
    return { stat: stat, p: tPval(stat, n - 1) };
  }
  /* Average log predictive density; for the regime model the density is the two-part mixture. */
  function logScore(y, pred, mix, th) {
    var s = 0;
    for (var i = 0; i < y.length; i++) {
      if (mix) s += Math.log(Math.max(mix[i][0] * normPdf(y[i], th.mu[0], th.sig2[0]) + mix[i][1] * normPdf(y[i], th.mu[1], th.sig2[1]), 1e-300));
      else s += gaussLL(y[i] - pred.mean[i], pred.var[i]);
    }
    return s / y.length;
  }

  return {
    models: models, did: did, ols: ols, acf: acf, ljungBox: ljungBox, jarqueBera: jarqueBera, adf: adf, nwLags: nwLags,
    dieboldMariano: dieboldMariano, logScore: logScore, nelderMead: nelderMead, mean: mean, variance: variance, mixQuantile: mixQuantile,
    normCdf: normCdf, tCdf: tCdf, chi2Pval: chi2Pval, fPval: fPval, Z80: Z80, Z95: Z95,
  };
});
