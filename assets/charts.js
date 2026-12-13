/* Small SVG charts for the dashboard pages: line charts with a crosshair
   tooltip, sparklines, and a diverging color scale. No dependencies. */
(function (global) {
  "use strict";
  var NS = "http://www.w3.org/2000/svg";

  function el(name, attrs, parent) {
    var n = document.createElementNS(NS, name);
    for (var k in attrs) n.setAttribute(k, attrs[k]);
    if (parent) parent.appendChild(n);
    return n;
  }

  function niceTicks(lo, hi, count) {
    if (lo === hi) { lo -= 1; hi += 1; }
    var span = hi - lo, step = Math.pow(10, Math.floor(Math.log10(span / count)));
    var err = span / count / step;
    if (err >= 7.5) step *= 10; else if (err >= 3.5) step *= 5; else if (err >= 1.5) step *= 2;
    for (;;) {
      var ticks = [], start = Math.floor(lo / step) * step, end = Math.ceil(hi / step) * step;
      for (var v = start; v <= end + step / 2; v += step) ticks.push(+v.toFixed(10));
      if (ticks.length <= count + 2) return ticks;
      step *= 2; // too many gridlines for a small chart
    }
  }

  var MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  function parseDay(s) { var p = s.split("-"); return new Date(Date.UTC(+p[0], (+p[1] || 1) - 1, +p[2] || 1)); }
  function fmtDay(s, withDay) {
    var d = parseDay(s), m = MONTHS[d.getUTCMonth()];
    if (s.length <= 7) return m + " " + d.getUTCFullYear();
    return withDay === false ? m + " " + d.getUTCFullYear() : m + " " + d.getUTCDate() + ", " + d.getUTCFullYear();
  }
  function fmtNum(v, digits) {
    if (v === null || v === undefined || isNaN(v)) return "–";
    return v.toLocaleString("en-US", { minimumFractionDigits: digits, maximumFractionDigits: digits });
  }

  /* Line chart. opts: series [{name, color, points: [[x, y], ...]}], kind
     "date" (x = "YYYY-MM-DD" or "YYYY-MM") or "cat" (x = label), fmt (y -> text),
     height, zero (include 0), label (accessible name), xFmt. */
  function line(container, opts) {
    function draw() {
      container.textContent = "";
      var W = Math.max(240, container.clientWidth), H = opts.height || 170;
      var multi = opts.series.length > 1 && opts.endLabels !== false;
      var m = { t: 10, r: multi ? 92 : 14, b: 24, l: 46 };
      var all = [];
      opts.series.forEach(function (s) { s.points.forEach(function (p) { if (p[1] !== null) all.push(p[1]); }); });
      var lo = Math.min.apply(null, all), hi = Math.max.apply(null, all);
      if (opts.zero) { lo = Math.min(lo, 0); hi = Math.max(hi, 0); }
      var ticks = niceTicks(lo, hi, opts.ticks || 4);
      lo = ticks[0]; hi = ticks[ticks.length - 1];

      // x positions: dates on a time scale, categories evenly spaced
      var xs = opts.series[0].points.map(function (p) { return p[0]; });
      var xval = opts.kind === "cat" ? function (x) { return xs.indexOf(x); } : function (x) { return parseDay(x).getTime(); };
      var x0 = xval(xs[0]), x1 = xval(xs[xs.length - 1]);
      opts.series.forEach(function (s) {
        s.points.forEach(function (p) { var v = xval(p[0]); if (v < x0) x0 = v; if (v > x1) x1 = v; });
      });
      var X = function (x) { return m.l + (x1 === x0 ? 0 : (xval(x) - x0) / (x1 - x0)) * (W - m.l - m.r); };
      var Y = function (y) { return m.t + (1 - (y - lo) / (hi - lo)) * (H - m.t - m.b); };

      var svg = el("svg", { viewBox: "0 0 " + W + " " + H, width: W, height: H, role: "img",
        "aria-label": opts.label || "", class: "chart" }, container);
      var fmt = opts.fmt || function (v) { return fmtNum(v, 1); };

      ticks.forEach(function (t) {
        el("line", { x1: m.l, x2: W - m.r, y1: Y(t), y2: Y(t), class: t === 0 && lo < 0 ? "zero" : "grid" }, svg);
        var lab = el("text", { x: m.l - 6, y: Y(t) + 4, "text-anchor": "end", class: "tick" }, svg);
        lab.textContent = (opts.tickFmt || fmt)(t);
      });
      // x labels: first, middle, last
      var xl = opts.kind === "cat" ? xs : [xs[0], xs[Math.floor((xs.length - 1) / 2)], xs[xs.length - 1]];
      if (opts.kind === "cat") {
        var room = Math.max(2, Math.floor((W - m.l - m.r) / 52)); // about 52px per label
        var every = Math.ceil(xs.length / room);
        xl = xs.filter(function (_, i) { return i % every === 0; });
      }
      xl.forEach(function (x, i) {
        var anchor = opts.kind === "cat" ? "middle" : (i === 0 ? "start" : i === xl.length - 1 ? "end" : "middle");
        var t = el("text", { x: X(x), y: H - 6, "text-anchor": anchor, class: "tick" }, svg);
        t.textContent = opts.xFmt ? opts.xFmt(x) : (opts.kind === "cat" ? x : fmtDay(x, false));
      });

      var ends = [];
      opts.series.forEach(function (s) {
        var d = "", pen = false;
        s.points.forEach(function (p) {
          if (p[1] === null) { pen = false; return; }
          d += (pen ? "L" : "M") + X(p[0]).toFixed(1) + "," + Y(p[1]).toFixed(1);
          pen = true;
        });
        el("path", { d: d, class: "line", stroke: s.color || "var(--series-1)" }, svg);
        if (opts.dots) s.points.forEach(function (p) {
          if (p[1] !== null) el("circle", { cx: X(p[0]), cy: Y(p[1]), r: 3.5, fill: s.color || "var(--series-1)", class: "dot" }, svg);
        });
        var last = s.points.filter(function (p) { return p[1] !== null; }).pop();
        if (multi && last) ends.push({ y: Y(last[1]), name: s.name, x: X(last[0]) });
      });
      // end labels, nudged apart so they don't collide
      ends.sort(function (a, b) { return a.y - b.y; });
      for (var i = 1; i < ends.length; i++) if (ends[i].y - ends[i - 1].y < 13) ends[i].y = ends[i - 1].y + 13;
      ends.forEach(function (e) {
        var t = el("text", { x: e.x + 6, y: e.y + 4, class: "endlabel" }, svg);
        t.textContent = e.name;
      });

      // crosshair + tooltip
      var hair = el("line", { y1: m.t, y2: H - m.b, class: "hair", visibility: "hidden" }, svg);
      var marks = opts.series.map(function (s) {
        return el("circle", { r: 4, fill: s.color || "var(--series-1)", class: "hairdot", visibility: "hidden" }, svg);
      });
      var tip = document.createElement("div");
      tip.className = "tip"; tip.hidden = true;
      container.appendChild(tip);
      var hit = el("rect", { x: m.l, y: 0, width: W - m.l - m.r, height: H, fill: "transparent" }, svg);
      function show(evt) {
        var r = svg.getBoundingClientRect();
        var px = (evt.clientX - r.left) * (W / r.width);
        var best = 0, bd = Infinity;
        xs.forEach(function (x, i) { var dd = Math.abs(X(x) - px); if (dd < bd) { bd = dd; best = i; } });
        var x = xs[best];
        hair.setAttribute("x1", X(x)); hair.setAttribute("x2", X(x)); hair.setAttribute("visibility", "visible");
        var rows = [];
        opts.series.forEach(function (s, k) {
          var p = s.points.filter(function (q) { return q[0] === x; })[0];
          if (!p || p[1] === null) { marks[k].setAttribute("visibility", "hidden"); return; }
          marks[k].setAttribute("cx", X(x)); marks[k].setAttribute("cy", Y(p[1])); marks[k].setAttribute("visibility", "visible");
          rows.push((opts.series.length > 1 ? '<span class="key" style="background:' + (s.color || "var(--series-1)") + '"></span>' + s.name + " " : "") + "<b>" + fmt(p[1]) + "</b>");
        });
        tip.innerHTML = '<span class="tip-x">' + (opts.tipX ? opts.tipX(x) : (opts.kind === "cat" ? x : fmtDay(x))) + "</span>" + rows.join("<br>");
        tip.hidden = false;
        var left = X(x) * (r.width / W);
        tip.style.left = Math.min(Math.max(0, left - tip.offsetWidth / 2), r.width - tip.offsetWidth) + "px";
      }
      function hide() {
        hair.setAttribute("visibility", "hidden"); tip.hidden = true;
        marks.forEach(function (mk) { mk.setAttribute("visibility", "hidden"); });
      }
      hit.addEventListener("pointermove", show);
      hit.addEventListener("pointerdown", show);
      hit.addEventListener("pointerleave", hide);
    }
    draw();
    var lastW = container.clientWidth;
    window.addEventListener("resize", function () {
      if (Math.abs(container.clientWidth - lastW) > 8) { lastW = container.clientWidth; draw(); }
    });
  }

  /* Sparkline as an SVG string. */
  function spark(values, w, h) {
    w = w || 96; h = h || 24;
    var v = values.filter(function (x) { return x !== null; });
    if (v.length < 2) return "";
    var lo = Math.min.apply(null, v), hi = Math.max.apply(null, v), span = hi - lo || 1;
    var pts = v.map(function (y, i) {
      return (1 + i / (v.length - 1) * (w - 2)).toFixed(1) + "," + (1 + (1 - (y - lo) / span) * (h - 2)).toFixed(1);
    });
    return '<svg class="spark" viewBox="0 0 ' + w + " " + h + '" width="' + w + '" height="' + h + '" aria-hidden="true">' +
      '<polyline points="' + pts.join(" ") + '"/></svg>';
  }

  /* Diverging scale for values in [-1, 1]: red below zero, gray at zero,
     blue above. */
  var NEG = [220, 60, 61], MID = [239, 239, 239], POS = [37, 125, 224];
  function diverging(v) {
    var t = Math.max(-1, Math.min(1, v)), a = t < 0 ? NEG : POS, k = Math.abs(t);
    var c = MID.map(function (m, i) { return Math.round(m + (a[i] - m) * k); });
    return "rgb(" + c.join(",") + ")";
  }

  global.Charts = { line: line, spark: spark, diverging: diverging, fmtNum: fmtNum, fmtDay: fmtDay, niceTicks: niceTicks };
})(window);
