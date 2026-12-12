/* Maps gallery
   Every map project is one entry in PROJECTS. An entry gives the gazetteer text, the dots it
   puts on the overview map, and (optionally) the layers it draws when opened and any static
   map images that open in the zoomable viewer. To add a map, add an entry. */
(() => {
  'use strict';

  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const $ = (sel, root = document) => root.querySelector(sel);
  const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const fmtCoord = ([lat, lon]) => `${Math.abs(lat).toFixed(2)}° ${lat >= 0 ? 'N' : 'S'}  ${Math.abs(lon).toFixed(2)}° ${lon >= 0 ? 'E' : 'W'}`;

  // ---------------------------------------------------------------- data loading
  const cache = {};
  const load = (name) => (cache[name] ||= fetch(`data/${name}`).then((r) => {
    if (!r.ok) throw new Error(`${name}: HTTP ${r.status}`);
    return r.json();
  }));

  // ---------------------------------------------------------------- vocab
  const INDICATORS = { s2: 'Sentinel-2 optical', s1: 'Sentinel-1 radar', s5p: 'Sentinel-5P SO₂/NO₂', viirs: 'VIIRS night lights', firms: 'FIRMS fires', dw: 'Dynamic World land cover' };
  const ROLES = { mine: 'Mine', mine_smelter: 'Mine and smelter', smelter: 'Smelter', industrial_park: 'Industrial park', port: 'Export port', brine: 'Brine ponds' };
  const METAL = { copper: '#b4632f', gold: '#b08d1a', nickel: '#4f7b93', palladium: '#4f7b93', lithium: '#7656a8', 'iron ore': '#8e3a2c', bauxite: '#5f8a34', aluminum: '#5f8a34' };
  const METAL_KEY = [['Copper', '#b4632f'], ['Nickel and palladium', '#4f7b93'], ['Lithium', '#7656a8'], ['Iron ore', '#8e3a2c'], ['Bauxite and aluminium', '#5f8a34']];
  const RISK = { dry: '#d79a1e', wet: '#2f7fc1' };
  const SPLIT = { train: '#3b6e8f', val: '#9a6fb0', test: '#d0682a' };

  const popup = (title, rows) => `<b>${esc(title)}</b>` + rows.filter(Boolean).map((r) => `<br>${r}`).join('');

  // ---------------------------------------------------------------- city property helpers
  const CITY = 'City government, rebuilt from public data';
  const CITY_BUILD = 'https://github.com/n9omi/n9omi.github.io/tree/main/maps/city-build';
  const nf = (n) => Number(n).toLocaleString('en-US');
  const pct = (a, b) => (b ? `${Math.round((100 * a) / b)}%` : '–');
  let propsPromise = null;
  const loadProps = () => (propsPromise ||= load('city/properties.json').then(({ fields, rows }) =>
    rows.map((r) => Object.fromEntries(fields.map((f, i) => [f, r[i]])))));
  const CAP = [['Under 25 MW available (constrained)', '#c0392b'], ['25 to 50 MW', '#e8a33d'], ['50 to 100 MW', '#efd27c'], ['Over 100 MW', '#a8d29b']];
  const CAP_TEXT = ['under 25 MW available (constrained)', '25 to 50 MW available', '50 to 100 MW available', 'over 100 MW available'];
  const CAP_IDX = { '0-24.99': 0, '25-49.99': 1, '50-99.99': 2, '> 100': 3 };
  const FLOOD = [
    ['No mapped flood exposure', '#b4bcc1'],
    ['In today’s 1% annual-chance floodplain', '#0b4f9c'],
    ['In today’s 0.2% annual-chance floodplain', '#5aa0dc'],
    ['Inside the 2080s 100-year floodplain', '#7b5ea7'],
    ['Stormwater flooding in a moderate storm (2050)', '#139a8f'],
    ['Stormwater flooding only in an extreme storm (2080)', '#93cfc4'],
  ];
  const FLOOD_SHORT = ['None mapped', 'Today’s 1% floodplain', 'Today’s 0.2% floodplain', '2080s 100-year floodplain', 'Stormwater, moderate storm 2050', 'Stormwater, extreme storm 2080'];
  const ptStyle = (fill, r = 4.5, o = {}) => ({ pane: 'pts', radius: r, color: '#fff', weight: 1, fillColor: fill, fillOpacity: 0.95, ...o });

  function propPopup(p, extra = []) {
    return popup(p.name || p.address || `Lot ${p.bbl}`, [
      `<span class="muted">${esc(p.agency)}${p.boro ? `, ${esc(p.boro)}` : ''}</span>`,
      p.uses && esc(p.uses),
      ...extra,
      `<span class="muted">BBL ${esc(p.bbl)}</span>`]);
  }
  const lotFacts = (p) => [
    p.network ? `Con Ed network: ${esc(p.network)}, ${CAP_TEXT[p.cap] || 'no capacity range given'}` : 'Not in a mapped Con Ed network',
    `Lot ${nf(p.lot)} sq ft${p.roof ? `, roofs ${nf(p.roof)} sq ft` : ''}`,
  ];
  function bars(rows, total) {
    return `<ul class="bars">${rows.map(([label, n, color]) => `
      <li><span class="bar-label"><i style="background:${color}"></i>${esc(label)}</span><span class="bar-n">${nf(n)} <span class="muted">${pct(n, total)}</span></span>
      <span class="bar"><span style="width:${total ? (100 * n) / total : 0}%;background:${color}"></span></span></li>`).join('')}</ul>`;
  }
  const countBy = (list, key) => Object.entries(list.reduce((m, p) => ((m[p[key]] = (m[p[key]] || 0) + 1), m), {})).sort((a, b) => b[1] - a[1]);

  const CITY_PROJECTS = [
    {
      id: 'coned',
      group: CITY,
      color: '#c0392b',
      title: 'Con Ed constrained areas and city property',
      where: '22 constrained grid networks and 13,080 city-owned lots',
      year: '2026',
      basemap: 'map',
      facts: [['Made with', 'Python (GeoPandas), Leaflet'], ['Data', 'Con Edison network capacity (September 2026), City Owned and Leased Property (April 2026), PLUTO 26v3, NYS Disadvantaged Communities (2023)'], ['Year', '2026']],
      body: `<p>A public-data version of a grid screen I ran at DCAS. It finds the city-owned lots inside Con Edison networks with less than 25 MW of estimated available capacity, then checks each one twice: does it have at least 2,500 sq ft of unbuilt area outside parkland, roads and rail, where a battery could go, and is it in a state-designated disadvantaged community?</p>`,
      note: 'Capacity ranges are Con Edison estimates and change over time. Open area is lot area minus building footprints, a first screen rather than a siting study.',
      links: [[CITY_BUILD, 'Analysis code on GitHub']],
      async dots() { const o = await load('city/overview.json'); return o.coned.map(([la, lo, t]) => ({ ll: [la, lo], label: t })); },
      async layers() {
        const [props, nets, dac] = await Promise.all([loadProps(), load('city/coned_networks.geojson'), load('city/dac.geojson')]);
        const netLayer = L.geoJSON(nets, {
          style: (f) => { const c = CAP[CAP_IDX[f.properties.CapacityRange]]; return { color: c ? c[1] : '#999', weight: 1.2, fillColor: c ? c[1] : '#ccc', fillOpacity: CAP_IDX[f.properties.CapacityRange] === 0 ? 0.32 : 0.14 }; },
          onEachFeature: (f, l) => l.bindTooltip(f.properties.NETWORK, { sticky: true }).bindPopup(popup(`${f.properties.NETWORK} network`, [
            `<span class="muted">${esc(f.properties.BOROUGH)}</span>`, `Estimated available capacity: ${esc(f.properties.CapacityRange || 'not given')} MW`, `As of ${esc(f.properties.as_of)}`])),
        });
        const dacLayer = L.geoJSON(dac, { style: { color: '#68b2eb', weight: 0, fillColor: '#68b2eb', fillOpacity: 0.28 }, interactive: false });
        const CATS = [['Room for storage and in a disadvantaged community', '#8c1d18'], ['In a disadvantaged community only', '#e8892e'], ['Room for storage only', '#2f6db5'], ['Neither', '#9aa3a8']];
        const cat = (p) => (p.storage && p.dac ? 0 : p.dac ? 1 : p.storage ? 2 : 3);
        const inLayer = L.featureGroup(), outLayer = L.featureGroup();
        const filt = { bld: false };
        const draw = () => {
          inLayer.clearLayers(); outLayer.clearLayers();
          props.forEach((p) => {
            if (filt.bld && !p.bld) return;
            if (p.cap === 0) {
              L.circleMarker([p.lat, p.lon], ptStyle(CATS[cat(p)][1], 4.5))
                .bindPopup(() => propPopup(p, [...lotFacts(p), `Unbuilt area about ${nf(p.open)} sq ft${p.storage ? '' : ' (screened out)'}`, p.dac ? 'In a disadvantaged community' : 'Not in a disadvantaged community'])).addTo(inLayer);
            } else {
              L.circleMarker([p.lat, p.lon], ptStyle('#7d878c', 2.5, { weight: 0, fillOpacity: 0.55 })).bindPopup(() => propPopup(p, lotFacts(p))).addTo(outLayer);
            }
          });
        };
        draw();
        const summary = () => {
          const list = props.filter((p) => p.cap === 0 && (!filt.bld || p.bld));
          const counts = [0, 0, 0, 0]; list.forEach((p) => counts[cat(p)]++);
          const nets = countBy(list, 'network');
          const boros = countBy(list, 'boro');
          return `<p class="lead-stat"><strong>${nf(list.length)}</strong> city-owned ${filt.bld ? 'lots with buildings' : 'lots'} sit in ${nets.length} of the 22 constrained networks.</p>
            ${bars(CATS.map(([l, c], i) => [l, counts[i], c]), list.length)}
            <h3>Networks with the most city lots</h3>
            <ol class="ranked">${nets.slice(0, 6).map(([n, c]) => `<li><span>${esc(n)}</span><span>${nf(c)}</span></li>`).join('')}</ol>
            <h3>By borough</h3>
            <ol class="ranked plain">${boros.map(([n, c]) => `<li><span>${esc(n)}</span><span>${nf(c)}</span></li>`).join('')}</ol>`;
        };
        return {
          layers: [
            { name: 'City lots in constrained networks', layer: inLayer, on: true },
            { name: 'Other city lots', layer: outLayer, on: false },
            { name: 'Con Ed networks by available capacity', layer: netLayer, on: true },
            { name: 'Disadvantaged communities', layer: dacLayer, on: false },
          ],
          key: CAP.map(([t, c]) => `<li><i style="background:${c}66;border:1.5px solid ${c}"></i>${t}</li>`).join('') +
            CATS.map(([t, c]) => `<li><i class="dot" style="background:${c}"></i>${t}</li>`).join('') +
            '<li><i style="background:#68b2eb66"></i>Disadvantaged community (NYS, 2023)</li>',
          panel: `<label class="filter"><input type="checkbox" data-f="bld"> Only lots with buildings</label><div class="summary">${summary()}</div>`,
          wire(el) {
            el.querySelector('[data-f="bld"]').addEventListener('change', (e) => { filt.bld = e.target.checked; draw(); el.querySelector('.summary').innerHTML = summary(); });
          },
          view: [[40.92, -74.26], [40.49, -73.70]],
        };
      },
    },
    {
      id: 'suitability',
      group: CITY,
      color: '#2d7d4a',
      title: 'Capital-project site suitability',
      where: '3,422 city-owned buildings scored on grid, flood, size and equity',
      year: '2026',
      basemap: 'map',
      facts: [['Made with', 'Python (GeoPandas), Leaflet'], ['Data', 'Con Edison network capacity, City Owned and Leased Property, PLUTO, building footprints, FEMA and DEP flood maps, NYS Disadvantaged Communities'], ['Year', '2026']],
      body: `<p>A public-data version of the siting screen I use at DCAS to rank capital projects. Every city-owned building inside a Con Edison network gets a score from four factors. Pick the kind of project and set how much each factor counts; the map and the shortlist update as you go.</p>`,
      note: 'Grid fit uses Con Edison’s network capacity ranges. Electrification adds load, so it favours networks with room to spare; solar and storage relieve the grid, so they favour constrained networks.',
      links: [[CITY_BUILD, 'Analysis code on GitHub']],
      async dots() { const o = await load('city/overview.json'); return o.suit.map(([la, lo, t]) => ({ ll: [la, lo], label: t || 'Top-scoring site' })); },
      async layers() {
        const props = await loadProps();
        const cand = props.filter((p) => p.bld && p.cap >= 0 && !p.tenant);
        const rankPct = (key) => { const s = cand.map((p) => p[key]).sort((a, b) => a - b); return (v) => { let lo = 0, hi = s.length; while (lo < hi) { const m = (lo + hi) >> 1; s[m] <= v ? (lo = m + 1) : (hi = m); } return lo / s.length; }; };
        const roofPct = rankPct('roof'), bsfPct = rankPct('bsf');
        cand.forEach((p) => { p._roof = roofPct(p.roof); p._bsf = bsfPct(p.bsf); });
        const FSAFE = { 0: 1, 5: 0.8, 4: 0.6, 3: 0.5, 2: 0.3, 1: 0 };
        const RAMP = ['#f2e9c9', '#b9d7a8', '#6bb37f', '#2d7d4a', '#0f4a2c'];
        const st = { mode: 'solar', w: { grid: 2, flood: 2, size: 1, dac: 1 } };
        const FACTORS = [['grid', 'Grid fit'], ['flood', 'Flood safety'], ['size', 'Size'], ['dac', 'Disadvantaged community']];
        const comps = (p) => ({
          grid: st.mode === 'elec' ? p.cap / 3 : 1 - p.cap / 3,
          flood: FSAFE[p.flood],
          size: st.mode === 'elec' ? p._bsf : p._roof,
          dac: p.dac,
        });
        const score = (p) => { const c = comps(p), W = st.w; const tw = W.grid + W.flood + W.size + W.dac; return tw ? (100 * (W.grid * c.grid + W.flood * c.flood + W.size * c.size + W.dac * c.dac)) / tw : 0; };
        const group = L.featureGroup();
        cand.forEach((p) => {
          p._m = L.circleMarker([p.lat, p.lon], ptStyle(RAMP[0], 4)).bindPopup(() => {
            const c = comps(p);
            return propPopup(p, [`<strong>Score ${Math.round(p._s)} of 100</strong>`,
              `Grid fit ${Math.round(100 * c.grid)}, flood safety ${Math.round(100 * c.flood)}, size ${Math.round(100 * c.size)}, disadvantaged community ${c.dac ? 'yes' : 'no'}`,
              ...lotFacts(p), `Flood: ${FLOOD_SHORT[p.flood]}`]);
          }).addTo(group);
        });
        let el = null;
        const update = () => {
          cand.forEach((p) => { p._s = score(p); });
          cand.slice().sort((a, b) => a._s - b._s).forEach((p, i, arr) => {
            const k = Math.min(4, Math.floor((5 * i) / arr.length));
            p._m.setStyle({ fillColor: RAMP[k] }).setRadius(2.5 + k * 0.9);
            if (k >= 3) p._m.bringToFront();
          });
          if (!el) return;
          const top = cand.slice().sort((a, b) => b._s - a._s).slice(0, 10);
          el.querySelector('.shortlist').innerHTML = top.map((p, i) => `<li><button type="button" data-i="${cand.indexOf(p)}"><span>${esc(p.name || p.address)}<span class="muted">${esc(p.network)}, ${esc(p.boro)}</span></span><span class="score">${Math.round(p._s)}</span></button></li>`).join('');
          el.querySelectorAll('.shortlist button').forEach((b) => b.addEventListener('click', () => {
            const p = cand[+b.dataset.i];
            map.flyTo([p.lat, p.lon], 16, { duration: reduceMotion ? 0 : 1 }); map.once('moveend', () => p._m.openPopup());
          }));
          FACTORS.forEach(([k]) => { el.querySelector(`[data-out="${k}"]`).textContent = st.w[k]; });
        };
        update();
        return {
          layers: [{ name: 'City-owned buildings, coloured by score', layer: group, on: true }],
          key: ['Bottom fifth', 'Second fifth', 'Middle fifth', 'Fourth fifth', 'Top fifth'].map((t, i) => `<li><i class="dot" style="background:${RAMP[i]}"></i>${t} of scores</li>`).join(''),
          panel: `<div class="seg" role="radiogroup" aria-label="Project type">
              <button type="button" role="radio" aria-checked="true" data-mode="solar">Solar and storage</button>
              <button type="button" role="radio" aria-checked="false" data-mode="elec">Electrification</button></div>
            <div class="sliders">${FACTORS.map(([k, t]) => `<label><span>${t}</span><input type="range" min="0" max="3" step="1" value="${st.w[k]}" data-w="${k}"><output data-out="${k}">${st.w[k]}</output></label>`).join('')}</div>
            <p class="where">${nf(cand.length)} city-owned buildings scored, leaving out those leased to private tenants. Weights run from 0 (ignore) to 3.</p>
            <h3>Top ten sites</h3><ol class="shortlist"></ol>`,
          wire(node) {
            el = node;
            node.querySelectorAll('[data-mode]').forEach((b) => b.addEventListener('click', () => {
              st.mode = b.dataset.mode;
              node.querySelectorAll('[data-mode]').forEach((x) => x.setAttribute('aria-checked', String(x === b)));
              update();
            }));
            node.querySelectorAll('[data-w]').forEach((s) => s.addEventListener('input', () => { st.w[s.dataset.w] = +s.value; update(); }));
            update();
          },
          view: [[40.92, -74.26], [40.49, -73.70]],
        };
      },
    },
    {
      id: 'flood',
      group: CITY,
      color: '#0b4f9c',
      title: 'Flood exposure of city property',
      where: 'Coastal and stormwater flood maps against 13,080 city-owned lots',
      year: '2026',
      basemap: 'map',
      facts: [['Made with', 'Python (GeoPandas), Leaflet'], ['Data', '2015 Preliminary FIRM (FEMA), 2080s 100-year floodplain (NYC), DEP Stormwater Flood Maps (2024), City Owned and Leased Property, PLUTO, building footprints'], ['Year', '2026']],
      body: `<p>A public-data version of the flood-vulnerability screen I run at DCAS. Each city-owned lot is tagged with its most immediate flood exposure: inside today’s coastal floodplains, inside the floodplain projected for the 2080s, or in an area DEP maps as flooding from heavy rain.</p>`,
      note: 'A lot counts as exposed when any of its building footprints, or its mapped point if it has no buildings, touches the flood zone. PLUTO’s own lot-level floodplain flag is added for large lots.',
      links: [[CITY_BUILD, 'Analysis code on GitHub']],
      async dots() { const o = await load('city/overview.json'); return o.flood.map(([la, lo, t]) => ({ ll: [la, lo], label: t })); },
      async layers() {
        const [props, pf1, pf02, slr, swn, swd] = await Promise.all([loadProps(), load('city/flood_pf1.geojson'), load('city/flood_pf02.geojson'),
          load('city/flood_slr2080.geojson'), load('city/flood_storm2050_nuisance.geojson'), load('city/flood_storm2050_deep.geojson')]);
        const zone = (g, fill, op, o = {}) => L.geoJSON(g, { interactive: false, style: { color: fill, weight: 0, fillColor: fill, fillOpacity: op, ...o } });
        const pts = L.featureGroup();
        const filt = { bld: true };
        const draw = () => {
          pts.clearLayers();
          const ORDER = { 0: 0, 5: 1, 4: 2, 3: 3, 2: 4, 1: 5 };
          props.slice().sort((a, b) => ORDER[a.flood] - ORDER[b.flood]).forEach((p) => {
            if (filt.bld && !p.bld) return;
            const c = FLOOD[p.flood][1];
            L.circleMarker([p.lat, p.lon], ptStyle(c, p.flood ? 4.5 : 3, p.flood ? {} : { weight: 0, fillOpacity: 0.6 }))
              .bindPopup(() => propPopup(p, [`<strong>${FLOOD[p.flood][0]}</strong>`, p.sw50 && p.flood !== 4 ? 'Also floods from stormwater in a moderate storm (2050)' : '', ...lotFacts(p)])).addTo(pts);
          });
        };
        draw();
        const summary = () => {
          const list = props.filter((p) => !filt.bld || p.bld);
          const c = [0, 0, 0, 0, 0, 0]; list.forEach((p) => c[p.flood]++);
          const exposed = list.length - c[0];
          const ag = countBy(list.filter((p) => p.flood === 1), 'agency');
          return `<p class="lead-stat"><strong>${nf(exposed)}</strong> of ${nf(list.length)} city-owned ${filt.bld ? 'lots with buildings' : 'lots'} (${pct(exposed, list.length)}) have some mapped flood exposure.</p>
            ${bars([1, 2, 3, 4, 5, 0].map((i) => [FLOOD[i][0], c[i], FLOOD[i][1]]), list.length)}
            <h3>Agencies with the most lots in today’s 1% floodplain</h3>
            <ol class="ranked">${ag.slice(0, 6).map(([n, k]) => `<li><span>${esc(n)}</span><span>${nf(k)}</span></li>`).join('')}</ol>`;
        };
        return {
          layers: [
            { name: 'City-owned lots by flood exposure', layer: pts, on: true },
            { name: 'Today’s 1% annual-chance floodplain', layer: zone(pf1, '#0b4f9c', 0.28), on: true },
            { name: 'Today’s 0.2% annual-chance floodplain', layer: zone(pf02, '#5aa0dc', 0.22), on: true },
            { name: '2080s 100-year floodplain', layer: zone(slr, '#7b5ea7', 0.08, { weight: 1.2, color: '#7b5ea7', dashArray: '3 3' }), on: false },
            { name: 'Stormwater, moderate storm 2050: 4 in to 1 ft', layer: zone(swn, '#4fc0b0', 0.45), on: false },
            { name: 'Stormwater, moderate storm 2050: over 1 ft', layer: zone(swd, '#0d7f75', 0.6), on: false },
          ],
          key: FLOOD.map(([t, c], i) => `<li><i class="dot" style="background:${c}"></i>${i ? t : 'No mapped exposure'}</li>`).join(''),
          panel: `<label class="filter"><input type="checkbox" data-f="bld" checked> Only lots with buildings</label><div class="summary">${summary()}</div>`,
          wire(el) {
            el.querySelector('[data-f="bld"]').addEventListener('change', (e) => { filt.bld = e.target.checked; draw(); el.querySelector('.summary').innerHTML = summary(); });
          },
          view: [[40.92, -74.26], [40.49, -73.70]],
        };
      },
    },
    {
      id: 'solar',
      group: CITY,
      color: '#d49a00',
      title: 'Solar suitability of city property',
      where: 'Checks the Comptroller’s July 2026 report against public data',
      year: '2026',
      basemap: 'map',
      facts: [['Made with', 'Python (GeoPandas), Leaflet'], ['Data', 'City Owned and Leased Property (April 2026), PLUTO 26v3, NYC building footprints, Borough Boundaries'], ['Year', '2026']],
      body: `<p>The Comptroller’s report <em>Meeting New York City’s Energy Demand Challenge</em> says the City owns about 14,900 parcels covering roughly 14% of the city. This map recounts that from public data, then narrows city-owned lots down to rooftops big enough for solar and to parking and unused lots that could take canopies or batteries.</p>`,
      links: [[CITY_BUILD, 'Analysis code on GitHub'], ['https://comptroller.nyc.gov/reports/meeting-new-york-citys-energy-demand-challenge/', 'The Comptroller’s report']],
      async dots() { const o = await load('city/overview.json'); return o.solar.map(([la, lo, t]) => ({ ll: [la, lo], label: t })); },
      async layers() {
        const [props, s] = await Promise.all([loadProps(), load('city/stats.json')]);
        const roofs = L.featureGroup(), canopy = L.featureGroup(), rest = L.featureGroup();
        props.slice().sort((a, b) => b.kw - a.kw).forEach((p) => {
          if (p.roofc) {
            L.circleMarker([p.lat, p.lon], ptStyle('#e0a100', Math.max(3, Math.min(14, Math.sqrt(p.kw) / 1.6)), { color: '#7a5600', weight: 0.8 }))
              .bindPopup(() => propPopup(p, [`<strong>About ${nf(p.kw)} kW of rooftop solar</strong>`, `Roof area ${nf(p.roof)} sq ft`, ...lotFacts(p).slice(0, 1)])).addTo(roofs);
          } else if (p.canopy) {
            L.circleMarker([p.lat, p.lon], ptStyle('#2f6db5', 5)).bindPopup(() => propPopup(p, [`<strong>${p.parking ? 'Parking lot' : 'Unused lot'} for canopies or storage</strong>`, `Lot ${nf(p.lot)} sq ft (${(p.lot / 43560).toFixed(1)} acres)`, ...lotFacts(p).slice(0, 1)])).addTo(canopy);
          } else {
            L.circleMarker([p.lat, p.lon], ptStyle('#8f989d', 2.2, { weight: 0, fillOpacity: 0.5 })).bindPopup(() => propPopup(p, lotFacts(p))).addTo(rest);
          }
        });
        const S = s.solar;
        const sqmi = (sqft) => (sqft / 27878400).toFixed(1);
        const funnel = [
          ['City-owned tax lots', S.lots, '#6f7a80'],
          ['With at least one building', S.with_building, '#a58a3a'],
          ['Roof area of 2,500 sq ft or more', S.roof_ok, '#c99a1c'],
          ['Not a landmark or in a historic district', S.rooftop_candidates, '#e0a100'],
        ];
        return {
          layers: [
            { name: 'Rooftop solar candidates (sized by estimated kW)', layer: roofs, on: true },
            { name: 'Parking and unused lots for canopies or storage', layer: canopy, on: true },
            { name: 'Other city-owned lots', layer: rest, on: false },
          ],
          key: '<li><i class="dot" style="background:#e0a100;border:1px solid #7a5600"></i>Rooftop candidate</li><li><i class="dot" style="background:#2f6db5"></i>Canopy or storage candidate</li><li><i class="dot" style="background:#8f989d"></i>Other city-owned lot</li>',
          panel: `<h3>Checking the report</h3>
            <table class="check"><thead><tr><th></th><th>Report</th><th>Public data</th></tr></thead><tbody>
              <tr><th scope="row">City-owned parcels</th><td>About 14,900</td><td>${nf(s.colp_records_city_owned)} COLP records, on ${nf(s.city_owned_lots)} distinct tax lots</td></tr>
              <tr><th scope="row">Share of the city</th><td>About 14%</td><td>${s.city_owned_share_of_land_pct}% of land area by lot area (${sqmi(s.city_owned_lotarea_sqft)} sq mi); ${s.city_owned_share_of_land_ex_airports_pct}% without JFK and LaGuardia</td></tr>
            </tbody></table>
            <p class="where">The parcel count matches COLP’s city-owned records, but several records can share one lot. Lot area includes underwater land on some waterfront lots, so the area share is an upper bound.</p>
            <h3>From city lots to solar sites</h3>
            ${bars(funnel.map(([l, n, c]) => [l, n, c]), S.lots)}
            <p class="lead-stat"><strong>${nf(S.rooftop_candidates)}</strong> rooftops with ${(S.rooftop_roof_sqft / 1e6).toFixed(1)} million sq ft of roof, roughly <strong>${S.rooftop_mw} MW</strong> of solar.</p>
            <p class="lead-stat"><strong>${nf(S.canopy_candidates)}</strong> parking or unused lots of 10,000 sq ft or more outside parkland, covering ${nf(S.canopy_acres)} acres, for canopies or batteries.</p>
            <p class="where">The solar estimate assumes half of each roof is usable at about 10 W per sq ft of panel. It ignores shading, roof condition and structure, so treat it as a ceiling for a first screen.</p>`,
          view: [[40.92, -74.26], [40.49, -73.70]],
        };
      },
    },
  ];

  // ---------------------------------------------------------------- projects
  const PROJECTS = [
    ...CITY_PROJECTS,
    {
      id: 'metals',
      group: 'Earth observation and supply chains',
      color: '#1e7f78',
      title: 'Metals satellite monitor',
      where: '15 sites and 5 supply regions in 8 countries',
      year: '2026',
      basemap: 'satellite',
      facts: [['Made with', 'Python, Google Earth Engine'], ['Signals', 'Sentinel-1, Sentinel-2, Sentinel-5P, VIIRS, FIRMS, Dynamic World'], ['Year', '2026']],
      body: `<p>The watchlist behind my metals satellite monitor: copper, nickel, lithium, iron-ore and bauxite mines, smelters, industrial parks, brine ponds and export ports. Each site has a monitoring radius and its own set of Earth-observation signals, from smelter SO₂ to night lights at the port.</p>
             <p>The shaded boxes are supply regions where weather drives output: drought that curtails hydro-powered smelting, or rain and cyclones that stop haulage and loading.</p>`,
      note: 'Site centres are approximate, as set in the pipeline’s configuration.',
      links: [['https://github.com/n9omi/metals-satellite-monitor', 'metals-satellite-monitor on GitHub']],
      async dots() {
        const g = await load('metals_sites.geojson');
        return g.features.map((f) => ({ ll: [f.geometry.coordinates[1], f.geometry.coordinates[0]], label: f.properties.label }));
      },
      async layers() {
        const [sites, regions] = await Promise.all([load('metals_sites.geojson'), load('metals_regions.geojson')]);
        const reg = L.geoJSON(regions, {
          style: (f) => ({ color: RISK[f.properties.risk_side], weight: 1.5, fillColor: RISK[f.properties.risk_side], fillOpacity: 0.16, dashArray: '4 3' }),
          onEachFeature: (f, l) => l.bindPopup(popup(f.properties.label, [
            `<span class="muted">${f.properties.risk_side === 'dry' ? 'Drought risk' : 'Rain and cyclone risk'} for ${esc(f.properties.commodities.join(', '))}</span>`,
            esc(f.properties.mechanism)])),
        });
        const radius = L.layerGroup(), pins = L.featureGroup();
        sites.features.forEach((f) => {
          const p = f.properties, ll = [f.geometry.coordinates[1], f.geometry.coordinates[0]];
          const c = METAL[p.commodities[0]] || '#555';
          L.circle(ll, { radius: p.buffer_km * 1000, color: c, weight: 1.5, fillOpacity: 0.12, interactive: false }).addTo(radius);
          L.circleMarker(ll, { radius: 6, color: '#fff', weight: 2, fillColor: c, fillOpacity: 1 })
            .bindTooltip(p.label)
            .bindPopup(popup(p.label, [
              `<span class="muted">${esc(ROLES[p.role] || p.role)}, ${esc(p.country)}</span>`,
              `Commodities: ${esc(p.commodities.join(', '))}`,
              `Radius: ${p.buffer_km} km`,
              `Signals: ${esc(p.indicators.map((i) => INDICATORS[i] || i).join(', '))}`,
              p.note && `<span class="muted">${esc(p.note)}</span>`]))
            .addTo(pins);
        });
        return {
          layers: [
            { name: 'Sites', layer: pins, on: true },
            { name: 'Monitoring radius', layer: radius, on: true },
            { name: 'Weather-exposed supply regions', layer: reg, on: true },
          ],
          key: METAL_KEY.map(([t, c]) => `<li><i class="dot" style="background:${c}"></i>${t}</li>`).join('') +
            `<li><i style="background:${RISK.dry}55;border:1.5px dashed ${RISK.dry}"></i>Drought risk region</li>` +
            `<li><i style="background:${RISK.wet}55;border:1.5px dashed ${RISK.wet}"></i>Rain and cyclone risk region</li>`,
          bounds: pins,
        };
      },
    },
    {
      id: 'gmcn',
      group: 'Earth observation and supply chains',
      color: '#2f5fae',
      title: 'GIS-ML commodities network',
      where: 'Copper mines and smelters, corn counties, the Permian Basin',
      year: '2026',
      basemap: 'satellite',
      facts: [['Made with', 'Python, Planetary Computer STAC, Earth Engine'], ['Signals', 'Sentinel-2 NDVI/EVI and SWIR, VIIRS Nightfire'], ['Year', '2026']],
      body: `<p>Areas of interest for the observation layer of my GIS-ML commodities network prototype. Copper mines and smelters are scanned for SWIR hot pixels, 10 km boxes in the corn belt for crop vigour, and the Permian Basin for gas flaring.</p>
             <p>Those signals feed a production nowcast, a trade-network model of US import concentration, and event studies such as the 2025 Grasberg disruption.</p>`,
      note: 'Outlines and site centres are approximate.',
      links: [['https://github.com/n9omi/GIS-ML-Commodities-Network', 'GIS-ML-Commodities-Network on GitHub']],
      async dots() {
        const g = await load('gmcn_aois.geojson');
        return g.features.map((f) => ({ ll: L.geoJSON(f).getBounds().getCenter(), label: f.properties.name }));
      },
      async layers() {
        const g = await load('gmcn_aois.geojson');
        const mines = L.layerGroup(), corn = L.layerGroup(), permian = L.layerGroup();
        g.features.forEach((f) => {
          const p = f.properties;
          if (p.group === 'copper') {
            const ll = [f.geometry.coordinates[1], f.geometry.coordinates[0]];
            const smelter = p.type === 'smelter';
            L.circle(ll, { radius: p.buffer_m, color: '#b4632f', weight: 1.5, fillOpacity: 0.12, interactive: false }).addTo(mines);
            L.circleMarker(ll, { radius: 6, color: smelter ? '#b4632f' : '#fff', weight: 2, fillColor: smelter ? '#fff' : '#b4632f', fillOpacity: 1 })
              .bindTooltip(p.name)
              .bindPopup(popup(p.name, [`<span class="muted">Copper ${esc(p.type)}, ${esc(p.country)}</span>`, `Scan radius: ${(p.buffer_m / 1000).toFixed(1)} km`, 'Signal: SWIR hot pixels (Sentinel-2)']))
              .addTo(mines);
          } else if (p.group === 'corn') {
            L.geoJSON(f, { style: { color: '#3d8b37', weight: 2, fillOpacity: 0.18 } })
              .bindTooltip(p.name).bindPopup(popup(p.name, ['Signal: NDVI and EVI (Sentinel-2)'])).addTo(corn);
          } else {
            L.geoJSON(f, { style: { color: '#e0662a', weight: 2, fillOpacity: 0.08 } })
              .bindTooltip(p.name).bindPopup(popup(p.name, ['Signal: gas flaring (VIIRS Nightfire)'])).addTo(permian);
          }
        });
        return {
          layers: [
            { name: 'Copper mines and smelters', layer: mines, on: true },
            { name: 'Corn-belt boxes', layer: corn, on: true },
            { name: 'Permian Basin', layer: permian, on: true },
          ],
          key: `<li><i class="dot" style="background:#b4632f;box-shadow:0 0 0 2px #fff inset"></i>Copper mine</li>
                <li><i class="dot" style="background:#fff;border:2px solid #b4632f"></i>Copper smelter</li>
                <li><i style="background:#3d8b3755;border:2px solid #3d8b37"></i>Corn county box</li>
                <li><i style="background:#e0662a22;border:2px solid #e0662a"></i>Permian Basin outline</li>`,
          bounds: L.featureGroup([mines, corn, permian].flatMap((g) => g.getLayers())),
        };
      },
    },
    {
      id: 'atlas',
      group: 'Earth observation and supply chains',
      color: '#a8641b',
      title: 'Commodity geospatial atlas',
      where: 'Six energy, mining and farm sites in the US',
      year: '2026',
      basemap: 'satellite',
      demo: true,
      facts: [['Made with', 'Python, Leaflet'], ['Sources', 'Sentinel-1, Sentinel-2, MODIS, USGS 3DEP lidar'], ['Year', '2026']],
      body: `<p>Three methods, each checked against an independent reference: change detection at a Permian well-pad field, Bingham Canyon and Thacker Pass; lidar stockpile volumes at two coal yards; and a kriged crop-condition surface with hotspot clusters over eastern Iowa and western Illinois.</p>`,
      notice: '<strong>Synthetic demo layers.</strong> This build couldn’t reach the satellite and lidar catalogues, so the rasters are synthetic scenes placed at the real sites. They show the method working, not real ground conditions.',
      links: [['https://github.com/n9omi/commodity-geospatial-atlas', 'commodity-geospatial-atlas on GitHub']],
      async dots() {
        const v = await load('atlas_views.json');
        return v.map((x) => ({ ll: [x.lat, x.lon], label: x.title, sub: x.key }));
      },
      async views() { return load('atlas_views.json'); },
      async layers(sub) {
        const views = await load('atlas_views.json');
        const v = views.find((x) => x.key === sub);
        if (!v) {
          const g = L.layerGroup(views.map((x) => L.circleMarker([x.lat, x.lon], { radius: 7, color: '#fff', weight: 2, fillColor: this.color, fillOpacity: 1 })
            .bindTooltip(x.title).on('click', () => go('atlas', x.key))));
          return { layers: [{ name: 'Sites', layer: g, on: true }], key: '<li>Pick a site to load its layers.</li>', bounds: L.featureGroup(g.getLayers()) };
        }
        const vect = await load('atlas_vectors.json');
        const out = v.images.map((im) => ({ name: im.name, layer: L.imageOverlay(im.url, im.bounds), on: im.on }));
        const LISA = { HH: '#1baf7a', LL: '#b5651d', HL: '#9ec5f4', LH: '#f3b1ae' };
        let vec, key;
        if (v.vector.style === 'reference') {
          vec = L.geoJSON(vect[v.key], { style: { color: '#6a5ae0', weight: 1.6, fill: false } });
          key = `<li><i style="background:#eb6834"></i>Detected change</li><li><i style="border:2px solid #6a5ae0"></i>Reference change</li>`;
        } else if (v.vector.style === 'piles') {
          vec = L.geoJSON(vect[v.key], {
            style: { color: '#eb6834', weight: 2, fillOpacity: 0.08 },
            onEachFeature: (f, l) => { const p = f.properties; l.bindPopup(popup(`Pile ${p.pile}`, [`Volume about ${Number(p.volume_m3).toLocaleString()} m³`, `Footprint ${Number(p.area_m2).toLocaleString()} m²`, `Max height ${p.max_height_m} m`])); },
          });
          key = `<li><i style="border:2px solid #eb6834"></i>Detected pile (click for volume)</li><li><i style="background:linear-gradient(90deg,#fff7bc,#fe9929,#993404)"></i>Height above base</li>`;
        } else {
          vec = L.geoJSON(vect.surface, {
            filter: (f) => f.properties.cluster !== 'ns',
            style: (f) => ({ color: LISA[f.properties.cluster], weight: 1.2, fillColor: LISA[f.properties.cluster], fillOpacity: 0.45 }),
            onEachFeature: (f, l) => { const p = f.properties; l.bindPopup(popup(`${p.cluster} cluster`, [`NDVI anomaly ${p.anomaly}`, `Local Moran’s I ${p.local_i}, p = ${p.p}`])); },
          });
          out.push({ name: 'Sample points', on: false, layer: L.geoJSON(vect.samples, { pointToLayer: (f, ll) => L.circleMarker(ll, { radius: 2.5, color: '#16202a', weight: 1, fillOpacity: 0.8 }) }) });
          key = `<li><img src="${esc(v.colorbar)}" alt="NDVI anomaly colour scale"></li><li><i style="background:#1baf7a"></i>High-high cluster (vigour)</li><li><i style="background:#b5651d"></i>Low-low cluster (stress)</li>`;
        }
        out.push({ name: v.vector.name, layer: vec, on: true });
        return { layers: out, key, bounds: L.latLngBounds(v.images[0].bounds) };
      },
    },
    {
      id: 'dl',
      group: 'Earth observation and supply chains',
      color: '#a33d62',
      title: 'Land-cover segmentation sites',
      where: '11 image-chip sites in 9 states',
      year: '2026',
      basemap: 'satellite',
      facts: [['Made with', 'Python, PyTorch (U-Net), scikit-learn'], ['Classes', 'Cropland, open-pit mine, stockpile and spoil'], ['Year', '2026']],
      body: `<p>Where the vision lab in my commodity deep learning lab cuts its image chips: copper and gold pits, iron-range stockpiles, coal mines and corn-soy farmland. Sites are split so that no test pixel sits near a training pixel.</p>
             <p>The figure compares U-Net and random-forest land-cover maps against the labels at the three test sites.</p>`,
      notice: '<strong>The figure is from a demo build</strong> on synthetic scenes. The site locations are real.',
      links: [['https://github.com/n9omi/commodity-deep-learning-lab', 'commodity-deep-learning-lab on GitHub']],
      statics: [{ src: 'img/dl/test-maps.jpg', thumb: 'img/dl/test-maps-thumb.jpg', caption: 'Test sites: labels vs U-Net and random-forest predictions (synthetic demo scenes)' }],
      async dots() {
        const g = await load('dl_sites.geojson');
        return g.features.map((f) => ({ ll: [f.geometry.coordinates[1], f.geometry.coordinates[0]], label: f.properties.label }));
      },
      async layers() {
        const g = await load('dl_sites.geojson');
        const pins = L.geoJSON(g, {
          pointToLayer: (f, ll) => L.circleMarker(ll, { radius: 7, color: '#fff', weight: 2, fillColor: SPLIT[f.properties.split], fillOpacity: 1 }),
          onEachFeature: (f, l) => l.bindTooltip(f.properties.label).bindPopup(popup(f.properties.label, [`<span class="muted">${f.properties.split === 'val' ? 'Validation' : f.properties.split[0].toUpperCase() + f.properties.split.slice(1)} site</span>`, esc(f.properties.note)])),
        });
        return {
          layers: [{ name: 'Chip sites', layer: pins, on: true }],
          key: Object.entries({ Training: SPLIT.train, Validation: SPLIT.val, Test: SPLIT.test }).map(([t, c]) => `<li><i class="dot" style="background:${c}"></i>${t} site</li>`).join(''),
          bounds: pins,
        };
      },
    },
    {
      id: 'nola',
      group: 'Housing and demography',
      color: '#7d3c8f',
      title: 'Gentrification after Katrina',
      where: 'New Orleans, Louisiana',
      coord: [29.9511, -90.0715],
      year: '2020',
      basemap: 'map',
      facts: [['Maps', 'Census-tract choropleths'], ['Data', 'American Community Survey 5-year estimates, 2013 and 2018'], ['Year', '2020']],
      body: `<p>Spatial analysis notes I made for Box 9, “A Tale of Two Neighborhoods,” in Measure of America’s <em>A Portrait of Louisiana 2020</em>. Each map shows how a tract’s racial composition, household income or housing value changed between 2013 and 2018, tracing uneven post-Katrina recovery in Tremé, the Lower Ninth Ward and the tracts around them.</p>`,
      links: [['https://ssrc-static.s3.amazonaws.com/moa/A_Portrait_of_Louisiana_2020.pdf', 'A Portrait of Louisiana 2020 (Box 9 is on pages 110–111)']],
      statics: [
        ['white-increase', 'Increase in percent white population by tract, 2013 to 2018'],
        ['white-decrease', 'Decrease in percent white population by tract, 2013 to 2018'],
        ['black-increase', 'Increase in percent Black population by tract, 2013 to 2018'],
        ['black-decrease', 'Decrease in percent Black population by tract, 2013 to 2018'],
        ['income-increase', 'Percent increase in median household income by tract, 2013 to 2018'],
        ['income-decrease', 'Percent decrease in median household income by tract, 2013 to 2018'],
        ['house-value-change', 'Percent change in median housing unit value by tract, 2013 to 2018'],
      ].map(([f, caption]) => ({ src: `img/nola/${f}.jpg`, thumb: `img/nola/${f}-thumb.jpg`, caption })),
      async dots() { return [{ ll: this.coord, label: 'New Orleans' }]; },
      async layers() {
        const places = [['Tremé', [29.9662, -90.0705]], ['Lower Ninth Ward', [29.9655, -90.0085]], ['French Quarter', [29.9584, -90.0644]]];
        const g = L.layerGroup(places.map(([n, ll]) => L.circleMarker(ll, { radius: 4, color: '#fff', weight: 1.5, fillColor: this.color, fillOpacity: 1, interactive: false })
          .bindTooltip(n, { permanent: true, direction: 'right', className: 'place-label', offset: [6, 0] })));
        return {
          layers: [{ name: 'Neighbourhoods in Box 9', layer: g, on: true }],
          key: '<li>Open a map below to zoom into it.</li>',
          view: [[29.985, -90.12], [29.92, -89.99]],
        };
      },
    },
    {
      id: 'data2go',
      group: 'Mapping platforms I worked on',
      color: '#4d7a2a',
      title: 'DATA2GO.NYC',
      where: 'New York City',
      coord: [40.7128, -74.006],
      year: '2019–2020',
      basemap: 'map',
      facts: [['Role', 'Data consultant, Measure of America (Social Science Research Council)'], ['Year', '2019–2020']],
      body: `<p>Measure of America’s free, interactive map and data tool for New York City neighbourhoods. I worked on it during my time at the Social Science Research Council.</p>`,
      links: [['https://data2go.nyc', 'Open DATA2GO.NYC']],
      async dots() { return [{ ll: this.coord, label: 'DATA2GO.NYC' }]; },
      async layers() {
        const m = L.circleMarker(this.coord, { radius: 7, color: '#fff', weight: 2, fillColor: this.color, fillOpacity: 1 }).bindTooltip('DATA2GO.NYC');
        return { layers: [{ name: 'New York City', layer: m, on: true }], key: '', view: [[40.92, -74.27], [40.49, -73.68]] };
      },
    },
  ];
  const byId = Object.fromEntries(PROJECTS.map((p) => [p.id, p]));

  // ---------------------------------------------------------------- map
  const BASEMAPS = {
    map: L.layerGroup([
      L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Light_Gray_Base/MapServer/tile/{z}/{y}/{x}', {
        maxZoom: 16, maxNativeZoom: 16, attribution: 'Tiles &copy; Esri, HERE, Garmin, &copy; OpenStreetMap contributors',
      }),
      L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Light_Gray_Reference/MapServer/tile/{z}/{y}/{x}', {
        maxZoom: 16, maxNativeZoom: 16, pane: 'shadowPane',
      }),
    ]),
    satellite: L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}', {
      maxZoom: 19, attribution: 'Imagery &copy; Esri, Maxar, Earthstar Geographics',
    }),
  };
  const map = L.map('map', { worldCopyJump: true, zoomSnap: 0.25, minZoom: 1, preferCanvas: true }).setView([20, 0], 2);
  map.createPane('pts').style.zIndex = 450;
  let basemap = null, userPickedBasemap = false;
  function setBasemap(name) {
    if (basemap === name) return;
    if (basemap) map.removeLayer(BASEMAPS[basemap]);
    BASEMAPS[name].addTo(map);
    if (BASEMAPS[name].bringToBack) BASEMAPS[name].bringToBack();
    basemap = name;
    document.querySelectorAll('[data-basemap]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.basemap === name)));
  }
  setBasemap('map');
  document.querySelectorAll('[data-basemap]').forEach((b) => b.addEventListener('click', () => { userPickedBasemap = true; setBasemap(b.dataset.basemap); }));

  const move = (target, opts = {}) => {
    const pad = { padding: [40, 40], maxZoom: 13, ...opts };
    if (target instanceof L.LatLngBounds || Array.isArray(target)) {
      reduceMotion ? map.fitBounds(target, pad) : map.flyToBounds(target, { ...pad, duration: 1.1 });
    }
  };

  // ---------------------------------------------------------------- overview dots
  const overview = L.featureGroup().addTo(map);
  const dotsByProject = {};
  async function drawOverview() {
    const all = await Promise.all(PROJECTS.map(async (p) => [p, await p.dots().catch(() => [])]));
    all.forEach(([p, dots]) => {
      dotsByProject[p.id] = dots.map((d) => L.circleMarker(d.ll, { radius: 6, color: '#fff', weight: 1.75, fillColor: p.color, fillOpacity: 1 })
        .bindTooltip(`${esc(d.label)}<br><span style="font-weight:400">${esc(p.title)}</span>`)
        .on('click', () => go(p.id, d.sub))
        .on('mouseover', () => highlightEntry(p.id, true))
        .on('mouseout', () => highlightEntry(p.id, false))
        .addTo(overview));
    });
    if (!state.project) map.fitBounds(overview.getBounds(), { padding: [30, 30], maxZoom: 3 });
  }
  function highlightEntry(id, on) {
    const el = document.querySelector(`.entry[data-id="${id}"]`);
    if (el) el.classList.toggle('hover', on);
  }
  function emphasise(id) {
    Object.entries(dotsByProject).forEach(([pid, ms]) => ms.forEach((m) => {
      m.setStyle({ fillOpacity: !id || pid === id ? 1 : 0.25, opacity: !id || pid === id ? 1 : 0.25 });
      if (id && pid === id) m.bringToFront();
    }));
  }

  // ---------------------------------------------------------------- gazetteer
  function renderIndex() {
    const groups = [...new Set(PROJECTS.map((p) => p.group))];
    $('#index').innerHTML = groups.map((g) => `<h2>${esc(g)}</h2><ul>` + PROJECTS.filter((p) => p.group === g).map((p) => `
      <li><button type="button" class="entry" data-id="${p.id}">
        <span class="swatch" style="background:${p.color}"></span>
        <span class="entry-title">${esc(p.title)}</span>
        <span class="entry-coord">${p.coord ? fmtCoord(p.coord) : esc(p.year)}</span>
        <span class="entry-where">${esc(p.where)}${p.coord ? `, ${esc(p.year)}` : ''}</span>
        ${p.demo ? '<span class="entry-tag">Synthetic demo layers</span>' : ''}
      </button></li>`).join('') + '</ul>').join('');
    document.querySelectorAll('.entry').forEach((b) => {
      b.addEventListener('click', () => go(b.dataset.id));
      b.addEventListener('mouseenter', () => emphasise(b.dataset.id));
      b.addEventListener('mouseleave', () => emphasise(null));
      b.addEventListener('focus', () => emphasise(b.dataset.id));
      b.addEventListener('blur', () => emphasise(null));
    });
  }

  // ---------------------------------------------------------------- project view
  const state = { project: null, sub: null, layers: [] };
  let token = 0;

  function clearProject() {
    state.layers.forEach((l) => map.removeLayer(l.layer));
    state.layers = [];
  }

  async function openProject(id, sub) {
    const p = byId[id];
    if (!p) return showOverview();
    const my = ++token;
    clearProject();
    state.project = id; state.sub = sub || null;
    map.removeLayer(overview);
    if (!userPickedBasemap) setBasemap(p.basemap);

    const detail = $('#detail');
    $('.side').classList.add('is-detail');
    $('#index').hidden = true;
    detail.hidden = false;
    detail.innerHTML = renderDetail(p, null, sub);
    wireDetail(p);

    let built;
    try { built = await p.layers(sub); } catch (e) {
      if (my !== token) return;
      $('.layer-slot', detail).innerHTML = `<p class="notice">These layers didn’t load (${esc(e.message)}). Reload the page to try again.</p>`;
      return;
    }
    if (my !== token) return;
    state.layers = built.layers;
    built.layers.forEach((l) => { if (l.on) l.layer.addTo(map); });
    $('.layer-slot', detail).innerHTML = (built.panel ? `<div class="panel">${built.panel}</div>` : '') + renderLayers(built);
    if (built.wire) built.wire($('.layer-slot .panel', detail));
    detail.querySelectorAll('.layers input').forEach((cb, i) => cb.addEventListener('change', () => {
      const l = state.layers[i].layer;
      cb.checked ? l.addTo(map) : map.removeLayer(l);
    }));
    if (p.views) {
      const views = await p.views();
      if (my !== token) return;
      $('.view-slot', detail).innerHTML = `<h3>Sites</h3><ul class="views">${views.map((v) => `
        <li><button type="button" data-sub="${esc(v.key)}" aria-current="${v.key === sub}">
          <span>${esc(v.title)}</span><span class="sector">${esc(v.sector)}</span></button></li>`).join('')}</ul>`;
      detail.querySelectorAll('.views button').forEach((b) => b.addEventListener('click', () => go(p.id, b.dataset.sub)));
    }
    const target = built.view ? L.latLngBounds(built.view) : built.bounds && (built.bounds.getBounds ? built.bounds.getBounds() : built.bounds);
    if (target && target.isValid()) move(target, { maxZoom: sub ? 15 : 12 });
  }

  function renderDetail(p, _built, sub) {
    const facts = p.facts.map(([k, v]) => `<dt>${esc(k)}</dt><dd>${esc(v)}</dd>`).join('');
    const statics = p.statics ? `<h3>${p.statics.length > 1 ? `${p.statics.length} maps` : 'Figure'}</h3><div class="statics">${p.statics.map((s, i) => `
      <button type="button" class="static" data-i="${i}"><img src="${esc(s.thumb)}" alt="" loading="lazy"><span>${esc(s.caption)}</span></button>`).join('')}</div>` : '';
    const links = p.links ? `<ul class="links">${p.links.map(([h, t]) => `<li><a href="${esc(h)}" target="_blank" rel="noopener">${esc(t)}</a></li>`).join('')}</ul>` : '';
    return `<button type="button" class="back">Back to all maps</button>
      <h2>${esc(p.title)}</h2>
      <p class="where">${esc(p.where)}</p>
      ${p.notice ? `<p class="notice">${p.notice}</p>` : ''}
      ${p.body}
      ${p.note ? `<p class="where">${esc(p.note)}</p>` : ''}
      ${statics}
      <dl class="facts">${facts}</dl>
      <div class="view-slot"></div>
      <div class="layer-slot"><p class="where">Loading layers…</p></div>
      ${links}`;
  }

  function renderLayers(built) {
    const toggles = built.layers.length ? `<h3>Layers</h3><fieldset class="layers" aria-label="Layers">${built.layers.map((l, i) => `
      <label><input type="checkbox" ${l.on ? 'checked' : ''} data-i="${i}">${esc(l.name)}</label>`).join('')}</fieldset>` : '';
    const key = built.key ? `<h3>Key</h3><ul class="key">${built.key}</ul>` : '';
    return toggles + key;
  }

  function wireDetail(p) {
    $('#detail .back').addEventListener('click', () => go(null));
    document.querySelectorAll('#detail .static').forEach((b) => b.addEventListener('click', () => viewer.open(p.statics, +b.dataset.i)));
    if (userNavigated) $('#detail .back').focus({ preventScroll: true });
  }

  function showOverview() {
    token++;
    clearProject();
    state.project = null; state.sub = null;
    $('.side').classList.remove('is-detail');
    $('#detail').hidden = true;
    $('#index').hidden = false;
    overview.addTo(map);
    emphasise(null);
    if (!userPickedBasemap) setBasemap('map');
    if (overview.getLayers().length) move(overview.getBounds(), { padding: [30, 30], maxZoom: 3 });
  }

  // ---------------------------------------------------------------- routing
  let userNavigated = false;
  function go(id, sub) {
    userNavigated = true;
    const h = id ? `#${id}${sub ? ':' + sub : ''}` : '#';
    if (location.hash === h || (!id && !location.hash)) route(); else location.hash = h;
  }
  function route() {
    const [id, sub] = decodeURIComponent(location.hash.slice(1)).split(':');
    id ? openProject(id, sub) : showOverview();
  }
  window.addEventListener('hashchange', route);

  // ---------------------------------------------------------------- static map viewer
  const viewer = (() => {
    const dlg = $('#viewer');
    let vmap = null, overlay = null, items = [], idx = 0;
    function show(i) {
      idx = i;
      const it = items[i];
      $('#viewer-caption').textContent = it.caption;
      $('#viewer-count').textContent = items.length > 1 ? `${i + 1} of ${items.length}` : '';
      $('#viewer-prev').disabled = i === 0;
      $('#viewer-next').disabled = i === items.length - 1;
      $('#viewer-prev').hidden = $('#viewer-next').hidden = items.length < 2;
      const img = new Image();
      img.onload = () => {
        const b = [[0, 0], [img.naturalHeight, img.naturalWidth]];
        if (overlay) vmap.removeLayer(overlay);
        overlay = L.imageOverlay(it.src, b).addTo(vmap);
        vmap.setMinZoom(-4);
        vmap.setMaxBounds(L.latLngBounds(b).pad(0.25));
        vmap.invalidateSize();
        vmap.fitBounds(b, { padding: [10, 10] });
        vmap.setMinZoom(vmap.getZoom() - 0.5);
        overlay.getElement().alt = it.caption;
      };
      img.src = it.src;
    }
    function open(list, i = 0) {
      items = list;
      dlg.showModal();
      if (!vmap) vmap = L.map('viewer-map', { crs: L.CRS.Simple, zoomSnap: 0.25, minZoom: -4, maxZoom: 3, attributionControl: false });
      show(i);
    }
    $('#viewer-prev').addEventListener('click', () => idx > 0 && show(idx - 1));
    $('#viewer-next').addEventListener('click', () => idx < items.length - 1 && show(idx + 1));
    $('#viewer-close').addEventListener('click', () => dlg.close());
    dlg.addEventListener('click', (e) => { if (e.target === dlg) dlg.close(); });
    dlg.addEventListener('keydown', (e) => {
      if (e.key === 'ArrowRight' && idx < items.length - 1) show(idx + 1);
      if (e.key === 'ArrowLeft' && idx > 0) show(idx - 1);
    });
    return { open };
  })();

  // ---------------------------------------------------------------- start
  renderIndex();
  drawOverview().then(() => { if (location.hash.length > 1) route(); });
})();
