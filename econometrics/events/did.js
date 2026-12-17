/* Difference-in-differences section of /econometrics/events/: the firms an export rule
   targets against similar firms it didn't, on the same daily returns as the event studies.
   The estimate is Econ.did (/assets/econ.js) on the two groups' average daily returns. */
(function () {
  "use strict";
  var E = window.Econ, C = window.Charts, N = C.fmtNum;
  var $ = function (id) { return document.getElementById(id); };
  var D = null, PRE = 60, GAP = 20;
  var CHIP_EVENTS = ["bis2022", "bis2023", "bis2024", "aidiff2025"];
  var GROUPS = [
    { id: "us_eq", name: "U.S. toolmakers", f: function (x) { return x.c === "US" && x.seg === "eq"; } },
    { id: "for_eq", name: "Toolmakers in Japan, Europe, Korea, Taiwan and Israel", f: function (x) { return x.seg === "eq" && ["US", "CN", "HK"].indexOf(x.c) < 0; } },
    { id: "us_dev", name: "U.S. chipmakers and designers", f: function (x) { return x.c === "US" && x.seg === "dev"; } },
    { id: "for_dev", name: "Chipmakers outside the U.S. and China", f: function (x) { return x.seg === "dev" && ["US", "CN", "HK"].indexOf(x.c) < 0; } },
    { id: "cn", name: "Chinese and Hong Kong chip firms", f: function (x) { return x.c === "CN" || x.c === "HK"; } },
    { id: "test", name: "Test and measurement makers", f: function (x) { return x.seg === "test"; } },
    { id: "us_all", name: "All U.S. chip firms", f: function (x) { return x.c === "US"; } },
    { id: "ex", name: "Chip firms outside the U.S. and China", f: function (x) { return ["US", "CN", "HK"].indexOf(x.c) < 0; } },
  ];
  var G = {}; GROUPS.forEach(function (g) { G[g.id] = g; });
  var DEF = {
    bis2022: ["us_eq", "for_eq", "Did the rule hit U.S. toolmakers, which it bound, harder than foreign toolmakers, which it didn't yet?"],
    bis2023: ["cn", "ex", "Did Chinese firms gain against chip firms outside the U.S. and China when the rules tightened?"],
    bis2024: ["us_eq", "for_eq", "Did U.S. toolmakers lose ground to foreign rivals when the rules reached more tools?"],
    aidiff2025: ["us_dev", "for_dev", "Did the rule capping AI-chip exports by country hit U.S. chipmakers against chipmakers elsewhere?"],
  };
  var S = { e: "bis2022", a: "us_eq", b: "for_eq", adj: 1, post: 5 };

  function pc(v, d) { var x = (Math.exp(v) - 1) * 100; return (x > 0 ? "+" : x < 0 ? "−" : "") + N(Math.abs(x), d === undefined ? 1 : d) + "%"; }
  function lc(s) { return /^(U\.S\.|Chinese)/.test(s) ? s : s.charAt(0).toLowerCase() + s.slice(1); }
  function pq(p) { return p < 0.001 ? "p < 0.001" : "p = " + N(p, 3); }
  function chips() { return D.firms.filter(function (x) { return x.u === "chips"; }); }
  function members(gid) { return chips().filter(G[gid].f); }

  /* A group's average daily log return (abnormal, if adjusting for the home market), day by day.
     A firm's non-trading day counts as no change. */
  function groupReturns(gid, adj) {
    var firms = members(gid), n = D.days.length, out = [];
    for (var t = 0; t < n; t++) {
      var s = 0, k = 0;
      for (var j = 0; j < firms.length; j++) {
        var f = firms[j], r = f.r[t], m = D.indexes[f.ix] && D.indexes[f.ix].r[t];
        if (r === null || r === undefined) { k++; continue; }
        var lr = Math.log(1 + r / 10000);
        if (adj) lr -= (m === null || m === undefined) ? 0 : Math.log(1 + m / 10000);
        s += lr; k++;
      }
      out.push(k ? s / firms.length : null);
    }
    return out;
  }
  function dayIndex(date) { for (var i = 0; i < D.days.length; i++) if (D.days[i] >= date) return i; return -1; }

  function run() {
    var ev = D.events.filter(function (x) { return x.id === S.e; })[0];
    var A = groupReturns(S.a, S.adj), B = groupReturns(S.b, S.adj), e0 = dayIndex(ev.date), post = +S.post;
    var na = members(S.a).length, nb = members(S.b).length;
    controls(ev);
    if (S.a === S.b || !na || !nb) { $("did-result").textContent = "Pick two different groups."; return; }
    var r = E.did(A, B, e0, PRE, post);
    var cum = r.est * post, cse = r.se * post, lo = cum - 1.96 * cse, hi = cum + 1.96 * cse;
    var moved = (Math.exp(cum) - 1) * 100;
    $("did-result").textContent = "Over the " + post + " trading days from " + C.fmtDay(D.days[e0], true) + ", " + G[S.a].name + " (" + na + ") " + (moved < 0 ? "lost " : "gained ") + N(Math.abs(moved), 1) + "% " + (moved < 0 ? "against " : "on ") + lc(G[S.b].name) + " (" + nb + ")" +
      ", against how the two compared over the " + PRE + " days before (95% range " + pc(lo) + " to " + pc(hi) + ").";
    // ordinary days: the same comparison started on days away from any event
    var evDays = D.events.map(function (x) { return dayIndex(x.date); }), ord = [];
    for (var t = PRE; t + post <= D.days.length; t++) {
      if (evDays.some(function (d) { return Math.abs(t - d) <= GAP; })) continue;
      var s0 = 0, s1 = 0, ok = true;
      for (var i = t - PRE; i < t; i++) { if (A[i] === null || B[i] === null) { ok = false; break; } s0 += A[i] - B[i]; }
      for (i = t; i < t + post && ok; i++) { if (A[i] === null || B[i] === null) { ok = false; break; } s1 += A[i] - B[i]; }
      if (ok) ord.push(s1 - post * s0 / PRE);
    }
    var bigger = ord.filter(function (v) { return Math.abs(v) >= Math.abs(cum); }).length / ord.length;
    var preGap = r.params[0], drift = preGap.p < 0.05;
    $("did-sub").textContent = (r.p < 0.05 ? "The usual test calls that unlikely to be chance (" + pq(r.p) + "), " : "The usual test can’t tell it from chance (" + pq(r.p) + "), ") +
      "and a gap at least that large opened on " + N(bigger * 100, bigger < 0.1 ? 1 : 0) + "% of " + ord.length + " ordinary " + post + "-day stretches" + (bigger < 0.05 ? ", so it stands out." : ", so it doesn’t stand out.") +
      (drift ? " Before the event the first group was already " + (preGap.est > 0 ? "gaining on" : "losing to") + " the second by " + pc(preGap.est * PRE, 1) + " over " + PRE + " days; the estimate subtracts that pace." : "");
    // chart: cumulative return gap, net of its pre-event pace
    var pts = [], accA = 0, accB = 0, mA = 0, mB = 0;
    for (var k = e0 - PRE; k < e0; k++) { mA += (A[k] || 0) / PRE; mB += (B[k] || 0) / PRE; }
    var rowsA = [], rowsB = [];
    for (k = e0 - PRE; k < e0 + post; k++) {
      accA += (A[k] || 0) - mA; accB += (B[k] || 0) - mB;
      var lab = String(k - e0);
      rowsA.push([lab, 100 * accA]); rowsB.push([lab, 100 * accB]);
    }
    $("did-legend").innerHTML = '<li><i style="background:var(--series-1)"></i>' + G[S.a].name + '</li><li><i style="background:var(--series-2)"></i>' + G[S.b].name + "</li>";
    C.line($("did-chart"), {
      kind: "cat", height: 260, zero: true, endLabels: false, label: "Cumulative return of each group, net of its pre-event pace",
      series: [{ name: G[S.a].name, color: "var(--series-1)", points: rowsA }, { name: G[S.b].name, color: "var(--series-2)", points: rowsB }],
      marker: { x: "0", label: ev.name }, fmt: function (v) { return (v > 0 ? "+" : v < 0 ? "−" : "") + N(Math.abs(v), 1) + "%"; },
      tickFmt: function (v) { return N(v, 0) + "%"; }, xFmt: function (x) { return x.replace("-", "−"); },
      tipX: function (x) { var d = +x; return d === 0 ? "Day 0, " + C.fmtDay(D.days[e0], true) : (d < 0 ? "Day −" + Math.abs(d) : "Day +" + d) + ", " + C.fmtDay(D.days[e0 + d], true); },
    });
    $("did-note").textContent = "Each group's average daily " + (S.adj ? "return minus its home market's" : "return") + ", added up from " + PRE + " trading days before the event and net of the group's average pace over those days, so both lines run flat before the event if nothing was going on. " +
      "The estimate is the gap between the lines after day 0. A placebo event " + Math.abs(r.placebo.k) + " days early finds " + pc(r.placebo.est * post) + " (" + pq(r.placebo.p) + ").";
  }

  function controls(ev) {
    var opt = function (sel) { return GROUPS.map(function (g) { return '<option value="' + g.id + '"' + (g.id === sel ? " selected" : "") + ">" + g.name + " (" + members(g.id).length + ")</option>"; }).join(""); };
    $("did-e").innerHTML = CHIP_EVENTS.map(function (id) { var x = D.events.filter(function (e) { return e.id === id; })[0]; return '<option value="' + id + '"' + (id === S.e ? " selected" : "") + ">" + x.name + ", " + C.fmtDay(x.date, true) + "</option>"; }).join("");
    $("did-a").innerHTML = opt(S.a); $("did-b").innerHTML = opt(S.b);
    $("did-post").value = String(S.post); $("did-adj").checked = !!S.adj;
    $("did-q").textContent = DEF[S.e] && S.a === DEF[S.e][0] && S.b === DEF[S.e][1] ? DEF[S.e][2] : "";
  }

  document.addEventListener("change", function (e) {
    var id = e.target.id;
    if (id === "did-e") { S.e = e.target.value; S.a = DEF[S.e][0]; S.b = DEF[S.e][1]; run(); }
    else if (id === "did-a") { S.a = e.target.value; run(); }
    else if (id === "did-b") { S.b = e.target.value; run(); }
    else if (id === "did-post") { S.post = +e.target.value; run(); }
    else if (id === "did-adj") { S.adj = e.target.checked ? 1 : 0; run(); }
  });

  fetch("/econometrics/events/data.json").then(function (r) { if (!r.ok) throw new Error(r.status); return r.json(); }).then(function (d) {
    D = d; run();
  }).catch(function (e) { $("did-result").textContent = "The data didn’t load."; console.error(e); });
})();
