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

  // ---------------------------------------------------------------- projects
  const PROJECTS = [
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
    map: L.tileLayer('https://{s}.basemaps.cartocdn.com/light_all/{z}/{x}/{y}{r}.png', {
      subdomains: 'abcd', maxZoom: 19,
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors &copy; <a href="https://carto.com/attributions">CARTO</a>',
    }),
    satellite: L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}', {
      maxZoom: 19, attribution: 'Imagery &copy; Esri, Maxar, Earthstar Geographics',
    }),
  };
  const map = L.map('map', { worldCopyJump: true, zoomSnap: 0.25, minZoom: 1 }).setView([20, 0], 2);
  let basemap = null, userPickedBasemap = false;
  function setBasemap(name) {
    if (basemap === name) return;
    if (basemap) map.removeLayer(BASEMAPS[basemap]);
    BASEMAPS[name].addTo(map).bringToBack();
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
    $('.layer-slot', detail).innerHTML = renderLayers(built);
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
