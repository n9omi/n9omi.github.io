/* Maps
   Every map project is one entry in PROJECTS: its text, the dots it puts on its section's
   overview, the layers it draws and any static map images for the zoomable viewer. SECTIONS
   groups the projects into tabs, each with its own basemap; within a tab the text scrolls
   as steps and the map follows the step in view. To add a map, add an entry to PROJECTS
   and its id to a section. */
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
  // ColorBrewer OrRd (sequential, colour-blind safe): the tighter the network, the darker
  const CAP = [['Under 25 MW', '#d7301f'], ['25 to 50 MW', '#fc8d59'], ['50 to 100 MW', '#fdcc8a'], ['Over 100 MW', '#fef0d9']];
  const CAP_TEXT = ['under 25 MW available (constrained)', '25 to 50 MW available', '50 to 100 MW available', 'over 100 MW available'];
  const CAP_IDX = { '0-24.99': 0, '25-49.99': 1, '50-99.99': 2, '> 100': 3 };
  const FLOOD = [
    ['No mapped flood exposure', '#b4bcc1'],
    ['In today’s 1% annual-chance floodplain', '#08519c'],
    ['In today’s 0.2% annual-chance floodplain', '#6baed6'],
    ['Inside the 2080s 100-year floodplain', '#756bb1'],
    ['Stormwater flooding in a moderate storm (2050)', '#1b9e77'],
    ['Stormwater flooding only in an extreme storm (2080)', '#99d8c9'],
  ];
  const FLOOD_SHORT = ['None mapped', 'Today’s 1% floodplain', 'Today’s 0.2% floodplain', '2080s 100-year floodplain', 'Stormwater, moderate storm 2050', 'Stormwater, extreme storm 2080'];
  // points keep their base radius in _r so the map can scale them with zoom
  const ptStyle = (fill, r = 4.5, o = {}) => ({ pane: 'pts', radius: r, _r: r, color: '#fff', weight: 0.8, fillColor: fill, fillOpacity: 0.9, ...o });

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
  // the chart is also the legend and the filter: each row toggles its category on the map
  function filterBars(rows, total, hidden) {
    return `<ul class="bars" role="list">${rows.map(([key, label, n, color]) => {
      const on = !hidden.has(key);
      return `<li><button type="button" class="bar-row${on ? '' : ' off'}" data-cat="${key}" aria-pressed="${on}">
        <span class="bar-label"><i style="background:${color}"></i>${esc(label)}</span>
        <span class="bar-n">${nf(n)}<span class="muted">${pct(n, total)}</span></span>
        <span class="bar" aria-hidden="true"><span style="width:${total ? (100 * n) / total : 0}%;background:${color}"></span></span></button></li>`;
    }).join('')}</ul>`;
  }
  function plainBars(rows, total) {
    return `<ul class="bars static-bars" role="list">${rows.map(([label, n, color]) => `
      <li><span class="bar-label"><i style="background:${color}"></i>${esc(label)}</span><span class="bar-n">${nf(n)}<span class="muted">${pct(n, total)}</span></span>
      <span class="bar" aria-hidden="true"><span style="width:${total ? (100 * n) / total : 0}%;background:${color}"></span></span></li>`).join('')}</ul>`;
  }
  const countBy = (list, key) => Object.entries(list.reduce((m, p) => ((m[p[key]] = (m[p[key]] || 0) + 1), m), {})).sort((a, b) => b[1] - a[1]);
  const NYC_VIEW = [[40.915, -74.255], [40.495, -73.70]];
  const toggleHidden = (set, key) => (set.has(key) ? set.delete(key) : set.add(key));

  const CITY_PROJECTS = [
    {
      id: 'coned',
      group: CITY,
      color: '#d7301f',
      title: 'Con Ed constrained areas and city property',
      headline: 'Six in ten city-owned lots sit where Con Ed’s grid is tight',
      dek: '7,920 of the City’s 13,080 lots are inside Con Edison networks with less than 25 MW of estimated capacity to spare. 1,207 of them have room for a battery and are in a disadvantaged community.',
      where: '22 constrained grid networks, 13,080 city-owned lots',
      year: '2026',
      basemap: 'map',
      facts: [['Made with', 'Python (GeoPandas), Leaflet'], ['Data', 'Con Edison network capacity (September 2026), City Owned and Leased Property (April 2026), PLUTO 26v3, NYC building footprints, NYS Disadvantaged Communities (2023)'], ['Year', '2026']],
      body: `<p>For this public-data version of my DCAS grid screen, I grouped 14,894 property records into 13,080 distinct city-owned tax lots. I matched each lot’s location to a Con Edison network and a census tract. A network counts as constrained if Con Edison estimated less than 25 MW of spare capacity in September 2026.</p>`,
      note: 'The battery screen looks for at least 2,500 sq ft of open space outside parkland, roads and rail. I subtracted building footprints from lot area, using floor area divided by floor count where footprints were missing. I then checked the state’s 2023 disadvantaged community designations. A site still needs an engineering review.',
      links: [[CITY_BUILD, 'Analysis code on GitHub']],
      async dots() { const o = await load('city/overview.json'); return o.coned.map(([la, lo, t]) => ({ ll: [la, lo], label: t })); },
      async layers() {
        const [props, nets, dac] = await Promise.all([loadProps(), load('city/coned_networks.geojson'), load('city/dac.geojson')]);
        const netLayer = L.geoJSON(nets, {
          style: (f) => { const i = CAP_IDX[f.properties.CapacityRange]; const c = CAP[i]; return { color: c ? c[1] : '#999', weight: i === 0 ? 1.4 : 0.8, fillColor: c ? c[1] : '#ccc', fillOpacity: i === 0 ? 0.38 : 0.3 }; },
          onEachFeature: (f, l) => l.bindTooltip(`${esc(f.properties.NETWORK)}: ${esc(f.properties.CapacityRange || 'n/a')} MW available`, { sticky: true }).bindPopup(popup(`${f.properties.NETWORK} network`, [
            `<span class="muted">${esc(f.properties.BOROUGH)}</span>`, `Estimated available capacity: ${esc(f.properties.CapacityRange || 'not given')} MW`, `As of ${esc(f.properties.as_of)}`])),
        });
        const dacLayer = L.geoJSON(dac, { style: { color: '#5b4a9b', weight: 1, fillColor: '#5b4a9b', fillOpacity: 0.1 }, interactive: false });
        // Okabe-Ito based categories, legible over the OrRd networks
        const CATS = [['Room for a battery, disadvantaged community', '#0b2e59'], ['Disadvantaged community only', '#56b4e9'], ['Room for a battery only', '#cc79a7'], ['Neither', '#a7afb3']];
        const cat = (p) => (p.storage && p.dac ? 0 : p.dac ? 1 : p.storage ? 2 : 3);
        const inLayer = L.featureGroup(), outLayer = L.featureGroup();
        const filt = { bld: false }, hidden = new Set();
        const draw = () => {
          inLayer.clearLayers(); outLayer.clearLayers();
          props.slice().sort((a, b) => cat(b) - cat(a)).forEach((p) => {
            if (filt.bld && !p.bld) return;
            if (p.cap === 0) {
              const c = cat(p);
              if (hidden.has(String(c))) return;
              L.circleMarker([p.lat, p.lon], ptStyle(CATS[c][1], c === 3 ? 3 : 4))
                .bindPopup(() => propPopup(p, [...lotFacts(p), `Unbuilt area about ${nf(p.open)} sq ft${p.storage ? '' : ' (screened out)'}`, p.dac ? 'In a disadvantaged community' : 'Not in a disadvantaged community'])).addTo(inLayer);
            } else {
              L.circleMarker([p.lat, p.lon], ptStyle('#6f797e', 2.2, { weight: 0, fillOpacity: 0.5 })).bindPopup(() => propPopup(p, lotFacts(p))).addTo(outLayer);
            }
          });
          rescale();
        };
        draw();
        const summary = () => {
          const list = props.filter((p) => p.cap === 0 && (!filt.bld || p.bld));
          const counts = [0, 0, 0, 0]; list.forEach((p) => counts[cat(p)]++);
          const netsC = countBy(list, 'network');
          return `<p class="lead-stat"><strong>${nf(list.length)}</strong> city-owned ${filt.bld ? 'lots with buildings' : 'lots'} in ${netsC.length} of the 22 constrained networks</p>
            ${filterBars(CATS.map(([l, c], i) => [String(i), l, counts[i], c]), list.length, hidden)}
            <p class="hint">Select a row to hide or show it on the map.</p>
            <details class="more"><summary>Networks and boroughs</summary>
              <h3>Networks with the most city lots</h3>
              <ol class="ranked">${netsC.slice(0, 6).map(([n, c]) => `<li><span>${esc(n)}</span><span>${nf(c)}</span></li>`).join('')}</ol>
              <h3>By borough</h3>
              <ol class="ranked">${countBy(list, 'boro').map(([n, c]) => `<li><span>${esc(n)}</span><span>${nf(c)}</span></li>`).join('')}</ol>
            </details>`;
        };
        // annotate the three networks holding the most city lots
        const top = countBy(props.filter((p) => p.cap === 0), 'network').slice(0, 3);
        const annotations = top.map(([n, c]) => {
          const f = nets.features.find((x) => x.properties.NETWORK === n);
          return f && { ll: L.geoJSON(f).getBounds().getCenter(), html: `<b>${esc(n)}</b> ${nf(c)} city lots` };
        }).filter(Boolean);
        return {
          layers: [
            { name: 'City lots in constrained networks', layer: inLayer, on: true, listed: false, scale: true },
            { name: 'Con Ed networks, by capacity left', layer: netLayer, on: true, ramp: CAP },
            { name: 'Other city lots', layer: outLayer, on: false, swatch: '#6f797e', dot: true, scale: true },
            { name: 'Disadvantaged communities (NYS, 2023)', layer: dacLayer, on: false, swatch: 'rgba(91,74,155,.18)', border: '#5b4a9b' },
          ],
          annotations,
          panel: `<label class="filter"><input type="checkbox" data-f="bld"> Only lots with buildings</label><div class="summary">${summary()}</div>`,
          wire(el) {
            const refresh = () => { draw(); el.querySelector('.summary').innerHTML = summary(); };
            el.querySelector('[data-f="bld"]').addEventListener('change', (e) => { filt.bld = e.target.checked; refresh(); });
            el.addEventListener('click', (e) => { const b = e.target.closest('[data-cat]'); if (!b) return; toggleHidden(hidden, b.dataset.cat); refresh(); el.querySelector(`[data-cat="${b.dataset.cat}"]`).focus(); });
          },
          view: NYC_VIEW,
        };
      },
    },
    {
      id: 'suitability',
      group: CITY,
      color: '#31a354',
      title: 'Capital-project site suitability',
      headline: 'Solar and storage point to the Bronx; electrification points to Brooklyn',
      dek: 'With the default weights, half of the 200 best sites for solar and storage are in the Bronx, and two-thirds of the best sites for electrification are in Brooklyn. Change the weights to test it.',
      where: '3,422 city-owned buildings scored on grid, flood, size and equity',
      year: '2026',
      basemap: 'map',
      facts: [['Made with', 'Python (GeoPandas), Leaflet'], ['Data', 'Con Edison network capacity, City Owned and Leased Property, PLUTO, building footprints, FEMA and DEP flood maps, NYS Disadvantaged Communities'], ['Year', '2026']],
      body: `<p>I adapted my DCAS siting screen to public data for 3,422 city-owned lots with buildings in Con Edison networks. I excluded sites leased to private tenants. The score is a weighted average on a 0–100 scale. By default, grid fit and flood safety each count twice as much as size or disadvantaged community status.</p>`,
      note: 'Electrification favors networks with spare capacity and ranks sites by floor area. Solar and storage favor constrained networks and use roof area. Moving a slider changes the rankings for the same set of sites.',
      links: [[CITY_BUILD, 'Analysis code on GitHub']],
      async dots() { const o = await load('city/overview.json'); return o.suit.map(([la, lo, t]) => ({ ll: [la, lo], label: t || 'Top-scoring site' })); },
      async layers() {
        const props = await loadProps();
        const cand = props.filter((p) => p.bld && p.cap >= 0 && !p.tenant);
        const rankPct = (key) => { const s = cand.map((p) => p[key]).sort((a, b) => a - b); return (v) => { let lo = 0, hi = s.length; while (lo < hi) { const m = (lo + hi) >> 1; s[m] <= v ? (lo = m + 1) : (hi = m); } return lo / s.length; }; };
        const roofPct = rankPct('roof'), bsfPct = rankPct('bsf');
        cand.forEach((p) => { p._roof = roofPct(p.roof); p._bsf = bsfPct(p.bsf); });
        const FSAFE = { 0: 1, 5: 0.8, 4: 0.6, 3: 0.5, 2: 0.3, 1: 0 };
        const RAMP = ['#ffffcc', '#c2e699', '#78c679', '#31a354', '#006837']; // ColorBrewer YlGn
        const st = { mode: 'solar', w: { grid: 2, flood: 2, size: 1, dac: 1 } };
        const FACTORS = [['grid', 'Grid fit'], ['flood', 'Flood safety'], ['size', 'Size'], ['dac', 'Disadvantaged community']];
        const comps = (p) => ({ grid: st.mode === 'elec' ? p.cap / 3 : 1 - p.cap / 3, flood: FSAFE[p.flood], size: st.mode === 'elec' ? p._bsf : p._roof, dac: p.dac });
        const score = (p) => { const c = comps(p), W = st.w; const tw = W.grid + W.flood + W.size + W.dac; return tw ? (100 * (W.grid * c.grid + W.flood * c.flood + W.size * c.size + W.dac * c.dac)) / tw : 0; };
        const group = L.featureGroup(), ranks = L.layerGroup();
        cand.forEach((p) => {
          p._m = L.circleMarker([p.lat, p.lon], ptStyle(RAMP[0], 3.5, { color: '#5d6b5d', weight: 0.4 })).bindPopup(() => {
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
            p._m.options._r = 2.2 + k * 0.7;
            p._m.setStyle({ fillColor: RAMP[k] });
            if (k >= 3) p._m.bringToFront();
          });
          rescale();
          const top = cand.slice().sort((a, b) => b._s - a._s).slice(0, 10);
          ranks.clearLayers();
          top.slice(0, 3).forEach((p, i) => L.marker([p.lat, p.lon], { pane: 'pts', keyboard: false, interactive: false,
            icon: L.divIcon({ className: 'rank-pin', html: `<span>${i + 1}</span>`, iconSize: [22, 22] }) }).addTo(ranks));
          if (!el) return;
          el.querySelector('.shortlist').innerHTML = top.map((p) => `<li><button type="button" data-i="${cand.indexOf(p)}"><span>${esc(p.name || p.address)}<span class="muted">${esc(p.network)}, ${esc(p.boro)}</span></span><span class="score">${Math.round(p._s)}</span></button></li>`).join('');
          FACTORS.forEach(([k]) => { el.querySelector(`[data-out="${k}"]`).textContent = st.w[k]; });
          const boros = countBy(cand.slice().sort((a, b) => b._s - a._s).slice(0, 200), 'boro');
          el.querySelector('.top-boro').innerHTML = `<strong>${pct(boros[0][1], 200)}</strong> of the 200 best sites are in ${boros[0][0] === 'Bronx' ? 'the Bronx' : esc(boros[0][0])}`;
        };
        update();
        return {
          layers: [
            { name: 'City-owned buildings, by score', layer: group, on: true, listed: false, scale: true },
            { name: 'Top three sites', layer: ranks, on: true, listed: false },
          ],
          panel: `<div class="seg" role="radiogroup" aria-label="Project type">
              <button type="button" role="radio" aria-checked="true" data-mode="solar">Solar and storage</button>
              <button type="button" role="radio" aria-checked="false" data-mode="elec">Electrification</button></div>
            <p class="lead-stat top-boro" aria-live="polite"></p>
            <div class="sliders">${FACTORS.map(([k, t]) => `<label><span>${t}</span><input type="range" min="0" max="3" step="1" value="${st.w[k]}" data-w="${k}"><output data-out="${k}">${st.w[k]}</output></label>`).join('')}</div>
            <p class="hint">Weights run from 0 (ignore) to 3. Color shows each building’s rank, in fifths.</p>
            <ul class="ramp-key" aria-label="Score rank">${RAMP.map((c, i) => `<li><i style="background:${c}"></i>${['Bottom', '', '', '', 'Top'][i]}</li>`).join('')}</ul>
            <h3>Top ten sites</h3><ol class="shortlist"></ol>`,
          wire(node) {
            el = node;
            node.querySelectorAll('[data-mode]').forEach((b) => b.addEventListener('click', () => {
              st.mode = b.dataset.mode;
              node.querySelectorAll('[data-mode]').forEach((x) => x.setAttribute('aria-checked', String(x === b)));
              update();
            }));
            node.querySelectorAll('[data-w]').forEach((s) => s.addEventListener('input', () => { st.w[s.dataset.w] = +s.value; update(); }));
            node.querySelector('.shortlist').addEventListener('click', (e) => {
              const b = e.target.closest('button[data-i]'); if (!b) return;
              const p = cand[+b.dataset.i];
              map.flyTo([p.lat, p.lon], 16, { duration: reduceMotion ? 0 : 1 }); map.once('moveend', () => p._m.openPopup());
            });
            update();
          },
          view: NYC_VIEW,
        };
      },
    },
    {
      id: 'flood',
      group: CITY,
      color: '#08519c',
      title: 'Flood exposure of city property',
      headline: 'Four in ten city buildings face some mapped flood risk',
      dek: '1,629 of the 3,828 city-owned lots with buildings touch a coastal or stormwater flood zone. 795 are already inside today’s 1% annual-chance floodplain.',
      where: 'Coastal and stormwater flood maps against 13,080 city-owned lots',
      year: '2026',
      basemap: 'map',
      facts: [['Made with', 'Python (GeoPandas), Leaflet'], ['Data', '2015 Preliminary FIRM (FEMA), 2080s 100-year floodplain (NYC), DEP Stormwater Flood Maps (2024), City Owned and Leased Property, PLUTO, building footprints'], ['Year', '2026']],
      body: `<p>I checked city building footprints against each flood zone, using the property’s mapped point where footprints were missing. I also included PLUTO’s floodplain flag. Of 3,828 city-owned lots with buildings, 1,629 overlap at least one zone.</p>`,
      note: 'Each lot gets the first matching category, starting with FEMA’s 2015 preliminary 1% and 0.2% annual chance zones, then the projected 2080s coastal floodplain, then DEP’s moderate 2050 and extreme 2080 storm scenarios. The map shows modeled exposure. It cannot tell you whether a building flooded.',
      links: [[CITY_BUILD, 'Analysis code on GitHub']],
      async dots() { const o = await load('city/overview.json'); return o.flood.map(([la, lo, t]) => ({ ll: [la, lo], label: t })); },
      async layers() {
        const [props, pf1, pf02, slr, swn, swd] = await Promise.all([loadProps(), load('city/flood_pf1.geojson'), load('city/flood_pf02.geojson'),
          load('city/flood_slr2080.geojson'), load('city/flood_storm2050_nuisance.geojson'), load('city/flood_storm2050_deep.geojson')]);
        const zone = (g, fill, op, o = {}) => L.geoJSON(g, { interactive: false, style: { color: fill, weight: 0, fillColor: fill, fillOpacity: op, ...o } });
        const pts = L.featureGroup();
        const filt = { bld: true }, hidden = new Set();
        const ORDER = { 0: 0, 5: 1, 4: 2, 3: 3, 2: 4, 1: 5 };
        const draw = () => {
          pts.clearLayers();
          props.slice().sort((a, b) => ORDER[a.flood] - ORDER[b.flood]).forEach((p) => {
            if ((filt.bld && !p.bld) || hidden.has(String(p.flood))) return;
            L.circleMarker([p.lat, p.lon], ptStyle(FLOOD[p.flood][1], p.flood ? 4 : 2.6, p.flood ? {} : { weight: 0, fillOpacity: 0.55 }))
              .bindPopup(() => propPopup(p, [`<strong>${FLOOD[p.flood][0]}</strong>`, p.sw50 && p.flood !== 4 ? 'Also floods from stormwater in a moderate storm (2050)' : '', ...lotFacts(p)])).addTo(pts);
          });
          rescale();
        };
        draw();
        const summary = () => {
          const list = props.filter((p) => !filt.bld || p.bld);
          const c = [0, 0, 0, 0, 0, 0]; list.forEach((p) => c[p.flood]++);
          const exposed = list.length - c[0];
          const ag = countBy(list.filter((p) => p.flood === 1), 'agency');
          return `<p class="lead-stat"><strong>${nf(exposed)}</strong> of ${nf(list.length)} ${filt.bld ? 'lots with buildings' : 'city-owned lots'} exposed (${pct(exposed, list.length)})</p>
            ${filterBars([1, 2, 3, 4, 5, 0].map((i) => [String(i), FLOOD[i][0], c[i], FLOOD[i][1]]), list.length, hidden)}
            <p class="hint">Select a row to hide or show it on the map.</p>
            <details class="more"><summary>Agencies in today’s 1% floodplain</summary>
              <ol class="ranked">${ag.slice(0, 8).map(([n, k]) => `<li><span>${esc(n)}</span><span>${nf(k)}</span></li>`).join('')}</ol>
            </details>`;
        };
        return {
          layers: [
            { name: 'City-owned lots by flood exposure', layer: pts, on: true, listed: false, scale: true },
            { name: 'Today’s 1% annual-chance floodplain', layer: zone(pf1, '#08519c', 0.24), on: true, swatch: 'rgba(8,81,156,.3)' },
            { name: 'Today’s 0.2% annual-chance floodplain', layer: zone(pf02, '#6baed6', 0.24), on: true, swatch: 'rgba(107,174,214,.4)' },
            { name: '2080s 100-year floodplain', layer: zone(slr, '#756bb1', 0.06, { weight: 1.2, color: '#756bb1', dashArray: '3 3' }), on: false, swatch: 'rgba(117,107,177,.12)', border: '#756bb1', dashed: true },
            { name: 'Stormwater 2050: 4 in to 1 ft deep', layer: zone(swn, '#66c2a4', 0.5), on: false, swatch: 'rgba(102,194,164,.6)' },
            { name: 'Stormwater 2050: over 1 ft deep', layer: zone(swd, '#1b7f6a', 0.65), on: false, swatch: 'rgba(27,127,106,.75)' },
          ],
          annotations: [
            { ll: [40.612, -73.83], html: '<span class="water">Jamaica Bay</span>, ringed by today’s 1% floodplain' },
            { ll: [40.578, -73.99], html: '<b>Coney Island</b>', dir: 'left' },
          ],
          panel: `<label class="filter"><input type="checkbox" data-f="bld" checked> Only lots with buildings</label><div class="summary">${summary()}</div>`,
          wire(el) {
            const refresh = () => { draw(); el.querySelector('.summary').innerHTML = summary(); };
            el.querySelector('[data-f="bld"]').addEventListener('change', (e) => { filt.bld = e.target.checked; refresh(); });
            el.addEventListener('click', (e) => { const b = e.target.closest('[data-cat]'); if (!b) return; toggleHidden(hidden, b.dataset.cat); refresh(); el.querySelector(`[data-cat="${b.dataset.cat}"]`).focus(); });
          },
          view: NYC_VIEW,
        };
      },
    },
    {
      id: 'solar',
      group: CITY,
      color: '#e6a700',
      title: 'Solar suitability of city property',
      headline: 'About 1,355 city rooftops could carry 64 MW of solar',
      dek: 'The Comptroller’s count of city-owned parcels holds up. The City’s share of land comes out at 20 to 23%, not 14%, and only one city lot in ten has a roof big enough for solar.',
      where: 'Checks the Comptroller’s July 2026 report against public data',
      year: '2026',
      basemap: 'map',
      facts: [['Made with', 'Python (GeoPandas), Leaflet'], ['Data', 'City Owned and Leased Property (April 2026), PLUTO 26v3, NYC building footprints, Borough Boundaries'], ['Year', '2026']],
      body: `<p>The Comptroller’s report <em>Meeting New York City’s Energy Demand Challenge</em> says the City owns about 14,900 parcels covering roughly 14% of the city. This map recounts that from public data, then narrows city-owned lots down to rooftops big enough for solar and to parking and unused lots that could take canopies or batteries.</p>`,
      note: 'I summed building footprints on each tax lot and kept lots with at least 2,500 sq ft of roof area, excluding landmarks and historic districts. Assuming panels cover half the area at 10 watts per sq ft gives about 64 MW across 1,355 lots. Shading, roof condition and structural limits could reduce that estimate.',
      links: [[CITY_BUILD, 'Analysis code on GitHub'], ['https://comptroller.nyc.gov/reports/meeting-new-york-citys-energy-demand-challenge/', 'The Comptroller’s report']],
      async dots() { const o = await load('city/overview.json'); return o.solar.map(([la, lo, t]) => ({ ll: [la, lo], label: t })); },
      async layers() {
        const [props, s] = await Promise.all([loadProps(), load('city/stats.json')]);
        const roofs = L.featureGroup(), canopy = L.featureGroup(), rest = L.featureGroup();
        props.slice().sort((a, b) => b.kw - a.kw).forEach((p) => {
          if (p.roofc) {
            L.circleMarker([p.lat, p.lon], ptStyle('#e6a700', Math.max(2.5, Math.min(13, Math.sqrt(p.kw) / 1.7)), { color: '#7a5600', weight: 0.7, fillOpacity: 0.85 }))
              .bindPopup(() => propPopup(p, [`<strong>About ${nf(p.kw)} kW of rooftop solar</strong>`, `Roof area ${nf(p.roof)} sq ft`, ...lotFacts(p).slice(0, 1)])).addTo(roofs);
          } else if (p.canopy) {
            L.circleMarker([p.lat, p.lon], ptStyle('#3b6fb6', 4)).bindPopup(() => propPopup(p, [`<strong>${p.parking ? 'Parking lot' : 'Unused lot'} for canopies or storage</strong>`, `Lot ${nf(p.lot)} sq ft (${(p.lot / 43560).toFixed(1)} acres)`, ...lotFacts(p).slice(0, 1)])).addTo(canopy);
          } else {
            L.circleMarker([p.lat, p.lon], ptStyle('#8f989d', 2, { weight: 0, fillOpacity: 0.45 })).bindPopup(() => propPopup(p, lotFacts(p))).addTo(rest);
          }
        });
        const S = s.solar;
        const sqmi = (sqft) => (sqft / 27878400).toFixed(1);
        const big = [];
        props.filter((p) => p.roofc).sort((a, b) => b.kw - a.kw).forEach((p) => {
          if (big.length < 3 && big.every((q) => Math.hypot(q.lat - p.lat, (q.lon - p.lon) * 0.76) > 0.05)) big.push(p);
        });
        return {
          layers: [
            { name: 'Rooftop candidates, sized by estimated kW', layer: roofs, on: true, swatch: '#e6a700', border: '#7a5600', dot: true, scale: true },
            { name: 'Parking and unused lots for canopies or storage', layer: canopy, on: true, swatch: '#3b6fb6', dot: true, scale: true },
            { name: 'Other city-owned lots', layer: rest, on: false, swatch: '#8f989d', dot: true, scale: true },
          ],
          annotations: big.map((p) => ({ ll: [p.lat, p.lon], html: `<b>${esc(p.name || p.address)}</b> about ${nf(Math.round(p.kw / 10) * 10)} kW` })),
          panel: `<h3>From city lots to solar roofs</h3>
            ${plainBars([['City-owned tax lots', S.lots, '#6f7a80'], ['With at least one building', S.with_building, '#a58a3a'], ['Roof of 2,500 sq ft or more', S.roof_ok, '#c99a1c'], ['Not a landmark or in a historic district', S.rooftop_candidates, '#e6a700']], S.lots)}
            <p class="lead-stat"><strong>${S.rooftop_mw} MW</strong> on ${(S.rooftop_roof_sqft / 1e6).toFixed(1)} million sq ft of roof, plus <strong>${nf(S.canopy_candidates)}</strong> parking or unused lots (${nf(S.canopy_acres)} acres) for canopies or batteries</p>
            <h3>Checking the report</h3>
            <table class="check"><thead><tr><th scope="col"><span class="sr-only">Measure</span></th><th scope="col">Report</th><th scope="col">Public data</th></tr></thead><tbody>
              <tr><th scope="row">City-owned parcels</th><td>About 14,900</td><td>${nf(s.colp_records_city_owned)} records on ${nf(s.city_owned_lots)} tax lots</td></tr>
              <tr><th scope="row">Share of the city</th><td>About 14%</td><td>${s.city_owned_share_of_land_pct}% of land area (${sqmi(s.city_owned_lotarea_sqft)} sq mi), ${s.city_owned_share_of_land_ex_airports_pct}% without JFK and LaGuardia</td></tr>
            </tbody></table>
            <p class="hint">Several records can share one lot, and some waterfront lots include land under water, so the area share is an upper bound.</p>`,
          view: NYC_VIEW,
        };
      },
    },
  ];

  // ---------------------------------------------------------------- contested borders and supply
  const BORDERS_BUILD = 'https://github.com/n9omi/n9omi.github.io/tree/main/maps/borders-build';
  // Okabe-Ito hues (colour-blind safe), with Tol's wine for disputed ground
  const DISPUTE = '#882255', HOT = '#e69f00', SUPPLY = '#009e73';
  const FLOW = { fall: ['Fell over 10%', '#d55e00'], flat: ['Within 10%', '#999999'], rise: ['Rose over 10%', '#0072b2'] };
  const LINE_KINDS = {
    ceasefire: ['Armistice, ceasefire or provisional line', '7 5', 2.2],
    claim: ['Claim line', '2 4', 2.2],
    other: ['Administrative or other line of separation', '9 3 2 3', 2],
    edge: ['Edge of a disputed area', null, 1.1],
  };
  const MINERAL_TAG = { cobalt: 'Cobalt', copper: 'Copper', tantalum: 'Tantalum', tin: 'Tin', tungsten: 'Tungsten', rare_earths: 'Rare earths', phosphate: 'Phosphate rock', coal: 'Coal', oil: 'Oil' };
  const flowClass = (ch) => (ch < -0.1 ? 'fall' : ch > 0.1 ? 'rise' : 'flat');
  const fmtShare = (s) => (s >= 0.995 ? '>99%' : s < 0.005 ? '<1%' : `${Math.round(100 * s)}%`);
  const fmtArea = (k) => (k < 0.1 ? 'under 0.1 km²' : `${nf(k)} km²`);
  const srcList = (sources) => (sources && sources.length ? `<ul class="pop-src">${sources.map(([h, t]) => `<li><a href="${esc(h)}" target="_blank" rel="noopener">${esc(t)}</a></li>`).join('')}</ul>` : '');
  const spark = (vals, max, color) => `<span class="spark">${vals.map((v) => `<i style="height:${v == null ? 0 : Math.max(2, (26 * v) / max)}px;background:${color}" title="${v ?? 'none'}"></i>`).join('')}</span>`;
  let bordersData = null;
  const loadBorders = () => (bordersData ||= Promise.all(['areas.geojson', 'lines.geojson', 'hotspots.geojson', 'supply.json', 'chokepoints.json']
    .map((f) => load(`borders/${f}`))).then(([areas, lines, hot, supply, chk]) => ({ areas, lines, hot, supply, chk })));

  function areaPopup(p) {
    return popup(p.name, [
      `<span class="muted">${esc(p.status === 'Undetermined' ? 'Sovereignty undetermined in LSIB' : p.status.replace(/-/g, ' '))}, ${fmtArea(p.km2)}</span>`,
      p.borders.length ? `Touches: ${esc(p.borders.join(', '))}` : 'No land boundary in LSIB',
      p.grouped_with && `<span class="muted">FieldMaps’ humanitarian view groups it with ${esc(p.grouped_with)}</span>`,
      p.note && `<span class="muted">${esc(p.note)}</span>`]);
  }
  function hotspotPopup(p) {
    return `<b>${esc(p.title)}</b><br><span class="muted">On the border with ${esc(p.border)}</span>
      <span class="tags">${p.commodities.map((c) => `<span>${esc(MINERAL_TAG[c] || c)}</span>`).join('')}</span>
      ${p.text.map((t) => `<p>${esc(t)}</p>`).join('')}${p.note ? `<p class="muted">${esc(p.note)}</p>` : ''}${srcList(p.sources)}`;
  }
  function chokePopup(c, q) {
    const max = Math.max(...c.oil);
    const lmax = Math.max(...c.lng.filter((v) => v != null), 0.1);
    const pctCh = Math.round(100 * c.oil_change);
    return `<b>${esc(c.name)}</b><br>
      <span class="muted">Oil ${c.oil[2].toFixed(1)} million b/d in ${q[2]}, ${c.oil[5].toFixed(1)} in ${q[5]} (${pctCh > 0 ? '+' : ''}${pctCh}%)</span>
      <div class="spark-row"><span>Oil, million b/d</span>${spark(c.oil, max, FLOW[flowClass(c.oil_change)][1])}</div>
      <div class="spark-row"><span>LNG, billion cf/d</span>${spark(c.lng, lmax, '#6f7a80')}</div>
      <p class="spark-q muted">${esc(q[0])} to ${esc(q[5])}, quarterly</p>
      ${c.text ? `<p>${esc(c.text)}</p>` : ''}${srcList(c.sources)}`;
  }

  const BORDERS = {
    id: 'borders',
    group: 'Geopolitics and supply chains',
    color: '#5d4037',
    title: 'Contested borders and commodity supply',
    headline: 'Hormuz lost three-quarters of its oil traffic in 2026',
    dek: 'EIA puts oil through the strait at 5.1 million b/d in the second quarter and 9.1 in the third, against 21.6 at the end of 2025. Mineral supply is just as narrow: Congo (Kinshasa) mined 73% of the world’s cobalt in 2025 and China 69% of its rare earths. Seven producing regions on contested or fragile borders are mapped alongside.',
    where: '52 disputed areas, 7 border hotspots, 8 sea routes and 16 minerals',
    year: '2026',
    basemap: 'map',
    facts: [['Made with', 'Python (GeoPandas, DuckDB), Leaflet'], ['Boundaries', 'FieldMaps international boundaries from the U.S. Department of State’s LSIB (February 2025) and FieldMaps subnational boundaries'], ['Data', 'USGS Mineral Commodity Summaries 2026; EIA Short-Term Energy Outlook, November 2026'], ['Year', '2026']],
    body: `<p>I used the U.S. Department of State’s Large Scale International Boundaries (LSIB) via FieldMaps to show 50 areas of undetermined sovereignty and two disputed non-self-governing territories. I used FieldMaps administrative boundaries to outline seven producing regions. These outlines describe the source classifications and imply no position on sovereignty.</p>
           <p>For each sea route, circle area shows EIA’s estimate of oil flow in the fourth quarter of 2025. Color shows the change from that quarter to the third quarter of 2026. At Hormuz, traffic fell 76% by the second quarter and was still down 58% in the third.</p>`,
    note: 'EIA reports that tanker tracking near Hormuz became less reliable in February 2026. The mineral layer uses each country’s share of 2025 world mine production from USGS. Switching the background leaves those dates and values unchanged.',
    links: [[BORDERS_BUILD, 'Build code and sources on GitHub'], ['https://fieldmaps.io/international/', 'FieldMaps international boundaries'], ['https://fieldmaps.io/subnational/', 'FieldMaps subnational boundaries'],
      ['https://doi.org/10.5066/P1WKQ63T', 'USGS Mineral Commodity Summaries 2026 data release'], ['https://www.eia.gov/outlooks/steo/report/energysecurity/article.php', 'EIA global energy security data']],
    async dots() {
      const { hot, chk } = await loadBorders();
      return [...hot.features.map((f) => ({ ll: f.properties.label, label: f.properties.title, sub: f.properties.id })),
        ...chk.routes.map((c) => ({ ll: c.ll, label: c.name, sub: `cp-${c.id}` }))];
    },
    async layers(sub) {
      const { areas, lines, hot, supply, chk } = await loadBorders();
      const byKey = {};

      const areaLayer = L.featureGroup();
      L.geoJSON(areas, {
        style: { color: DISPUTE, weight: 1.2, fillColor: DISPUTE, fillOpacity: 0.3 },
        onEachFeature: (f, l) => {
          l.bindTooltip(f.properties.name, { sticky: true }).bindPopup(() => areaPopup(f.properties));
          if (f.properties.km2 < 3000) { // small islands and enclaves get a ring so they show at world scale
            L.circleMarker(l.getBounds().getCenter(), { radius: 5, color: DISPUTE, weight: 2, fill: true, fillColor: '#fff', fillOpacity: 0.6 })
              .bindTooltip(f.properties.name).bindPopup(() => areaPopup(f.properties)).addTo(areaLayer);
          }
        },
      }).addTo(areaLayer);

      const lineLayer = L.geoJSON(lines, {
        style: (f) => { const [, dash, w] = LINE_KINDS[f.properties.kind]; return { color: DISPUTE, weight: w, opacity: f.properties.kind === 'edge' ? 0.75 : 1, dashArray: dash }; },
        onEachFeature: (f, l) => {
          const p = f.properties;
          const name = p.label || p.note || LINE_KINDS[p.kind][0];
          l.bindTooltip(name, { sticky: true }).bindPopup(popup(name, [`<span class="muted">${esc(LINE_KINDS[p.kind][0])}</span>`,
            p.sides.length ? `Between ${esc(p.sides.join(' and '))}` : '', `<span class="muted">LSIB status: ${esc(p.status)}</span>`]));
        },
      });

      const hotLayer = L.featureGroup();
      L.geoJSON(hot, {
        style: { color: HOT, weight: 2.4, fillColor: HOT, fillOpacity: 0.16 },
        onEachFeature: (f, l) => {
          l.bindPopup(hotspotPopup(f.properties), { maxWidth: 320, maxHeight: 340 });
          byKey[f.properties.id] = l;
        },
      }).addTo(hotLayer);
      hot.features.forEach((f) => byKey[f.properties.id].bindTooltip(f.properties.title, { sticky: true }));

      const chokeLayer = L.featureGroup();
      chk.routes.forEach((c) => {
        const m = L.circleMarker(c.ll, ptStyle(FLOW[flowClass(c.oil_change)][1], 3.6 * Math.sqrt(c.oil[2]), { weight: 1.5, fillOpacity: 0.85 }))
          .bindTooltip(`${c.name}: ${c.oil[5].toFixed(1)} million b/d of oil in ${chk.quarters[5]}`)
          .bindPopup(() => chokePopup(c, chk.quarters), { maxWidth: 320, maxHeight: 360 }).addTo(chokeLayer);
        byKey[`cp-${c.id}`] = m;
      });

      const supplyLayer = L.featureGroup();
      const st = { key: 'cobalt' };
      const drawSupply = () => {
        supplyLayer.clearLayers();
        const c = supply.find((x) => x.key === st.key);
        c.producers.slice().sort((a, b) => b.share - a.share).forEach((p) => {
          L.circleMarker(p.ll, ptStyle(SUPPLY, Math.max(3, 26 * Math.sqrt(p.share)), { fillOpacity: 0.7, weight: 1.5 }))
            .bindTooltip(`${p.name}: ${fmtShare(p.share)} of 2025 ${c.label.toLowerCase()} output`)
            .bindPopup(popup(p.name, [`<strong>${fmtShare(p.share)}</strong> of 2025 world ${esc(c.label.toLowerCase())} output`,
              `${nf(p.value)} ${esc(c.basis || c.unit)}`, '<span class="muted">USGS estimate</span>'])).addTo(supplyLayer);
        });
      };
      drawSupply();

      const summary = () => {
        const c = supply.find((x) => x.key === st.key);
        const top = c.producers[0];
        const rest = c.producers.slice(5).reduce((s, p) => s + p.value, 0) + c.other;
        const rows = c.producers.slice(0, 5).map((p) => [p.name, p.value, SUPPLY]);
        if (rest > 0) rows.push(['All others', rest, '#a7afb3']);
        const level = c.hhi > 1800 ? 'highly concentrated' : c.hhi >= 1000 ? 'moderately concentrated' : 'unconcentrated';
        const linked = hot.features.filter((f) => f.properties.commodities.includes(c.key));
        return `<p class="lead-stat"><strong>${fmtShare(top.share)}</strong> of 2025 ${esc(c.label.toLowerCase())} came from ${esc(top.name)}, ${fmtShare(c.top3)} from the top three</p>
          ${plainBars(rows, c.total_listed)}
          <p class="hint">Herfindahl-Hirschman index ${nf(c.hhi)} across listed countries: ${level} (above 1,800 is highly concentrated under the 2023 US Merger Guidelines). Output in ${esc(c.basis || c.unit)}${c.withheld.length ? `; ${esc(c.withheld.join(', '))} withheld` : ''}.</p>
          ${linked.length ? `<p class="hint">On this map: ${linked.map((f) => `<button type="button" class="linkish" data-go="${esc(f.properties.id)}">${esc(f.properties.title)}</button>`).join(', ')}</p>` : ''}`;
      };

      const q = chk.quarters;
      const flowRows = chk.routes.map((c) => {
        const ch = Math.round(100 * c.oil_change);
        return `<tr><th scope="row"><button type="button" class="linkish" data-go="cp-${esc(c.id)}">${esc(c.name)}</button></th><td>${c.oil[2].toFixed(1)}</td><td>${c.oil[4].toFixed(1)}</td><td>${c.oil[5].toFixed(1)}</td>
          <td class="ch" style="color:${FLOW[flowClass(c.oil_change)][1]}">${ch > 0 ? '+' : ''}${ch}%</td></tr>`;
      }).join('');
      const options = supply.map((c) => `<option value="${esc(c.key)}"${c.key === st.key ? ' selected' : ''}>${esc(c.label)}</option>`).join('');

      const focus = (key) => {
        const l = byKey[key];
        if (!l) return;
        if (l.getBounds) move(l.getBounds(), { maxZoom: 6 }); else map.flyTo(l.getLatLng(), 5, { duration: reduceMotion ? 0 : 1 });
        map.once('moveend', () => l.openPopup());
      };
      const target = sub && byKey[sub];
      const hormuz = chk.routes.find((c) => c.id === 'hormuz');
      const hotLabel = (id) => hot.features.find((f) => f.properties.id === id).properties.label;
      return {
        layers: [
          { name: 'Producing regions on a contested or fragile border', layer: hotLayer, on: true, swatch: `${HOT}40`, border: HOT },
          { name: 'Disputed or undetermined areas (LSIB)', layer: areaLayer, on: true, swatch: `${DISPUTE}4d`, border: DISPUTE },
          { name: 'Contested and non-standard lines', layer: lineLayer, on: true, swatch: 'transparent', border: DISPUTE, dashed: true },
          { name: `Oil chokepoints: flow change, ${q[2]} to ${q[5]}`, layer: chokeLayer, on: true, ramp: Object.values(FLOW) },
          { name: 'Producers of the selected mineral, sized by share', layer: supplyLayer, on: true, swatch: SUPPLY, dot: true },
        ],
        key: `${Object.values(LINE_KINDS).map(([t, dash, w]) => `<li><svg width="22" height="10" aria-hidden="true"><line x1="0" y1="5" x2="22" y2="5" stroke="${DISPUTE}" stroke-width="${w}" ${dash ? `stroke-dasharray="${dash}"` : ''}/></svg>${t}</li>`).join('')}
          <li><i class="dot" style="background:#fff;border:2px solid ${DISPUTE}"></i>Small disputed island or enclave</li>
          <li><i class="dot" style="background:${FLOW.fall[1]}"></i>Chokepoints sized by ${q[2]} oil flow</li>`,
        annotations: [
          { ll: hormuz.ll, html: `<b>Hormuz</b> oil flow ${String(Math.round(100 * hormuz.oil_change)).replace('-', '−')}% by ${q[5]}`, dir: 'left' },
          { ll: hotLabel('copperbelt'), html: '<b>Congo</b> 73% of world cobalt', dir: 'right' },
        ],
        panel: `<h3>Mineral supply, 2025</h3>
          <label class="pick"><span>Mineral</span><select data-c>${options}</select></label>
          <div class="summary">${summary()}</div>
          <h3>Oil through the chokepoints, million b/d</h3>
          <table class="check flows"><thead><tr><th></th><th>${q[2]}</th><th>${q[4]}</th><th>${q[5]}</th><th>Change</th></tr></thead><tbody>${flowRows}</tbody></table>
          <p class="hint">Change is ${q[2]} to ${q[5]}. EIA, Short-Term Energy Outlook, November 2026.</p>
          <h3>Border hotspots</h3>
          <ol class="shortlist hot">${hot.features.map((f) => `<li><button type="button" data-go="${esc(f.properties.id)}"><span>${esc(f.properties.title)}<span class="muted">${esc(f.properties.commodities.map((c) => MINERAL_TAG[c] || c).join(', '))}; border with ${esc(f.properties.border)}</span></span></button></li>`).join('')}</ol>`,
        wire(el) {
          const sel = el.querySelector('[data-c]');
          const rewire = () => el.querySelectorAll('[data-go]').forEach((b) => { b.onclick = () => focus(b.dataset.go); });
          sel.addEventListener('change', () => { st.key = sel.value; drawSupply(); el.querySelector('.summary').innerHTML = summary(); rewire(); });
          rewire();
          if (target) map.once('moveend', () => target.openPopup());
        },
        view: target ? null : [[58, -100], [-40, 150]],
        bounds: target ? (target.getBounds ? target.getBounds() : target.getLatLng().toBounds(600000)) : null,
      };
    },
  };


  // ---------------------------------------------------------------- labor inequality (ACS counties)
  const LABOR_BUILD = 'https://github.com/n9omi/n9omi.github.io/tree/main/maps/labor-build';
  const BLUES = ['#cce3fd', '#9dc8f7', '#6aabf1', '#338ced', '#2370cd', '#1757ac', '#0e3d7e'];
  const NODATA = '#e9e9e9';
  const pctF = (v) => `${v.toFixed(1)}%`;
  const LABOR_MEASURES = [
    { k: 'w', m: 'wm', label: 'Women’s earnings as a share of men’s', fmt: pctF, hi: false, dark: 'Darker: wider gender pay gap',
      what: 'Median earnings of women who worked full time, year round, as a share of men’s.' },
    { k: 'g', m: 'gm', label: 'Income inequality (Gini index)', fmt: (v) => v.toFixed(3), hi: true, dark: 'Darker: more unequal household incomes',
      what: '0 means every household has the same income; 1 means one household has all of it.' },
    { k: 'u', m: 'um', label: 'Unemployment rate', fmt: pctF, hi: true, dark: 'Darker: higher unemployment',
      what: 'Unemployed people as a share of the civilian labor force, age 16 and over.' },
    { k: 'lf', m: 'lfm', label: 'Labor force participation', fmt: pctF, hi: false, dark: 'Darker: fewer adults working or looking for work',
      what: 'People 16 and over who are working or looking for work, as a share of everyone 16 and over.' },
    { k: 'e', m: 'em', label: 'Median earnings of workers', fmt: (v) => `$${nf(Math.round(v))}`, hi: false, dark: 'Darker: lower earnings',
      what: 'Median earnings in 2024 dollars of everyone 16 and over who had earnings, full or part time.' },
    { k: 'p', m: 'pm', label: 'Poverty rate', fmt: pctF, hi: true, dark: 'Darker: more people in poverty',
      what: 'People whose family income is below the federal poverty line.' },
    { k: 'ai', m: null, label: 'AI exposure of local jobs', fmt: (v) => (v > 0 ? '+' : '') + v.toFixed(2), hi: true, dark: 'Darker: jobs more exposed to AI',
      what: 'Felten, Raj and Seamans’ AI Geographic Exposure: standard deviations from the average county, weighting each occupation’s exposure by local 2019 employment. Small counties swing widely.' },
  ];
  let laborData = null;
  const loadLabor = () => (laborData ||= Promise.all([load('labor/counties.json'), load('labor/states.json')]));
  const reliable = (p, ms, cv = 0.3) => !ms.m || (p[ms.m] !== undefined && p[ms.k] && (p[ms.m] / 1.645) / Math.abs(p[ms.k]) < cv);

  const LABOR = {
    id: 'labor',
    group: 'Labor and inequality',
    color: '#2370cd',
    title: 'Labor inequality by county',
    headline: 'In 450 counties, women working full time earn less than 70% of what men do',
    dek: 'Nationally the figure is 82%. Switch the map to income inequality, unemployment, participation, earnings, poverty or AI exposure, for every county and Puerto Rico municipio.',
    where: '3,222 counties, American Community Survey 2020–2024',
    year: '2026',
    basemap: 'map',
    facts: [['Made with', 'Python (GeoPandas), Leaflet'], ['Data', 'Census Bureau American Community Survey 2024 5-year estimates (2020–2024); Felten, Raj and Seamans (2021) AI exposure'], ['Boundaries', 'Census cartographic boundary files 2024, 1:20 million'], ['Year', '2026']],
    body: `<p>County estimates from the Census Bureau’s American Community Survey, pooled over 2020 to 2024: the Gini index of household income (table B19083), employment status (B23025), median earnings by sex for full-time, year-round workers (B20017), median earnings of all workers (B20002) and the ratio of income to poverty (C17002).</p>
           <p>Rates are computed from the counts, and their margins of error follow the Census Bureau’s formulas for derived estimates. Hover over a county to see the 90% margin of error. The map flags estimates with a coefficient of variation of 30% or more. The highest and lowest county lists use only ACS estimates below 10%.</p>
           <p>AI exposure is Felten, Raj and Seamans’ county AI Geographic Exposure score, which weights each occupation’s exposure to AI applications by its 2019 employment in the county. It uses 2019 county lines, so Connecticut’s new planning regions have no score.</p>`,
    note: 'I divided the available county values into seven roughly equal groups by rank. Gray means the selected measure is unavailable. The AI score measures occupational exposure to AI applications. It cannot tell us how many jobs have changed or disappeared.',
    links: [[LABOR_BUILD, 'Build code on GitHub'], ['https://www.census.gov/programs-surveys/acs/data/summary-file.html', 'ACS summary files'],
      ['https://github.com/AIOE-Data/AIOE', 'AI Occupational Exposure data (Felten, Raj and Seamans)'], ['/labor/', 'Labor dashboard']],
    async dots() { return [{ ll: [39.5, -98.35], label: 'Labor inequality by county' }]; },
    async layers() {
      const [counties, stateLines] = await loadLabor();
      const st = { k: 'w' };
      const measure = () => LABOR_MEASURES.find((x) => x.k === st.k);
      let breaks = [];
      const computeBreaks = () => {
        const ms = measure();
        const vals = counties.features.map((f) => f.properties[ms.k]).filter((v) => v !== undefined && v !== null).sort((a, b) => a - b);
        breaks = [1, 2, 3, 4, 5, 6].map((i) => vals[Math.floor((i * vals.length) / 7)]);
        breaks.lo = vals[0]; breaks.hi = vals[vals.length - 1];
      };
      const binOf = (v) => { let b = 0; while (b < breaks.length && v >= breaks[b]) b++; return b; };
      const colorOf = (v) => {
        if (v === undefined || v === null) return NODATA;
        const b = binOf(v);
        return BLUES[measure().hi ? b : 6 - b];
      };
      computeBreaks();
      const style = (f) => ({ color: '#fff', weight: 0.3, fillColor: colorOf(f.properties[st.k]), fillOpacity: 0.92 });
      const tip = (p) => {
        const ms = measure(), v = p[ms.k];
        if (v === undefined || v === null) return `<b>${esc(p.n)}</b><br>No estimate`;
        const moe = ms.m && p[ms.m] !== undefined ? ` ± ${ms.fmt(p[ms.m]).replace('+', '')}` : '';
        return `<b>${esc(p.n)}</b><br>${esc(ms.label)}: <b>${ms.fmt(v)}</b>${moe}${reliable(p, ms) ? '' : '<br><span class="muted">Wide margin of error: read with care</span>'}`;
      };
      const countyLayer = L.geoJSON(counties, {
        style,
        onEachFeature: (f, l) => {
          l.bindTooltip(() => tip(f.properties), { sticky: true });
          l.bindPopup(() => popup(f.properties.n, LABOR_MEASURES.map((ms) => {
            const v = f.properties[ms.k];
            if (v === undefined || v === null) return `${esc(ms.label)}: <span class="muted">no estimate</span>`;
            const moe = ms.m && f.properties[ms.m] !== undefined ? ` <span class="muted">± ${ms.fmt(f.properties[ms.m]).replace('+', '')}</span>` : '';
            return `${esc(ms.label)}: <b>${ms.fmt(v)}</b>${moe}`;
          }).concat('<span class="muted">ACS 2020–2024 estimates, 90% margins of error</span>')), { maxWidth: 320 });
          l.on('mouseover', () => l.setStyle({ weight: 1.6, color: '#16202a' })).on('mouseout', () => countyLayer.resetStyle(l));
        },
      });
      const lineLayer = L.geoJSON(stateLines, { style: { color: '#ffffff', weight: 1.4, opacity: 1 }, interactive: false });

      const byId = {};
      countyLayer.eachLayer((l) => { byId[l.feature.properties.id] = l; });
      const focus = (id) => { const l = byId[id]; if (!l) return; move(l.getBounds(), { maxZoom: 8 }); map.once('moveend', () => l.openPopup()); };

      const legend = () => {
        const ms = measure();
        const edges = [breaks.lo, ...breaks, breaks.hi];
        const bins = BLUES.map((_, i) => [ms.fmt(edges[i]), ms.fmt(edges[i + 1])]);
        const order = ms.hi ? bins.map((b, i) => [b, BLUES[i]]) : bins.map((b, i) => [b, BLUES[6 - i]]);
        return `<p class="hint">${esc(ms.what)}</p>
          <ol class="ramp-labels bins">${order.map(([[a, b], c]) => `<li><i style="background:${c}"></i>${a} to ${b}</li>`).join('')}
          <li><i style="background:${NODATA}"></i>No estimate</li></ol><p class="hint">${esc(ms.dark)}.</p>`;
      };
      const extremes = () => {
        const ms = measure();
        const rows = counties.features.map((f) => f.properties).filter((p) => p[ms.k] !== undefined && p[ms.k] !== null && reliable(p, ms, 0.1));
        rows.sort((a, b) => (ms.hi ? b[ms.k] - a[ms.k] : a[ms.k] - b[ms.k]));
        const top = rows.slice(0, 6);
        return `<h3>${esc(ms.dark.replace('Darker: ', '').replace(/^./, (c) => c.toUpperCase()))}</h3>
          <ol class="shortlist">${top.map((p) => `<li><button type="button" data-go="${esc(p.id)}"><span>${esc(p.n)}<span class="muted">${ms.fmt(p[ms.k])}</span></span></button></li>`).join('')}</ol>
          <p class="hint">Among ${nf(rows.length)} counties whose estimate has a coefficient of variation under 10%.</p>`;
      };
      const options = LABOR_MEASURES.map((ms) => `<option value="${ms.k}"${ms.k === st.k ? ' selected' : ''}>${esc(ms.label)}</option>`).join('');
      return {
        layers: [
          { name: 'Counties', layer: countyLayer, on: true, listed: false },
          { name: 'State lines', layer: lineLayer, on: true, swatch: '#ffffff', border: '#9aa3a8' },
        ],
        key: '',
        panel: `<label class="pick"><span>Show</span><select data-m>${options}</select></label>
          <div class="legend-slot">${legend()}</div>
          <div class="extremes">${extremes()}</div>`,
        wire(el) {
          const sel = el.querySelector('[data-m]');
          const rewire = () => el.querySelectorAll('[data-go]').forEach((b) => { b.onclick = () => focus(b.dataset.go); });
          sel.addEventListener('change', () => {
            st.k = sel.value; computeBreaks(); countyLayer.setStyle(style);
            countyLayer.eachLayer((l) => l.closeTooltip());
            el.querySelector('.legend-slot').innerHTML = legend();
            el.querySelector('.extremes').innerHTML = extremes();
            rewire();
          });
          rewire();
        },
        view: [[49.5, -125], [24.5, -66.5]],
      };
    },
  };

  // ---------------------------------------------------------------- disconnected youth (ACS PUMS, by county)
  const YOUTH_BUILD = 'https://github.com/n9omi/n9omi.github.io/tree/main/maps/youth-build';
  const DECADE_UNDONE = 'https://ssrc-static.s3.amazonaws.com/moa/ADecadeUndone.pdf';
  const ORANGES = ['#fde5d2', '#fbc6a0', '#f7a26d', '#ef7c3f', '#d95f1e', '#b0470f', '#7e320a'];
  const YOUTH_BREAKS = [8, 10, 12, 14, 16, 19];
  let youthData = null;
  const loadYouth = () => (youthData ||= load('youth/youth.json'));

  const YOUTH = {
    id: 'youth',
    group: 'Labor and inequality',
    color: '#d95f1e',
    title: 'Disconnected youth by county',
    headline: '4.5 million young Americans are neither working nor in school',
    dek: 'That is 11.4% of everyone aged 16 to 24 over 2020–2024. Rates run from under 3% to over 30% across the country, and are highest for Native American and Black young people.',
    where: 'Every county, ACS 2020–2024 microdata',
    year: '2026',
    basemap: 'map',
    facts: [['Made with', 'Python (pandas, PyArrow), Leaflet'], ['Data', 'Census Bureau American Community Survey 2020–2024 5-year Public Use Microdata Sample'], ['Boundaries', 'U.S. Census Bureau, 2024 county cartographic boundaries'], ['Based on', 'Measure of America, A Decade Undone (2020)'], ['Year', '2026']],
    body: `<p>A national, county-level remake of the youth disconnection map in Measure of America’s <a href="${DECADE_UNDONE}"><em>A Decade Undone: Youth Disconnection in the Age of Coronavirus</em></a> (2020), which I worked on at the Social Science Research Council. It follows the report’s definition: disconnected youth are people aged 16 to 24 who are neither working nor in school.</p>
           <p>The estimates come from 2.3 million microdata records for young people in the American Community Survey, pooled over 2020 to 2024. I weighted each person’s response and used 80 replicate weights to calculate 90% margins of error. Because the survey reports Public Use Microdata Areas, I grouped the 3,222 counties and equivalents into 1,030 areas. Only 448 counties have their own estimates. The others share a rate with neighboring counties.</p>`,
    note: 'Members of the armed forces count as working. Young people living in group quarters, including college dorms and prisons, are included, as in the report.',
    links: [[DECADE_UNDONE, 'A Decade Undone (Measure of America, 2020)'], [YOUTH_BUILD, 'Build code on GitHub'],
      ['https://www.census.gov/programs-surveys/acs/microdata.html', 'ACS microdata (PUMS)']],
    async dots() { return [{ ll: [39.5, -98.35], label: 'Disconnected youth by county' }]; },
    async layers() {
      const [[counties, stateLines], y] = await Promise.all([loadLabor(), loadYouth()]);
      const nameOf = {};
      counties.features.forEach((f) => { nameOf[f.properties.id] = f.properties.n; });
      const areaOf = (id) => (y.county[id] === undefined ? null : y.areas[y.county[id]]);
      const bin = (r) => { let b = 0; while (b < YOUTH_BREAKS.length && r >= YOUTH_BREAKS[b]) b++; return b; };
      const pooled = (a, id) => {
        if (a.c.length === 1) return '';
        const others = a.c.filter((c) => c !== id).map((c) => nameOf[c] || c);
        return `Shares an estimate with ${a.c.length - 1} other ${a.c.length === 2 ? 'county' : 'counties'}: ${esc(others.slice(0, 4).join('; '))}${others.length > 4 ? '…' : ''}`;
      };
      const layer = L.geoJSON(counties, {
        style: (f) => {
          const a = areaOf(f.properties.id);
          return { color: '#fff', weight: 0.3, fillColor: a ? ORANGES[bin(a.r)] : NODATA, fillOpacity: 0.92 };
        },
        onEachFeature: (f, l) => {
          const id = f.properties.id, a = areaOf(id);
          const tipHtml = a
            ? `<b>${esc(f.properties.n)}</b><br><b>${a.r.toFixed(1)}%</b> ± ${a.m.toFixed(1)} of 16–24-year-olds disconnected${a.c.length > 1 ? `<br><span class="muted">Pooled with ${a.c.length - 1} other ${a.c.length === 2 ? 'county' : 'counties'}</span>` : ''}`
            : `<b>${esc(f.properties.n)}</b><br>No estimate`;
          l.bindTooltip(tipHtml, { sticky: true });
          if (a) {
            l.bindPopup(() => popup(f.properties.n, [
              `Disconnected youth: <b>${a.r.toFixed(1)}%</b> <span class="muted">± ${a.m.toFixed(1)}</span>`,
              `About ${nf(Math.round(a.d / 100) * 100)} of ${nf(Math.round(a.y / 100) * 100)} young people aged 16 to 24${a.c.length > 1 ? ' in the pooled area' : ''}`,
              pooled(a, id),
              '<span class="muted">ACS 2020–2024 microdata, 90% margin of error</span>',
            ].filter(Boolean)), { maxWidth: 320 });
          }
          l.on('mouseover', () => l.setStyle({ weight: 1.6, color: '#16202a' })).on('mouseout', () => layer.resetStyle(l));
        },
      });
      const lines = L.geoJSON(stateLines, { style: { color: '#ffffff', weight: 1.4, opacity: 1 }, interactive: false });
      const byId = {};
      layer.eachLayer((l) => { byId[l.feature.properties.id] = l; });

      const edges = ['', ...YOUTH_BREAKS.map(String), ''];
      const labels = ORANGES.map((_, i) => (i === 0 ? `Under ${YOUTH_BREAKS[0]}%` : i === ORANGES.length - 1 ? `${YOUTH_BREAKS[i - 1]}% or more` : `${edges[i]} to ${edges[i + 1]}%`));
      const groups = ['Native American', 'Black', 'Latino', 'White', 'Asian', 'Women', 'Men'];
      const max = Math.max(...groups.map((g) => y.national[g].r));
      const nat = y.national.All;
      const large = y.areas.filter((a) => a.c.length === 1 && a.y >= 50000).sort((a, b) => b.r - a.r);
      return {
        layers: [
          { name: 'Counties', layer, on: true, listed: false },
          { name: 'State lines', layer: lines, on: true, swatch: '#ffffff', border: '#9aa3a8' },
        ],
        key: '',
        panel: `<p class="hint">Share of 16–24-year-olds neither working nor in school, 2020–2024.</p>
          <ol class="ramp-labels bins">${ORANGES.map((c, i) => `<li><i style="background:${c}"></i>${labels[i]}</li>`).join('')}<li><i style="background:${NODATA}"></i>No estimate</li></ol>
          <h3>Nationwide: ${nat.r.toFixed(1)}%</h3>
          <ul class="group-bars">${groups.map((g) => `<li><span>${g}</span><span class="track"><i style="width:${(y.national[g].r / max) * 100}%"></i></span><b>${y.national[g].r.toFixed(1)}%</b></li>`).join('')}</ul>
          <p class="hint">50 states and DC. Latino youth can be of any race; the other groups exclude Latinos.</p>
          <h3>Highest among large counties</h3>
          <ol class="shortlist">${large.slice(0, 6).map((a) => `<li><button type="button" data-go="${a.c[0]}"><span>${esc(nameOf[a.c[0]] || a.c[0])}<span class="muted">${a.r.toFixed(1)}%</span></span></button></li>`).join('')}</ol>
          <p class="hint">Counties with at least 50,000 people aged 16 to 24 and their own estimate.</p>`,
        wire(el) {
          el.querySelectorAll('[data-go]').forEach((b) => {
            b.onclick = () => { const l = byId[b.dataset.go]; if (!l) return; move(l.getBounds(), { maxZoom: 8 }); map.once('moveend', () => l.openPopup()); };
          });
        },
        view: [[49.5, -125], [24.5, -66.5]],
      };
    },
  };
  // ---------------------------------------------------------------- projects
  const PROJECTS = [
    BORDERS,
    LABOR,
    YOUTH,
    {
      id: 'metals',
      group: 'Earth observation and supply chains',
      color: '#1e7f78',
      title: 'Metals satellite monitor',
      where: '15 sites and 5 supply regions in 8 countries',
      year: '2026',
      basemap: 'blue',
      facts: [['Made with', 'Python, Google Earth Engine'], ['Signals', 'Sentinel-1, Sentinel-2, Sentinel-5P, VIIRS, FIRMS, Dynamic World'], ['Year', '2026']],
      body: `<p>The watchlist behind my metals satellite monitor: copper, nickel, lithium, iron-ore and bauxite mines, smelters, industrial parks, brine ponds and export ports. Each site has a monitoring radius and its own set of Earth-observation signals, from smelter SO₂ to night lights at the port.</p>
             <p>The shaded boxes are supply regions where weather drives output: drought that curtails hydro-powered smelting, or rain and cyclones that stop haulage and loading.</p>`,
      note: 'I marked the approximate centers of 15 facilities and assigned each a monitoring radius. The five boxes outline regions where weather can disrupt supply. Select a site to see which signals to track. The map shows where to look, without reporting current production or sensor readings.',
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
      basemap: 'blue',
      facts: [['Made with', 'Python, Planetary Computer STAC, Earth Engine'], ['Signals', 'Sentinel-2 NDVI/EVI and SWIR, VIIRS Nightfire'], ['Year', '2026']],
      body: `<p>Areas of interest for the observation layer of my GIS-ML commodities network prototype. Copper mines and smelters are scanned for SWIR hot pixels, 10 km boxes in the corn belt for crop vigor, and the Permian Basin for gas flaring.</p>
             <p>Those signals feed a production nowcast, a trade-network model of US import concentration, and event studies such as the 2025 Grasberg disruption.</p>`,
      note: 'I mapped six mines, five smelters, three 10 km crop sampling boxes and an approximate Permian Basin outline. The project uses VIIRS Nightfire to study gas flaring. The Night Lights background is a separate annual composite and cannot identify individual flaring events.',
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
      basemap: 'blue',
      demo: true,
      facts: [['Made with', 'Python, Leaflet'], ['Demo inputs', 'Synthetic rasters at six real U.S. sites'], ['Year', '2026']],
      body: `<p>The atlas demonstrates change detection at a Permian well-pad field, Bingham Canyon and Thacker Pass, stockpile volume estimates at two coal yards and a crop-condition map across eastern Iowa and western Illinois.</p>`,
      notice: '<strong>Synthetic demo layers.</strong> The rasters are synthetic scenes placed at the real sites. They show the method working, not real ground conditions.',
      note: 'I compared pairs of simulated images to find change, summed heights above a reference surface to estimate volume and used kriging to estimate crop conditions between samples. The layers and their statistics describe the simulations. The basemap supplies geographic context only.',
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
          key = `<li><img src="${esc(v.colorbar)}" alt="NDVI anomaly color scale"></li><li><i style="background:#1baf7a"></i>High-high cluster (vigor)</li><li><i style="background:#b5651d"></i>Low-low cluster (stress)</li>`;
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
      basemap: 'blue',
      facts: [['Made with', 'Python, PyTorch (U-Net), scikit-learn'], ['Classes', 'Cropland, open-pit mine, stockpile and spoil'], ['Year', '2026']],
      body: `<p>Where the vision lab in my commodity deep learning lab cuts its image chips: copper and gold pits, iron-range stockpiles, coal mines and corn-soy farmland. Sites are split so that no test pixel sits near a training pixel.</p>
             <p>The figure compares U-Net and random-forest land-cover maps against the labels at the three test sites.</p>`,
      notice: '<strong>The figure is from a demo build</strong> on synthetic scenes. The site locations are real.',
      note: 'I split the 11 locations by site, using six for training, two for validation and three for testing. The figure compares each model’s predicted land cover with known labels on synthetic scenes. It illustrates how to check the predictions before testing on observed imagery.',
      links: [['https://github.com/n9omi/commodity-deep-learning-lab', 'commodity-deep-learning-lab on GitHub']],
      statics: [{ credit: '<a href="https://github.com/n9omi/commodity-deep-learning-lab">Commodity Deep Learning Lab</a> · Synthetic test scenes', src: 'img/dl/test-maps.jpg', thumb: 'img/dl/test-maps-thumb.jpg', caption: 'Test sites: labels vs U-Net and random-forest predictions (synthetic demo scenes)' }],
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
    ...CITY_PROJECTS,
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
      body: `<p>Spatial analysis notes I made for Box 9, “A Tale of Two Neighborhoods,” in Measure of America’s <a href="https://ssrc-static.s3.amazonaws.com/moa/A_Portrait_of_Louisiana_2020.pdf"><em>A Portrait of Louisiana 2020</em></a>. Each map shows how a tract’s racial composition, household income or housing value changed between 2013 and 2018, tracing uneven post-Katrina recovery in Tremé, the Lower Ninth Ward and the tracts around them.</p>`,
      note: 'I compared tract estimates from two five-year American Community Survey periods, 2009–2013 and 2014–2018. The seven original maps show changes by tract. The three points on the interactive locator help you find the neighborhoods. Changing its background leaves the original maps intact.',
      links: [['https://ssrc-static.s3.amazonaws.com/moa/A_Portrait_of_Louisiana_2020.pdf', 'A Portrait of Louisiana 2020 (Box 9 is on pages 110–111)']],
      statics: [
        ['white-increase', 'Increase in percent white population by tract, 2013 to 2018'],
        ['white-decrease', 'Decrease in percent white population by tract, 2013 to 2018'],
        ['black-increase', 'Increase in percent Black population by tract, 2013 to 2018'],
        ['black-decrease', 'Decrease in percent Black population by tract, 2013 to 2018'],
        ['income-increase', 'Percent increase in median household income by tract, 2013 to 2018'],
        ['income-decrease', 'Percent decrease in median household income by tract, 2013 to 2018'],
        ['house-value-change', 'Percent change in median housing unit value by tract, 2013 to 2018'],
      ].map(([f, caption]) => ({ credit: 'Naomi Luna-Tinga · U.S. Census Bureau, ACS 2013 and 2018', src: `img/nola/${f}.jpg`, thumb: `img/nola/${f}-thumb.jpg`, caption })),
      async dots() { return [{ ll: this.coord, label: 'New Orleans' }]; },
      async layers() {
        const places = [['Tremé', [29.9662, -90.0705]], ['Lower Ninth Ward', [29.9655, -90.0085]], ['French Quarter', [29.9584, -90.0644]]];
        const g = L.layerGroup(places.map(([n, ll]) => L.circleMarker(ll, { radius: 4, color: '#fff', weight: 1.5, fillColor: this.color, fillOpacity: 1, interactive: false })
          .bindTooltip(n, { permanent: true, direction: 'right', className: 'place-label', offset: [6, 0] })));
        return {
          layers: [{ name: 'Neighborhoods in Box 9', layer: g, on: true }],
          key: '<li>Open a map below to zoom into it.</li>',
          view: [[29.985, -90.12], [29.92, -89.99]],
        };
      },
    },
    {
      id: 'data2go',
      group: 'Mapping platforms I worked on',
      color: '#4d7a2a',
      title: 'Measure of America data tools',
      where: 'DATA2GO.NYC, DATA2GOHEALTH.NYC and OurHome.NYC',
      coord: [40.7128, -74.006],
      year: '2019–2020',
      basemap: 'map',
      facts: [['Role', 'Data consultant, Measure of America (Social Science Research Council)'], ['Year', '2019–2020']],
      body: `<p>Measure of America’s free, interactive map and data tools for New York City neighborhoods, which I worked on at the Social Science Research Council: <a href="https://data2go.nyc">DATA2GO.NYC</a> for well-being, <a href="https://data2gohealth.nyc">DATA2GOHEALTH.NYC</a> for health, and <a href="https://ourhome.nyc">OurHome.NYC</a> for housing and community data.</p>`,
      note: 'The point locates New York City. Open each tool to explore its neighborhood indicators. Check the geographic unit, year and source in that tool before comparing values across the three projects.',
      links: [['https://data2go.nyc', 'DATA2GO.NYC'], ['https://data2gohealth.nyc', 'DATA2GOHEALTH.NYC'], ['https://ourhome.nyc', 'OurHome.NYC']],
      async dots() { return [{ ll: this.coord, label: 'Measure of America data tools' }]; },
      async layers() {
        const m = L.circleMarker(this.coord, { radius: 7, color: '#fff', weight: 2, fillColor: this.color, fillOpacity: 1 }).bindTooltip('DATA2GO.NYC, DATA2GOHEALTH.NYC, OurHome.NYC');
        return { layers: [{ name: 'New York City', layer: m, on: true }], key: '', view: [[40.92, -74.27], [40.49, -73.68]] };
      },
    },
  ];
  const byId = Object.fromEntries(PROJECTS.map((p) => [p.id, p]));

  // ---------------------------------------------------------------- sections
  // One tab per section. Each section has its own basemap and walks through its maps as steps:
  // the text on the left scrolls, the map on the right follows the step in view.
  const SECTIONS = [
    { id: 'borders', name: 'Borders', basemap: 'boundaries', projects: ['borders'], published: '2026-12-12' },
    { id: 'labor', name: 'Labor', basemap: 'boundaries-us', projects: ['labor', 'youth'], view: [[49.5, -125], [24.5, -66.5]], published: '2026-12-12',
      title: 'Labor and inequality',
      lede: 'County maps from the American Community Survey: what people earn, who works, and which young people are neither working nor in school.' },
    { id: 'earth', name: 'Earth observation', basemap: 'blue', projects: ['metals', 'gmcn', 'atlas', 'dl'], published: '2026-12-11',
      title: 'Earth observation and supply chains',
      lede: 'Satellite watchlists for mines, smelters, ports and farmland, and the machine-learning work that reads them.' },
    { id: 'nyc', name: 'New York City', basemap: 'streets', projects: ['coned', 'suitability', 'flood', 'solar'], published: '2026-12-11',
      title: 'City government, rebuilt from public data',
      lede: 'Grid, flood and solar screens of the City’s own property, rebuilt from NYC Open Data, Con Edison and New York State sources.' },
    { id: 'moa', name: 'Measure of America', basemap: 'streets', projects: ['nola', 'data2go'], published: '2026-12-11',
      title: 'Measure of America',
      lede: 'Work from the Social Science Research Council: neighborhood change in New Orleans after Katrina, and the city data tools behind DATA2GO.NYC.' },
  ];
  PROJECTS.forEach((p) => { if (!SECTIONS.some((s) => s.projects.includes(p.id))) SECTIONS[SECTIONS.length - 1].projects.push(p.id); });
  const sectionOf = (id) => SECTIONS.find((s) => s.projects.includes(id));
  // "Published December 11, 2026": the date a tab's maps first went up, shown at the top of the tab
  const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  function publishedLine(s) {
    if (!s.published) return '';
    const [y, m, d] = s.published.split('-').map(Number);
    return `<p class="published">Published <time datetime="${s.published}">${MONTHS[m - 1]} ${d}, ${y}</time></p>`;
  }

  // ---------------------------------------------------------------- basemaps
  // FieldMaps boundaries (fieldmaps.io), read straight from their public tile archives.
  const FM = 'https://data.source.coop/fieldmaps';
  const FM_ADM0 = `${FM}/international/cc0/humanitarian/adm0-polygons/adm0_polygons.pmtiles`;
  const FM_ADM0_LINES = `${FM}/international/cc0/humanitarian/adm0-lines/adm0_lines.pmtiles`;
  const FM_ADM1_LINES = `${FM}/subnational/global/adm1-lines/adm1_lines.pmtiles`;
  const WATER = '#77b4d5', LAND = '#efefe6', FOCUS = '#ffffff', LINE = '#4f4f49';
  const FM_CREDIT = 'Boundaries &copy; <a href="https://fieldmaps.io">FieldMaps</a>, U.S. Department of State';
  function fieldmaps({ focus = null, adm1 = false, linesOnly = false, lineColor = LINE, lineMinZoom = 0 } = {}) {
    const P = window.protomapsL;
    const sources = { l0: { url: FM_ADM0_LINES, maxDataZoom: 8 } };
    if (!linesOnly) sources.a0 = { url: FM_ADM0, maxDataZoom: 8 };
    if (adm1) sources.l1 = { url: FM_ADM1_LINES, maxDataZoom: 8 };
    const rules = [];
    if (!linesOnly) {
      rules.push({ dataSource: 'a0', dataLayer: 'adm0_polygons',
        symbolizer: new P.PolygonSymbolizer({ fill: (z, f) => (focus && f.props.iso3 === focus ? FOCUS : LAND) }) });
    }
    if (adm1) {
      rules.push({ dataSource: 'l1', dataLayer: 'adm1_lines', minzoom: 2,
        symbolizer: new P.LineSymbolizer({ color: '#bdbdb0', width: (z) => (z < 4 ? 0.4 : 0.7) }) });
    }
    rules.push({ dataSource: 'l0', dataLayer: 'adm0_lines', minzoom: lineMinZoom, filter: (z, f) => f.props.line_type === 'international',
      symbolizer: new P.LineSymbolizer({ color: lineColor, width: (z) => (z < 3 ? 0.5 : z < 6 ? 0.8 : 1.2), opacity: linesOnly ? 0.75 : 1 }) });
    rules.push({ dataSource: 'l0', dataLayer: 'adm0_lines', minzoom: lineMinZoom, filter: (z, f) => f.props.line_type !== 'international',
      symbolizer: new P.LineSymbolizer({ color: lineColor, width: (z) => (z < 3 ? 0.5 : 0.9), dash: [3, 2], opacity: linesOnly ? 0.75 : 1 }) });
    return P.leafletLayer({ sources, paintRules: rules, labelRules: [], maxDataZoom: 8, attribution: '' });
  }
  const esriGray = () => L.layerGroup([
    L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Light_Gray_Base/MapServer/tile/{z}/{y}/{x}', {
      maxZoom: 16, maxNativeZoom: 16,
    }),
    L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Light_Gray_Reference/MapServer/tile/{z}/{y}/{x}', {
      maxZoom: 16, maxNativeZoom: 16, pane: 'shadowPane',
    }),
  ]);
  const imagery = window.MAP_IMAGERY;
  function imageBase(name) {
    const { url, maxNativeZoom } = imagery[name];
    const tiles = L.tileLayer(url, { maxNativeZoom, maxZoom: 19 });
    // A single missing tile shouldn't hide all the imagery. If an entire request
    // batch fails, keep the project's vectors usable and let the reader retry.
    let loaded = 0, failed = 0;
    tiles.on('loading', () => { loaded = failed = 0; });
    tiles.on('tileload', () => loaded++);
    tiles.on('tileerror', () => failed++);
    tiles.on('load', () => {
      // Leaflet finishes its fade bookkeeping after the load event returns.
      if (failed && !loaded) queueMicrotask(() => {
        if (map.hasLayer(tiles) && basemap === name) fallbackBasemap(name);
      });
    });
    return L.layerGroup([tiles, fieldmaps({
      linesOnly: true, lineColor: '#ffffff', lineMinZoom: name === 'blue' ? 3 : 0,
    })]);
  }
  const BASEMAP_MAKERS = {
    boundaries: () => fieldmaps({ adm1: true }),
    'boundaries-us': () => fieldmaps({ focus: 'USA' }),
    satellite: () => imageBase('satellite'),
    blue: () => imageBase('blue'),
    night: () => imageBase('night'),
    streets: esriGray,
  };
  const BG = { boundaries: WATER, 'boundaries-us': WATER, satellite: '#1d2a33', blue: '#102f53', night: '#0c1521', streets: '#e8e8e6' };
  const basemaps = {};
  const getBasemap = (name) => (basemaps[name] ||= BASEMAP_MAKERS[name]());

  // ---------------------------------------------------------------- map
  const mobile = window.matchMedia('(max-width: 820px)').matches;
  const map = L.map('map', { worldCopyJump: true, zoomSnap: 0.25, minZoom: 1, preferCanvas: true, attributionControl: false }).setView([20, 0], 2);
  map.createPane('pts').style.zIndex = 450;
  map.createPane('annot').style.zIndex = 460;
  if (new URLSearchParams(location.search).has('thumb')) window.__map = map; // used only to render thumbnails
  const LEAFLET = '<a href="https://leafletjs.com">Leaflet</a>';
  const credits = L.control.attribution({ position: 'bottomright', prefix: LEAFLET }).addTo(map);
  credits.getContainer().setAttribute('aria-label', 'Map credits');
  L.control.scale({ imperial: true, metric: false, maxWidth: 84, position: 'bottomleft' }).addTo(map);
  const BasemapControl = L.Control.extend({
    options: { position: 'topright' },
    onAdd() { const el = document.querySelector('.basemap'); L.DomEvent.disableClickPropagation(el); L.DomEvent.disableScrollPropagation(el); return el; },
  });
  new BasemapControl().addTo(map);

  // points scale with zoom so the citywide view isn't a carpet of dots
  const zoomFactor = (z) => Math.max(0.55, Math.min(1.9, 0.72 + (z - 10) * 0.26));
  function rescale() {
    const f = zoomFactor(map.getZoom());
    state.layers.forEach((l) => {
      if (l.scale && map.hasLayer(l.layer)) l.layer.eachLayer((m) => { if (m.options._r) m.setRadius(m.options._r * f); });
    });
  }
  map.on('zoomend', () => { rescale(); syncAnnotations(); });

  // direct annotations: the few places the reader should look first
  let annot = null, annotList = [];
  function showAnnotations(list, bounds) {
    if (annot) map.removeLayer(annot);
    annotList = list || [];
    if (bounds) annotList.forEach((a) => { if (!a.dir) a.dir = L.latLng(a.ll).lng > bounds.getWest() + 0.62 * (bounds.getEast() - bounds.getWest()) ? 'left' : 'right'; });
    annot = L.layerGroup(annotList.flatMap((a) => [
      L.circleMarker(a.ll, { pane: 'annot', radius: 11, color: '#16202a', weight: 1.3, fill: false, interactive: false }),
      L.tooltip({ permanent: true, interactive: false, direction: a.dir || 'right', offset: [a.dir === 'left' ? -13 : 13, 0], className: 'annot' })
        .setLatLng(a.ll).setContent(a.html),
    ]));
    syncAnnotations();
  }
  function syncAnnotations() {
    if (!annot) return;
    const show = annotList.length && map.getZoom() <= 13.5;
    if (show && !map.hasLayer(annot)) annot.addTo(map);
    if (!show && map.hasLayer(annot)) map.removeLayer(annot);
  }

  // Keep a separate choice per tab. Only Blue Marble follows the zoom level.
  const choices = new Map();
  const labels = { blue: 'Blue Marble', satellite: 'Satellite', boundaries: 'Boundaries', night: 'Night Lights' };
  const buttons = $('.basemap-options');
  const note = $('#basemap-note');
  // Cite the layer in view, including automatic zoom changes and service fallbacks.
  // Keep the credits in the same order after repeated switches.
  const OSM = '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap contributors</a>';
  const GRAY_CREDIT = 'Tiles &copy; <a href="https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Light_Gray_Base/MapServer">Esri</a>, HERE, Garmin, ' + OSM + ', GIS User Community';
  const SUBNATIONAL = '<a href="https://source.coop/fieldmaps/subnational">OCHA COD-AB, geoBoundaries</a>, ' + OSM;
  const backgrounds = {
    ...imagery,
    streets: { name: 'Light Gray Canvas', attribution: GRAY_CREDIT,
      description: 'Esri’s street map and place labels provide geographic context. The project data supply the locations and dates.' },
    boundaries: { name: 'Boundaries', attribution: FM_CREDIT + ', ' + SUBNATIONAL,
      description: 'FieldMaps supplies country outlines and internal administrative lines. Solid and dashed borders follow its boundary classifications.' },
    'boundaries-us': { name: 'Boundaries', attribution: FM_CREDIT,
      description: 'FieldMaps supplies the national outline. County colors show the selected measure within 2024 U.S. Census Bureau boundaries.' },
  };
  let basemap = null, lastCredit = '', sourceHTML = '';
  function updateSources(active, detail) {
    const source = backgrounds[active];
    const parts = [source.attribution];
    const borders = state.section.id === 'borders';
    if (imagery[active] && (active !== 'blue' || Math.round(map.getZoom()) >= 3 || borders)) {
      parts.push(borders ? FM_CREDIT + ', ' + SUBNATIONAL : FM_CREDIT);
    }
    if (state.section.id === 'labor') {
      parts.push('<a href="https://www.census.gov/geographies/mapping-files/time-series/geo/cartographic-boundary.html">U.S. Census Bureau · 2024 counties</a>');
    }
    const credit = parts.join(' · ');
    if (credit !== lastCredit) {
      if (lastCredit) credits.removeAttribution(lastCredit);
      credits.addAttribution(credit);
      lastCredit = credit;
    }
    const auto = detail ? 'Blue Marble switches to satellite detail at this scale. ' : '';
    const html = `<h3>Current basemap · ${source.name}</h3>
      <p>${auto}${source.description}</p><p class="source-line">${LEAFLET} · ${credit}</p>`;
    if (sourceHTML === html) return;
    sourceHTML = html;
    document.querySelectorAll('#rail .method-base').forEach((el) => { el.innerHTML = html; });
  }
  function setBasemap(name) {
    if (basemap === name) return;
    if (basemap) map.removeLayer(getBasemap(basemap));
    const layer = getBasemap(name);
    layer.addTo(map);
    if (layer.bringToBack) layer.bringToBack();
    basemap = name;
    $('#map').style.background = BG[name];
  }
  function selection() {
    const s = state.section;
    return choices.get(s.id) || s.basemap;
  }
  function applyBasemap() {
    const choice = selection();
    // Leaflet rounds fractional display zooms to the nearest integer tile level.
    const detail = choice === 'blue' && Math.round(map.getZoom()) > imagery.blue.maxNativeZoom;
    const active = detail ? 'satellite' : choice;
    for (const b of buttons.children) b.setAttribute('aria-pressed', String(b.dataset.basemap === choice));
    setBasemap(active);
    updateSources(active, detail);
    const message = detail ? 'Satellite detail · Zoom out for Blue Marble'
      : choice === 'blue' ? 'August 2004 · Zoom in for satellite detail'
      : choice === 'night' ? 'VIIRS · 2016 annual composite' : '';
    if (note.textContent !== message) note.textContent = message;
  }
  function fallbackBasemap(name) {
    const s = state.section;
    const next = name !== 'satellite' ? 'satellite' : s.id === 'earth' ? 'boundaries' : s.basemap;
    selectBasemap(next);
    note.textContent = labels[name] + ' unavailable · Try again';
  }
  function selectBasemap(id) {
    const s = state.section;
    choices.set(s.id, id);
    applyBasemap();
    const url = new URL(location.href);
    if (id === s.basemap) url.searchParams.delete('basemap');
    else url.searchParams.set('basemap', id);
    if (url.href !== location.href) history.replaceState(history.state, '', url);
  }
  function renderBasemaps(s) {
    const opts = s.id === 'earth' ? ['blue', 'satellite', 'boundaries', 'night']
      : s.id === 'borders' ? ['boundaries', 'satellite', 'blue'] : [s.basemap, 'satellite'];
    const requested = new URLSearchParams(location.search).get('basemap');
    if (!choices.size && opts.includes(requested)) choices.set(s.id, requested);
    buttons.replaceChildren(...opts.map((id) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.dataset.basemap = id;
      b.textContent = id === s.basemap && s.id !== 'earth' ? 'Map' : labels[id];
      b.addEventListener('click', () => selectBasemap(id));
      return b;
    }));
    selectBasemap(selection());
  }
  map.on('zoomend', () => { if (state.section && selection() === 'blue') applyBasemap(); });

  const move = (target, opts = {}) => {
    const pad = { padding: mobile ? [20, 20] : [48, 48], maxZoom: 13, ...opts };
    if (target instanceof L.LatLngBounds || Array.isArray(target)) {
      reduceMotion ? map.fitBounds(target, pad) : map.flyToBounds(target, { ...pad, duration: 1.1 });
    }
  };

  // ---------------------------------------------------------------- section rail
  const state = { section: null, step: null, project: null, sub: null, layers: [] };
  const built = {};   // project id (and sub) -> { built, el }
  let token = 0, observer = null, overview = null;

  function renderTabs() {
    // Power is a page of its own, not a map section; it sits right after Labor
    $('#tabs').innerHTML = SECTIONS.map((s) => `<a href="#section/${s.id}" data-section="${s.id}">${esc(s.name)}</a>` +
      (s.id === 'labor' ? '<a href="mapping-power/">Power</a>' : '')).join('');
  }
  function markTab() {
    document.querySelectorAll('#tabs a').forEach((a) => {
      if (a.dataset.section === state.section.id) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
    });
    // on phones the tabs scroll sideways; keep the current one in sight
    const cur = $('#tabs [aria-current]'), tabs = $('#tabs');
    if (cur) {
      // position within the strip itself (offsetLeft counts from the header, which includes the "Maps" label)
      const left = cur.getBoundingClientRect().left - tabs.getBoundingClientRect().left + tabs.scrollLeft;
      if (left + cur.offsetWidth > tabs.scrollLeft + tabs.clientWidth || left < tabs.scrollLeft) tabs.scrollLeft = left - 16;
    }
  }

  const stepNav = (i, n) => `<div class="stepnav">
      <button type="button" class="arrow up" data-go="${i - 1}" aria-label="Previous map"${i === 0 ? ' disabled' : ''}></button>
      <button type="button" class="arrow down" data-go="${i + 1}" aria-label="Next map"${i === n - 1 ? ' disabled' : ''}></button>
      ${i === n - 1 && n > 1 ? '<button type="button" class="totop" data-go="0">Back to top</button>' : ''}
    </div>`;

  function projectStep(p, i, n, published = '') {
    const facts = p.facts.map(([k, v]) => `<dt>${esc(k)}</dt><dd>${esc(v)}</dd>`).join('');
    const statics = p.statics ? `<h3>${p.statics.length > 1 ? `${p.statics.length} maps` : 'Figure'}</h3><div class="statics">${p.statics.map((s, j) => `
      <button type="button" class="static" data-i="${j}"><img src="${esc(s.thumb)}" alt="" loading="lazy"><span>${esc(s.caption)}</span></button>`).join('')}</div>` : '';
    const links = p.links ? `<ul class="links">${p.links.map(([h, t]) => `<li><a href="${esc(h)}" target="_blank" rel="noopener">${esc(t)}</a></li>`).join('')}</ul>` : '';
    return `<article class="step" data-id="${p.id}" data-i="${i}" id="step-${p.id}">
      <p class="kicker"><i style="background:${p.color}"></i>${esc(p.title)}</p>
      <h2>${esc(p.headline || p.title)}</h2>
      ${published}
      <p class="dek">${esc(p.dek || p.where)}</p>
      ${p.notice ? `<p class="notice">${p.notice}</p>` : ''}
      ${p.headline ? '' : `<div class="lead">${p.body}</div>`}
      ${statics}
      <div class="view-slot"></div>
      <div class="layer-slot"><p class="loading">The map loads when you reach this step</p></div>
      <details class="method"><summary>How this was made</summary>
        ${p.headline ? p.body : ''}${p.note ? `<p>${esc(p.note)}</p>` : ''}
        <dl class="facts">${facts}</dl>
        <div class="method-base">${sourceHTML}</div>
        ${links ? '<h3>Project sources</h3>' + links : ''}
      </details>
      ${stepNav(i, n)}
    </article>`;
  }

  function introStep(s, n) {
    const items = s.projects.map((id) => byId[id]).map((p, j) => `
      <li><a href="#${p.id}" data-jump="${j + 1}"><img src="img/thumbs/${p.id}.jpg" alt="" loading="lazy" width="72" height="46">
        <span><b>${esc(p.title)}</b><span>${esc(p.where)}</span></span></a></li>`).join('');
    return `<article class="step intro" data-i="0">
      <h1>${esc(s.title)}</h1>
      ${publishedLine(s)}
      <p class="lede">${esc(s.lede)}</p>
      <ol class="toc">${items}</ol>
      ${stepNav(0, n)}
    </article>`;
  }

  function renderSection(sid) {
    const s = SECTIONS.find((x) => x.id === sid) || SECTIONS[0];
    if (state.section === s) return s;
    token++;
    clearProject();
    if (observer) observer.disconnect();
    state.section = s; state.step = null; state.project = null;
    markTab();
    // Fit the full spread of supply-chain sites on narrow phones.
    map.setMinZoom(mobile && s.id === 'earth' ? 0 : 1);
    renderBasemaps(s);
    const projects = s.projects.map((id) => byId[id]);
    const withIntro = projects.length > 1;
    const n = projects.length + (withIntro ? 1 : 0);
    $('#rail').innerHTML = (withIntro ? introStep(s, n) : '') +
      projects.map((p, j) => projectStep(p, j + (withIntro ? 1 : 0), n, !withIntro && j === 0 ? publishedLine(s) : '')).join('') + '<div class="rail-end"></div>';
    const steps = [...document.querySelectorAll('#rail .step')];
    steps.forEach((el) => {
      el.addEventListener('click', (e) => {
        const nav = e.target.closest('[data-go]');
        if (nav) { e.preventDefault(); scrollToStep(steps[+nav.dataset.go]); return; }
        const jump = e.target.closest('[data-jump]');
        if (jump) { e.preventDefault(); scrollToStep(steps[+jump.dataset.jump]); return; }
        if (el !== state.step && !e.target.closest('a, button, input, select, summary, label')) scrollToStep(el);
      });
      el.querySelectorAll('.static').forEach((b) => b.addEventListener('click', () => viewer.open(byId[el.dataset.id].statics, +b.dataset.i)));
    });
    // the step crossing a line just above the middle of the window is the one on the map
    observer = new IntersectionObserver((entries) => {
      entries.forEach((en) => { if (en.isIntersecting) activate(en.target); });
    }, { rootMargin: mobile ? '-62% 0px -37% 0px' : '-42% 0px -57% 0px' });
    steps.forEach((el) => observer.observe(el));
    window.scrollTo({ top: 0 });
    activate(steps[0]);
    return s;
  }

  function scrollToStep(el, instant) {
    if (!el) return;
    el.scrollIntoView({ behavior: instant || reduceMotion ? 'auto' : 'smooth', block: 'start' });
    activate(el);
  }

  function activate(el, sub) {
    if (!el || (el === state.step && sub === undefined)) return;
    state.step = el;
    document.querySelectorAll('#rail .step').forEach((x) => x.classList.toggle('active', x === el));
    if (el.dataset.id) showProject(el.dataset.id, sub === undefined ? (el.dataset.id === state.project ? state.sub : null) : sub);
    else showOverview();
  }

  // ---------------------------------------------------------------- section overview (intro step)
  async function showOverview() {
    const my = ++token;
    clearProject();
    state.project = null;
    const s = state.section;
    const all = await Promise.all(s.projects.map(async (id) => [byId[id], await byId[id].dots().catch(() => [])]));
    if (my !== token) return;
    overview = L.featureGroup(all.flatMap(([p, dots]) => dots.map((d) => L.circleMarker(d.ll, { radius: 6, color: '#fff', weight: 1.75, fillColor: p.color, fillOpacity: 1 })
      .bindTooltip(`${esc(d.label)}<br><span style="font-weight:400">${esc(p.title)}</span>`)
      .on('click', () => scrollToStep(document.getElementById(`step-${p.id}`)))))).addTo(map);
    showAnnotations([]);
    if (s.view) move(L.latLngBounds(s.view));
    else if (overview.getLayers().length) move(overview.getBounds(), { padding: mobile && s.id === 'earth' ? [12, 60] : [60, 60], maxZoom: 11 });
  }

  // ---------------------------------------------------------------- project step
  function clearProject() {
    state.layers.forEach((l) => map.removeLayer(l.layer));
    state.layers = [];
    if (overview) { map.removeLayer(overview); overview = null; }
  }

  async function showProject(id, sub) {
    const p = byId[id];
    const my = ++token;
    clearProject();
    state.project = id; state.sub = sub || null;
    showAnnotations([]);
    const el = document.getElementById(`step-${id}`);
    const key = `${id}:${sub || ''}`;
    let b = built[key];
    if (!b) {
      const slot = $('.layer-slot', el);
      if (!slot.querySelector('.panel, .legend, .key')) slot.innerHTML = '<p class="loading">Loading the map</p>';
      let res;
      try { res = await p.layers(sub); } catch (e) {
        if (my !== token) return;
        slot.innerHTML = `<p class="notice">These layers didn’t load (${esc(e.message)}). Reload the page to try again.</p>`;
        return;
      }
      b = built[key] = { res };
      if (my !== token) return;
    }
    if (my !== token) return;
    const { res } = b;
    // the panel belongs to this project and sub-view; redraw it if another sub-view drew last
    const slot = $('.layer-slot', el);
    if (slot.dataset.key !== key) {
      slot.dataset.key = key;
      slot.innerHTML = (res.panel ? `<div class="panel">${res.panel}</div>` : '') + renderLayers(res);
      if (res.wire) res.wire($('.panel', slot));
      slot.querySelectorAll('input[data-i]').forEach((cb) => cb.addEventListener('change', () => {
        const l = state.layers[+cb.dataset.i].layer;
        cb.checked ? l.addTo(map) : map.removeLayer(l);
        rescale();
      }));
      if (p.views) {
        const views = await p.views();
        $('.view-slot', el).innerHTML = `<h3>Sites</h3><ul class="views">${views.map((v) => `
          <li><button type="button" data-sub="${esc(v.key)}" aria-current="${v.key === sub}">
            <span>${esc(v.title)}</span><span class="sector">${esc(v.sector)}</span></button></li>`).join('')}</ul>`;
        el.querySelectorAll('.views button').forEach((x) => x.addEventListener('click', () => go(p.id, x.dataset.sub)));
      }
    }
    state.layers = res.layers;
    res.layers.forEach((l, i) => {
      const cb = slot.querySelector(`input[data-i="${i}"]`);
      if (cb ? cb.checked : l.on) l.layer.addTo(map);
    });
    rescale();
    const target = res.view ? L.latLngBounds(res.view) : res.bounds && (res.bounds.getBounds ? res.bounds.getBounds() : res.bounds);
    if (target && target.isValid()) move(target, { maxZoom: sub ? 15 : 12 });
    showAnnotations(res.annotations, target && target.isValid() ? target : null);
  }

  function swatchHTML(l) {
    if (l.ramp) return `<span class="sw ramp" aria-hidden="true">${l.ramp.map(([, c]) => `<span style="background:${c}"></span>`).join('')}</span>`;
    if (!l.swatch) return '';
    const border = l.border ? `border:1.5px ${l.dashed ? 'dashed' : 'solid'} ${l.border};` : '';
    return `<span class="sw${l.dot ? ' dot' : ''}" aria-hidden="true" style="background:${l.swatch};${border}"></span>`;
  }

  function renderLayers(res) {
    const rows = res.layers.map((l, i) => [l, i]).filter(([l]) => l.listed !== false).map(([l, i]) => `
      <li><label><input type="checkbox" ${l.on ? 'checked' : ''} data-i="${i}">${swatchHTML(l)}<span>${esc(l.name)}</span></label>
      ${l.ramp ? `<ol class="ramp-labels" aria-label="${esc(l.name)}">${l.ramp.map(([t, c]) => `<li><i style="background:${c}"></i>${esc(t)}</li>`).join('')}</ol>` : ''}</li>`).join('');
    const toggles = rows ? `<h3>Map layers</h3><ul class="legend">${rows}</ul>` : '';
    const key = res.key ? `<h3>Key</h3><ul class="key">${res.key}</ul>` : '';
    return toggles + key;
  }

  // ---------------------------------------------------------------- routing
  // #coned opens a map's step, #atlas:site a sub-view, #section/nyc a section
  function go(id, sub) {
    const h = `#${id}${sub ? ':' + sub : ''}`;
    if (location.hash === h) route(); else location.hash = h;
  }
  function route() {
    const h = decodeURIComponent(location.hash.slice(1));
    if (!h || h.startsWith('section/')) { renderSection(h.slice(8) || SECTIONS[0].id); return; }
    const [id, sub] = h.split(':');
    const s = sectionOf(id);
    if (!s) { renderSection(SECTIONS[0].id); return; }
    renderSection(s.id);
    const el = document.getElementById(`step-${id}`);
    requestAnimationFrame(() => {
      el.scrollIntoView({ behavior: 'auto', block: 'start' });
      activate(el, sub || null);
    });
  }
  window.addEventListener('hashchange', route);
  // ---------------------------------------------------------------- static map viewer
  const viewer = (() => {
    const dlg = $('#viewer');
    let vmap = null, overlay = null, items = [], idx = 0;
    let figureCredit = null;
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
      if (!vmap) {
        vmap = L.map('viewer-map', { crs: L.CRS.Simple, zoomSnap: 0.25, minZoom: -4, maxZoom: 3, attributionControl: false });
        figureCredit = L.control.attribution({ position: 'bottomright', prefix: LEAFLET }).addTo(vmap);
      }
      figureCredit.setPrefix([LEAFLET, list[0].credit].filter(Boolean).join(' · '));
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
  renderTabs();
  route();
  window.addEventListener('resize', () => map.invalidateSize());
})();
