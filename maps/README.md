# Maps

An interactive index of maps I've made, served at <https://n9omi.github.io/maps/>.

The page has one tab per section (Borders, Labor, Earth observation, New York City, Measure of
America), each with a default basemap. Within a tab, the text on the left scrolls through the maps
as steps and the map on the right follows the step in view, drawing its layers (sites, monitoring
radii, choropleths, raster overlays) or opening static maps in a zoomable viewer. Each map has a
shareable link, for example `#nola`, `#atlas:change-permian_tx` or `#borders:kachin`, and each
tab one like `#section/labor`. One tab links to a page of its own: Power
(`mapping-power/`, right after Labor), an interactive New York electricity atlas. The notes on
methods behind the maps are their own section of the site, Geoinformatics (`/geoinformatics/`);
`gis/` and `gis/research-notes/` only redirect there.

## What's here

| Project | What's on the map | Source |
| --- | --- | --- |
| Disconnected youth by county | Share of 16–24-year-olds neither working nor in school, remaking Measure of America's *A Decade Undone* map | ACS 2020–2024 PUMS, see `youth-build/` |
| Labor inequality by county | Women's earnings as a share of men's, Gini index, unemployment, participation, earnings, poverty and AI exposure for every county | ACS 2024 5-year and Felten, Raj and Seamans AIGE, see `labor-build/` |
| Con Ed constrained areas and city property | City-owned lots in Con Edison networks with under 25 MW available, screened for storage room and disadvantaged communities | Public-data rebuild, see `city-build/` |
| Capital-project site suitability | City-owned buildings scored on grid fit, flood safety, size and equity, with adjustable weights | Public-data rebuild, see `city-build/` |
| Flood exposure of city property | FEMA, sea level rise and DEP stormwater flood zones against city-owned lots | Public-data rebuild, see `city-build/` |
| Solar suitability of city property | Recount of the Comptroller's city-owned land figures and a rooftop and canopy screen | Public-data rebuild, see `city-build/` |
| Metals satellite monitor | 15 mine, smelter, port and brine sites with monitoring radii, plus 5 weather-exposed supply regions | [metals-satellite-monitor](https://github.com/n9omi/metals-satellite-monitor) `config/sites.yaml` |
| GIS-ML commodities network | Copper mine and smelter AOIs, corn-belt boxes, Permian Basin outline | [GIS-ML-Commodities-Network](https://github.com/n9omi/GIS-ML-Commodities-Network) `config/aois/` |
| Commodity geospatial atlas | Change detection, lidar stockpile and kriged NDVI layers at six US sites (synthetic demo build) | [commodity-geospatial-atlas](https://github.com/n9omi/commodity-geospatial-atlas) `docs/layers/` |
| Land-cover segmentation sites | 11 image-chip sites and the U-Net test-map figure (synthetic demo build) | [commodity-deep-learning-lab](https://github.com/n9omi/commodity-deep-learning-lab) |
| Contested borders and commodity supply | 52 disputed areas and their lines (LSIB via FieldMaps), 7 producing regions on contested borders, oil and LNG flows through 8 sea routes, and 2025 output shares for 16 minerals | Public-data build, see `borders-build/` |
| Gentrification after Katrina | Seven New Orleans census-tract maps, 2013 vs 2018 ACS | Spatial analysis notes for *A Portrait of Louisiana 2020* (Measure of America) |
| Power (its own page, `mapping-power/`) | NYISO day-ahead prices for zones A to K by hour, two-zone comparison with an hourly chart and tables; operating power plants sized by nameplate MW; the Propel NY Energy project record | NYISO P-2A, EIA-860 (final 2025), Census 2025 cartographic boundaries, PSC Case 24-T-0446; see `power-build/` |
| Measure of America data tools | Links to DATA2GO.NYC, DATA2GOHEALTH.NYC and OurHome.NYC | <https://data2go.nyc>, <https://data2gohealth.nyc>, <https://ourhome.nyc> |

## Files

- `index.html`, `maps.css`, `maps.js`: the page. Every project is one entry in the `PROJECTS` array in `maps.js`.
- `data/`: GeoJSON and JSON layers copied from the repositories above; `data/city/` is built by `city-build/` and `data/borders/` by `borders-build/`.
- `img/`: static maps and raster overlays.
- `mapping-power/`: the Power page (`index.html`, `power.css`, `power.js`), its data release in `mapping-power/data/` (with `manifest.json`) and a QA fixture in `mapping-power/test/` (open the page with `?s=sample`). Built by `power-build/build.py`; prices refresh each weekday.
- `assets/`: Leaflet 1.9.4, protomaps-leaflet 5.1.0 and MapLibre GL JS 5.24.2 (all BSD-3-Clause), self-hosted. Text is set in Helvetica from the reader's system (Arial where Helvetica is missing).

## Adding a map

1. Put its GeoJSON in `data/` or its images in `img/<project>/`.
2. Add an entry to `PROJECTS` in `maps.js` with `id`, `group`, `color`, `title`, `where`, `body`,
   `facts`, a `dots()` function for the overview, and either a `layers()` function, a `statics`
   list of images, or both.
3. Add its `id` to a section in `SECTIONS`.

## Basemaps

- Borders and Labor: [FieldMaps](https://fieldmaps.io) boundaries, read from their public
  PMTiles on Source Cooperative (country polygons and lines, CC0, U.S. Department of State; Borders
  also draws FieldMaps' first-level subnational lines, ODbL, from OCHA COD-AB, geoBoundaries and OpenStreetMap).
- [Earth observation](https://n9omi.github.io/maps/#section/earth) opens with NASA Blue Marble
  (August 2004, MODIS, shaded relief and bathymetry). FieldMaps country lines appear from tile
  level 3. From tile level 9, the map switches to Esri World Imagery for local detail. Zooming
  back out restores Blue Marble. Borders also offers [Blue Marble](https://n9omi.github.io/maps/?basemap=blue#section/borders).
- Earth observation also offers Satellite, Boundaries and [Night Lights](https://n9omi.github.io/maps/?basemap=night#section/earth).
  These selections stay fixed through zoom changes. Each tab remembers its own choice while the
  page is open. A link with a basemap query parameter opens that view directly.
- Power keeps its county map by default. Both the statewide map and its downstate inset can
  switch together to [Satellite](https://n9omi.github.io/maps/mapping-power/?basemap=satellite)
  or [Night Lights](https://n9omi.github.io/maps/mapping-power/?basemap=night).
- New York City and Measure of America: Esri World Light Gray Canvas, for streets and place names.

The shared `basemaps.js` file defines the tile URLs, maximum native zoom and credits.
[NASA Earth Observatory](https://science.nasa.gov/earth/earth-observatory/) imagery comes from
[NASA GIBS](https://nasa-gibs.github.io/gibs-api-docs/) in Web Mercator. Night Lights uses
the 2016 annual VIIRS Black Marble composite. It shows outdoor illumination. Electricity
demand, prices and current conditions require independent observations. Esri imagery dates
vary by location. Switching backgrounds leaves the research layers and their dates intact.

The lower-right attribution and **How this was made** reflect the active basemap, including
automatic switches to satellite detail or a fallback. The gallery uses Leaflet. Mapping Power
uses MapLibre GL JS with one credit line for its state map and inset. Add a `credit` to each
new group of static figures so the zoom viewer identifies the original figure.
