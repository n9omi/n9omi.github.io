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

  /* Line chart. opts: series [{name, color, dash, points: [[x, y], ...]}], kind
     "date" (x = "YYYY-MM-DD" or "YYYY-MM") or "cat" (x = label), fmt (y -> text),
     height, zero (include 0), label (accessible name), xFmt.
     Optional: bands [{lo: [[x, y]], hi: [[x, y]], color, opacity}] shaded behind the lines,
     marker {x, label} a dashed vertical line, tipExtra(x) more HTML for the tooltip,
     yDomain [lo, hi] to pin the scale, yLog (ratio scale, positive values only)
     with yTicks [values] for its gridlines, ref {y, label} a solid horizontal
     reference line, endRoom (px) for longer end labels. */
  function line(container, opts) {
    function draw() {
      container.textContent = "";
      var W = Math.max(240, container.clientWidth), H = opts.height || 170;
      var multi = opts.series.length > 1 && opts.endLabels !== false;
      var m = { t: 10, r: multi ? (opts.endRoom || 92) : 14, b: 24, l: 46 };
      var all = [];
      opts.series.forEach(function (s) { s.points.forEach(function (p) { if (p[1] !== null) all.push(p[1]); }); });
      (opts.bands || []).forEach(function (b) { b.lo.concat(b.hi).forEach(function (p) { if (p[1] !== null && isFinite(p[1])) all.push(p[1]); }); });
      var lo = Math.min.apply(null, all), hi = Math.max.apply(null, all);
      if (opts.yDomain) { lo = opts.yDomain[0]; hi = opts.yDomain[1]; }
      if (opts.zero) { lo = Math.min(lo, 0); hi = Math.max(hi, 0); }
      if (opts.ref) { lo = Math.min(lo, opts.ref.y); hi = Math.max(hi, opts.ref.y); }
      var ticks = opts.yTicks ? opts.yTicks.filter(function (t, i, a) {
        // keep the ticks that bracket the data, plus everything between
        return (a[i + 1] === undefined || a[i + 1] > lo) && (a[i - 1] === undefined || a[i - 1] < hi);
      }) : niceTicks(lo, hi, opts.ticks || 4);
      lo = Math.min(lo, ticks[0]); hi = Math.max(hi, ticks[ticks.length - 1]);
      var ly = opts.yLog ? Math.log : function (v) { return v; };

      // x positions: dates on a time scale, categories evenly spaced
      var xs = opts.series[0].points.map(function (p) { return p[0]; });
      var xval = opts.kind === "cat" ? function (x) { return xs.indexOf(x); } : function (x) { return parseDay(x).getTime(); };
      var x0 = xval(xs[0]), x1 = xval(xs[xs.length - 1]);
      opts.series.forEach(function (s) {
        s.points.forEach(function (p) { var v = xval(p[0]); if (v < x0) x0 = v; if (v > x1) x1 = v; });
      });
      var X = function (x) { return m.l + (x1 === x0 ? 0 : (xval(x) - x0) / (x1 - x0)) * (W - m.l - m.r); };
      var Y = function (y) { return m.t + (1 - (ly(y) - ly(lo)) / (ly(hi) - ly(lo))) * (H - m.t - m.b); };

      var svg = el("svg", { viewBox: "0 0 " + W + " " + H, width: W, height: H, role: "img",
        "aria-label": opts.label || "", class: "chart" }, container);
      var fmt = opts.fmt || function (v) { return fmtNum(v, 1); };

      ticks.forEach(function (t) {
        el("line", { x1: m.l, x2: W - m.r, y1: Y(t), y2: Y(t), class: t === 0 && lo < 0 ? "zero" : "grid" }, svg);
        var lab = el("text", { x: m.l - 6, y: Y(t) + 4, "text-anchor": "end", class: "tick" }, svg);
        lab.textContent = (opts.tickFmt || fmt)(t);
      });
      if (opts.ref) {
        el("line", { x1: m.l, x2: W - m.r, y1: Y(opts.ref.y), y2: Y(opts.ref.y), class: "zero" }, svg);
        if (opts.ref.label) {
          var right = opts.ref.align === "end";
          el("text", { x: right ? W - m.r - 4 : m.l + 4, y: Y(opts.ref.y) - 5, "text-anchor": right ? "end" : "start", class: "tick" }, svg).textContent = opts.ref.label;
        }
      }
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

      (opts.bands || []).forEach(function (b) {
        var pts = b.lo.filter(function (p) { return p[1] !== null; });
        var top = b.hi.filter(function (p) { return p[1] !== null; }).reverse();
        if (!pts.length) return;
        var d = pts.concat(top).map(function (p, i) { return (i ? "L" : "M") + X(p[0]).toFixed(1) + "," + Y(Math.max(lo, Math.min(hi, p[1]))).toFixed(1); }).join("") + "Z";
        el("path", { d: d, fill: b.color || "var(--series-2)", "fill-opacity": b.opacity || 0.15, stroke: "none" }, svg);
      });
      if (opts.marker) {
        var mx = X(opts.marker.x);
        el("line", { x1: mx, x2: mx, y1: m.t, y2: H - m.b, class: "hair" }, svg);
        if (opts.marker.label) {
          var near = mx + 70 > W - m.r;
          el("text", { x: near ? mx - 4 : mx + 4, y: m.t + 10, "text-anchor": near ? "end" : "start", class: "tick" }, svg).textContent = opts.marker.label;
        }
      }

      var ends = [];
      opts.series.forEach(function (s) {
        var d = "", pen = false;
        s.points.forEach(function (p) {
          if (p[1] === null) { pen = false; return; }
          d += (pen ? "L" : "M") + X(p[0]).toFixed(1) + "," + Y(p[1]).toFixed(1);
          pen = true;
        });
        var ln = el("path", { d: d, class: "line", stroke: s.color || "var(--series-1)" }, svg);
        // a value with a gap on both sides draws no line, so mark it with a dot
        s.points.forEach(function (p, i) {
          var prev = s.points[i - 1], next = s.points[i + 1];
          if (p[1] !== null && !opts.dots && (!prev || prev[1] === null) && (!next || next[1] === null) && s.points.length > 1)
            el("circle", { cx: X(p[0]), cy: Y(p[1]), r: 3, fill: s.color || "var(--series-1)" }, svg);
        });
        if (s.dash) ln.setAttribute("stroke-dasharray", s.dash);
        if (s.width) ln.setAttribute("stroke-width", s.width);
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
        var extra = opts.tipExtra ? opts.tipExtra(x) : "";
        tip.innerHTML = '<span class="tip-x">' + (opts.tipX ? opts.tipX(x) : (opts.kind === "cat" ? x : fmtDay(x))) + "</span>" + rows.join("<br>") + (extra ? "<br>" + extra : "");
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


  /* Vertical bars. opts: points [[label, value]], fmt, height, label, max (shared top of scale). */
  function bars(container, opts) {
    function draw() {
      container.textContent = "";
      var W = Math.max(240, container.clientWidth), H = opts.height || 160, m = { t: 10, r: 8, b: 24, l: 40 };
      var vals = opts.points.map(function (p) { return p[1]; });
      var ticks = niceTicks(Math.min(0, Math.min.apply(null, vals)), Math.max(0, Math.max.apply(null, vals), opts.max || 0), opts.ticks || 3);
      var lo = ticks[0], hi = ticks[ticks.length - 1];
      var n = opts.points.length, bw = (W - m.l - m.r) / n, gap = Math.min(2, bw * 0.2);
      var Y = function (v) { return m.t + (1 - (v - lo) / (hi - lo)) * (H - m.t - m.b); };
      var fmt = opts.fmt || function (v) { return fmtNum(v, 0); };
      var svg = el("svg", { viewBox: "0 0 " + W + " " + H, width: W, height: H, role: "img", "aria-label": opts.label || "", class: "chart" }, container);
      ticks.forEach(function (t) {
        el("line", { x1: m.l, x2: W - m.r, y1: Y(t), y2: Y(t), class: t === 0 ? "zero" : "grid" }, svg);
        el("text", { x: m.l - 6, y: Y(t) + 4, "text-anchor": "end", class: "tick" }, svg).textContent = fmt(t);
      });
      var every = Math.ceil(n / Math.max(2, Math.floor((W - m.l - m.r) / 44)));
      var tip = document.createElement("div"); tip.className = "tip"; tip.hidden = true; container.appendChild(tip);
      opts.points.forEach(function (p, i) {
        var x = m.l + i * bw + gap / 2, w = Math.max(1, bw - gap), y0 = Y(0), y = Y(p[1]), hgt = Math.abs(y0 - y);
        // 4px rounded at the data end, square at the zero line
        var r = Math.min(4, w / 2, hgt), s = p[1] >= 0 ? 1 : -1;
        var d = "M" + x + "," + y0 + "V" + (y + s * r) + "Q" + x + "," + y + " " + (x + r) + "," + y + "H" + (x + w - r) +
          "Q" + (x + w) + "," + y + " " + (x + w) + "," + (y + s * r) + "V" + y0 + "Z";
        var bar = el("path", { d: hgt > 0.5 ? d : "M" + x + "," + y0 + "h" + w, class: "bar" + (p[2] ? " partial" : "") + (p[1] < 0 ? " neg" : "") }, svg);
        var tail = (n - 1) % every;
        if (i % every === 0 || (i === n - 1 && tail * bw >= 48)) {
          el("text", { x: x + w / 2, y: H - 6, "text-anchor": "middle", class: "tick" }, svg).textContent = opts.xFmt ? opts.xFmt(p[0]) : p[0];
        }
        var hit = el("rect", { x: m.l + i * bw, y: m.t, width: bw, height: H - m.t - m.b, fill: "transparent" }, svg);
        function show() {
          bar.classList.add("on");
          tip.innerHTML = '<span class="tip-x">' + p[0] + (p[2] ? " (" + p[2] + ")" : "") + "</span><b>" + fmt(p[1]) + "</b>" + (opts.unit ? " " + opts.unit : "");
          tip.hidden = false;
          var rr = svg.getBoundingClientRect(), left = (x + w / 2) * (rr.width / W);
          tip.style.left = Math.min(Math.max(0, left - tip.offsetWidth / 2), rr.width - tip.offsetWidth) + "px";
        }
        hit.addEventListener("pointerenter", show);
        hit.addEventListener("pointerdown", show);
        hit.addEventListener("pointerleave", function () { bar.classList.remove("on"); tip.hidden = true; });
      });
    }
    draw();
    var lastW = container.clientWidth;
    window.addEventListener("resize", function () { if (Math.abs(container.clientWidth - lastW) > 8) { lastW = container.clientWidth; draw(); } });
  }

  /* Scatter. opts: points [[x, y, label]], xFmt, yFmt, xLog, height, label. */
  function scatter(container, opts) {
    function draw() {
      container.textContent = "";
      var W = Math.max(260, container.clientWidth), H = opts.height || 300, m = { t: 10, r: 12, b: 34, l: 46 };
      var pts = opts.points.filter(function (p) { return p[0] !== null && p[1] !== null; });
      var fx = opts.xLog ? Math.log : function (v) { return v; };
      var xsv = pts.map(function (p) { return fx(p[0]); }), ysv = pts.map(function (p) { return p[1]; });
      var xt = opts.xTicks || niceTicks(Math.min.apply(null, xsv), Math.max.apply(null, xsv), 4);
      var yt = niceTicks(Math.min.apply(null, ysv), Math.max.apply(null, ysv), 4);
      var dom = opts.xDomain || [xt[0], xt[xt.length - 1]];
      var x0 = opts.xTicks ? fx(dom[0]) : xt[0], x1 = opts.xTicks ? fx(dom[1]) : xt[xt.length - 1];
      var X = function (v) { return m.l + (fx(v) - x0) / (x1 - x0) * (W - m.l - m.r); };
      var Y = function (v) { return m.t + (1 - (v - yt[0]) / (yt[yt.length - 1] - yt[0])) * (H - m.t - m.b); };
      var svg = el("svg", { viewBox: "0 0 " + W + " " + H, width: W, height: H, role: "img", "aria-label": opts.label || "", class: "chart" }, container);
      yt.forEach(function (t) {
        el("line", { x1: m.l, x2: W - m.r, y1: Y(t), y2: Y(t), class: "grid" }, svg);
        el("text", { x: m.l - 6, y: Y(t) + 4, "text-anchor": "end", class: "tick" }, svg).textContent = (opts.yFmt || String)(t);
      });
      xt.forEach(function (t) {
        var v = opts.xTicks ? t : t;
        el("text", { x: X(v), y: H - 16, "text-anchor": "middle", class: "tick" }, svg).textContent = (opts.xFmt || String)(v);
      });
      if (opts.xTitle) el("text", { x: W - m.r, y: H - 2, "text-anchor": "end", class: "tick" }, svg).textContent = opts.xTitle;
      pts.forEach(function (p) { el("circle", { cx: X(p[0]), cy: Y(p[1]), r: 3, class: "pt" }, svg); });
      var ring = el("circle", { r: 6, class: "ring", visibility: "hidden" }, svg);
      var tip = document.createElement("div"); tip.className = "tip"; tip.hidden = true; container.appendChild(tip);
      var hit = el("rect", { x: m.l, y: m.t, width: W - m.l - m.r, height: H - m.t - m.b, fill: "transparent" }, svg);
      function show(evt) {
        var r = svg.getBoundingClientRect(), k = W / r.width;
        var px = (evt.clientX - r.left) * k, py = (evt.clientY - r.top) * k, best = null, bd = 400;
        pts.forEach(function (p) { var dx = X(p[0]) - px, dy = Y(p[1]) - py, d = dx * dx + dy * dy; if (d < bd) { bd = d; best = p; } });
        if (!best) { ring.setAttribute("visibility", "hidden"); tip.hidden = true; return; }
        ring.setAttribute("cx", X(best[0])); ring.setAttribute("cy", Y(best[1])); ring.setAttribute("visibility", "visible");
        tip.innerHTML = '<span class="tip-x">' + best[2] + "</span>" + (opts.tipFmt ? opts.tipFmt(best) : "");
        tip.hidden = false;
        tip.style.top = Math.max(0, Y(best[1]) / k - 12) + "px";
        tip.style.left = Math.min(Math.max(0, X(best[0]) / k - tip.offsetWidth / 2), r.width - tip.offsetWidth) + "px";
      }
      hit.addEventListener("pointermove", show);
      hit.addEventListener("pointerdown", show);
      hit.addEventListener("pointerleave", function () { ring.setAttribute("visibility", "hidden"); tip.hidden = true; });
    }
    draw();
    var lastW = container.clientWidth;
    window.addEventListener("resize", function () { if (Math.abs(container.clientWidth - lastW) > 8) { lastW = container.clientWidth; draw(); } });
  }

  global.Charts = { line: line, bars: bars, scatter: scatter, spark: spark, diverging: diverging, fmtNum: fmtNum, fmtDay: fmtDay, niceTicks: niceTicks };
})(window);
