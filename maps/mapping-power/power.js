/* Mapping Power: New York day-ahead zonal prices, plants, transmission lines and a transmission project record.
   Data: ./data/ (built by ../power-build/build.py). Every control works without the map. */
(() => {
  'use strict';

  // ---------------------------------------------------------------- small helpers
  const $ = (s, r = document) => r.querySelector(s);
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const MINUS = '−';
  const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const isNum = (v) => typeof v === 'number' && isFinite(v);
  const money = (v, signed) => {
    if (!isNum(v)) return 'Unavailable';
    const s = Math.abs(v).toFixed(2);
    const sign = v < 0 ? MINUS : signed && v > 0 ? '+' : '';
    return `${sign}$${s}`;
  };
  const plainNum = (v) => (isNum(v) ? v.toFixed(2) : '');
  const nf = (n) => Number(n).toLocaleString('en-US');
  const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const fmtDate = (d) => { const [y, m, dd] = d.split('-').map(Number); return `${MONTHS[m - 1]} ${dd}, ${y}`; };
  // local_label "2026-11-01T01:00-04:00" -> "01:00 EDT"
  const tzName = (lab) => (lab.endsWith('-04:00') ? 'EDT' : lab.endsWith('-05:00') ? 'EST' : lab.slice(16));
  const hourLabel = (lab) => `${lab.slice(11, 16)} ${tzName(lab)}`;
  const dateOf = (lab) => lab.slice(0, 10);

  const DATA = 'data/';
  const METRICS = {
    lbmp: { name: 'Price', long: 'Day-ahead price (LBMP)', field: 'lbmp', unit: '$/MWh' },
    cong: { name: 'Congestion', long: 'Marginal cost of congestion, with NYISO’s sign', field: 'cong', unit: '$/MWh' },
    loss: { name: 'Losses', long: 'Marginal cost of losses, with NYISO’s sign', field: 'loss', unit: '$/MWh' },
  };
  // fixed price bins; the left edge is inclusive
  const PRICE_BINS = [
    { label: 'Below $0', test: (v) => v < 0, color: '#2370cd' },
    { label: '$0 to under $25', test: (v) => v >= 0 && v < 25, color: '#f59a52' },
    { label: '$25 to under $50', test: (v) => v >= 25 && v < 50, color: '#dd6418' },
    { label: '$50 to under $100', test: (v) => v >= 50 && v < 100, color: '#a8460c' },
    { label: '$100 and up', test: (v) => v >= 100, color: '#642405' },
  ];
  // signed scale centred on zero; the colour shows what the component does to the zone's price.
  // NYISO subtracts congestion (a negative value raises the price) and adds losses.
  const SIGNED = [
    { key: 'up2', color: '#b2182b' }, { key: 'up1', color: '#ef8a62' }, { key: 'zero', color: '#d9d9d4' },
    { key: 'dn1', color: '#67a9cf' }, { key: 'dn2', color: '#2166ac' },
  ];
  const effect = (metric, v) => (metric === 'cong' ? -v : v); // + means it raises the zone's price
  const signedBin = (metric, v) => {
    const e = effect(metric, v);
    if (Math.abs(e) < 0.5) return 2;
    if (e >= 5) return 0;
    if (e > 0) return 1;
    if (e <= -5) return 4;
    return 3;
  };
  const signedLabels = (metric) => {
    const r = metric === 'cong' ? [`${MINUS}$5.00 or lower`, `${MINUS}$0.50 to ${MINUS}$5.00`, `${MINUS}$0.50 to +$0.50`, `+$0.50 to +$5.00`, `+$5.00 or higher`]
      : [`+$5.00 or higher`, `+$0.50 to +$5.00`, `${MINUS}$0.50 to +$0.50`, `${MINUS}$0.50 to ${MINUS}$5.00`, `${MINUS}$5.00 or lower`];
    const what = ['raises the price a lot', 'raises the price', 'about zero', 'lowers the price', 'lowers the price a lot'];
    return r.map((t, i) => `${t}: ${what[i]}`);
  };
  const colorFor = (metric, v) => {
    if (!isNum(v)) return null;
    if (metric === 'lbmp') return PRICE_BINS.find((b) => b.test(v)).color;
    return SIGNED[signedBin(metric, v)].color;
  };
  // pick black or white text for a tile, whichever has more contrast
  const lum = (hex) => {
    const c = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((x) => (x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4));
    return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
  };
  const textOn = (hex) => { const L = lum(hex); return (L + 0.05) / 0.05 >= 1.05 / (L + 0.05) ? '#111111' : '#ffffff'; };

  const FUELS = [
    ['gas', 'Natural gas'], ['oil', 'Oil'], ['nuclear', 'Nuclear'], ['hydro', 'Hydro'], ['pumped', 'Pumped storage hydro'],
    ['wind', 'Wind'], ['solar', 'Solar'], ['storage', 'Batteries and flywheels'], ['bio', 'Biomass and waste'], ['other', 'Other'],
  ];
  const FUEL_NAME = Object.fromEntries(FUELS);
  // Voltage colours follow Open Infrastructure Map's scale (openinframap/openinframap, style_oim_power.ts).
  const KV = [
    ['v100', '#B59F10', 1], ['v132', '#B55D00', 1.2], ['v220', '#C73030', 1.5], ['v310', '#B54EB2', 1.9], ['v550', '#00C1CF', 2.4], ['hvdc', '#4E01B5', 1.9],
  ];
  const KV_SHORT = { v100: '100 to 131', v132: '132 to 219', v220: '220 to 309', v310: '310 to 549', v550: '550 and up', hvdc: 'HVDC' };
  const KV_COLOR = ['match', ['get', 'cls'], ...KV.flatMap(([k, c]) => [k, c]), '#7A7A85'];
  const KV_WIDTH = (z) => ['*', z, ['match', ['get', 'cls'], ...KV.flatMap(([k, , w]) => [k, w]), 1]];
  const kvText = (p) => { const all = typeof p.kv_all === 'string' ? JSON.parse(p.kv_all) : p.kv_all; return `${(all || [p.kv]).map((v) => nf(v)).join(' and ')} kV`; };

  // ---------------------------------------------------------------- state
  const DEFAULTS = { basemap: 'counties', view: 'market', p: 'J', c: 'A', m: 'lbmp', fuel: 'all', lines: 'on' };
  const st = { ...DEFAULTS, t: null, s: null, plant: null };
  let manifest = null, zones = [], zoneById = {}, sample = false;
  const months = {};          // ym -> parsed month
  const series = {};          // zone -> utc -> {lbmp, loss, cong, q}
  const localOf = {};         // utc -> local label
  const hoursByDate = {};     // date -> [utc]
  let availableDates = [];    // every date the manifest lists
  let plants = null, projects = null, counties = null, stateGeo = null;
  let lines = null, subs = null, linesFailed = false, popup = null;
  const linesPublished = () => !!(manifest && manifest.lines && manifest.lines.published);
  const linesShown = () => st.view === 'grid' && st.lines === 'on' && linesPublished();
  let map = null, inset = null, mapOK = false;
  const markers = { main: {}, inset: {} };
  let tableSort = { key: 'zone', dir: 1 };
  let plantSort = { key: 'mw', dir: -1 }, plantShowAll = false;

  // ---------------------------------------------------------------- data
  const getJSON = (url) => fetch(url, { cache: 'no-cache' }).then((r) => { if (!r.ok) throw new Error(`${url}: HTTP ${r.status}`); return r.json(); });

  function ingestMonth(m) {
    const F = m.fields;
    const iz = F.indexOf('zone_id'), iu = F.indexOf('utc_start'), il = F.indexOf('local_label'),
      ip = F.indexOf('lbmp'), io = F.indexOf('loss_raw'), ic = F.indexOf('congestion_raw'), iq = F.indexOf('quality');
    const seenHours = {};
    m.rows.forEach((r) => {
      const z = r[iz], u = r[iu], lab = r[il];
      (series[z] ||= {})[u] = { lbmp: r[ip], loss: r[io], cong: r[ic], q: r[iq] };
      localOf[u] = lab;
      seenHours[u] = dateOf(lab);
    });
    // the hours of a day come from the rows; a day missing an hour keeps the gap
    Object.entries(seenHours).forEach(([u, d]) => { (hoursByDate[d] ||= []).push(u); });
    Object.values(hoursByDate).forEach((list) => { list.sort(); for (let i = list.length - 1; i > 0; i--) if (list[i] === list[i - 1]) list.splice(i, 1); });
    // expected hours per day: from the build's day records, so a missing hour shows as a gap
    Object.entries(m.days || {}).forEach(([d, info]) => { (m._expected ||= {})[d] = info.hours; });
    months[m.month] = m;
  }

  function loadMonthFor(date) {
    const ym = date.slice(0, 7);
    if (months[ym]) return Promise.resolve(months[ym]);
    const info = manifest.prices.months[ym];
    if (!info) return Promise.reject(new Error(`No prices published for ${ym}`));
    const url = sample ? info.path : DATA + info.path;
    return getJSON(url).then((m) => { ingestMonth(m); return m; });
  }

  // expected hours of a local date (23, 24 or 25), the full UTC list for the day
  function dayHours(date) {
    const have = hoursByDate[date] || [];
    if (!have.length) return [];
    // midnight local to midnight local, built from the first hour's offset
    const startLab = localOf[have[0]];
    const start = Date.parse(`${date}T00:00${startLab.slice(16)}`);
    const nextDate = new Date(Date.parse(`${date}T12:00Z`) + 86400000).toISOString().slice(0, 10);
    const lastLab = localOf[have[have.length - 1]];
    const end = Date.parse(`${nextDate}T00:00${lastLab.slice(16)}`);
    const out = [];
    for (let t = start; t < end; t += 3600000) out.push(new Date(t).toISOString().slice(0, 16) + 'Z');
    return out;
  }
  // a label for an hour that has no row (a gap): rebuild it from the clock
  function labelFor(u) {
    if (localOf[u]) return localOf[u];
    const d = new Date(u.replace('Z', ':00Z'));
    const parts = new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', timeZoneName: 'short' }).formatToParts(d);
    const g = (t) => parts.find((p) => p.type === t).value;
    const tz = g('timeZoneName');
    return `${g('year')}-${g('month')}-${g('day')}T${g('hour')}:${g('minute')}${tz === 'EDT' ? '-04:00' : '-05:00'}`;
  }
  const val = (z, u, metric = st.m) => { const r = series[z] && series[z][u]; const v = r ? r[METRICS[metric].field] : null; return isNum(v) ? v : null; };

  // ---------------------------------------------------------------- URL state
  function readURL() {
    const q = new URLSearchParams(location.search);
    const out = {}, bad = [];
    const base = q.get('basemap');
    if (base) (['counties', 'night', 'satellite'].includes(base) ? (out.basemap = base) : bad.push('basemap'));
    const view = q.get('view');
    if (view) (['market', 'grid', 'projects', 'sources'].includes(view) ? (out.view = view) : bad.push('view'));
    ['p', 'c'].forEach((k) => { const v = q.get(k); if (v) (/^[A-K]$/.test(v) ? (out[k] = v) : bad.push(k === 'p' ? 'primary zone' : 'comparison zone')); });
    const m = q.get('m'); if (m) (METRICS[m] ? (out.m = m) : bad.push('measure'));
    const t = q.get('t'); if (t) (/^\d{4}-\d\d-\d\dT\d\d:00Z$/.test(t) ? (out.t = t) : bad.push('hour'));
    const s = q.get('s'); if (s) out.s = s;
    const fuel = q.get('fuel'); if (fuel) (fuel === 'all' || FUEL_NAME[fuel] ? (out.fuel = fuel) : bad.push('fuel'));
    const ln = q.get('lines'); if (ln) (ln === 'on' || ln === 'off' ? (out.lines = ln) : bad.push('lines'));
    const plant = q.get('plant'); if (plant) (/^\d{1,6}$/.test(plant) ? (out.plant = plant) : bad.push('plant'));
    if (out.p && out.c && out.p === out.c) { bad.push('zones (the two were the same)'); delete out.c; }
    return { out, bad };
  }
  let pushTimer = null;
  function writeURL(mode = 'push') {
    const url = urlNow();
    if (url === location.pathname + location.search) return;
    clearTimeout(pushTimer);
    if (mode === 'replace') history.replaceState(null, '', url);
    else if (mode === 'debounce') { history.replaceState(null, '', url); pushTimer = setTimeout(() => history.pushState(null, '', url), 0); }
    else history.pushState(null, '', url);
  }
  // stepping hour by hour replaces the entry; the hour you stop on becomes a history entry
  let stepTimer = null;
  function commitStep() { clearTimeout(stepTimer); history.replaceState(null, '', urlNow()); stepTimer = setTimeout(() => { history.pushState(null, '', urlNow()); }, 700); }
  function urlNow() {
    const q = new URLSearchParams({ view: st.view, p: st.p, c: st.c, m: st.m });
    if (st.t) q.set('t', st.t); if (st.s) q.set('s', st.s);
    if (st.fuel !== 'all') q.set('fuel', st.fuel); if (st.plant) q.set('plant', st.plant);
    if (st.basemap !== DEFAULTS.basemap) q.set('basemap', st.basemap);
    if (st.lines !== DEFAULTS.lines) q.set('lines', st.lines);
    return `${location.pathname}?${q}`;
  }

  // ---------------------------------------------------------------- notices and errors
  function notice(html, cls = '') {
    const n = $('#notice');
    n.className = `notice ${cls}`.trim();
    n.innerHTML = html; n.hidden = !html;
  }
  function lastGood() { try { return localStorage.getItem('mp-last-good') || ''; } catch (e) { return ''; } }
  function rememberGood(day) { try { localStorage.setItem('mp-last-good', day); } catch (e) { /* storage may be off */ } }
  function fatal(msg) {
    const lg = lastGood();
    $('#sheet-body').innerHTML = `<div class="err" role="alert">The data didn’t load (${esc(msg)}).
      <button type="button" class="reset" id="retry">Retry</button>
      ${lg ? `<p>Last valid snapshot seen in this browser: ${esc(fmtDate(lg))}.</p>` : ''}</div>`;
    $('#pair-line').textContent = 'Data unavailable';
    $('#retry').addEventListener('click', () => location.reload());
  }
  function monthError(e) {
    const day = manifest && manifest.prices ? manifest.prices.latest_complete_day : lastGood();
    $('#sheet-body').innerHTML = `<div class="err" role="alert">Prices for this date didn’t load (${esc(e.message)}).
      <button type="button" class="reset" id="retry">Retry</button>
      <p>Last valid snapshot: ${day ? esc(fmtDate(day)) : 'unknown'}.</p></div>`;
    $('#retry').addEventListener('click', () => { gotoDate(st.t ? dateOf(labelFor(st.t)) : manifest.prices.latest_complete_day); });
  }

  // ---------------------------------------------------------------- controls
  function fillZoneSelects() {
    const opts = (sel) => zones.map((z) => `<option value="${z.id}"${z.id === sel ? ' selected' : ''}>${z.id}: ${esc(z.label)}</option>`).join('');
    $('#zone-p').innerHTML = opts(st.p);
    $('#zone-c').innerHTML = opts(st.c);
    syncZoneSelects();
  }
  function syncZoneSelects() {
    $('#zone-p').value = st.p; $('#zone-c').value = st.c;
    // identical selections are not allowed: each list disables the other's zone
    [...$('#zone-p').options].forEach((o) => { o.disabled = o.value === st.c; });
    [...$('#zone-c').options].forEach((o) => { o.disabled = o.value === st.p; });
  }
  function setZones(p, c, mode = 'push') {
    if (p === c) return;
    st.p = p; st.c = c;
    syncZoneSelects();
    writeURL(mode);
    render();
  }
  function setHour(u, mode = 'push') {
    st.t = u;
    if (mode === 'step') commitStep(); else writeURL(mode);
    render();
  }
  function gotoDate(d, keepLocalHour = true) {
    const prevLab = st.t ? labelFor(st.t) : null;
    return loadMonthFor(d).then(() => {
      const hours = dayHours(d);
      if (!hours.length) throw new Error(`No hours for ${d}`);
      let pick = null;
      if (keepLocalHour && prevLab) pick = hours.find((u) => labelFor(u).slice(11, 16) === prevLab.slice(11, 16));
      const noon = (manifest.prices && manifest.prices.default_local_hour) || '12:00';
      if (!pick) pick = hours.find((u) => labelFor(u).slice(11, 16) === noon) || hours[Math.floor(hours.length / 2)];
      return pick;
    });
  }
  function stepHour(dir) {
    const d = dateOf(labelFor(st.t));
    const hours = dayHours(d);
    const i = hours.indexOf(st.t) + dir;
    if (i >= 0 && i < hours.length) { setHour(hours[i], 'step'); return; }
    // cross into the next or previous day, if it is published
    const j = availableDates.indexOf(d) + dir;
    if (j < 0 || j >= availableDates.length) { status(dir < 0 ? 'This is the first published hour.' : 'This is the last published hour.'); return; }
    const nd = availableDates[j];
    loadMonthFor(nd).then(() => { const h = dayHours(nd); setHour(dir > 0 ? h[0] : h[h.length - 1], 'step'); }).catch(monthError);
  }
  function status(t) { const s = $('#ctl-status'); if (s) s.textContent = t; }

  function wireControls() {
    $('#date').addEventListener('change', (e) => {
      const d = e.target.value;
      if (!availableDates.includes(d)) { status(`No prices for ${d}. Pick a date from ${fmtDate(availableDates[0])} to ${fmtDate(availableDates[availableDates.length - 1])}.`); syncTimeControls(); return; }
      gotoDate(d).then((u) => setHour(u)).catch(monthError);
    });
    const range = $('#hour');
    range.addEventListener('input', () => {
      const hours = dayHours(dateOf(labelFor(st.t)));
      setHour(hours[+range.value], 'step');
    });
    // at either end of the day, the arrow keys carry on into the next or previous day
    range.addEventListener('keydown', (e) => {
      const hours = dayHours(dateOf(labelFor(st.t)));
      const i = hours.indexOf(st.t);
      if ((e.key === 'ArrowRight' || e.key === 'ArrowUp') && i === hours.length - 1) { e.preventDefault(); stepHour(1); }
      if ((e.key === 'ArrowLeft' || e.key === 'ArrowDown') && i === 0) { e.preventDefault(); stepHour(-1); }
    });
    $('#prev-hour').addEventListener('click', () => stepHour(-1));
    $('#next-hour').addEventListener('click', () => stepHour(1));
    $('#metric').addEventListener('change', (e) => { st.m = e.target.value; writeURL(); render(); });
    $('#zone-p').addEventListener('change', (e) => { const v = e.target.value; setZones(v, v === st.c ? st.p : st.c); });
    $('#zone-c').addEventListener('change', (e) => { const v = e.target.value; setZones(v === st.p ? st.c : st.p, v); });
    $('#swap').addEventListener('click', () => setZones(st.c, st.p));
    $('#reset').addEventListener('click', () => {
      st.basemap = DEFAULTS.basemap; st.p = DEFAULTS.p; st.c = DEFAULTS.c; st.m = DEFAULTS.m; st.fuel = 'all'; st.plant = null;
      $('#metric').value = st.m; syncZoneSelects();
      gotoDate(manifest.prices.latest_complete_day, false).then((u) => { setHour(u); resetExtent(); }).catch(monthError);
    });
    document.querySelectorAll('.tabs a').forEach((a) => a.addEventListener('click', (e) => {
      e.preventDefault(); st.view = a.dataset.view; writeURL(); render(); $('#title').focus({ preventScroll: true });
    }));
    $('#title').tabIndex = -1;
    $('.skip').addEventListener('click', (e) => {
      e.preventDefault();
      const t = $('#below table') || $('#below');
      t.tabIndex = -1; t.focus(); t.scrollIntoView({ block: 'start', behavior: reduceMotion ? 'auto' : 'smooth' });
    });
    $('#legend-toggle').addEventListener('click', () => {
      const lg = $('#legend'); lg.hidden = !lg.hidden; $('#legend-toggle').setAttribute('aria-expanded', String(!lg.hidden));
      $('#legend-toggle').textContent = lg.hidden ? 'Show legend' : 'Hide legend';
    });
    $('#reset-extent').addEventListener('click', resetExtent);
    $('#sheet-toggle').addEventListener('click', () => {
      const ins = $('#inspector'); const open = !ins.classList.contains('open');
      ins.classList.toggle('open', open);
      $('#sheet-toggle').setAttribute('aria-expanded', String(open));
      $('#sheet-toggle').textContent = open ? 'Close details' : 'Expand chart, table and sources';
    });
    window.addEventListener('popstate', () => { applyURL(false); });
    $('#ctl-open').addEventListener('click', () => {
      const f = $('#controls'), open = !f.classList.contains('open');
      f.classList.toggle('open', open);
      $('#ctl-open').setAttribute('aria-expanded', String(open));
      $('#ctl-open').textContent = open ? 'Done' : 'Change date or metric';
      if (open) $('#date').focus();
    });
  }

  function syncTimeControls() {
    if (!st.t) return;
    const lab = labelFor(st.t), d = dateOf(lab);
    const di = $('#date');
    di.min = availableDates[0]; di.max = availableDates[availableDates.length - 1]; di.value = d;
    const hours = dayHours(d);
    const r = $('#hour');
    r.max = String(hours.length - 1); r.value = String(hours.indexOf(st.t));
    r.setAttribute('aria-valuetext', `${hourLabel(lab)}, ${fmtDate(d)}`);
    $('#hour-out').textContent = hourLabel(lab);
    $('#ctl-sum-text').textContent = `${st.p} vs ${st.c} · ${hourLabel(lab)}, ${fmtDate(d).replace(/, \d{4}$/, '')} · ${METRICS[st.m].name}`;
    const first = availableDates[0], last = availableDates[availableDates.length - 1];
    const fh = dayHours(first), lh = dayHours(last);
    $('#prev-hour').disabled = d === first && fh[0] === st.t;
    $('#next-hour').disabled = d === last && lh.length && lh[lh.length - 1] === st.t;
  }

  // ---------------------------------------------------------------- map
  const NY_BOUNDS = [[-79.8, 40.45], [-71.8, 45.05]];
  const INSET_BOUNDS = [[-74.28, 40.5], [-72.55, 41.36]];
  function resetExtent() { if (map) map.fitBounds(NY_BOUNDS, { padding: fitPad(), duration: reduceMotion ? 0 : 600 }); }
  // on wide screens the inset sits in a margin on the right, so the state is fitted beside it
  const fitPad = () => (window.innerWidth < 760 ? { top: 52, bottom: 12, left: 10, right: 10 } : { top: 58, bottom: 24, left: 24, right: 300 });

  function baseStyle() {
    return { version: 8, sources: {}, layers: [{ id: 'bg', type: 'background', paint: { 'background-color': '#eef2f4' } }] };
  }
  function addLayers(m) {
    m.addSource('state', { type: 'geojson', data: stateGeo });
    m.addSource('counties', { type: 'geojson', data: counties });
    m.addLayer({ id: 'state-fill', type: 'fill', source: 'state', paint: { 'fill-color': '#fbfbf8' } });
    m.addLayer({ id: 'proj-fill', type: 'fill', source: 'counties', filter: ['in', ['get', 'geoid'], ['literal', []]], paint: { 'fill-color': '#257de0', 'fill-opacity': 0.18 } });
    m.addLayer({ id: 'county-line', type: 'line', source: 'counties', paint: { 'line-color': '#d6d6ca', 'line-width': 0.7 } });
    m.addLayer({ id: 'proj-line', type: 'line', source: 'counties', filter: ['in', ['get', 'geoid'], ['literal', []]], paint: { 'line-color': '#1757ac', 'line-width': 1.6 } });
    m.addLayer({ id: 'state-line', type: 'line', source: 'state', paint: { 'line-color': '#7c7c72', 'line-width': 1.1 } });
  }
  // Only request imagery when selected. Both maps keep county fills underneath
  // and all research layers above, including during tile loading.
  let drawnBase = null;
  // One source line covers both maps. Keep it outside the canvases so credits can wrap.
  function describeMap() {
    const img = window.MAP_IMAGERY?.[drawnBase];
    const credits = [
      link('https://maplibre.org/maplibre-gl-js/docs/', 'MapLibre GL JS'),
      link('https://www2.census.gov/geo/tiger/GENZ2025/shp/', 'U.S. Census Bureau 2025'),
    ];
    if (st.view === 'market') credits.push(sample ? link('test/sample-manifest.json', 'Sample prices') : link(manifest.prices.index_url, 'NYISO P-2A'));
    if (st.view === 'grid' || st.view === 'projects') credits.push(link(manifest.zones.placement_reference, 'NYISO zones'));
    if (st.view === 'grid') credits.push(link('https://www.eia.gov/electricity/data/eia860/', 'EIA-860 2025'));
    if (linesShown()) credits.push('Lines © ' + link('https://www.openstreetmap.org/copyright', 'OpenStreetMap contributors') + ', colours after ' + link('https://openinframap.org/', 'Open Infrastructure Map'));
    if (st.view === 'projects') credits.push(link('https://documents.dps.ny.gov/public/MatterManagement/CaseMaster.aspx?MatterCaseNo=24-T-0446', 'NY PSC 24-T-0446'));
    if (img) credits.push(img.attribution);
    $('#map-credits').hidden = !mapOK;
    const html = credits.join(' · ');
    if ($('#map-credits').innerHTML !== html) $('#map-credits').innerHTML = html;
    const context = {
      counties: 'The inset enlarges the New York City region so the four downstate labels fit.',
      night: 'NASA’s Black Marble combines VIIRS observations of outdoor lighting from 2016. Brightness reflects the light reaching the satellite. It cannot tell us how much power a zone used in a given hour.',
      satellite: 'Esri World Imagery combines satellite and aerial images taken on different dates. Selecting a delivery hour leaves those images unchanged.',
    };
    $('#base-method').innerHTML = '<strong>Map.</strong> Both maps use 2025 U.S. Census Bureau boundaries. Combining New York’s 62 counties gives the state outline. ' + context[drawnBase || 'counties'] + (img ? '<br>' + img.attribution : '');
  }

  function initBasemaps() {
    if (!window.MAP_IMAGERY) return;
    $('#basemap-row').hidden = false;
    document.querySelectorAll('[data-basemap]').forEach((btn) => {
      btn.addEventListener('click', () => {
        st.basemap = btn.dataset.basemap;
        writeURL();
        paintBasemap();
        describeMap();
        paintLayers();
      });
    });
    [map, inset].forEach((m) => m.on('error', (e) => {
      if (e.sourceId !== st.basemap || st.basemap === DEFAULTS.basemap) return;
      st.basemap = DEFAULTS.basemap;
      writeURL('replace');
      paintBasemap();
      describeMap();
      paintLayers();
      $('#basemap-note').textContent = 'Imagery could not load. Showing counties.';
    }));
  }

  function paintBasemap() {
    if (!mapOK || !window.MAP_IMAGERY || drawnBase === st.basemap) return;
    const id = st.basemap, img = window.MAP_IMAGERY[id];
    [map, inset].forEach((m) => {
      if (drawnBase && m.getLayer(drawnBase)) {
        m.removeLayer(drawnBase);
        m.removeSource(drawnBase);
      }
      if (img) {
        m.addSource(id, { type: 'raster', tiles: [img.url], tileSize: 256, maxzoom: img.maxNativeZoom, attribution: img.attribution });
        m.addLayer({ id, type: 'raster', source: id, paint: { 'raster-opacity': 0.94 } }, 'proj-fill');
      }
      m.setPaintProperty('county-line', 'line-color', img ? 'rgba(255,255,255,0.45)' : '#d6d6ca');
      m.setPaintProperty('state-line', 'line-color', img ? '#fff' : '#7c7c72');
      m.setPaintProperty('proj-line', 'line-color', img ? '#8ee5ff' : '#1757ac');
      m.setPaintProperty('proj-fill', 'fill-opacity', img ? 0.52 : 0.18);
    });
    drawnBase = id;
    $('#mapbox').classList.toggle('with-imagery', !!img);
    document.querySelectorAll('[data-basemap]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.basemap === id)));
    $('#basemap-note').textContent = id === 'night' ? 'VIIRS recorded outdoor light in 2016. Brightness alone cannot measure electricity demand.'
      : id === 'satellite' ? 'Imagery dates vary by location and are independent of the delivery date.' : '';
  }

  function addPlantLayers(m) {
    if (m.getSource('plants')) return;
    m.addSource('plants', { type: 'geojson', data: plants });
    const r = (k) => ['max', 1.6, ['*', k, ['sqrt', ['get', 'nameplate_mw']]]];
    m.addLayer({ id: 'plants', type: 'circle', source: 'plants', layout: { 'circle-sort-key': ['-', 0, ['get', 'nameplate_mw']], visibility: 'none' },
      paint: { 'circle-radius': ['interpolate', ['linear'], ['zoom'], 5, r(0.32), 8, r(0.7), 11, r(1.4)],
        'circle-color': '#5f5f58', 'circle-opacity': 0.45, 'circle-stroke-color': '#ffffff', 'circle-stroke-width': 0.8 } });
    m.addLayer({ id: 'plant-sel', type: 'circle', source: 'plants', filter: ['==', ['get', 'plant_id'], ''], layout: { visibility: 'none' },
      paint: { 'circle-radius': ['interpolate', ['linear'], ['zoom'], 5, r(0.32), 8, r(0.7), 11, r(1.4)], 'circle-color': 'rgba(0,0,0,0)', 'circle-stroke-color': '#111', 'circle-stroke-width': 2.5 } });
    m.on('click', 'plants', (e) => { const f = e.features && e.features[0]; if (f) selectPlant(f.properties.plant_id, false); });
    m.on('mouseenter', 'plants', () => { m.getCanvas().style.cursor = 'pointer'; });
    m.on('mouseleave', 'plants', () => { m.getCanvas().style.cursor = ''; });
  }

  function makeMarker(z, where) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'zm';
    b.dataset.zone = z.id;
    b.innerHTML = `<span class="zl">${z.id}</span><span class="zv"></span>`;
    b.addEventListener('click', (e) => {
      e.stopPropagation();
      if (st.view !== 'market' && st.view !== 'grid') return;
      if (z.id === st.p) return;
      setZones(z.id, z.id === st.c ? st.p : st.c);
    });
    const mk = new maplibregl.Marker({ element: b, anchor: 'left', offset: [-12, 0] }).setLngLat(z.ll);
    markers[where][z.id] = { el: b, mk };
    return mk;
  }
  const DOWNSTATE = ['H', 'I', 'J', 'K'];

  // Transmission lines and substations from OpenStreetMap, drawn under the plants.
  function addLineLayers(m) {
    if (m.getSource('lines') || !lines) return;
    const under = m.getLayer('plants') ? 'plants' : undefined;
    const zw = (k) => ['interpolate', ['linear'], ['zoom'], 5, KV_WIDTH(0.55 * k), 8, KV_WIDTH(1 * k), 12, KV_WIDTH(2.2 * k)];
    const hide = { visibility: 'none' };
    m.addSource('lines', { type: 'geojson', data: lines });
    m.addSource('subs', { type: 'geojson', data: subs });
    m.addLayer({ id: 'lines-halo', type: 'line', source: 'lines', layout: { ...hide, 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': '#ffffff', 'line-opacity': 0.75, 'line-width': zw(1.9) } }, under);
    m.addLayer({ id: 'lines', type: 'line', source: 'lines', filter: ['!', ['has', 'buried']], layout: { ...hide, 'line-cap': 'round', 'line-join': 'round', 'line-sort-key': ['get', 'kv'] }, paint: { 'line-color': KV_COLOR, 'line-width': zw(1) } }, under);
    m.addLayer({ id: 'lines-buried', type: 'line', source: 'lines', filter: ['has', 'buried'], layout: { ...hide, 'line-sort-key': ['get', 'kv'] }, paint: { 'line-color': KV_COLOR, 'line-width': zw(1), 'line-dasharray': [2.2, 1.6] } }, under);
    m.addLayer({ id: 'lines-hit', type: 'line', source: 'lines', layout: hide, paint: { 'line-color': '#000', 'line-opacity': 0, 'line-width': 14 } }, under);
    if (!m.hasImage('sq')) { const n = 16, px = new Uint8Array(n * n * 4).fill(255); m.addImage('sq', { width: n, height: n, data: px }, { sdf: true }); }
    m.addLayer({ id: 'subs', type: 'symbol', source: 'subs', minzoom: 7, layout: { ...hide, 'icon-image': 'sq', 'icon-allow-overlap': true, 'icon-ignore-placement': true, 'symbol-sort-key': ['get', 'kv'],
      'icon-size': ['interpolate', ['linear'], ['zoom'], 7, 0.3, 10, 0.55, 13, 0.85] },
      paint: { 'icon-color': KV_COLOR, 'icon-halo-color': '#ffffff', 'icon-halo-width': 1.5 } }, under);
    if (m !== map) return;
    const tell = (e, html) => {
      if (m.queryRenderedFeatures(e.point, { layers: ['plants'] }).length) return; // a plant under the pointer wins
      if (popup) popup.remove();
      popup = new maplibregl.Popup({ maxWidth: '260px', className: 'grid-pop' }).setLngLat(e.lngLat).setHTML(html).addTo(m);
    };
    const osm = (path) => `<p class="pop-src">${link(`https://www.openstreetmap.org/${path}`, 'OpenStreetMap record')}</p>`;
    m.on('click', 'lines-hit', (e) => {
      if (m.queryRenderedFeatures(e.point, { layers: ['subs'] }).length) return;
      const f = e.features.slice().sort((a, b) => b.properties.kv - a.properties.kv)[0], p = f.properties;
      const how = p.buried ? (p.buried === 'underwater' ? 'Underwater cable' : 'Underground cable') : 'Overhead line';
      tell(e, `<h3>${esc(p.name || 'Unnamed line')}</h3><dl><dt>Voltage</dt><dd>${esc(kvText(p))}${p.cls === 'hvdc' ? ', direct current' : ''}</dd>
        <dt>Type</dt><dd>${how}</dd>${p.op ? `<dt>Operator</dt><dd>${esc(p.op)}</dd>` : ''}${p.circuits ? `<dt>Circuits</dt><dd>${esc(p.circuits)}</dd>` : ''}
        <dt>Mapped length</dt><dd>${nf(p.km)} km</dd></dl>${osm(`way/${p.id}`)}`);
    });
    m.on('click', 'subs', (e) => {
      const p = e.features[0].properties;
      tell(e, `<h3>${esc(p.name || 'Unnamed substation')}</h3><dl><dt>Highest voltage</dt><dd>${nf(p.kv)} kV</dd>${p.kind ? `<dt>Role</dt><dd>${esc(String(p.kind).replace(/_/g, ' '))}</dd>` : ''}${p.op ? `<dt>Operator</dt><dd>${esc(p.op)}</dd>` : ''}</dl>${osm(p.id)}`);
    });
    ['lines-hit', 'subs'].forEach((id) => {
      m.on('mouseenter', id, () => { m.getCanvas().style.cursor = 'pointer'; });
      m.on('mouseleave', id, () => { m.getCanvas().style.cursor = ''; });
    });
  }
  function loadLines() {
    if (lines) return Promise.resolve(lines);
    if (!linesPublished()) return Promise.reject(new Error('not published'));
    return Promise.all([getJSON(DATA + 'lines.geojson'), getJSON(DATA + 'substations.geojson')]).then(([l, sb]) => {
      lines = l; subs = sb; linesFailed = false;
      if (mapOK) { addLineLayers(map); addLineLayers(inset); }
      return l;
    });
  }

  function initMaps() {
    const probe = document.createElement('canvas');
    if (!window.maplibregl || !(probe.getContext('webgl2') || probe.getContext('webgl'))) throw new Error('no WebGL');
    const touch = window.matchMedia('(pointer: coarse)').matches;
    map = new maplibregl.Map({
      container: 'map', style: baseStyle(), bounds: NY_BOUNDS, fitBoundsOptions: { padding: fitPad() },
      attributionControl: false,
      dragRotate: false, pitchWithRotate: false, cooperativeGestures: touch, maxZoom: 13, minZoom: 4, renderWorldCopies: false,
    });
    map.touchZoomRotate.disableRotation();
    map.keyboard.disableRotation();
    map.addControl(new maplibregl.NavigationControl({ showCompass: false }), 'bottom-right');
    inset = new maplibregl.Map({ container: 'inset', style: baseStyle(), bounds: INSET_BOUNDS, fitBoundsOptions: { padding: 8 }, interactive: false, attributionControl: false, renderWorldCopies: false });
    const ready = (m) => new Promise((res, rej) => { m.on('load', res); m.on('error', (e) => { if (!m.loaded()) rej(e.error || e); }); });
    return Promise.all([ready(map), ready(inset)]).then(() => {
      addLayers(map); addLayers(inset);
      zones.forEach((z) => {
        if (!DOWNSTATE.includes(z.id)) makeMarker(z, 'main').addTo(map);
        else makeMarker(z, 'inset').addTo(inset);
      });
      // on the main map, a box shows where the inset is
      const box = document.createElement('div'); box.className = 'inset-box';
      const placeBox = () => {
        const a = map.project(INSET_BOUNDS[0]), b = map.project(INSET_BOUNDS[1]);
        Object.assign(box.style, { position: 'absolute', left: `${Math.min(a.x, b.x)}px`, top: `${Math.min(a.y, b.y)}px`, width: `${Math.abs(b.x - a.x)}px`, height: `${Math.abs(b.y - a.y)}px` });
      };
      map.getCanvasContainer().appendChild(box);
      map.on('move', placeBox); placeBox();
      const resize = new ResizeObserver(() => { map.resize(); inset.resize(); inset.fitBounds(INSET_BOUNDS, { padding: 8, duration: 0 }); });
      resize.observe($('#map'));
      resize.observe($('#inset'));
      map.on('zoomend', () => { if (st.view === 'grid') renderLegend(); });
      mapOK = true;
      initBasemaps();
      if (plants) { addPlantLayers(map); addPlantLayers(inset); }
      if (lines) { addLineLayers(map); addLineLayers(inset); }
    });
  }

  function paintMarkers() {
    const market = st.view === 'market';
    ['main', 'inset'].forEach((w) => Object.entries(markers[w]).forEach(([id, { el }]) => {
      const v = st.t ? val(id, st.t) : null;
      const z = zoneById[id];
      el.classList.toggle('chip', !market);
      el.classList.toggle('is-p', id === st.p);
      el.classList.toggle('is-c', id === st.c);
      const missing = market && v === null;
      el.classList.toggle('missing', missing);
      const zl = el.querySelector('.zl'), zv = el.querySelector('.zv');
      const color = colorFor(st.m, v);
      if (color && market) { zl.style.background = color; zl.style.color = textOn(color); } else { zl.style.background = ''; zl.style.color = ''; }
      zv.textContent = missing ? 'Unavailable' : market ? money(v, st.m !== 'lbmp') : '';
      const role = id === st.p ? 'primary zone' : id === st.c ? 'comparison zone' : 'select as primary zone';
      el.setAttribute('aria-label', `Zone ${id}, ${z.label}${market ? `: ${missing ? 'value unavailable' : `${money(v, st.m !== 'lbmp')} per MWh`}` : ''}. ${role}`);
      el.setAttribute('aria-pressed', String(id === st.p));
      el.tabIndex = st.view === 'market' || st.view === 'grid' ? 0 : -1;
      el.hidden = st.view === 'sources';
    }));
  }

  function paintLayers() {
    if (!mapOK) return;
    const grid = st.view === 'grid', proj = st.view === 'projects';
    [map, inset].forEach((m) => {
      if (plants && m.getLayer('plants')) {
        m.setLayoutProperty('plants', 'visibility', grid ? 'visible' : 'none');
        m.setLayoutProperty('plant-sel', 'visibility', grid ? 'visible' : 'none');
        const on = st.fuel === 'all' ? true : ['in', `,${st.fuel},`, ['get', 'fuel_key']];
        const photo = drawnBase && drawnBase !== DEFAULTS.basemap;
        m.setPaintProperty('plants', 'circle-color', st.fuel === 'all' ? (photo ? '#e3edf4' : '#5f5f58') : ['case', on, photo ? '#65dafa' : '#1757ac', '#bdbdb5']);
        m.setPaintProperty('plant-sel', 'circle-stroke-color', photo ? '#ffe46c' : '#111');
        m.setPaintProperty('plants', 'circle-opacity', st.fuel === 'all' ? 0.45 : ['case', on, 0.75, 0.25]);
        m.setFilter('plant-sel', ['==', ['get', 'plant_id'], st.plant || '']);
      }
      if (m.getLayer('lines')) {
        const show = linesShown() ? 'visible' : 'none';
        ['lines-halo', 'lines', 'lines-buried', 'lines-hit', 'subs'].forEach((id) => m.setLayoutProperty(id, 'visibility', show));
        const photo = drawnBase && drawnBase !== DEFAULTS.basemap;
        m.setPaintProperty('lines-halo', 'line-color', photo ? '#000000' : '#ffffff');
        m.setPaintProperty('lines-halo', 'line-opacity', photo ? 0.55 : 0.75);
      }
      if (popup && !linesShown()) { popup.remove(); popup = null; }
      const ids = proj && projects ? latestProject().counties : [];
      m.setFilter('proj-fill', ['in', ['get', 'geoid'], ['literal', ids]]);
      m.setFilter('proj-line', ['in', ['get', 'geoid'], ['literal', ids]]);
    });
  }

  function renderLegend() {
    const lg = $('#legend');
    if (st.view === 'market') {
      const m = st.m;
      const rows = m === 'lbmp' ? PRICE_BINS.map((b) => [b.color, b.label]) : SIGNED.map((b, i) => [b.color, signedLabels(m)[i]]);
      lg.innerHTML = `<h2>${esc(METRICS[m].name)}, $/MWh</h2><ul>${rows.map(([c, t]) => `<li><i style="background:${c}"></i>${esc(t)}</li>`).join('')}
        <li><i class="hollow"></i>Unavailable</li></ul>
        <p>${m === 'lbmp' ? 'Bins include their lower edge.' : m === 'cong' ? 'NYISO subtracts congestion from the price, so a negative value raises it. Color shows the effect; numbers keep NYISO’s sign.' : 'NYISO adds losses to the price. Color shows the effect on the price.'}</p>
        <p>Thick outline: primary zone. Dashed: comparison.</p>`;
    } else if (st.view === 'grid') {
      // the same radius rule as the map layer, at the map's current zoom
      const z = map ? map.getZoom() : 6;
      const k = z <= 5 ? 0.32 : z <= 8 ? 0.32 + ((z - 5) / 3) * 0.38 : z <= 11 ? 0.7 + ((z - 8) / 3) * 0.7 : 1.4;
      const d = (mw) => Math.max(3.2, 2 * k * Math.sqrt(mw)).toFixed(1);
      lg.innerHTML = `<h2>Operating power plants, 2025</h2><ul>
        ${[50, 500, 2000].map((mw) => `<li><i class="circ" style="width:${d(mw)}px;height:${d(mw)}px"></i>${nf(mw)} MW</li>`).join('')}</ul>
        <p>Circle area follows nameplate capacity. ${st.fuel === 'all' ? 'Pick a fuel beside the map to pick its plants out.' : `Blue: plants with ${esc(FUEL_NAME[st.fuel].toLowerCase())} units.`}</p>
        ${linesShown() && lines ? `<h2 class="lg-2">Transmission lines, kV</h2><ul class="kv2">
        ${manifest.lines.classes.filter((c) => c.lines).map((c) => `<li><i class="ln" style="background:${KV.find(([k]) => k === c.key)[1]}"></i>${KV_SHORT[c.key]}</li>`).join('')}
        <li><i class="ln dash"></i>Buried</li><li><i class="sq"></i>Substation</li></ul>` : ''}`;
    } else if (st.view === 'projects') {
      lg.innerHTML = `<h2>Propel NY Energy</h2><ul><li><i style="background:rgba(37,125,224,.25);border-color:#1757ac"></i>Counties named in the application</li></ul><p>No route is drawn: none is documented here as approved.</p>`;
    } else {
      lg.innerHTML = '<h2>Base map</h2><p>New York State and its 62 counties, Census Bureau 2025 cartographic boundaries.</p>';
    }
  }

  // ---------------------------------------------------------------- chart (SVG, with a matching table)
  function chartSVG(hours) {
    const W = 320, H = 190, m = { t: 12, r: 34, b: 26, l: 46 };
    const P = hours.map((u) => val(st.p, u)), C = hours.map((u) => val(st.c, u));
    const all = P.concat(C).filter(isNum);
    if (!all.length) return '<p class="status">No values for this day.</p>';
    let lo = Math.min(...all), hi = Math.max(...all);
    if (st.m !== 'lbmp' || lo < 0) { lo = Math.min(lo, 0); hi = Math.max(hi, 0); } else lo = Math.min(lo, 0);
    const span = hi - lo || 1, raw = span / 4, mag = 10 ** Math.floor(Math.log10(raw));
    const step = [1, 2, 2.5, 5, 10].map((k) => k * mag).find((s) => s >= raw);
    lo = Math.floor(lo / step) * step; hi = Math.ceil(hi / step) * step;
    const X = (i) => m.l + (hours.length < 2 ? 0 : (i / (hours.length - 1)) * (W - m.l - m.r));
    const Y = (v) => m.t + (1 - (v - lo) / (hi - lo)) * (H - m.t - m.b);
    const path = (vals) => { let d = '', pen = false; vals.forEach((v, i) => { if (!isNum(v)) { pen = false; return; } d += `${pen ? 'L' : 'M'}${X(i).toFixed(1)},${Y(v).toFixed(1)}`; pen = true; }); return d; };
    let g = '';
    for (let v = lo; v <= hi + step / 2; v += step) {
      const y = Y(v).toFixed(1);
      g += `<line class="${Math.abs(v) < 1e-9 && lo < 0 ? 'zero' : 'grid'}" x1="${m.l}" x2="${W - m.r}" y1="${y}" y2="${y}"/>`;
      g += `<text class="tick" x="${m.l - 6}" y="${+y + 4}" text-anchor="end">${v < 0 ? MINUS : ''}$${Math.abs(v).toFixed(step < 1 ? 1 : 0)}</text>`;
    }
    const xt = [0, Math.floor((hours.length - 1) / 2), hours.length - 1];
    xt.forEach((i, k) => { g += `<text class="tick" x="${X(i).toFixed(1)}" y="${H - 8}" text-anchor="${k === 0 ? 'start' : k === 2 ? 'end' : 'middle'}">${hourLabel(labelFor(hours[i]))}</text>`; });
    // gaps: a small mark on the axis where an hour has no value
    hours.forEach((u, i) => { if (!isNum(P[i]) || !isNum(C[i])) g += `<rect class="gapmark" x="${(X(i) - 2).toFixed(1)}" y="${H - m.b + 1}" width="4" height="4"/>`; });
    const ci = hours.indexOf(st.t);
    const cur = ci >= 0 ? `<line class="cursor" x1="${X(ci).toFixed(1)}" x2="${X(ci).toFixed(1)}" y1="${m.t}" y2="${H - m.b}"/>` : '';
    const lastIdx = (vals) => { for (let i = vals.length - 1; i >= 0; i--) if (isNum(vals[i])) return i; return -1; };
    const lp = lastIdx(P), lc = lastIdx(C);
    let yp = lp >= 0 ? Y(P[lp]) : null, yc = lc >= 0 ? Y(C[lc]) : null;
    if (yp !== null && yc !== null && Math.abs(yp - yc) < 13) { const mid = (yp + yc) / 2; const s = yp <= yc ? -1 : 1; yp = mid + s * 6.5; yc = mid - s * 6.5; }
    const lab = (i, y, z) => (i >= 0 ? `<text class="endlabel" x="${(X(i) + 5).toFixed(1)}" y="${(y + 4).toFixed(1)}">${z}</text>` : '');
    const hits = hours.map((u, i) => `<rect class="hit" data-u="${u}" x="${(X(i) - (W - m.l - m.r) / hours.length / 2).toFixed(1)}" y="${m.t}" width="${((W - m.l - m.r) / hours.length).toFixed(1)}" height="${H - m.t - m.b}"><title>${esc(hourLabel(labelFor(u)))}</title></rect>`).join('');
    const d = dateOf(labelFor(hours[0]));
    const desc = `${METRICS[st.m].name} by hour on ${fmtDate(d)}: zone ${st.p} solid line, zone ${st.c} dashed line. The same values are in the hourly table.`;
    return `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(desc)}">${g}
      <path class="sline" d="${path(P)}"/><path class="sline dash" d="${path(C)}"/>${cur}
      ${lab(lp, yp, st.p)}${lab(lc, yc, st.c)}${hits}</svg>`;
  }

  // ---------------------------------------------------------------- tables and CSV
  function hourlyRows() {
    const d = dateOf(labelFor(st.t));
    return dayHours(d).map((u) => {
      const a = val(st.p, u), b = val(st.c, u);
      return { u, lab: labelFor(u), a, b, diff: isNum(a) && isNum(b) ? +(a - b).toFixed(2) : null };
    });
  }
  function hourlyTable() {
    const rows = hourlyRows();
    const unit = METRICS[st.m].name.toLowerCase();
    return `<div class="tbl-wrap"><table class="data" id="hourly-table">
      <caption>${esc(METRICS[st.m].name)} by hour, ${esc(fmtDate(dateOf(labelFor(st.t))))}, $/MWh. Difference is ${st.p} ${MINUS} ${st.c}.</caption>
      <thead><tr><th scope="col">Hour</th><th scope="col">${st.p}</th><th scope="col">${st.c}</th><th scope="col">${st.p} ${MINUS} ${st.c}</th></tr></thead>
      <tbody>${rows.map((r) => `<tr${r.u === st.t ? ' class="on" aria-current="true"' : ''}><th scope="row" class="l">${esc(hourLabel(r.lab))}</th>
        <td>${money(r.a, st.m !== 'lbmp')}</td><td>${money(r.b, st.m !== 'lbmp')}</td><td>${r.diff === null ? 'Unavailable' : money(r.diff, true)}</td></tr>`).join('')}</tbody>
    </table></div><p class="status">${rows.length} hours. Rows with a missing value show “Unavailable” and no difference. Measure: ${esc(unit)}.</p>`;
  }
  function zoneTable() {
    const u = st.t;
    const rows = zones.map((z) => ({ z, lbmp: val(z.id, u, 'lbmp'), loss: val(z.id, u, 'loss'), cong: val(z.id, u, 'cong') }));
    const pv = val(st.p, u);
    rows.forEach((r) => { const v = val(r.z.id, u); r.vsP = isNum(v) && isNum(pv) && r.z.id !== st.p ? +(v - pv).toFixed(2) : null; });
    const k = tableSort.key, dir = tableSort.dir;
    rows.sort((a, b) => {
      const va = k === 'zone' ? a.z.id : a[k], vb = k === 'zone' ? b.z.id : b[k];
      if (va === null && vb === null) return 0; if (va === null) return 1; if (vb === null) return -1;
      return (va < vb ? -1 : va > vb ? 1 : 0) * dir;
    });
    const th = (key, label, unit) => `<th scope="col"${k === key ? ` aria-sort="${dir > 0 ? 'ascending' : 'descending'}"` : ''}><button type="button" data-sort="${key}">${label}${k === key ? (dir > 0 ? ' ▲' : ' ▼') : ''}</button>${unit ? `<span class="unit">${unit}</span>` : ''}</th>`;
    const lab = labelFor(u);
    return `<div class="tbl-wrap"><table class="data" id="zone-table" tabindex="-1">
      <caption>All eleven zones at ${esc(hourLabel(lab))} on ${esc(fmtDate(dateOf(lab)))}. Select a column to sort. Losses and congestion keep NYISO’s sign.</caption>
      <thead><tr>${th('zone', 'Zone')}<th scope="col" class="l">Name</th>${th('lbmp', 'Price', '$/MWh')}${th('loss', 'Losses', '$/MWh')}${th('cong', 'Congestion', '$/MWh, NYISO sign')}${th('vsP', `${METRICS[st.m].name} vs ${st.p}`, '$/MWh')}</tr></thead>
      <tbody>${rows.map((r) => { const c = colorFor(st.m, val(r.z.id, u)); return `<tr${r.z.id === st.p || r.z.id === st.c ? ' class="on"' : ''}>
        <th scope="row"><span class="sw" style="background:${c || '#fff'}"></span>${r.z.id}</th><td class="l">${esc(r.z.label)} <span class="muted">${esc(r.z.name)}</span></td>
        <td>${money(r.lbmp)}</td><td>${money(r.loss, true)}</td><td>${money(r.cong, true)}</td><td>${r.z.id === st.p ? '<span class="muted">primary</span>' : r.vsP === null ? 'Unavailable' : money(r.vsP, true)}</td></tr>`; }).join('')}</tbody>
    </table></div>`;
  }
  function csvHourly() {
    const rows = hourlyRows();
    const f = st.m === 'lbmp' ? 'price' : st.m === 'cong' ? 'congestion_nyiso_sign' : 'losses_nyiso_sign';
    const head = ['local_time', 'utc_start', `zone_${st.p}_${f}_usd_per_mwh`, `zone_${st.c}_${f}_usd_per_mwh`, `difference_${st.p}_minus_${st.c}_usd_per_mwh`, 'source', 'release_id'];
    const lines = [head.join(',')].concat(rows.map((r) => [r.lab, r.u.replace('Z', ':00Z'), plainNum(r.a), plainNum(r.b), r.diff === null ? '' : r.diff.toFixed(2), 'NYISO P-2A day-ahead zonal LBMP', st.s || manifest.release_id].join(',')));
    return lines.join('\n') + '\n';
  }
  function download(name, text) {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([text], { type: 'text/csv;charset=utf-8' }));
    a.download = name; document.body.appendChild(a); a.click();
    setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 0);
  }
  function share() {
    const url = location.origin + urlNow();
    const done = (msg) => { $('#share-status').textContent = msg; };
    if (navigator.clipboard && window.isSecureContext) navigator.clipboard.writeText(url).then(() => done('Link copied.'), () => done(url));
    else done(url);
  }

  // ---------------------------------------------------------------- views
  function dayAverage() {
    const d = dateOf(labelFor(st.t));
    const hours = dayHours(d);
    const pairs = hours.map((u) => [val(st.p, u), val(st.c, u)]).filter(([a, b]) => isNum(a) && isNum(b));
    if (!pairs.length) return { n: 0, of: hours.length };
    const a = pairs.reduce((s, p) => s + p[0], 0) / pairs.length, b = pairs.reduce((s, p) => s + p[1], 0) / pairs.length;
    return { n: pairs.length, of: hours.length, a, b, diff: a - b };
  }

  function renderMarket() {
    const lab = labelFor(st.t), d = dateOf(lab);
    const a = val(st.p, st.t), b = val(st.c, st.t);
    const diff = isNum(a) && isNum(b) ? a - b : null;
    const zp = zoneById[st.p], zc = zoneById[st.c];
    const signed = st.m !== 'lbmp';
    const avg = dayAverage();
    const pairLine = diff === null ? `${st.p} ${MINUS} ${st.c}: unavailable at ${hourLabel(lab)}` : `${st.p} ${MINUS} ${st.c} ${money(diff, true)}/MWh · ${hourLabel(lab)}`;
    $('#pair-line').textContent = pairLine;
    const headline = st.m === 'lbmp' && diff !== null
      ? `At ${hourLabel(lab)} on ${fmtDate(d)}, ${zp.label}’s day-ahead price was ${money(Math.abs(diff))} per MWh ${diff >= 0 ? 'above' : 'below'} ${zc.label}’s.`
      : '';
    $('#sheet-body').innerHTML = `
      <div class="insp-main">
        <p class="insp-head">${esc(zp.label)} / ${zp.id}</p>
        <dl class="vals">
          <dt><span class="key" aria-hidden="true"></span>${zp.id}</dt><dd>${money(a, signed)}</dd>
          <dt><span class="key dash" aria-hidden="true"></span>${zc.id}</dt><dd>${money(b, signed)}</dd>
        </dl>
        <p class="diff">${st.p} ${MINUS} ${st.c} ${diff === null ? '<small>unavailable: a value is missing</small>' : `${money(diff, true)}<small>/MWh</small>`}</p>
        <p class="dayavg">${avg.n ? `Day average, ${avg.n} of ${avg.of} hours: ${zp.id} ${money(avg.a, signed)}, ${zc.id} ${money(avg.b, signed)}, ${st.p} ${MINUS} ${st.c} ${money(avg.diff, true)}${avg.n < avg.of ? ' <b>(partial day)</b>' : ''}` : 'No matching hours for a day average.'}</p>
        ${headline ? `<p class="dayavg">${esc(headline)} A wholesale price is not a household bill.</p>` : ''}
      </div>
      <div class="insp-sec insp-chart">
        <h2>Hourly comparison, ${esc(fmtDate(d))}</h2>
        <p class="status">${esc(METRICS[st.m].long)}. Solid: ${zp.id} ${esc(zp.label)}. Dashed: ${zc.id} ${esc(zc.label)}. Select an hour on the chart.</p>
        <div class="chart" id="chart">${chartSVG(dayHours(d))}</div>
      </div>
      <div class="insp-sec insp-rest foot">
        <p>NYISO P-2A day-ahead zonal LBMP · ${sample ? 'sample data' : `release ${esc(manifest.release_id)}`} · prices ${esc(fmtDate(manifest.prices.first_day))} to ${esc(fmtDate(manifest.prices.latest_complete_day))}${monthNote(d)}</p>
        <div class="acts"><a href="#hourly-table">Table</a><button type="button" class="linkbtn" id="csv">CSV</button><button type="button" class="linkbtn" id="share">Share</button><a href="?view=sources" id="to-sources">Sources</a></div>
        <p class="status" id="share-status" aria-live="polite"></p>
      </div>`;
    $('#chart').addEventListener('click', (e) => { const r = e.target.closest('[data-u]'); if (r) setHour(r.dataset.u); });
    $('#csv').addEventListener('click', () => download(`mapping-power_${dateOf(lab)}_${st.p}-vs-${st.c}_${st.m}.csv`, csvHourly()));
    $('#share').addEventListener('click', share);
    $('#to-sources').addEventListener('click', (e) => { e.preventDefault(); st.view = 'sources'; writeURL(); render(); });
    $('#below').innerHTML = `<div class="two-tables"><div><h2>All zones at ${esc(hourLabel(lab))}</h2>${zoneTable()}</div><div><h2>Hourly table</h2>${hourlyTable()}</div></div>`;
    $('#below').querySelectorAll('[data-sort]').forEach((bt) => bt.addEventListener('click', () => {
      const key = bt.dataset.sort;
      tableSort = { key, dir: tableSort.key === key ? -tableSort.dir : key === 'zone' ? 1 : -1 };
      renderMarket();
      $(`#below [data-sort="${key}"]`).focus();
    }));
    $('#map-note').textContent = 'The inset shows zones H, I, J and K. Select a marker or use the lists above to choose the primary zone.';
  }
  function monthNote(d) {
    const m = months[d.slice(0, 7)];
    if (!m) return '';
    return m.complete_month ? ` · ${MONTHS[+d.slice(5, 7) - 1]} from NYISO’s monthly archive` : ` · ${MONTHS[+d.slice(5, 7) - 1]} so far, refreshed each weekday`;
  }

  // ---------------------------------------------------------------- grid view
  function loadPlants() {
    if (plants) return Promise.resolve(plants);
    return getJSON(DATA + 'plants.geojson').then((g) => {
      g.features.forEach((f) => { f.properties.fuel_key = `,${f.properties.fuel_groups.join(',')},`; });
      plants = g;
      if (mapOK) { addPlantLayers(map); addPlantLayers(inset); }
      return g;
    });
  }
  function fuelTotals() {
    const t = {};
    plants.features.forEach((f) => { (f.properties.fuel_groups || []).forEach((k) => { t[k] = t[k] || { n: 0 }; t[k].n++; }); });
    const mw = manifest.plants.mw_by_fuel_group;
    return FUELS.filter(([k]) => mw[k]).map(([k, name]) => ({ k, name, mw: mw[k], n: t[k] ? t[k].n : 0 }));
  }
  function selectPlant(id, fly) {
    st.plant = id; writeURL(); renderGrid();
    if (fly && mapOK) {
      const f = plants.features.find((x) => x.properties.plant_id === id);
      if (f) map.flyTo({ center: f.geometry.coordinates, zoom: Math.max(map.getZoom(), 9), duration: reduceMotion ? 0 : 800 });
    }
  }
  function renderGrid() {
    if (!plants) {
      $('#sheet-body').innerHTML = '<p class="status">Loading the plants…</p>';
      loadPlants().then(() => { if (st.view === 'grid') render(); }).catch((e) => { $('#sheet-body').innerHTML = `<div class="err" role="alert">The plants didn’t load (${esc(e.message)}). <button type="button" class="reset" id="retry">Retry</button></div>`; $('#retry').onclick = () => renderGrid(); });
      return;
    }
    if (linesShown() && !lines && !linesFailed) loadLines().then(() => { if (st.view === 'grid') render(); }).catch(() => { linesFailed = true; if (st.view === 'grid') render(); });
    paintLayers();
    const P = manifest.plants, L = manifest.lines;
    const lineBlock = !linesPublished() ? '' : `<div class="insp-sec lines-sec">
        <p class="insp-head">How does it connect?</p>
        <label class="check"><input type="checkbox" id="lines-on"${st.lines === 'on' ? ' checked' : ''}> Show transmission lines and substations</label>
        ${linesFailed ? '<div class="err" role="alert">The lines didn’t load. <button type="button" class="reset" id="retry-lines">Retry</button></div>' : ''}
        <table class="data kv-table"><caption>${nf(Math.round(L.route_km_total))} route km of line at 100 kV and up, and ${nf(L.substations.points)} substations, as mapped in OpenStreetMap on ${esc(fmtDate(L.osm_data_as_of.slice(0, 10)))}.</caption>
        <thead><tr><th scope="col" class="l">Voltage</th><th scope="col">Route km</th><th scope="col">Segments</th></tr></thead>
        <tbody>${L.classes.filter((c) => c.lines).map((c) => `<tr><th scope="row" class="l"><i class="kv-key" style="background:${KV.find(([k]) => k === c.key)[1]}" aria-hidden="true"></i>${esc(c.label.replace(' (frequency tagged 0)', ''))}</th><td>${nf(Math.round(c.route_km))}</td><td>${nf(c.lines)}</td></tr>`).join('')}</tbody></table>
        <p class="status">Volunteers map OpenStreetMap; it is not a utility or NYISO record, and a line can be missing or carry the wrong voltage. Route km counts a double-circuit line once. Select a line or substation on the map for its record.</p>
      </div>`;
    const tot = fuelTotals(), max = Math.max(...tot.map((x) => x.mw));
    const sel = st.plant && plants.features.find((f) => f.properties.plant_id === st.plant);
    const p = sel && sel.properties;
    $('#pair-line').textContent = `${nf(P.plants)} plants, ${nf(Math.round(P.nameplate_mw_total))} MW`;
    $('#sheet-body').innerHTML = `
      <div class="insp-main">
        <p class="insp-head">What is built here?</p>
        <p class="dayavg">${nf(P.plants)} operating plants in EIA-860 for ${P.year}, with ${nf(Math.round(P.nameplate_mw_total))} MW of nameplate capacity. Select a fuel to pick out plants with those units; select it again to show all.</p>
        <ul class="fuels">${tot.map((x) => `<li><button type="button" class="fuel-row" data-fuel="${x.k}" aria-pressed="${st.fuel === x.k}"><span>${esc(x.name)} <span class="muted">${nf(x.n)} plants</span></span><span class="num">${nf(Math.round(x.mw))} MW</span><span class="bar" aria-hidden="true"><i style="width:${(100 * x.mw) / max}%"></i></span></button></li>`).join('')}</ul>
        <p class="status">MW by fuel counts each generator once. A plant with several fuels is listed under each.</p>
      </div>
      <div class="insp-sec insp-chart">
        ${p ? `<div class="plant-card" aria-live="polite"><h3>${esc(p.name)}</h3><dl>
          <dt>Fuels</dt><dd>${esc(p.fuel_groups.map((k) => FUEL_NAME[k]).join(', '))}</dd>
          <dt>Nameplate</dt><dd class="num">${nf(p.nameplate_mw)} MW${p.storage_mw ? ` (batteries ${nf(p.storage_mw)} MW)` : ''}</dd>
          <dt>Units</dt><dd>${p.generator_count} operating</dd>
          <dt>Years</dt><dd>${p.first_year === p.last_year ? p.first_year : `${p.first_year} to ${p.last_year}`}</dd>
          <dt>County</dt><dd>${esc(p.eia_county)}${p.county_fips ? '' : ' <span class="muted">(as reported to EIA)</span>'}</dd>
          <dt>Source</dt><dd>EIA-860 ${P.year} final, plant code ${esc(p.plant_id)}</dd></dl>
          ${p.location_check === 'reviewed_offshore' ? '<p class="status">Offshore: plotted where EIA places it, outside the state outline.</p>' : ''}
          <button type="button" class="linkbtn" id="clear-plant">Clear selection</button></div>` : '<p class="status">Select a plant on the map, or in the table below, to see its fuels, size and years.</p>'}
      </div>
      ${lineBlock}
      <div class="insp-sec insp-rest foot"><p>EIA-860, final ${P.year} data, released ${esc(fmtDate(P.source.match(/released (\d{4}-\d\d-\d\d)/)[1]))}. Market prices are dated separately: release ${esc(manifest.release_id)}.</p>
        <p>Plants are not added up by market zone: a zone label point can’t place a plant in a zone.</p>
        <p class="status" id="share-status" aria-live="polite"></p><div class="acts"><button type="button" class="linkbtn" id="share">Share</button></div></div>`;
    $('#sheet-body').querySelectorAll('[data-fuel]').forEach((bt) => bt.addEventListener('click', () => {
      st.fuel = st.fuel === bt.dataset.fuel ? 'all' : bt.dataset.fuel; writeURL(); plantShowAll = false; render();
      $(`#sheet-body [data-fuel="${bt.dataset.fuel}"]`).focus();
    }));
    const lo = $('#lines-on'); if (lo) lo.addEventListener('change', () => { st.lines = lo.checked ? 'on' : 'off'; writeURL(); render(); $('#lines-on').focus(); });
    const rl = $('#retry-lines'); if (rl) rl.addEventListener('click', () => { linesFailed = false; render(); });
    const cp = $('#clear-plant'); if (cp) cp.addEventListener('click', () => { st.plant = null; writeURL(); render(); });
    $('#share').addEventListener('click', share);
    renderPlantTable();
    $('#map-note').textContent = `Circles are power plants, sized by nameplate MW. Select one for details. ${linesShown() ? 'Colored lines are transmission lines by voltage; squares are substations, which appear as you zoom in. ' : ''}Zone letters stay as they were on the Market view.`;
  }
  function renderPlantTable() {
    let list = plants.features.map((f) => f.properties);
    if (st.fuel !== 'all') list = list.filter((p) => p.fuel_groups.includes(st.fuel));
    const k = plantSort.key, dir = plantSort.dir;
    const get = (p) => (k === 'mw' ? p.nameplate_mw : k === 'name' ? p.name.toLowerCase() : k === 'year' ? p.first_year || 0 : (p.eia_county || '').toLowerCase());
    list.sort((a, b) => (get(a) < get(b) ? -1 : get(a) > get(b) ? 1 : 0) * dir);
    const shown = plantShowAll ? list : list.slice(0, 25);
    const th = (key, label) => `<th scope="col"${k === key ? ` aria-sort="${dir > 0 ? 'ascending' : 'descending'}"` : ''}${key === 'name' || key === 'county' ? ' class="l"' : ''}><button type="button" data-psort="${key}">${label}${k === key ? (dir > 0 ? ' ▲' : ' ▼') : ''}</button></th>`;
    $('#below').innerHTML = `<h2>${st.fuel === 'all' ? 'Plants' : `Plants with ${esc(FUEL_NAME[st.fuel].toLowerCase())} units`}</h2>
      <div class="tbl-wrap"><table class="data" id="plant-table"><caption>${nf(list.length)} plants${shown.length < list.length ? `, showing ${shown.length}` : ''}. Select a name to find it on the map.</caption>
      <thead><tr>${th('name', 'Plant')}<th scope="col" class="l">Fuels</th>${th('mw', 'Nameplate MW')}${th('county', 'County')}${th('year', 'First year')}</tr></thead>
      <tbody>${shown.map((p) => `<tr${p.plant_id === st.plant ? ' class="on"' : ''}><th scope="row" class="l"><button type="button" class="rowpick" data-plant="${p.plant_id}">${esc(p.name)}</button></th>
        <td class="l">${esc(p.fuel_groups.map((x) => FUEL_NAME[x]).join(', '))}</td><td>${nf(p.nameplate_mw)}</td><td class="l">${esc(p.eia_county)}</td><td>${p.first_year || ''}</td></tr>`).join('')}</tbody></table></div>
      ${shown.length < list.length ? `<p><button type="button" class="linkbtn" id="show-all">Show all ${nf(list.length)} plants</button></p>` : ''}`;
    $('#below').querySelectorAll('[data-plant]').forEach((bt) => bt.addEventListener('click', () => selectPlant(bt.dataset.plant, true)));
    $('#below').querySelectorAll('[data-psort]').forEach((bt) => bt.addEventListener('click', () => {
      const key = bt.dataset.psort; plantSort = { key, dir: plantSort.key === key ? -plantSort.dir : key === 'mw' || key === 'year' ? -1 : 1 };
      renderPlantTable(); $(`#below [data-psort="${key}"]`).focus();
    }));
    const sa = $('#show-all'); if (sa) sa.addEventListener('click', () => { plantShowAll = true; renderPlantTable(); });
  }

  // ---------------------------------------------------------------- projects view
  const latestProject = () => projects.records.filter((r) => r.project_id === 'propel-ny').sort((a, b) => (a.as_of < b.as_of ? 1 : -1))[0];
  function renderProjects() {
    if (!projects) {
      $('#sheet-body').innerHTML = '<p class="status">Loading the project record…</p>';
      getJSON(DATA + 'projects.json').then((p) => { projects = p; if (st.view === 'projects') render(); })
        .catch((e) => { $('#sheet-body').innerHTML = `<div class="err" role="alert">The project record didn’t load (${esc(e.message)}). <button type="button" class="reset" id="retry">Retry</button></div>`; $('#retry').onclick = () => renderProjects(); });
      return;
    }
    paintLayers();
    const r = latestProject();
    $('#pair-line').textContent = `${r.title}: record as of ${fmtDate(r.as_of)}`;
    $('#sheet-body').innerHTML = `<div class="insp-main record">
        <p class="insp-head">What might change?</p>
        <h2 style="font-size:20px;margin:4px 0 0">${esc(r.title)}</h2>
        <p class="status">Case study, record as of ${esc(fmtDate(r.as_of))}. ${r.route_id ? '' : 'Text-only record: no route is mapped.'}</p>
        <dl><dt>Sponsor</dt><dd>${esc(r.sponsor)}</dd>
        <dt>Decision stage</dt><dd>${esc(r.stage)}</dd>
        <dt>Filing</dt><dd><a href="${esc(r.filing_url)}" rel="noopener">NYS PSC Case ${esc(r.case_id)}</a></dd></dl>
      </div>
      <div class="insp-sec insp-chart record"><dl>
        <dt>Documented need</dt><dd>${esc(r.need)}</dd>
        <dt>Cost basis</dt><dd>${esc(r.cost_basis)}</dd>
        <dt>Who pays: the evidence</dt><dd>${esc(r.payer_evidence)}</dd></dl></div>
      <div class="insp-sec insp-rest"><p class="status">${esc(r.geography)}</p></div>`;
    $('#below').innerHTML = `<div class="two-tables"><div class="record"><h2>Dated sources</h2><ol>${r.sources.map(([u, t, d]) => `<li><a href="${esc(u)}" rel="noopener">${esc(t)}</a> <span class="muted">(${esc(d)})</span></li>`).join('')}</ol>
      <p class="status">Each change to this record is added as a new dated entry in <a href="data/projects.json">projects.json</a>.</p></div>
      <div class="context"><b>${esc(r.context.label)}</b><ul>${r.context.items.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>
      <p>None of these numbers makes the line a power plant: it adds transfer capability, not generation. More in <a href="/energy/">Transmission 101</a>.</p></div></div>`;
    $('#map-note').textContent = 'The shading marks the five counties in the Propel NY Energy application.';
  }

  // ---------------------------------------------------------------- sources view
  function srcBlock(title, rows) {
    return `<section><h3>${esc(title)}</h3><dl>${rows.filter(Boolean).map(([k, v]) => `<dt>${esc(k)}</dt><dd>${v}</dd>`).join('')}</dl></section>`;
  }
  const link = (u, t) => `<a href="${esc(u)}" rel="noopener">${esc(t || u)}</a>`;
  const short = (h) => `<code>${esc(h.slice(0, 12))}…</code>`;
  function renderSources() {
    const M = manifest, pr = M.prices, pl = M.plants, bd = M.boundaries;
    $('#pair-line').textContent = `Release ${M.release_id}`;
    $('#sheet-body').innerHTML = `<div class="insp-main"><p class="insp-head">How the figures were built</p>
      <p class="dayavg">Release <b>${esc(M.release_id)}</b>, built ${esc(M.built_utc)}${M.build_commit ? ` from commit ${esc(M.build_commit)}` : ''}. Market prices and plant data have separate dates.</p>
      <p class="dayavg"><a href="data/manifest.json">manifest.json</a> lists every file with its SHA-256, row counts and rejects.</p></div>`;
    const monthRows = Object.entries(pr.months).map(([ym, v]) => [`Prices ${ym}`, `${v.complete_month ? 'complete month, monthly archive' : `month to date (${v.days.length} days)`}; ${nf(v.rows)} rows; source file ${link(v.source.url, v.source.file)}, retrieved ${esc(v.source.retrieved_utc)}, SHA-256 ${short(v.source.sha256)}; ${nf(v.source.external_proxy_rows)} external proxy rows logged and left out; ${v.source.quarantined.length} quarantined identifiers`]);
    $('#below').innerHTML = `<div class="srcs">
      ${srcBlock('Day-ahead zonal prices', [['Source', link(pr.index_url, 'NYISO P-2A, Day-Ahead Market LBMP - Zonal')], ['Coverage', `${esc(fmtDate(pr.first_day))} to ${esc(fmtDate(pr.latest_complete_day))}`], ...monthRows,
        ['Sample check', `${pr.html_sample_check.values_compared} prices on ${esc(fmtDate(pr.html_sample_check.day))} matched NYISO’s HTML report (${esc(pr.html_sample_check.hour_labels)})`],
        ['Corrections', pr.nyiso_marked_days.corrected.length ? esc(pr.nyiso_marked_days.corrected.join(', ')) : 'None marked on NYISO’s index at retrieval'], ['License', esc(pr.license_review)]])}
      ${srcBlock('Zone label points', [['Rule', esc(M.zones.rule)], ['Placement reference', link(M.zones.placement_reference, 'NYISO, NYCA load zone map (training deck, slide 6)')], ['Lookup', 'Zone letters, NYISO names and PTIDs are kept in a reviewed table apart from the geometry']])}
      ${srcBlock('Power plants', [['Source', link(pl.file.url, pl.source)], ['File', `${esc(pl.file.file)}, retrieved ${esc(pl.file.retrieved_utc)}, SHA-256 ${short(pl.file.sha256)}`], ['Filter', esc(pl.filter)],
        ['Counts', `${nf(pl.generators)} generators, ${nf(pl.plants)} plants, ${nf(pl.nameplate_mw_total)} MW (generator sum ${nf(pl.filtered_generator_mw_total)} MW)`], ['Fuel groups', esc(pl.fuel_rule)], ['County codes', `${esc(pl.county_fips_rule)} ${pl.county_unmatched.length} plants keep EIA’s county name only.`],
        ['Location review', pl.shoreline_exceptions.map((x) => `${esc(x.name)}: ${esc(x.note)}`).join('<br>')], ['Zones', esc(pl.zone_assignment)], ['License', esc(pl.license_review)]])}
      ${srcBlock('Boundaries', [['Source', esc(bd.source)], ['Files', bd.files.map((f) => `${link(f.url, f.file)} (SHA-256 ${short(f.sha256)})`).join('<br>')], ['Processing', `${esc(bd.filter)}; ${esc(bd.crs_in)} to ${esc(bd.crs_out)}; ${esc(bd.simplification)}. Outline vs the state polygon: ${esc(bd.outline_vs_state_polygon)}.`], ['License', esc(bd.license_review)]])}
      ${window.MAP_IMAGERY ? srcBlock('Optional basemaps', ['night', 'satellite'].map((k) => {
        const bg = window.MAP_IMAGERY[k];
        return [bg.name, bg.description + '<br>' + bg.attribution];
      })) : ''}
      ${M.lines.published ? srcBlock('Transmission lines and substations', [['Source', `${link('https://www.openstreetmap.org/', 'OpenStreetMap')}, through the ${link('https://wiki.openstreetmap.org/wiki/Overpass_API', 'Overpass API')}; data as of ${esc(M.lines.osm_data_as_of)}`],
        ['File', `${esc(M.lines.file.file)} from ${esc(M.lines.file.url)}, retrieved ${esc(M.lines.file.retrieved_utc)}, SHA-256 ${short(M.lines.file.sha256)}`], ['Filter', esc(M.lines.filter)], ['Voltage', esc(M.lines.voltage_rule)],
        ['Counts', `${nf(M.lines.lines)} line segments, ${nf(M.lines.route_km_total)} route km, ${nf(M.lines.buried)} underground or underwater; ${nf(M.lines.substations.points)} substations. Left out below 100 kV: ${nf(Object.values(M.lines.left_out_below_100kv).reduce((a, b) => a + b, 0))}. Rejected: ${nf(Object.values(M.lines.rejected).reduce((a, b) => a + b, 0))}.`],
        ['Length', esc(M.lines.length_rule)], ['Processing', `${esc(M.lines.clip)} Simplified by ${esc(M.lines.simplification)}.`], ['Substations', esc(M.lines.substations.rule)],
        ['Limits', esc(M.lines.caveat)], ['Colors', `Voltage bands and colors follow ${link('https://openinframap.org/', 'Open Infrastructure Map')} (${link('https://github.com/openinframap/openinframap', 'code')}).`], ['License', esc(M.lines.license_review)]])
        : srcBlock('Transmission lines', [['Status', esc(M.lines.reason)]])}
      ${srcBlock('Projects', [['Records', `${M.projects.records} (${M.projects.verified_filings} with a verified filing)`], ['License', esc(M.projects.license_review)]])}
      </div>
      <div class="methods"><h2>Reading the numbers</h2>
      <p>The day-ahead price (LBMP) is what the wholesale market cleared for each zone and hour, the day before delivery. NYISO publishes it with two parts: a marginal cost of losses and a marginal cost of congestion. NYISO subtracts congestion, so LBMP = energy + losses − congestion, and a negative congestion value means congestion raised the price. The map keeps NYISO’s signs and never adds the columns back together.</p>
      <p>The difference between two zones is the primary zone’s value minus the comparison zone’s for the same delivery hour. It can reflect losses as well as congestion, so the map doesn’t pin it on any one line. Daily averages use only the hours where both zones have a value, and say how many of the day’s hours that is.</p>
      <p>Times are the start of each delivery hour in Eastern prevailing time. On the day clocks fall back, the repeated 1 a.m. hour appears twice, first as EDT and then as EST, and both are kept. A wholesale price is not a household bill: retail rates add delivery charges, taxes and supply contracts.</p>
      <p>The grid explainer draws on the presentation by Kevin M. Lang (Energy Law Attorney), slides 74–80, for context (notes in <a href="/energy/">Transmission 101</a>); mapped features and project status come from the published records above.</p>
      <p>Build code: <a href="https://github.com/n9omi/n9omi.github.io/tree/main/maps/power-build">maps/power-build</a>.</p></div>`;
    $('#map-note').textContent = '';
  }

  // ---------------------------------------------------------------- render
  const COPY = {
    market: ['Where does power get expensive?', 'Day-ahead wholesale prices for New York’s eleven market zones, hour by hour. Pick two zones to compare the same delivery hour.'],
    grid: ['What is built here?', 'Operating power plants from EIA-860, sized by nameplate capacity, and the transmission lines that connect them, colored by voltage. Your zones and hour are kept for when you go back to Market.'],
    projects: ['What might change?', 'A transmission project followed through its public record: the documented need, the decision stage, who sponsors it and what is known about who pays.'],
    sources: ['Sources and methods', 'Where every layer comes from, when it was retrieved, and the checks it passed.'],
  };
  function render() {
    document.querySelectorAll('.tabs a').forEach((a) => { if (a.dataset.view === st.view) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current'); });
    $('#controls').dataset.view = st.view;
    const [t, d] = COPY[st.view];
    $('#title').textContent = t; $('#dek').textContent = d;
    document.title = `${t} | Power | Maps | Naomi Luna-Tinga`;
    syncTimeControls(); syncZoneSelects(); $('#metric').value = st.m;
    paintBasemap(); describeMap(); paintMarkers(); renderLegend(); paintLayers();
    if (st.view === 'market') renderMarket();
    else if (st.view === 'grid') renderGrid();
    else if (st.view === 'projects') renderProjects();
    else renderSources();
  }

  // ---------------------------------------------------------------- start
  function applyURL(first) {
    const { out, bad } = readURL();
    Object.assign(st, { ...DEFAULTS, t: null, plant: null }, out);
    if (!out.c && st.p === st.c) st.c = st.p === 'A' ? 'J' : 'A';
    const msgs = [];
    if (bad.length) msgs.push(`Some of the link’s settings weren’t valid (${esc(bad.join(', '))}), so defaults are used for them.`);
    const wantSample = out.s === 'sample';
    if (first && out.s && !wantSample && manifest && out.s !== manifest.release_id) msgs.push(`The link was made with data release ${esc(out.s)}, which has been replaced. It now shows release ${esc(manifest.release_id)}; the numbers may differ.`);
    if (!sample) st.s = manifest.release_id;
    let target = Promise.resolve(null);
    if (out.t) {
      target = new Promise((res) => {
        const lab = labelFor(out.t); const d = dateOf(lab);
        if (!availableDates.includes(d)) { msgs.push(`No prices for ${esc(fmtDate(d))}; showing the latest day.`); res(null); return; }
        loadMonthFor(d).then(() => { if (dayHours(d).includes(out.t)) res(out.t); else { msgs.push('That hour isn’t in the data; showing noon.'); res(null); } }).catch(() => res(null));
      });
    }
    return target.then((u) => (u || gotoDate(manifest.prices.latest_complete_day, false))).then((u) => {
      st.t = u;
      if (sample) msgs.unshift('<b>Sample data for testing, not real prices.</b>');
      notice(msgs.join(' '), sample ? 'sample' : '');
      if (first) history.replaceState(null, '', urlNow());
      render();
    });
  }

  function start() {
    const q = new URLSearchParams(location.search);
    sample = q.get('s') === 'sample';
    const mUrl = sample ? 'test/sample-manifest.json' : DATA + 'manifest.json';
    $('#release-link').href = mUrl;
    Promise.all([getJSON(mUrl), getJSON(DATA + 'zones.geojson'), getJSON(DATA + 'ny_state.geojson'), getJSON(DATA + 'ny_counties.geojson')])
      .then(([m, z, s, c]) => {
        manifest = m; stateGeo = s; counties = c;
        if (sample) st.s = 'sample';
        zones = z.features.map((f) => ({ id: f.properties.zone_id, label: f.properties.label, name: f.properties.source_name, ptid: f.properties.ptid, ll: f.geometry.coordinates }));
        zoneById = Object.fromEntries(zones.map((x) => [x.id, x]));
        availableDates = Object.values(m.prices.months).flatMap((v) => v.days).sort();
        if (!sample) rememberGood(m.prices.latest_complete_day);
        fillZoneSelects();
        wireControls();
        if (window.innerWidth < 760) { $('#legend').hidden = true; $('#legend-toggle').setAttribute('aria-expanded', 'false'); $('#legend-toggle').textContent = 'Show legend'; }
        const mapPromise = Promise.resolve().then(initMaps).catch(() => { $('#map-fail').hidden = false; $('#inset-wrap').hidden = true; document.querySelector('.map-tools').hidden = true; $('#legend').hidden = true; });
        return Promise.all([applyURL(true), mapPromise]);
      })
      .then(() => {
        if (st.view === 'grid' || st.plant) loadPlants().then(() => render()).catch(() => {});
        else render();
        // plants load in the background so the Grid view opens at once
        setTimeout(() => { loadPlants().then(() => { paintLayers(); }).catch(() => {}); }, 800);
      })
      .catch((e) => { fatal(e.message); });
  }
  start();
})();
