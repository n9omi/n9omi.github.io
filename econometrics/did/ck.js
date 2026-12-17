/* Card–Krueger replication for /econometrics/did/. Data: data.json (built by build.py).
   Least squares: /assets/econ.js. Charts: /assets/charts.js. Settings live in the URL hash. */
(function () {
  "use strict";
  var E = window.Econ, C = window.Charts, N = C.fmtNum;
  var $ = function (id) { return document.getElementById(id); };
  var DEFAULT = { cmp: "pa", out: "fte", treat: "nj", pt: "0.5", closed: "perm", smp: "both", ctl: 0, reg: 0 };
  var S = JSON.parse(JSON.stringify(DEFAULT)), STORES = [];
  var C1 = "var(--series-1)", C2 = "var(--series-2)";
  var W1 = "Feb–Mar 1992", W2 = "Nov–Dec 1992";
  var OUT = {
    fte: { name: "Employment", unit: "full-time-equivalent workers per store", short: "FTE workers", f: function (v) { return N(v, 2); } },
    wage: { name: "Starting wage", unit: "dollars an hour", short: "$/hour", f: function (v) { return "$" + N(v, 2); } },
    ft: { name: "Full-time share", unit: "percent of full-time-equivalent employment", short: "%", f: function (v) { return N(v, 1) + "%"; } },
    meal: { name: "Price of a meal", unit: "dollars (soda, fries and a main item, with tax)", short: "$", f: function (v) { return "$" + N(v, 2); } },
    hours: { name: "Hours open", unit: "hours a day", short: "hours", f: function (v) { return N(v, 2); } },
  };
  var sgn = function (v, f) { return (v > 0 ? "+" : v < 0 ? "−" : "") + f(Math.abs(v)).replace("$-", "$"); };
  var pfmt = function (p) { return p < 0.001 ? "p < 0.001" : "p = " + N(p, 3); };

  // ------------------------------------------------------------ data
  function load(d) {
    var ix = {}; d.cols.forEach(function (c, i) { ix[c] = i; });
    STORES = d.rows.map(function (r) { var o = {}; for (var c in ix) o[c] = r[ix[c]]; return o; });
  }
  function fte(s, w, pt) {
    var f = s["empft" + w], p = s["emppt" + w], m = s["nmgrs" + w];
    return f === null || p === null || m === null ? null : f + m + pt * p;
  }
  /* One store's outcome in survey 1 or 2 under the current settings (null if missing). */
  function outcome(s, w, o) {
    var sfx = w === 1 ? "" : "2", pt = +o.pt, st = s.status2;
    var closedTemp = st === 2 || st === 4 || st === 5;
    if (w === 2 && o.closed === "drop" && st !== 1 && st !== 0) return null;
    if (o.out === "fte") {
      if (w === 2 && closedTemp && o.closed === "all") return 0;
      return fte(s, sfx, pt);
    }
    if (o.out === "ft") { var e = fte(s, sfx, pt); return e && s["empft" + sfx] !== null ? 100 * s["empft" + sfx] / e : null; }
    if (o.out === "wage") return s["wage_st" + sfx];
    if (o.out === "hours") return s["hrsopen" + sfx];
    if (o.out === "meal") { var a = s["psoda" + sfx], b = s["pfry" + sfx], c = s["pentree" + sfx]; return a === null || b === null || c === null ? null : a + b + c; }
  }
  // which group a store is in: 1 treated, 0 comparison, null left out
  function group(s, o) {
    if (o.cmp === "pa") return s.state === 1 ? 1 : 0;
    if (s.state !== 1 || s.wage_st === null) return null;
    return s.wage_st === 4.25 ? 1 : s.wage_st >= 5 ? 0 : null;
  }
  function gap(s) {
    if (s.state === 0 || s.wage_st === null) return s.state === 0 ? 0 : null;
    return s.wage_st >= 5.05 ? 0 : (5.05 - s.wage_st) / s.wage_st;
  }
  function sample(o) {
    var rows = [];
    STORES.forEach(function (s) {
      var g = group(s, o); if (g === null) return;
      var y1 = outcome(s, 1, o), y2 = outcome(s, 2, o); if (y1 === null || y2 === null) return;
      // the paper's Table 4 sample: wages in both surveys, or closed for good
      if (o.smp === "wage" && !(s.status2 === 3 || (s.wage_st !== null && s.wage_st2 !== null))) return;
      var gp = gap(s); if (o.treat === "gap" && gp === null) return;
      rows.push({ s: s, g: g, y1: y1, y2: y2, d: y2 - y1, gap: gp });
    });
    return rows;
  }

  // ------------------------------------------------------------ statistics
  function meanSe(a) {
    var n = a.length, m = E.mean(a), v = n > 1 ? E.variance(a, 1) : NaN;
    return { m: m, se: Math.sqrt(v / n), v: v, n: n };
  }
  function diff(a, b) { // a − b, independent groups
    var se = Math.sqrt(a.se * a.se + b.se * b.se), z = (a.m - b.m) / se;
    return { m: a.m - b.m, se: se, p: 2 * (1 - E.normCdf(Math.abs(z))) };
  }
  function regress(rows, o) {
    var names = [o.treat === "gap" ? "Wage gap" : "New Jersey"], X = rows.map(function (r) {
      var x = [1, o.treat === "gap" ? r.gap : r.g];
      if (o.ctl) x.push(r.s.chain === 1 ? 1 : 0, r.s.chain === 2 ? 1 : 0, r.s.chain === 3 ? 1 : 0, r.s.co_owned);
      if (o.reg) x.push(r.s.centralj, r.s.southj, r.s.pa1, r.s.pa2);
      return x;
    });
    if (o.ctl) names.push("Burger King", "KFC", "Roy Rogers", "Company-owned");
    if (o.reg) names.push("Central NJ", "Southern NJ", "Philadelphia suburbs, PA", "Easton area, PA");
    // drop controls that never vary in this sample (e.g. Pennsylvania regions in a New Jersey-only comparison)
    var keep = X[0].map(function (_, j) { return j < 2 || X.some(function (x) { return x[j] !== X[0][j]; }); });
    X = X.map(function (x) { return x.filter(function (_, j) { return keep[j]; }); });
    names = names.filter(function (_, j) { return keep[j + 1]; });
    var r = E.ols(rows.map(function (x) { return x.d; }), X);
    r.names = ["Constant"].concat(names);
    return r;
  }

  // ------------------------------------------------------------ the paper's numbers
  var PAPER = [
    ["Employment before, Pennsylvania", 23.33, 1.35, function (o) { return wave(o, 0, 1); }],
    ["Employment before, New Jersey", 20.44, 0.51, function (o) { return wave(o, 1, 1); }],
    ["Employment after, Pennsylvania", 21.17, 0.94, function (o) { return wave(o, 0, 2); }],
    ["Employment after, New Jersey", 21.03, 0.52, function (o) { return wave(o, 1, 2); }],
    ["Change, same stores, Pennsylvania", -2.28, 1.25, function (o) { return chg(o, 0); }],
    ["Change, same stores, New Jersey", 0.47, 0.48, function (o) { return chg(o, 1); }],
    ["Difference-in-differences, same stores", 2.75, 1.34, function (o) { return diff(chg(o, 1), chg(o, 0)); }, true],
    ["Same, temporary closures as zero jobs", 2.51, 1.35, function (o) { var q = Object.assign({}, o, { closed: "all" }); return diff(chg(q, 1), chg(q, 0)); }],
    ["Regression (i): New Jersey", 2.33, 1.19, function (o) { return coef(o, { smp: "wage" }); }, true],
    ["Regression (ii): New Jersey, with chain and ownership", 2.30, 1.20, function (o) { return coef(o, { smp: "wage", ctl: 1 }); }],
    ["Regression (iii): wage gap", 15.65, 6.08, function (o) { return coef(o, { smp: "wage", treat: "gap" }); }],
    ["Regression (iv): wage gap, with chain and ownership", 14.92, 6.21, function (o) { return coef(o, { smp: "wage", treat: "gap", ctl: 1 }); }],
    ["Regression (v): wage gap, with chain and region", 11.91, 7.39, function (o) { return coef(o, { smp: "wage", treat: "gap", ctl: 2, reg: 1 }); }],
  ];
  function wave(o, st, w) {
    var a = STORES.filter(function (s) { return s.state === st; }).map(function (s) { return outcome(s, w, o); }).filter(function (v) { return v !== null; });
    return meanSe(a);
  }
  function chg(o, g) { return meanSe(sample(o).filter(function (r) { return r.g === g; }).map(function (r) { return r.d; })); }
  function coef(o, extra) {
    var q = Object.assign({}, o, extra), rows = sample(q);
    // column (v) of the paper's Table 4 uses chain dummies and region but not ownership
    if (q.ctl === 2) {
      var X = rows.map(function (r) { return [1, r.gap, r.s.chain === 1 ? 1 : 0, r.s.chain === 2 ? 1 : 0, r.s.chain === 3 ? 1 : 0, r.s.centralj, r.s.southj, r.s.pa1, r.s.pa2]; });
      var rr = E.ols(rows.map(function (r) { return r.d; }), X);
      return { m: rr.beta[1], se: rr.se[1] };
    }
    var r = regress(rows, q); return { m: r.beta[1], se: r.se[1] };
  }
  function renderReplication() {
    var base = Object.assign({}, DEFAULT), t = $("rep");
    t.tHead.innerHTML = '<tr><th scope="col">Statistic</th><th scope="col">Paper</th><th scope="col">Recomputed here</th></tr>';
    var exact = 0;
    t.tBodies[0].innerHTML = PAPER.map(function (p) {
      var r = p[3](base), same = N(r.m, 2) === N(p[1], 2) && N(r.se, 2) === N(p[2], 2);
      if (same) exact++;
      var cell = function (m, se) { return N(m, 2).replace("-", "−") + " <small>(" + N(se, 2) + ")</small>"; };
      return "<tr" + (p[4] ? ' class="total"' : "") + '><th scope="row" style="font-weight:' + (p[4] ? 700 : 400) + '">' + p[0] + "</th><td>" + cell(p[1], p[2]) +
        '</td><td class="' + (same ? "match" : "diff") + '">' + cell(r.m, r.se) + "</td></tr>";
    }).join("");
    $("rep-note").textContent = exact + " of " + PAPER.length + " estimates and standard errors match the published tables to the second decimal. Employment is in full-time-equivalent workers per store; standard errors in brackets. " +
      "Regressions are on each store's change in employment, using the " + sample(Object.assign({}, base, { smp: "wage" })).length + " stores that reported wages in both surveys or closed for good.";
  }

  // ------------------------------------------------------------ the interactive part
  function readHash() {
    location.hash.slice(1).split("&").forEach(function (kv) {
      var p = kv.split("="); if (p[0] in DEFAULT) S[p[0]] = typeof DEFAULT[p[0]] === "number" ? +p[1] : decodeURIComponent(p[1] || "");
    });
  }
  function writeHash() { history.replaceState(null, "", "#" + Object.keys(DEFAULT).map(function (k) { return k + "=" + encodeURIComponent(S[k]); }).join("&")); }
  function controls() {
    Array.prototype.forEach.call(document.querySelectorAll(".filters[data-k]"), function (box) {
      var k = box.dataset.k;
      Array.prototype.forEach.call(box.querySelectorAll("button"), function (b) {
        b.setAttribute("aria-pressed", String(String(S[k]) === b.dataset.v));
        b.disabled = (k === "pt" || k === "closed") && S.out !== "fte" && !(k === "pt" && S.out === "ft");
      });
    });
    Array.prototype.forEach.call(document.querySelectorAll("[data-c]"), function (c) { c.checked = !!+S[c.dataset.c]; });
    $("cmp-what").textContent = S.cmp === "pa" ? "All New Jersey stores against all Pennsylvania stores, as in the paper's headline." :
      "Within New Jersey: stores paying exactly $4.25 before the increase, which had to raise pay the most, against stores already paying $5.00 or more, which barely had to. Stores in between are left out.";
    $("treat-what").textContent = S.treat === "nj" ? "A yes-or-no indicator for the stores the increase applied to." :
      "How far each store's starting wage was below $5.05, as a share of that wage: the raise the law forced on it. Zero for stores already at $5.05.";
  }

  function run() {
    writeHash(); controls();
    var o = S, rows = sample(o), O = OUT[o.out], f = O.f;
    var tr = rows.filter(function (r) { return r.g === 1; }), cm = rows.filter(function (r) { return r.g === 0; });
    var cmpName = o.cmp === "pa" ? "Pennsylvania" : "NJ stores at $5+", trName = o.cmp === "pa" ? "New Jersey" : "NJ stores at $4.25";
    var b1 = meanSe(tr.map(function (r) { return r.y1; })), b0 = meanSe(cm.map(function (r) { return r.y1; }));
    var a1 = meanSe(tr.map(function (r) { return r.y2; })), a0 = meanSe(cm.map(function (r) { return r.y2; }));
    var d1 = meanSe(tr.map(function (r) { return r.d; })), d0 = meanSe(cm.map(function (r) { return r.d; })), dd = diff(d1, d0);
    var reg = regress(rows, o), eff = reg.beta[1], se = reg.se[1], p = reg.p[1];

    // headline
    var h;
    if (o.treat === "nj") h = "Relative to " + (o.cmp === "pa" ? "Pennsylvania" : "New Jersey stores already paying $5 or more") + ", " + (o.cmp === "pa" ? "New Jersey restaurants'" : "the $4.25 stores'") + " " +
      O.name.toLowerCase() + " changed by " + sgn(eff, f) + (o.out === "fte" ? " full-time-equivalent workers" : "") + " per store (95% range " + sgn(eff - 1.96 * se, f) + " to " + sgn(eff + 1.96 * se, f) + ").";
    else h = "A store whose wage had to rise 10% saw its " + O.name.toLowerCase() + " change by " + sgn(eff * 0.1, f) + (o.out === "fte" ? " full-time-equivalent workers" : "") +
      " relative to stores that didn't have to raise pay (95% range " + sgn((eff - 1.96 * se) * 0.1, f) + " to " + sgn((eff + 1.96 * se) * 0.1, f) + ").";
    $("headline").textContent = h;
    var pre = o.out === "fte" ? " That is " + N(Math.abs(eff * (o.treat === "gap" ? 0.1 : 1)) / b1.m * 100, 1) + "% of the average staff at " + (o.cmp === "pa" ? "a New Jersey store" : "a $4.25 store") + " before the increase." : "";
    $("subline").textContent = (p < 0.05 ? "Unlikely to be chance (" : "Within what chance could produce (") + pfmt(p) + ", " + rows.length + " stores)." + pre;

    // slope chart: before and after, with the path the treated group would have followed
    $("slope-read").textContent = O.name + ", " + O.unit + ", average per store. The dashed line is where " + trName + " would have ended up had it changed like " + cmpName + ".";
    C.line($("slope"), {
      kind: "cat", height: 240, endRoom: 150, label: O.name + " before and after, by group",
      series: [
        { name: trName, color: C1, points: [[W1, b1.m], [W2, a1.m]] },
        { name: cmpName, color: C2, points: [[W1, b0.m], [W2, a0.m]] },
        { name: "If it had moved like " + (o.cmp === "pa" ? "PA" : "them"), color: C1, dash: "4 3", points: [[W1, b1.m], [W2, b1.m + d0.m]] },
      ], fmt: f, tickFmt: function (v) { return N(v, Math.abs(v) < 10 && v % 1 ? 1 : 0); },
    });

    // two-by-two table
    var cell = function (x, sig) { return sig(x.m) + " <small>(" + N(x.se, 2) + ")</small>"; }, plain = function (v) { return f(v); }, ch = function (v) { return sgn(v, f); };
    var t = $("dd");
    t.tHead.innerHTML = '<tr><th scope="col"></th><th scope="col">' + trName + '</th><th scope="col">' + cmpName + '</th><th scope="col">Difference</th></tr>';
    var dB = diff(b1, b0), dA = diff(a1, a0);
    t.tBodies[0].innerHTML =
      '<tr><th scope="row" style="font-weight:400">Before <small>' + W1 + "</small></th><td>" + cell(b1, plain) + "</td><td>" + cell(b0, plain) + "</td><td>" + cell(dB, ch) + "</td></tr>" +
      '<tr><th scope="row" style="font-weight:400">After <small>' + W2 + "</small></th><td>" + cell(a1, plain) + "</td><td>" + cell(a0, plain) + "</td><td>" + cell(dA, ch) + "</td></tr>" +
      '<tr class="total"><th scope="row">Change</th><td>' + cell(d1, ch) + "</td><td>" + cell(d0, ch) + "</td><td>" + cell(dd, ch) + "</td></tr>";
    $("tbl-read").textContent = "Average per store, standard errors in brackets. The same " + rows.length + " stores in both rows (" + tr.length + " and " + cm.length + "). The bottom-right cell is the difference-in-differences.";

    // regression table
    $("reg-read").textContent = "Each store's change in " + O.name.toLowerCase() + " on " + (o.treat === "gap" ? "its wage gap" : "a New Jersey indicator") + (o.ctl || o.reg ? " and the controls" : "") +
      ", by least squares. " + (o.treat === "gap" ? "The coefficient is the change for a store whose wage had to rise 100%; the headline scales it to a 10% raise." : "With no controls, its coefficient equals the bottom-right cell of the table above.");
    var rt = $("reg");
    rt.tHead.innerHTML = '<tr><th scope="col">Variable</th><th scope="col">Estimate</th><th scope="col">Std. error</th><th scope="col">t</th><th scope="col">p</th></tr>';
    rt.tBodies[0].innerHTML = reg.names.map(function (nm, j) {
      return '<tr><th scope="row" style="font-weight:' + (j === 1 ? 700 : 400) + '">' + nm + "</th><td>" + N(reg.beta[j], 3).replace("-", "−") + "</td><td>" + N(reg.se[j], 3) + "</td><td>" +
        N(reg.t[j], 2).replace("-", "−") + "</td><td" + (reg.p[j] < 0.05 ? ' class="sig"' : "") + ">" + (reg.p[j] < 0.001 ? "<0.001" : N(reg.p[j], 3)) + "</td></tr>";
    }).join("");
    $("reg-note").textContent = reg.n + " stores. Standard error of the regression " + N(Math.sqrt(reg.s2), 2) + ", R² " + N(reg.r2, 3) + ". Bold p-values are below 0.05. Conventional standard errors, as in the paper" +
      (o.treat === "nj" && !o.ctl && !o.reg ? "; they assume both groups are equally noisy, so they come out " + (se < dd.se ? "smaller" : "larger") + " than the table's " + N(dd.se, 2) + ", which doesn't." : ".");

    interpret(o, { tr: tr, cm: cm, b1: b1, b0: b0, d1: d1, d0: d0, dd: dd, eff: eff, se: se, p: p, trName: trName, cmpName: cmpName });
  }

  function interpret(o, r) {
    var O = OUT[o.out], f = O.f, ch = function (v) { return sgn(v, f); }, items = [];
    var wageRows = sample(Object.assign({}, o, { out: "wage", treat: "nj", ctl: 0, reg: 0 }));
    var wd = diff(meanSe(wageRows.filter(function (x) { return x.g === 1; }).map(function (x) { return x.d; })), meanSe(wageRows.filter(function (x) { return x.g === 0; }).map(function (x) { return x.d; })));
    items.push(["What is being compared", "The change in " + O.name.toLowerCase() + " at " + r.trName + " restaurants (" + r.tr.length + " stores) against the change at " + r.cmpName + " restaurants (" + r.cm.length +
      "), between " + W1 + " and " + W2 + ". Taking the difference of the two changes removes whatever hit both groups at once: the season, the 1992 economy, the chains' national pricing."]);
    items.push(["Did the law bite?", "Yes. Starting wages at " + r.trName + " stores rose " + sgn(wd.m, OUT.wage.f) + " an hour more than at " + r.cmpName + " stores (" + pfmt(wd.p) + "). " +
      "That check comes first: if wages hadn't moved, no change in employment could be blamed on the law."]);
    var main = o.out === "fte"
      ? (r.eff > 0 ? "<b>Employment did not fall where the wage rose; if anything it rose</b>, by " + ch(r.d1.m) + " workers per store against " + ch(r.d0.m) + " at the comparison stores."
        : "<b>Employment fell relative to the comparison stores</b>, " + ch(r.d1.m) + " workers per store against " + ch(r.d0.m) + ".")
      : "<b>" + O.name + " changed by " + ch(r.d1.m) + " at " + r.trName + " stores and " + ch(r.d0.m) + " at " + r.cmpName + " stores</b>, a difference of " + ch(r.dd.m) + ".";
    items.push(["What it found", main + " " + (r.p < 0.05 ? "The difference is unlikely to be chance (" + pfmt(r.p) + ")." : "The difference could be chance (" + pfmt(r.p) + "), so the data can't rule out no effect.") +
      (o.out === "fte" && r.p >= 0.05 && r.eff > 0 ? " They also can't rule out a small loss: the 95% range includes it." : "")]);
    items.push(["What it assumes", "That without the increase, " + r.trName + " stores would have changed the same way as " + r.cmpName + " stores. With only one survey before the increase there is no earlier trend to check that against, " +
      "which is the design's weak point here. " + (o.cmp === "pa" ? "Switching the comparison to New Jersey stores already paying $5 tests it another way: those stores shared New Jersey's economy but not the wage shock." :
        "Comparing within New Jersey removes differences between the two states' economies, but the high-wage stores differ in other ways: bigger, and more often company-owned.")]);
    items.push(["What you cannot infer", "What a larger increase, or one in a different industry or decade, would do. Fast food in 1992 was a low-margin industry facing one modest raise; the result is about that raise. " +
      "Survey answers are also noisy: a manager's count of part-time workers in a phone interview, twice."]);
    $("interp").innerHTML = items.map(function (it) { return "<dt>" + it[0] + "</dt><dd>" + it[1] + "</dd>"; }).join("");
  }

  document.addEventListener("click", function (e) {
    var b = e.target.closest(".filters[data-k] button"); if (!b || b.disabled) return;
    S[b.parentNode.dataset.k] = b.dataset.v; run();
  });
  document.addEventListener("change", function (e) { if (e.target.dataset.c) { S[e.target.dataset.c] = e.target.checked ? 1 : 0; run(); } });

  fetch("/econometrics/did/data.json", { cache: "no-cache" }).then(function (r) { if (!r.ok) throw new Error(r.status); return r.json(); }).then(function (d) {
    load(d); readHash();
    $("asof").textContent = STORES.length + " restaurants: " + STORES.filter(function (s) { return s.state === 1; }).length + " in New Jersey, " + STORES.filter(function (s) { return s.state === 0; }).length + " in Pennsylvania.";
    renderReplication(); run();
  }).catch(function (e) { $("asof").textContent = "The data didn’t load. Reload the page, or open data.json under Sources and methods."; console.error(e); });
})();
