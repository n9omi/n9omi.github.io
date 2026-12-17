/* Local Law 97 page, /energy/ll97/. The estimates are made in build.py; this page draws them. */
(function () {
  "use strict";
  var C = window.Charts, N = C.fmtNum;
  var $ = function (id) { return document.getElementById(id); };
  var D, S = { key: "all", sample: "all", out: "ghg" };
  var C1 = "var(--series-1)", C2 = "var(--series-2)";
  var NAME = { all: "apartment and office buildings", mf: "apartment buildings", office: "office buildings" };
  var OUT = { ghg: "emissions per square foot", eui: "energy use per square foot" };

  function pc(b) { return (Math.exp(b) - 1) * 100; }
  function sp(v, d) { return (v > 0 ? "+" : v < 0 ? "−" : "") + N(Math.abs(v), d === undefined ? 1 : d) + "%"; }
  function z(e) { return Math.abs(e.est / e.se); }
  function pval(e) { var x = z(e), t = 1 / (1 + 0.2316419 * x), d = 0.3989423 * Math.exp(-x * x / 2), p = d * t * (0.3193815 + t * (-0.3565638 + t * (1.781478 + t * (-1.821256 + t * 1.330274)))); return 2 * p; }
  function pq(e) { var p = pval(e); return p < 0.001 ? "p < 0.001" : "p = " + N(p, 3); }
  function range(e) { return sp(pc(e.est - 1.96 * e.se)) + " to " + sp(pc(e.est + 1.96 * e.se)); }

  function tiles() {
    var sh = D.share.all, first = sh[0], last = sh[sh.length - 1], v = D.variants["all|all|ghg"], nv = D.variants["near|all|ghg"];
    var items = [
      { t: "Over their 2024 cap", v: N(last.over, 1) + "%", d: "Of " + N(last.n, 0) + " apartment and office buildings reporting for " + last.year + ", down from " + N(first.over, 1) + "% in " + first.year + "." },
      { t: "Over-cap buildings, extra cut", v: sp(pc(v.all.est)), d: "In emissions per square foot from 2019, against buildings under their cap (" + pq(v.all) + ")." },
      { t: "Near the cap only", v: sp(pc(nv.all.est)), d: "The same comparison for buildings within 25% of their cap (" + pq(nv.all) + ")." },
      { t: "Buildings followed", v: N(v.buildings, 0), d: N(v.over, 0) + " started over their cap in 2015–2016." },
    ];
    $("tiles").innerHTML = items.map(function (o) { return '<div class="panel"><h3>' + o.t + '</h3><p class="big">' + o.v + '</p><p class="delta">' + o.d + "</p></div>"; }).join("");
  }

  function render() {
    Array.prototype.forEach.call(document.querySelectorAll(".filters[data-k]"), function (box) {
      Array.prototype.forEach.call(box.querySelectorAll("button"), function (b) { b.setAttribute("aria-pressed", String(S[box.dataset.k] === b.dataset.v)); });
    });
    var k = S.sample + "|" + S.key + "|" + S.out, v = D.variants[k], path = D.paths[k], name = NAME[S.key], out = OUT[S.out];

    // share over the cap
    var sh = D.share[S.key];
    $("share-lede").textContent = "Share of " + name + " of 50,000 square feet or more whose emissions, at Local Law 97's coefficients, were above their 2024–2029 cap, by the year of energy use. " +
      sh[0].year + ": " + N(sh[0].over, 1) + "%. " + sh[sh.length - 1].year + ": " + N(sh[sh.length - 1].over, 1) + "%. This counts every building that reported each year; the comparison below follows the same buildings.";
    C.line($("share-chart"), {
      kind: "cat", height: 220, zero: true, label: "Share of buildings over their 2024 cap", endLabels: false,
      series: [{ name: "Over the cap", color: C1, points: sh.map(function (s) { return [String(s.year), s.over]; }) }],
      marker: { x: "2019", label: "Law enacted" }, fmt: function (x) { return N(x, 1) + "%"; }, tickFmt: function (x) { return N(x, 0) + "%"; },
      tipExtra: function (y) { var s = sh.filter(function (q) { return String(q.year) === y; })[0]; return s ? N(s.n, 0) + " buildings reported" : ""; },
    });

    // result
    var law = v.law, caps = v.caps, pre = v.study.filter(function (s) { return s.year === 2017; })[0];
    $("result").textContent = "From 2019, " + name + " that started over their cap cut " + out + " " + N(Math.abs(pc(v.all.est)), 1) + "% " + (v.all.est < 0 ? "more" : "less") +
      " than buildings under it (95% range " + range(v.all) + "): " + sp(pc(law.est)) + " in 2019–2023, after the law passed, and " + sp(pc(caps.est)) + " once caps applied in 2024.";
    var preBig = Math.abs(pre.est) > 1.96 * pre.se;
    $("sub").textContent = (pval(v.all) < 0.05 ? "Unlikely to be chance (" + pq(v.all) + "). " : "Within what chance could produce (" + pq(v.all) + "). ") +
      (preBig ? "But in 2017, before the law, the over-cap group's " + out + " was already " + N(Math.abs(pc(pre.est)), 1) + "% " + (pre.est > 0 ? "higher" : "lower") + " relative to 2018 than the other group's: it was coming down faster already, so part of the gap after 2019 would have opened anyway."
        : "In 2017, before the law, the two groups moved together (" + sp(pc(pre.est)) + " against 2018, within chance), which is what the comparison needs.");

    // paths
    $("paths-read").textContent = "Average change in " + out + " since 2018 for the same buildings, over-cap (" + N(v.over, 0) + ") and under-cap (" + N(v.buildings - v.over, 0) + ").";
    var yrs = path.over.map(function (p) { return String(p.year); });
    var under = {}; path.under.forEach(function (p) { under[p.year] = p.v; });
    C.line($("paths"), {
      kind: "cat", height: 240, zero: true, endRoom: 110, label: "Change since 2018 by group",
      series: [{ name: "Over the cap", color: C1, points: path.over.map(function (p) { return [String(p.year), p.v]; }) },
        { name: "Under the cap", color: C2, points: yrs.map(function (y) { return [y, under[y] === undefined ? null : under[y]]; }) }],
      marker: { x: "2019", label: "Law" }, fmt: function (x) { return sp(x); }, tickFmt: function (x) { return N(x, 0) + "%"; },
    });

    // event study
    $("study-read").textContent = "The over-cap group's " + out + " relative to the under-cap group's, against 2018, with building and year effects. 2017 is the check: it should sit near zero.";
    var st = v.study;
    C.line($("study"), {
      kind: "cat", height: 240, zero: true, endLabels: false, label: "Difference between groups by year, against 2018",
      series: [{ name: "Gap", color: C1, points: st.map(function (s) { return [String(s.year), pc(s.est)]; }) }],
      bands: [{ lo: st.map(function (s) { return [String(s.year), pc(s.est - 1.96 * s.se)]; }), hi: st.map(function (s) { return [String(s.year), pc(s.est + 1.96 * s.se)]; }), color: C1, opacity: 0.18 }],
      marker: { x: "2024", label: "Caps apply" }, fmt: function (x) { return sp(x); }, tickFmt: function (x) { return N(x, 0) + "%"; },
    });

    interpret(v, pre, preBig, name, out);
  }

  function interpret(v, pre, preBig, name, out) {
    var near = D.variants["near|" + S.key + "|" + S.out], all = D.variants["all|" + S.key + "|" + S.out], items = [];
    items.push(["What is compared", "The same " + N(v.buildings, 0) + " " + name + " from 2017 to " + D.years[D.years.length - 1] + ": " + N(v.over, 0) + " whose emissions in 2015–2016 put them over their 2024 cap, against the rest. Both groups lived through the same fuel prices, weather and pandemic; the comparison asks whether the ones the law put on notice changed more."]);
    var early = Math.abs(v.law.est) >= 0.5 * Math.abs(v.caps.est);
    items.push(["What it found", "<b>The over-cap buildings cut " + N(Math.abs(pc(v.all.est)), 1) + "% " + (v.all.est < 0 ? "more" : "less") + "</b> after 2019 (" + pq(v.all) + "). " +
      (early ? "Most of the gap opened in 2019–2023, before any fine was possible, which fits owners acting early: caps were set years ahead so that upgrades could be planned."
        : "Most of the gap opened once caps applied in 2024.")]);
    items.push(["Why it may overstate the law", (preBig ? "<b>The over-cap buildings were already falling faster before the law.</b> " : "") +
      "Buildings picked for having high emissions in two years tend to drift back down as unusual years wash out, law or no law. " +
      "Comparing only buildings within 25% of their cap, which started close together, gives " + sp(pc(near.all.est)) + " (" + pq(near.all) + ") instead of " + sp(pc(all.all.est)) + " for every building. " +
      "The smaller number is the more cautious reading."]);
    items.push(["Why it may understate it", "Some over-cap apartment buildings are rent-regulated and follow required upgrades instead of a cap, so they never faced a fine; the public data can't separate them out. " +
      "Owners under their cap may also have cut, knowing the 2030 caps are much tighter. Both make the gap between the groups smaller than the law's full effect."]);
    items.push(["What you cannot infer", "How much of the citywide fall in emissions the law caused: the comparison measures the extra cut by buildings it pressed hardest, not the cut everyone made. Nor what the stricter 2030 limits will do."]);
    $("interp").innerHTML = items.map(function (it) { return "<dt>" + it[0] + "</dt><dd>" + it[1] + "</dd>"; }).join("");
  }

  document.addEventListener("click", function (e) {
    var b = e.target.closest(".filters[data-k] button"); if (!b) return;
    S[b.parentNode.dataset.k] = b.dataset.v; render();
  });

  fetch("/energy/ll97/data.json", { cache: "no-cache" }).then(function (r) { if (!r.ok) throw new Error(r.status); return r.json(); }).then(function (d) {
    D = d;
    $("asof").textContent = "Benchmarking data for calendar " + d.years[0] + " to " + d.years[d.years.length - 1] + ". Built " + C.fmtDay(d.built.slice(0, 10)) + ".";
    tiles(); render();
  }).catch(function (e) { $("asof").textContent = "The data didn’t load. Reload the page, or open data.json under Sources and methods."; console.error(e); });
})();
