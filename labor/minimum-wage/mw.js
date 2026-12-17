/* Minimum wage page for /labor/minimum-wage/. Data: data.json (build.py, which also runs
   the stacked estimate). One-increase estimates: Econ.did in /assets/econ.js. */
(function () {
  "use strict";
  var E = window.Econ, C = window.Charts, N = C.fmtNum;
  var $ = function (id) { return document.getElementById(id); };
  var D, OUTN = { rest: "restaurant jobs", lh: "hospitality jobs", pay: "hospitality pay" };
  var S = { out: "rest", ev: null, sort: { k: "year", dir: 1 } };
  var C1 = "var(--series-1)", C2 = "var(--series-2)", GRAY = "#9a9a9a";

  function mi(k) { return +k.slice(0, 4) * 12 + (+k.slice(5, 7) - 1); }
  function mk(i) { return Math.floor(i / 12) + "-" + ("0" + (i % 12 + 1)).slice(-2); }
  function pct(b) { return (Math.exp(b) - 1) * 100; }
  function sp(v, d) { return (v > 0 ? "+" : v < 0 ? "−" : "") + N(Math.abs(v), d === undefined ? 1 : d) + "%"; }
  function pq(p) { return p < 0.001 ? "p < 0.001" : "p = " + N(p, 3); }
  function money(v) { return "$" + N(v, 2); }
  function evKey(e) { return e.st + "-" + e.year; }
  function evName(e) { return D.states[e.st].name + ", " + e.year; }

  function series(st, out) {
    var p = D.states[st][out]; if (!p) return null;
    var o = {}, s = mi(p.start); p.v.forEach(function (v, j) { if (v !== null && v > 0) o[s + j] = Math.log(v); }); return o;
  }

  /* One increase: the raising state against the average of its steady neighbors. */
  function one(e, out) {
    var T = series(e.st, out); if (!T) return null;
    var Cs = e.ctrl.map(function (c) { return series(c, out); }).filter(Boolean); if (!Cs.length) return null;
    var e0 = e.year * 12, m0 = e0 - D.win, yT = [], yC = [];
    for (var i = m0; i < e0 + D.win; i++) {
      var ok = Cs.every(function (c) { return c[i] !== undefined; });
      yT.push(T[i] === undefined ? null : T[i]);
      yC.push(ok ? E.mean(Cs.map(function (c) { return c[i]; })) : null);
    }
    try { var r = E.did(yT, yC, D.win, D.win, D.win); } catch (err) { return null; }
    r.m0 = m0; r.ctrlUsed = e.ctrl.filter(function (c) { return series(c, out); });
    return r;
  }

  function tiles() {
    var P = D.pooled, n = D.events.length, last = Math.max.apply(null, Object.keys(D.states.NY.mw).map(Number));
    var atFed = Object.keys(D.states).filter(function (st) { return D.states[st].mw[last] <= 7.25; }).length;
    var items = [
      { t: "Increases studied", v: N(n, 0), d: "State raises since " + (D.firstYear + 2) + " with a neighbor that held its rate; " + D.events.filter(function (e) { return !e.covid; }).length + " fall outside the pandemic." },
      P.pay && { t: "Hospitality pay", v: sp(pct(P.pay.est)), d: "Relative to neighbors, two years after (" + pq(P.pay.p) + "; " + P.pay.events + " increases since 2009)." },
      P.rest && { t: "Restaurant jobs", v: sp(pct(P.rest.est)), d: "Relative to neighbors, two years after (" + pq(P.rest.p) + "; " + P.rest.events + " increases)." },
      { t: "States at $7.25", v: N(atFed, 0), d: "Of 51, including DC, in " + last + ". The federal minimum hasn’t risen since July 2009." },
    ].filter(Boolean);
    $("tiles").innerHTML = items.map(function (o) { return '<div class="panel"><h3>' + o.t + '</h3><p class="big">' + o.v + '</p><p class="delta">' + o.d + "</p></div>"; }).join("");
  }

  function pooled() {
    var P = D.pooled[S.out], name = OUTN[S.out];
    Array.prototype.forEach.call($("out").querySelectorAll("button"), function (b) { b.setAttribute("aria-pressed", String(b.dataset.out === S.out)); });
    if (!P) { $("pooled-result").textContent = "Too few increases have data for " + name + "."; $("pooled-chart").textContent = ""; return; }
    var used = P.used.map(function (k) { return D.events[k]; }), rise = E.mean(used.map(function (e) { return (e.to / e.from - 1) * 100; }));
    $("pooled-lede").textContent = P.events + " increases, averaging " + N(rise, 0) + "%, each compared with the neighboring states that held their minimum wage, over the two years before and after. " +
      P.states + " states take part, as raisers or as neighbors. Increases whose window runs into 2020 or 2021 are left out.";
    var lo = pct(P.est - 1.96 * P.se), hi = pct(P.est + 1.96 * P.se);
    $("pooled-result").textContent = "Two years after an increase, " + name + " in the raising state were " + sp(pct(P.est)) + " relative to its neighbors (95% range " + sp(lo) + " to " + sp(hi) + ").";
    var pay = D.pooled.pay, rest = D.pooled.rest, sub = P.p < 0.05 ? "Unlikely to be chance (" + pq(P.p) + "). " : "Within what chance could produce (" + pq(P.p) + "). ";
    if (S.out !== "pay" && pay && pay.p < 0.05 && pay.est > 0) sub += "Hospitality pay rose " + sp(pct(pay.est)) + " over the same comparison, so the wage increase did reach paychecks; " +
      (P.p < 0.05 ? "jobs moved " + sp(pct(P.est)) + " in response." : "jobs did not move by more than chance would allow.");
    else if (S.out === "pay") sub += P.p < 0.05 && P.est > 0 ? "This is the first check: the higher minimum did raise pay. " + (rest ? "Restaurant jobs changed " + sp(pct(rest.est)) + " (" + pq(rest.p) + ")." : "") : "";
    $("pooled-sub").textContent = sub;
    var q = P.quarters.slice().sort(function (a, b) { return a.q - b.q; });
    var lab = function (k) { return String(k); };
    C.line($("pooled-chart"), {
      kind: "cat", height: 260, zero: true, endLabels: false, label: "Effect by quarter from the increase, percent",
      series: [{ name: "Effect", color: C1, points: q.map(function (x) { return [lab(x.q), pct(x.est)]; }) }],
      bands: [{ lo: q.map(function (x) { return [lab(x.q), pct(x.est - 1.96 * x.se)]; }), hi: q.map(function (x) { return [lab(x.q), pct(x.est + 1.96 * x.se)]; }), color: C1, opacity: 0.18 }],
      marker: { x: "0", label: "Increase" }, fmt: function (v) { return sp(v, 2); }, tickFmt: function (v) { return N(v, Math.abs(v) < 10 && v % 1 ? 1 : 0) + "%"; },
      xFmt: function (x) { return (+x < 0 ? "−" : "") + "Q" + Math.abs(+x); },
      tipX: function (x) { var k = +x; return k === -1 ? "Quarter before (reference)" : k < 0 ? Math.abs(k) + " quarters before" : k === 0 ? "First quarter of the new rate" : (k + 1) + "th quarter of the new rate".replace("2th", "2nd").replace("3th", "3rd"); },
    });
    var pre = q.filter(function (x) { return x.q < -1; }), outside = pre.filter(function (x) { return Math.abs(x.est) > 1.96 * x.se; }).length;
    $("pooled-note").textContent = "Each point is the raising state's " + name + " relative to its neighbors, against the quarter before the increase. Quarters before the increase test the comparison: " +
      outside + " of " + pre.length + " sit outside their 95% range" + (outside ? ", so read the estimate with some caution." : ", as they should if the neighbors are a fair comparison.") +
      (S.out === "pay" ? " Pay data start in 2007, so this covers increases from 2009." : "");
  }

  function eventOptions() {
    $("ev").innerHTML = D.events.map(function (e) {
      return '<option value="' + evKey(e) + '"' + (evKey(e) === S.ev ? " selected" : "") + ">" + evName(e) + ": " + money(e.from) + " to " + money(e.to) + "</option>";
    }).join("");
  }

  function oneEvent() {
    var e = D.events.filter(function (x) { return evKey(x) === S.ev; })[0], name = OUTN[S.out];
    $("ev").value = S.ev;
    var r = one(e, S.out);
    if (!r) {
      $("one-result").textContent = "No " + name + " data for " + D.states[e.st].name + " or its neighbors around " + e.year + "."; $("one-sub").textContent = "";
      $("one-chart").textContent = ""; $("one-note").textContent = ""; $("one-legend").innerHTML = ""; return;
    }
    var ctrl = r.ctrlUsed.map(function (c) { return D.states[c].name; }), cname = ctrl.length > 1 ? "its neighbors" : ctrl[0];
    $("one-result").textContent = D.states[e.st].name + " raised its minimum wage from " + money(e.from) + " to " + money(e.to) + " (" + sp((e.to / e.from - 1) * 100, 0) + "). Over the next two years its " + name + " ran " +
      sp(pct(r.est)) + " relative to " + cname + " (95% range " + sp(pct(r.lo)) + " to " + sp(pct(r.hi)) + ").";
    var ptOk = r.pretrend.p >= 0.05;
    $("one-sub").textContent = (r.p < 0.05 ? "Unlikely to be chance (" + pq(r.p) + "). " : "Within what chance could produce (" + pq(r.p) + "). ") +
      (ptOk ? "Before the increase the gap held steady (" + pq(r.pretrend.p) + ")." : "But the gap was already drifting " + sp(r.pretrend.slope * 100, 2) + " a month before the increase (" + pq(r.pretrend.p) + "), so this one is less trustworthy.");
    var pre = r.rows.filter(function (x) { return !x.post; }), mT = E.mean(pre.map(function (x) { return x.yT; })), mC = E.mean(pre.map(function (x) { return x.yC; }));
    var month = function (x) { return mk(r.m0 + x.i); };
    $("one-legend").innerHTML = '<li><i style="background:' + C1 + '"></i>' + D.states[e.st].name + '</li><li><i style="background:' + C2 + '"></i>' + (ctrl.length > 1 ? "Average of " + ctrl.join(", ") : ctrl[0]) + "</li>";
    C.line($("one-chart"), {
      kind: "date", height: 260, zero: true, endLabels: false, label: D.states[e.st].name + " and its neighbors around " + e.year,
      series: [{ name: D.states[e.st].name, color: C1, points: r.rows.map(function (x) { return [month(x), 100 * (x.yT - mT)]; }) },
        { name: ctrl.length > 1 ? "Neighbors" : ctrl[0], color: C2, points: r.rows.map(function (x) { return [month(x), 100 * (x.yC - mC)]; }) }],
      marker: { x: e.year + "-01", label: "New rate" }, fmt: function (v) { return sp(v, 1); }, tickFmt: function (v) { return N(v, 0) + "%"; },
    });
    $("one-note").textContent = name.charAt(0).toUpperCase() + name.slice(1) + " as a change from each side's own average in the 24 months before January " + e.year + ", in log points × 100 (close to percent). " +
      "A placebo increase 12 months early finds " + sp(pct(r.placebo.est)) + " (" + pq(r.placebo.p) + ")" + (r.placebo.p < 0.05 ? ", a warning sign." : ", nothing beyond chance.");
  }

  function table() {
    var rows = D.events.map(function (e) {
      var r = one(e, S.out);
      return { e: e, key: evKey(e), state: D.states[e.st].name, year: e.year, rise: (e.to / e.from - 1) * 100, eff: r ? pct(r.est) : null, p: r ? r.p : null, drift: r ? r.pretrend.p < 0.05 : null, ctrl: e.ctrl.map(function (c) { return c; }).join(", ") };
    });
    var cols = [["state", "State"], ["year", "Year"], ["rise", "Rise"], ["ctrl", "Compared with"], ["eff", "Effect on " + OUTN[S.out]], ["p", "p"]];
    var k = S.sort.k, dir = S.sort.dir;
    rows.sort(function (a, b) { var x = a[k], y = b[k]; if (x === null) return 1; if (y === null) return -1; return (typeof x === "string" ? x.localeCompare(y) : x - y) * dir; });
    var t = $("tbl");
    t.tHead.innerHTML = "<tr>" + cols.map(function (c) {
      var on = c[0] === k;
      return '<th scope="col"' + (on ? ' aria-sort="' + (dir > 0 ? "ascending" : "descending") + '"' : "") + '><button type="button" data-sort="' + c[0] + '">' + c[1] + (on ? (dir > 0 ? " ↑" : " ↓") : "") + "</button></th>";
    }).join("") + "</tr>";
    t.tBodies[0].innerHTML = rows.map(function (r) {
      return '<tr data-ev="' + r.key + '"' + (r.key === S.ev ? ' class="on"' : "") + '><th scope="row" style="font-weight:400">' + r.state + "</th><td>" + r.year + "</td><td>" + money(r.e.from) + " → " + money(r.e.to) +
        " <small style=\"color:var(--ink-3)\">(" + sp(r.rise, 0) + ")</small></td><td>" + r.ctrl + "</td><td" + (r.drift ? ' class="flag" title="The gap was already drifting before the increase"' : "") + ">" +
        (r.eff === null ? "–" : sp(r.eff) + (r.drift ? " ⚑" : "") + (r.e.covid ? " †" : "")) + "</td><td" + (r.p !== null && r.p < 0.05 ? ' class="sig"' : "") + ">" + (r.p === null ? "–" : r.p < 0.001 ? "<0.001" : N(r.p, 3)) + "</td></tr>";
    }).join("");
  }

  function render() { pooled(); eventOptions(); oneEvent(); table(); }

  document.addEventListener("click", function (ev) {
    var b = ev.target.closest("button");
    if (b && b.dataset.out) { S.out = b.dataset.out; render(); return; }
    if (b && b.dataset.sort) { var k = b.dataset.sort; S.sort = { k: k, dir: S.sort.k === k ? -S.sort.dir : (k === "state" || k === "ctrl" || k === "year" ? 1 : -1) }; table(); return; }
    var tr = ev.target.closest("#tbl tbody tr");
    if (tr) { S.ev = tr.dataset.ev; oneEvent(); table(); $("one").scrollIntoView({ behavior: "smooth", block: "start" }); }
  });
  $("ev").addEventListener("change", function () { S.ev = this.value; oneEvent(); table(); });

  fetch("/labor/minimum-wage/data.json", { cache: "no-cache" }).then(function (r) { if (!r.ok) throw new Error(r.status); return r.json(); }).then(function (d) {
    D = d;
    var ny = D.events.filter(function (e) { return e.st === "NY" && e.year === 2014; })[0];
    S.ev = evKey(ny || D.events[D.events.length - 1]);
    $("asof").textContent = "BLS payroll data through " + C.fmtDay(D.states.NY.lh.start.slice(0, 4) === "1990" ? mk(mi(D.states.NY.lh.start) + D.states.NY.lh.v.length - 1) : D.built.slice(0, 7)) + ". Updated " + C.fmtDay(D.built.slice(0, 10)) + ".";
    tiles(); render();
  }).catch(function (e) { $("asof").textContent = "The data didn’t load. Reload the page, or open data.json under Sources and methods."; console.error(e); });
})();
