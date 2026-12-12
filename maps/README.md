# Maps

An interactive index of maps I've made, served at <https://n9omi.github.io/maps/>.

The left panel lists each map project; the map shows every place they cover. Opening a project
draws its layers (sites, monitoring radii, areas of interest, raster overlays) or opens its static
maps in a zoomable viewer. Each project has a shareable link, for example `#nola` or
`#atlas:change-permian_tx`.

## What's here

| Project | What's on the map | Source |
| --- | --- | --- |
| Metals satellite monitor | 15 mine, smelter, port and brine sites with monitoring radii, plus 5 weather-exposed supply regions | [metals-satellite-monitor](https://github.com/n9omi/metals-satellite-monitor) `config/sites.yaml` |
| GIS-ML commodities network | Copper mine and smelter AOIs, corn-belt boxes, Permian Basin outline | [GIS-ML-Commodities-Network](https://github.com/n9omi/GIS-ML-Commodities-Network) `config/aois/` |
| Commodity geospatial atlas | Change detection, lidar stockpile and kriged NDVI layers at six US sites (synthetic demo build) | [commodity-geospatial-atlas](https://github.com/n9omi/commodity-geospatial-atlas) `docs/layers/` |
| Land-cover segmentation sites | 11 image-chip sites and the U-Net test-map figure (synthetic demo build) | [commodity-deep-learning-lab](https://github.com/n9omi/commodity-deep-learning-lab) |
| Gentrification after Katrina | Seven New Orleans census-tract maps, 2013 vs 2018 ACS | Spatial analysis notes for *A Portrait of Louisiana 2020* (Measure of America) |
| DATA2GO.NYC | Link to the platform | <https://data2go.nyc> |

## Files

- `index.html`, `maps.css`, `maps.js`: the page. Every project is one entry in the `PROJECTS` array in `maps.js`.
- `data/`: GeoJSON and JSON layers copied from the repositories above.
- `img/`: static maps and raster overlays.
- `assets/`: Leaflet 1.9.4 and the Archivo font (SIL Open Font License), both self-hosted.

## Adding a map

1. Put its GeoJSON in `data/` or its images in `img/<project>/`.
2. Add an entry to `PROJECTS` in `maps.js` with `id`, `group`, `color`, `title`, `where`, `body`,
   `facts`, a `dots()` function for the overview, and either a `layers()` function, a `statics`
   list of images, or both.

Basemaps: CARTO Positron (© OpenStreetMap contributors, © CARTO) and Esri World Imagery.
