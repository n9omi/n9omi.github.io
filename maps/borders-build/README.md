# Contested borders and commodity supply: build

These scripts build the contested-borders map on the gallery page from public data. They write to
`../data/borders/`.

```bash
pip install geopandas duckdb requests
python fetch.py   # FieldMaps boundaries (read in place with DuckDB) and the USGS data release -> raw/
python build.py   # simplified layers, supply shares, chokepoint flows -> ../data/borders/
```

## Sources

| Layer | Source |
| --- | --- |
| Disputed areas and lines | [FieldMaps International](https://source.coop/fieldmaps/international), CC0 collection, disaggregated view: admin-0 polygons, lines and points built from the U.S. Department of State's Large Scale International Boundaries (LSIB, February 24, 2025) and State Department World Polygons |
| Hotspot regions | [FieldMaps Subnational](https://source.coop/fieldmaps/subnational) admin-1 polygons (ODbL), built from the OCHA COD-AB source for each country |
| Mineral production | USGS, *Mineral Commodity Summaries 2026* data release, `MCS2026_Commodities_Data.csv` ([doi:10.5066/P1WKQ63T](https://doi.org/10.5066/P1WKQ63T)), 2025 world mine (or primary) production by country |
| Chokepoint flows | EIA, *Short-Term Energy Outlook* global energy security data, November 2026 (released November 16, 2026), tables 2 to 10, typed into `eia_chokepoints.csv` |
| Hotspot and chokepoint notes | `hotspots.json` and `chokepoints.json`, each with its sources |

## Definitions

- **Disputed area:** every area the LSIB-based layer marks *Undetermined* (50), plus Western Sahara and the
  Falkland Islands (Malvinas), the two non-self-governing territories with a recorded sovereignty dispute.
  Areas under 3,000 km² also get a ring marker so they show at world scale.
- **Contested line:** any LSIB line that is not an ordinary international boundary, plus the edges of
  disputed areas. Lines are grouped from their LSIB labels: armistice, ceasefire and provisional lines
  (including demilitarized zones and UNDOF lines), claim lines, other lines of separation (administrative
  lines, special administrative regions, autonomous regions, base areas), and edges of disputed areas.
- **Hotspot:** a producing region (admin-1 units) that sits on a contested or fragile border, chosen by hand.
  Essequibo is drawn from Guyana's regions west of the Essequibo River, so its outline is approximate.
- **Share of world output:** a country's 2025 production divided by the sum of every listed country plus
  "Other countries". Figures USGS withholds (W) are left out and named on the page.
- **HHI:** the Herfindahl-Hirschman index of those shares across listed countries, times 10,000. "Other
  countries" is not split, so the HHI is a lower bound. Above 1,800 counts as highly concentrated under the
  2023 US Merger Guidelines.
- **Chokepoint change:** total oil flow in 3Q26 against 4Q25. Circles are sized by the 4Q25 flow.

## Licenses

`areas.geojson` and `lines.geojson` derive from FieldMaps' CC0 collection. `hotspots.geojson` derives from
FieldMaps Subnational and is under the ODbL. USGS and EIA data are public domain.
Boundaries show the U.S. Government's LSIB, not a judgement on any claim.
