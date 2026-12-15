/* Event studies page: controls, tables and charts. The numbers come from engine.js. */
(function () {
  "use strict";
  var E = window.EventEngine, C = window.Charts;
  var D = null;

  var UNIVERSES = [
    { id: "chips", name: "Chips", what: "Semiconductor machinery, devices, and test and measurement: the chip paper's three industries." },
    { id: "minerals", name: "Critical minerals", what: "Producers of rare earths, magnets, gallium, germanium and antimony in China, the U.S., Canada, Australia and Belgium." },
    { id: "arms", name: "Arms", what: "The listed firms among SIPRI's 100 largest arms producers, as in the arms paper." }
  ];
  var MODELS = [
    { id: "mm", name: "Market model", what: "Return minus a + b × the home-market index's return, with a and b fitted before the event. What both papers use." },
    { id: "madj", name: "Market-adjusted", what: "Return minus the index's return: every firm gets a beta of 1." },
    { id: "raw", name: "Raw returns", what: "No benchmark at all. Shows how much of a move the index itself made." }
  ];
  var BYS = [
    { id: "none", name: "All firms" }, { id: "region", name: "Region" }, { id: "europe", name: "Europe vs. elsewhere" },
    { id: "segment", name: "Industry" }, { id: "country", name: "Country" }
  ];
  var SEG = { eq: "Machinery (333242)", dev: "Devices (334413)", test: "Test and measurement (334515)" };
  var PAPER = { chips: "From Kaja, Brits and Foster (2026).", arms: "From Kaja and Foster (2025)." };
  var COLORS = ["var(--series-1)", "var(--series-2)", "var(--series-3)", "var(--series-4)", "#c9a227", "#8c8c8c", "#d35d8c"];
  var ORDER = ["bis2022", "bis2023", "ukraine2022", "hamas2023", "gage2023", "bis2024", "aidiff2025", "ree2025", "rearm2025", "iran2025", "iran2026"];

  var $ = function (id) { return document.getElementById(id); };
  var state = {};

  /* ---------- formatting ---------- */
  function minus(s) { return s.replace(/-/g, "−"); }
  function pct(v, d) {
    if (v === null || v === undefined || isNaN(v)) return "–";
    d = d === undefined ? 1 : d;
    var s = (v * 100).toFixed(d);
    if (+s === 0) s = (0).toFixed(d);
    return minus((v > 0 && +s !== 0 ? "+" : "") + s + "%");
  }
  function pv(p) {
    if (p === null || isNaN(p)) return "–";
    return p < 0.001 ? "<0.001" : p.toFixed(3);
  }
  function ptext(p) { return p < 0.001 ? "p < 0.001" : "p = " + p.toFixed(3); }
  function pcell(p, text) { return '<td class="' + (p < 0.05 ? "sig" : p > 0.1 ? "weak" : "") + '">' + esc(text || pv(p)) + "</td>"; }
  function share(p) { return p === 0 ? "none" : p < 0.1 ? (p * 100).toFixed(1) + "%" : Math.round(p * 100) + "%"; }
  function wlabel(w) { return minus((w[0] > 0 ? "+" : "") + w[0] + " to " + (w[1] > 0 ? "+" : "") + w[1]); }
  function tlabel(t) { return minus((t > 0 ? "+" : "") + t); }
  function day(s) { return C.fmtDay(s, true); }
  function esc(s) { return String(s).replace(/[&<>"]/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]; }); }
  function uName(id) { return UNIVERSES.filter(function (u) { return u.id === id; })[0].name.toLowerCase(); }
  function firmWord(u) { return u === "chips" ? "chip firms" : u === "arms" ? "arms makers" : "mineral producers"; }
  function groupName(k, by) { return by === "segment" && SEG[k] ? SEG[k] : by === "segment" ? k.charAt(0).toUpperCase() + k.slice(1) : k; }

  function event(id) { return D.events.filter(function (e) { return e.id === id; })[0]; }
  function defaults(e) {
    var arms = e.u === "arms";
    return { e: e.id, u: e.u, m: "mm", L: arms ? 126 : 250, w: arms ? "0,20" : "-5,5", by: arms ? "europe" : "none" };
  }
  function parseW(s) { return s.split(",").map(Number); }

  /* ---------- state in the URL ---------- */
  function readHash() {
    var h = {}, raw = location.hash.replace(/^#/, "");
    raw.split("&").forEach(function (kv) { var p = kv.split("="); if (p[0]) h[p[0]] = decodeURIComponent(p[1] || ""); });
    var e = event(h.e) || event("bis2022"), d = defaults(e);
    var ok = function (v, list) { return list.indexOf(v) >= 0; };
    return {
      e: e.id,
      u: ok(h.u, ["chips", "minerals", "arms"]) ? h.u : d.u,
      m: ok(h.m, ["mm", "madj", "raw"]) ? h.m : d.m,
      L: ok(h.L, ["126", "250"]) ? +h.L : d.L,
      w: ok(h.w, E.WINDOWS.map(function (w) { return w.join(","); })) ? h.w : d.w,
      by: ok(h.by, BYS.map(function (b) { return b.id; })) ? h.by : d.by
    };
  }
  function writeHash() {
    var s = "e=" + state.e + "&u=" + state.u + "&m=" + state.m + "&L=" + state.L + "&w=" + state.w + "&by=" + state.by;
    if (location.hash.replace(/^#/, "") !== s) history.replaceState(null, "", "#" + s);
  }

  /* ---------- controls ---------- */
  function toolbar(el, items, key, isOff) {
    el.textContent = "";
    items.forEach(function (it) {
      var b = document.createElement("button");
      b.type = "button"; b.textContent = it.name; b.dataset.v = it.id;
      b.setAttribute("aria-pressed", String(state[key] === it.id));
      if (isOff && isOff(it.id)) b.disabled = true;
      b.addEventListener("click", function () { state[key] = it.id; sync(); render(); });
      el.appendChild(b);
    });
  }

  function buildControls() {
    var sel = $("event");
    [["From the papers", ["bis2022", "bis2023", "ukraine2022", "hamas2023"]],
     ["New here", ["gage2023", "bis2024", "aidiff2025", "ree2025", "rearm2025", "iran2025", "iran2026"]]].forEach(function (g) {
      var og = document.createElement("optgroup"); og.label = g[0];
      g[1].forEach(function (id) {
        var e = event(id), o = document.createElement("option");
        o.value = id; o.textContent = e.name + ", " + day(e.date);
        og.appendChild(o);
      });
      sel.appendChild(og);
    });
    sel.addEventListener("change", function () { state = defaults(event(sel.value)); sync(); render(); });
    var ws = $("w");
    E.WINDOWS.forEach(function (w) { var o = document.createElement("option"); o.value = w.join(","); o.textContent = wlabel(w); ws.appendChild(o); });
    ws.addEventListener("change", function () { state.w = ws.value; render(); });
    $("L").addEventListener("change", function () { state.L = +$("L").value; render(); });
  }

  function sync() {
    var e = event(state.e);
    $("event").value = state.e;
    var what = esc(e.long) + ". " + (e.paper ? PAPER[e.paper] + " " : "New here. ") +
      (e.src ? '<a href="' + esc(e.src) + '">Source</a>.' : "");
    $("event-what").innerHTML = what;
    $("event-note").hidden = !e.note;
    $("event-note").textContent = e.note || "";
    toolbar($("u"), UNIVERSES, "u");
    var n = D.firms.filter(function (f) { return f.u === state.u; }).length;
    $("u-what").textContent = n + " firms. " + UNIVERSES.filter(function (u) { return u.id === state.u; })[0].what;
    toolbar($("model"), MODELS, "m");
    $("model-what").textContent = MODELS.filter(function (m) { return m.id === state.m; })[0].what;
    if (state.by === "segment" && state.u === "arms") state.by = "none";
    toolbar($("by"), BYS, "by", function (id) { return id === "segment" && state.u === "arms"; });
    $("L").value = String(state.L);
    $("w").value = state.w;
  }

  /* ---------- summary of all events ---------- */
  function buildSummary() {
    var thead = $("sum").querySelector("thead"), tbody = $("sum").querySelector("tbody");
    thead.innerHTML = "<tr><th>Event</th><th>Firms</th><th>Days 0 to +1<span class=\"unit\">mean CAR</span></th>" +
      "<th>Ordinary days<span class=\"unit\">as large</span></th><th>Main window</th>" +
      "<th>Mean CAR</th><th>Ordinary days<span class=\"unit\">as large</span></th></tr>";
    var html = "", nPl = 0;
    [["From the papers", ORDER.slice(0, 4)], ["New here", ORDER.slice(4)]].forEach(function (g) {
      html += '<tr class="group"><th colspan="7">' + g[0] + "</th></tr>";
      g[1].forEach(function (id) {
        var e = event(id), d = defaults(e), w = parseW(d.w), opts = { date: e.date, u: e.u, L: d.L, model: "mm", w: w };
        var s = E.study(D, opts), s1 = E.study(D, { date: e.date, u: e.u, L: d.L, model: "mm", w: [0, 1] });
        var pl = E.placebo(D, opts, w), pl1 = E.placebo(D, opts, [0, 1]);
        nPl = pl.means.length;
        var p = E.placeboP(pl, s.main.mean), p1 = E.placeboP(pl1, s1.main.mean);
        html += '<tr data-id="' + id + '"><td class="ev"><button type="button" class="pick">' + esc(e.name) + "</button>" +
          '<span class="unit">' + day(e.date) + " · " + uName(e.u) + "</span></td><td>" + s.n + "</td>" +
          "<td>" + pct(s1.main.mean) + "</td>" + pcell(p1, share(p1)) +
          "<td>" + wlabel(w) + "</td><td>" + pct(s.main.mean) + "</td>" + pcell(p, share(p)) + "</tr>";
      });
    });
    tbody.innerHTML = html;
    tbody.querySelectorAll("tr[data-id]").forEach(function (tr) {
      tr.querySelector("button").addEventListener("click", function () {
        state = defaults(event(tr.dataset.id)); sync(); render();
        $("lab-h").scrollIntoView({ behavior: "smooth", block: "start" });
      });
    });
    $("sum-note").firstChild.textContent = $("sum-note").firstChild.textContent.replace("531", String(nPl));
  }

  /* ---------- the lab ---------- */
  function render() {
    writeHash();
    var e = event(state.e), w = parseW(state.w);
    var opts = { date: e.date, u: state.u, L: state.L, model: state.m, w: w };
    var s = E.study(D, opts);
    document.querySelectorAll("#sum tr[data-id]").forEach(function (tr) { tr.classList.toggle("on", tr.dataset.id === state.e); });
    if (s.n < 5) {
      $("out").hidden = true;
      $("status").textContent = "Too few firms have enough trading history before this date to estimate the model. Try the 6-month window.";
      return;
    }
    $("status").textContent = "";
    $("out").hidden = false;
    var pl = E.placebo(D, opts, w), pp = E.placeboP(pl, s.main.mean), m = s.main;

    // headline
    var who = "the " + s.n + " " + firmWord(state.u);
    var ord = pp === 0 ? "None of " + pl.means.length + " ordinary trading days gives a move this large." :
      "Ordinary trading days give a move at least this large " + share(pp) + " of the time.";
    $("headline").textContent = "Over days " + wlabel(w) + ", " + who + " had a mean cumulative abnormal return of " + pct(m.mean) + ". " + ord;
    var d0 = {}; s.rows.forEach(function (r) { d0[r.day0] = (d0[r.day0] || 0) + 1; });
    var top0 = Object.keys(d0).sort(function (a, b) { return d0[b] - d0[a]; })[0];
    $("subline").textContent = "Median " + pct(m.median) + "; " + Math.round(m.pos * 100) + "% of firms rose. " + ptext(m.p) +
      " by the t-test; " + (m.p_dep < 0.001 ? "below 0.001" : m.p_dep.toFixed(3)) + " allowing for firms moving together. Day 0 is " + day(top0) +
      (Object.keys(d0).length > 1 ? " in most markets" : "") + ".";

    drawPath(s, pl, w);
    drawInterpret(e, s, pl, pp, w, opts);
    drawWindows(s, w);
    drawGroups(s, w);
    drawHist(pl, m.mean, w);
    drawFirms(s, w);
  }

  function drawPath(s, pl, w) {
    var xs = []; for (var t = -E.PRE; t <= E.POST; t++) xs.push(String(t));
    var series = [], bands = [];
    var env = pl.envelope;
    bands.push({ lo: env.map(function (p) { return [String(p.t), p.lo]; }), hi: env.map(function (p) { return [String(p.t), p.hi]; }), color: "#777", opacity: 0.13 });
    var groups = state.by === "none" ? [] : E.groups(s.rows, state.by, w, 3).slice(0, COLORS.length);
    var legend = [];
    if (!groups.length) {
      bands.push({ lo: s.path.map(function (p) { return [String(p.t), p.lo]; }), hi: s.path.map(function (p) { return [String(p.t), p.hi]; }), color: "var(--series-1)", opacity: 0.16 });
      series.push({ name: "All", color: "var(--series-1)", points: s.path.map(function (p) { return [String(p.t), p.mean]; }) });
      legend.push('<li><i style="background:var(--series-1)"></i>Mean CAR, ' + s.n + " firms</li>");
      legend.push('<li><i class="band" style="background:var(--series-1);opacity:.25"></i>95% confidence band</li>');
    } else {
      series.push({ name: "All", color: "#111", width: 2.5, points: s.path.map(function (p) { return [String(p.t), p.mean]; }) });
      legend.push('<li><i style="background:#111"></i>All ' + s.n + " firms</li>");
      groups.forEach(function (g, i) {
        series.push({ name: groupName(g.key, state.by), color: COLORS[i], width: 1.5, points: g.path.map(function (p) { return [String(p.t), p.mean]; }) });
        legend.push('<li><i style="background:' + COLORS[i] + '"></i>' + esc(groupName(g.key, state.by)) + " (" + g.rows.length + ")</li>");
      });
    }
    legend.push('<li><i class="band" style="background:#777;opacity:.3"></i>Middle 95% of ordinary days</li>');
    $("legend").innerHTML = legend.join("");
    C.line($("main"), {
      kind: "cat", series: series, bands: bands, height: 320, zero: true, ticks: 6,
      endLabels: groups.length > 0,
      marker: { x: "0", label: "day 0" },
      fmt: function (v) { return pct(v); }, tickFmt: function (v) { return pct(v, 0); },
      xFmt: function (x) { return tlabel(+x); },
      tipX: function (x) { return "Day " + tlabel(+x) + ", CAR from day −10"; },
      label: "Mean cumulative abnormal return from day −10 to day +20"
    });
    $("main-note").textContent = "CARs add up from day −10, the start of the event window. " +
      (groups.length ? "Lines for groups with at least three firms. " : "The blue band is a 95% confidence interval across firms; it treats firms as independent, so it is too narrow when they move together. ") +
      "The gray band is where the same calculation lands on the middle 95% of " + pl.means.length + " ordinary trading days.";
  }

  /* Plain-language reading of the current settings. */
  var GROUP_WORDS = { eq: "toolmakers", dev: "device makers", test: "test-equipment makers", "rare earths": "rare-earth producers",
    magnets: "magnet makers", germanium: "germanium producers", gallium: "gallium producers", antimony: "antimony producers" };
  function groupPhrase(key, by) {
    if (by === "europe") return key === "Europe" ? "European firms" : "firms elsewhere";
    if (by === "segment") return GROUP_WORDS[key] || key;
    if (key === "Other") return "firms in other markets";
    return "firms in " + (key === "U.S. & Canada" ? "the U.S. & Canada" : key);
  }
  function drawInterpret(e, s, pl, pp, w, opts) {
    var m = s.main, items = [], raw = state.m === "raw";
    var abs = function (v) { return pct(Math.abs(v)).replace("+", ""); };
    var pts = function (v) { return (Math.abs(v) * 100).toFixed(1) + " percentage points"; };
    var who = s.n + " " + firmWord(state.u), against = raw ? "" : " against their benchmark";

    items.push(["What the number means", raw
      ? "On average, the " + who + "' shares " + (m.mean >= 0 ? "rose" : "fell") + " <b>" + abs(m.mean) + "</b> over days " + wlabel(w) +
        ". With raw returns there is no benchmark, so this includes whatever the whole stock market did on those days."
      : "On average, the " + who + " did <b>" + abs(m.mean) + " " + (m.mean >= 0 ? "better" : "worse") + "</b> over days " + wlabel(w) + " than " +
        (state.m === "mm" ? "the usual relationship between each firm and its home stock market predicted" : "their home stock markets did over the same days") +
        ". Think of it as the part of the move the market as a whole does not explain: the price investors put on the news for these firms."]);

    var strong = pp < 0.05 && m.p_dep < 0.05;
    var often = pp === 0 ? "on none of the " + pl.means.length + " ordinary trading days" : "on " + share(pp) + " of ordinary trading days";
    var span = w[1] - w[0] >= 15 ? "month" : w[1] - w[0] >= 4 ? "week or two" : "couple of days";
    var verdict = strong ? "<b>Yes, it stands out.</b> A move this large shows up " + often + ", and it holds up when firms that move together are not counted as separate evidence."
      : m.p < 0.05 ? "<b>Not clearly.</b> The standard t-test calls it significant (" + (m.p < 0.001 ? "p < 0.001" : "p = " + m.p.toFixed(3)) + "), but a move this large shows up " + often +
        (m.p_dep >= 0.05 ? ", and the adjustment for firms moving together removes the significance" : "") +
        ". Firms that react on the same day share one shock, so they are weaker evidence than their number suggests."
      : pp < 0.05 ? "<b>Partly.</b> The average is larger than on " + Math.round((1 - pp) * 100) + "% of ordinary days, but the firms disagree too much for the tests to be sure of it."
      : "<b>No.</b> A move this large shows up " + often + ", so this could be an ordinary " + span + ".";
    if (!strong) {
      var best = null;
      E.WINDOWS.forEach(function (win) {
        if (win[0] === w[0] && win[1] === w[1]) return;
        var st = E.study(D, { date: opts.date, u: opts.u, L: opts.L, model: opts.model, w: win });
        var pw = E.placeboP(E.placebo(D, opts, win), st.main.mean);
        if (pw < 0.05 && (!best || pw < best.p)) best = { w: win, p: pw, mean: st.main.mean };
      });
      if (best) verdict += " One window does stand out: days " + wlabel(best.w) + ", at " + pct(best.mean) + ", larger than on " + Math.round((1 - best.p) * 100) +
        "% of ordinary days. A short, sharp reaction can be real even when the longer total is lost in noise.";
    }
    items.push(["Is it real or noise?", verdict]);

    var up = Math.round(m.pos * 100), sameSign = (m.median >= 0) === (m.mean >= 0);
    var breadth = m.pos >= 0.7 ? "<b>Broad.</b> " + up + "% of the firms rose" + against + ", so most of the group moved up together."
      : m.pos <= 0.3 ? "<b>Broad.</b> Only " + up + "% of the firms rose" + against + ", so most of the group moved down together."
      : !sameSign || Math.abs(m.median) < Math.abs(m.mean) / 2 ? "<b>Narrow.</b> The median firm moved " + pct(m.median) + " against a mean of " + pct(m.mean) + ": a minority of large moves carries the average."
      : "<b>Mixed.</b> " + up + "% of the firms rose" + against + "; the median firm moved " + pct(m.median) + ".";
    var f = s.rows.map(function (r) { return { n: r.F.n, v: E.car(r.ar, w) }; }).sort(function (a, b) { return b.v - a.v; });
    var list = function (xs) { return xs.map(function (x) { return esc(x.n) + " (" + pct(x.v, 0) + ")"; }).join(", "); };
    breadth += " Strongest: " + list(f.slice(0, 3)) + ". Weakest: " + list(f.slice(-3).reverse()) + ".";
    items.push(["How widespread", breadth]);

    var pre = s.path[E.PRE - 1].mean;            // CAR from day -10 to day -1
    var w05 = s.windows.filter(function (x) { return x.w[0] === 0 && x.w[1] === 5; })[0].mean;
    var w020 = s.windows.filter(function (x) { return x.w[0] === 0 && x.w[1] === 20; })[0].mean;
    var t1, t2;
    if (Math.abs(pre) < 0.01) t1 = "Little happened before day 0 (" + pct(pre) + " over the ten trading days before), so prices did not move ahead of the news.";
    else if (pre * w05 > 0 && Math.abs(pre) >= Math.abs(w05) / 2) t1 = "<b>Part of the move came early:</b> " + pct(pre) + " in the ten trading days before day 0. The news may have leaked or been expected, or something else was moving these stocks.";
    else if (pre * w05 > 0) t1 = "Some of the move (" + pct(pre) + ") came in the ten trading days before day 0, but most came after.";
    else t1 = "In the ten trading days before day 0 these firms drifted the other way (" + pct(pre) + "), so what followed was not just an earlier trend carrying on.";
    if (Math.abs(w05) < 0.01) t2 = "There was no clear move in the first week (" + pct(w05) + "); after a month the total was " + pct(w020) + ".";
    else if (w020 * w05 < 0 || Math.abs(w020) < Math.abs(w05) / 2) t2 = "<b>It faded:</b> " + pct(w05) + " in the first week became " + pct(w020) + " after a month. Either the first reaction overshot, or later news pushed the other way.";
    else if (Math.abs(w020) >= Math.abs(w05) + 0.01) t2 = "<b>It kept building:</b> " + pct(w05) + " in the first week grew to " + pct(w020) + " after a month. Investors took weeks to price the news in, or more news pointed the same way.";
    else t2 = "The first week's " + pct(w05) + " roughly held over the month (" + pct(w020) + "), so the market treated it as lasting news.";
    items.push(["When it happened", t1 + " " + t2 + (e.note ? " Other news fell inside the window: " + esc(e.note) : "")]);

    if (state.by !== "none") {
      var g = E.groups(s.rows, state.by, w, 3);
      if (g.length > 1) {
        var hi = g.slice().sort(function (a, b) { return b.stats.mean - a.stats.mean; }), top = hi[0], bot = hi[hi.length - 1];
        var cap = function (t) { return t.charAt(0).toUpperCase() + t.slice(1); };
        items.push(["Who gained, who lost",
          cap(esc(groupPhrase(top.key, state.by))) + " did best (" + pct(top.stats.mean) + ", " + top.stats.n + " firms) and " + esc(groupPhrase(bot.key, state.by)) +
          " worst (" + pct(bot.stats.mean) + ", " + bot.stats.n + " firms), a gap of " + pts(top.stats.mean - bot.stats.mean) + ". " +
          (top.stats.mean > 0 && bot.stats.mean < 0 ? "<b>The same news helped some firms and hurt others</b>, which is why an average over everyone can hide a real effect. " : "") +
          (Math.min(top.stats.n, bot.stats.n) <= 5 ? "One of these groups has five firms or fewer, so read it as a hint, not a finding." : "")]);
      }
    } else items.push(["Who gained, who lost", "Switch Compare to Region, Industry or Country to see whether the effect differs by where firms are listed or what they make. In both papers, the split mattered more than the average."]);

    var caveats = [];
    if (state.u !== e.u) caveats.push("<b>These are not the firms this event was about.</b> Use them as a check: a big move here points to something market-wide rather than specific to the event.");
    if (raw) caveats.push("Raw returns include the whole market's move. Switch to the market model to isolate what is specific to these firms.");
    if (state.m === "mm" && state.u === "chips") caveats.push("In Taiwan and Korea a few chipmakers make up much of the home index, so measuring against it can hide part of an industry-wide move. Compare with raw returns.");
    if (w[0] < 0) caveats.push("This window starts before the event, so it includes any run-up.");
    caveats.push("The benchmark was estimated over " + (state.L === 126 ? "six months" : "a year") + " before the event. A longer stretch gives steadier estimates but may describe the firms as they were, not as they are.");
    items.push(["Choices that change the answer", caveats.join(" ")]);

    items.push(["What you can and cannot infer",
      "<b>You can infer</b> how investors repriced these firms around the event, relative to normal, and which firms they saw as winners or losers. " +
      "<b>You cannot infer</b> that the event alone caused it: other news on the same days moves the same stocks. Nor does it tell you what happened to the firms' sales or profits later. " +
      "An event study measures a change in expectations, here for " + s.n + " large listed firms; state-owned and private firms are not in it."]);

    $("interp").innerHTML = items.map(function (it) { return "<dt>" + it[0] + "</dt><dd>" + it[1] + "</dd>"; }).join("");
  }

  function drawWindows(s, w) {
    $("win").querySelector("thead").innerHTML = "<tr><th>Days</th><th>Mean</th><th>p</th><th>p, adjusted</th><th>Trimmed mean</th><th>p</th><th>Median</th><th>p</th><th>Firms up</th></tr>";
    $("win").querySelector("tbody").innerHTML = s.windows.map(function (x) {
      var on = x.w[0] === w[0] && x.w[1] === w[1];
      return "<tr" + (on ? ' style="font-weight:700"' : "") + "><td>" + wlabel(x.w) + "</td><td>" + pct(x.mean, 2) + "</td>" + pcell(x.p) + pcell(x.p_dep) +
        "<td>" + pct(x.tmean, 2) + "</td>" + pcell(x.p_tmean) + "<td>" + pct(x.median, 2) + "</td>" + pcell(x.p_median) +
        "<td>" + Math.round(x.pos * 100) + "%</td></tr>";
    }).join("");
  }

  function drawGroups(s, w) {
    var box = $("groups-box");
    if (state.by === "none") { box.hidden = true; return; }
    var g = E.groups(s.rows, state.by, w, 3);
    box.hidden = !g.length;
    $("groups-title").textContent = { region: "By region", europe: "Europe vs. elsewhere", segment: "By industry", country: "By country" }[state.by] + ", days " + wlabel(w);
    $("groups").querySelector("thead").innerHTML = "<tr><th>Group</th><th>Firms</th><th>Mean</th><th>p</th><th>Median</th><th>p</th><th>Firms up</th></tr>";
    $("groups").querySelector("tbody").innerHTML = g.map(function (x) {
      return "<tr><td>" + esc(groupName(x.key, state.by)) + "</td><td>" + x.stats.n + "</td><td>" + pct(x.stats.mean, 2) + "</td>" + pcell(x.stats.p) +
        "<td>" + pct(x.stats.median, 2) + "</td>" + pcell(x.stats.p_median) + "<td>" + Math.round(x.stats.pos * 100) + "%</td></tr>";
    }).join("");
  }

  function drawHist(pl, actual, w) {
    var box = $("hist"), v = pl.sortedMeans, n = v.length;
    var lo95 = E.quantile(v, 0.025), hi95 = E.quantile(v, 0.975);
    $("pl-read").textContent = "Mean CAR over days " + wlabel(w) + " on " + n + " ordinary trading days, against this event's " + pct(actual) +
      ". The middle 95% runs from " + pct(lo95) + " to " + pct(hi95) + ".";
    function draw() {
      box.textContent = "";
      var W = Math.max(240, box.clientWidth), H = 200, m = { t: 30, r: 10, b: 24, l: 10 };
      var lo = Math.min(v[0], actual), hi = Math.max(v[n - 1], actual);
      var ticks = C.niceTicks(lo, hi, 5); lo = ticks[0]; hi = ticks[ticks.length - 1];
      var bins = 36, bw = (hi - lo) / bins, counts = new Array(bins).fill(0);
      v.forEach(function (x) { counts[Math.min(bins - 1, Math.floor((x - lo) / bw))]++; });
      var top = Math.max.apply(null, counts);
      var X = function (x) { return m.l + (x - lo) / (hi - lo) * (W - m.l - m.r); };
      var Y = function (c) { return m.t + (1 - c / top) * (H - m.t - m.b); };
      var NS = "http://www.w3.org/2000/svg";
      var svg = document.createElementNS(NS, "svg");
      svg.setAttribute("viewBox", "0 0 " + W + " " + H); svg.setAttribute("width", W); svg.setAttribute("height", H);
      svg.setAttribute("class", "chart"); svg.setAttribute("role", "img");
      svg.setAttribute("aria-label", "Histogram of mean CARs on ordinary days, with this event marked at " + pct(actual));
      function add(name, attrs, text) { var el = document.createElementNS(NS, name); for (var k in attrs) el.setAttribute(k, attrs[k]); if (text) el.textContent = text; svg.appendChild(el); return el; }
      counts.forEach(function (c, i) {
        if (!c) return;
        var x0 = lo + i * bw, mid = x0 + bw / 2;
        add("rect", { x: X(x0) + 0.5, y: Y(c), width: Math.max(1, X(x0 + bw) - X(x0) - 1), height: H - m.b - Y(c),
          class: "hist" + (mid < lo95 || mid > hi95 ? " out" : "") });
      });
      add("line", { x1: m.l, x2: W - m.r, y1: H - m.b, y2: H - m.b, class: "zero" });
      ticks.forEach(function (t) { add("text", { x: X(t), y: H - 6, "text-anchor": "middle", class: "tick" }, pct(t, 0)); });
      var ax = X(actual);
      add("line", { x1: ax, x2: ax, y1: m.t - 12, y2: H - m.b, class: "actual" });
      var right = ax > W * 0.7;
      add("text", { x: right ? ax - 5 : ax + 5, y: 12, "text-anchor": right ? "end" : "start", class: "actual-l" }, "this event, " + pct(actual));
      box.appendChild(svg);
    }
    draw();
    box._draw = draw;
    if (!box._resize) {
      box._resize = true;
      var lastW = box.clientWidth;
      window.addEventListener("resize", function () { if (Math.abs(box.clientWidth - lastW) > 8) { lastW = box.clientWidth; box._draw(); } });
    }
  }

  function drawFirms(s, w) {
    var f = s.rows.map(function (r) { return { n: r.F.n, c: r.F.cn, v: E.car(r.ar, w) }; }).sort(function (a, b) { return b.v - a.v; });
    $("firm-read").textContent = "Each firm's CAR over days " + wlabel(w) + ", largest first. Hover for names.";
    C.bars($("firms"), {
      points: f.map(function (x) { return [x.n + ", " + x.c, x.v]; }), height: 190, ticks: 4,
      fmt: function (v) { return pct(v, Math.abs(v) < 0.1 && v !== 0 ? 1 : 0); }, xFmt: function () { return ""; },
      label: "CAR of each firm, sorted"
    });
    function li(x) { return "<li><span>" + esc(x.n) + ", " + esc(x.c) + "</span><span>" + pct(x.v) + "</span></li>"; }
    $("top").innerHTML = f.slice(0, 5).map(li).join("");
    $("bottom").innerHTML = f.slice(-5).reverse().map(li).join("");
  }

  /* ---------- start ---------- */
  fetch("/econometrics/events/data.json")
    .then(function (r) { if (!r.ok) throw new Error(r.status); return r.json(); })
    .then(function (data) {
      D = E.prepare(data);
      var first = D.days[0], last = D.days[D.days.length - 1];
      $("asof").textContent = D.firms.length + " firms, daily prices from " + day(first) + " to " + day(last) + ". Data built " + day(data.built.slice(0, 10)) + ".";
      buildControls();
      state = readHash();
      sync();
      buildSummary();
      render();
      window.addEventListener("hashchange", function () { state = readHash(); sync(); render(); });
    })
    .catch(function (err) {
      $("asof").textContent = "";
      $("status").textContent = "Couldn’t load the data just now (" + err.message + ").";
    });
})();
