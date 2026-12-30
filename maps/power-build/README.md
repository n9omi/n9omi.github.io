# Mapping Power: build

`build.py` builds every layer of the Mapping Power page (`../mapping-power/`) from public sources and
writes it to `../mapping-power/data/`, with a `manifest.json` that records each source file's URL,
retrieval time, SHA-256, row counts, rejects and license review.

```bash
pip install geopandas pandas openpyxl
python build.py           # everything
python build.py prices    # prices only: what the weekday refresh runs
python build.py lines     # transmission lines and substations only
python make_sample.py     # the QA fixture for ?s=sample (J $62, A $44 at 14:00, one gap)
```

Downloads are cached in `raw/` (not committed). Outputs are staged in `stage/` and only moved into
`../mapping-power/data/` once every check has passed, so a failed check leaves the last good release
in place.

## Sources

| Layer | Source | File |
| --- | --- | --- |
| Day-ahead zonal prices | [NYISO P-2A](https://mis.nyiso.com/public/P-2Alist.htm), Day-Ahead Market LBMP - Zonal | the latest complete month's corrected archive `YYYYMM01damlbmp_zone_csv.zip`, plus the current month's archive for days up to today |
| Zone label points | `zones.csv`: a reviewed lookup of zone letter, NYISO name and PTID, with one hand-placed point per zone and the reason for its placement | placed against NYISO's NYCA load zone map ([Power Systems Fundamentals](https://www.nyiso.com/documents/20142/3037451/1-Power-Systems-Fundamentals.pdf/eb28fc43-0ed2-f4f4-6ca5-503a118082a3), slide 6) |
| State outline and counties | [Census Bureau cartographic boundaries, 2025, 1:500,000](https://www2.census.gov/geo/tiger/GENZ2025/shp/) | `cb_2025_us_state_500k.zip`, `cb_2025_us_county_500k.zip` |
| Power plants | [EIA-860](https://www.eia.gov/electricity/data/eia860/), final 2025 data (released September 10, 2026) | `eia8602025.zip`: `2___Plant_Y2025.xlsx`, `3_1_Generator_Y2025.xlsx` |
| Project records | `projects_src.json`: dated records, each claim with a dated source | PSC Case 24-T-0446 and the NYISO Board decision of June 13, 2023 |
| Transmission lines and substations | [OpenStreetMap](https://www.openstreetmap.org/copyright) through the [Overpass API](https://wiki.openstreetmap.org/wiki/Overpass_API); voltage bands and colours after [Open Infrastructure Map](https://github.com/openinframap/openinframap) | `osm_power_ny.json`: `power=line`, `power=cable` and `power=substation` with a voltage tag, in a box around New York |

## Checks

Prices:

- Columns must match NYISO's header exactly. PTIDs are matched to the reviewed A–K lookup; the four
  external proxy buses (H Q, NPX, O H, PJM) are counted and left out; any other new identifier stops
  that day until it is reviewed.
- Time stamps are hour-beginning Eastern prevailing time with no offset (NYISO's HTML version of the
  report labels the same columns `00:00 EST` to `23:00 EST`). On the fall-back day the repeated 1 a.m.
  hour comes twice; source order decides EDT then EST. A time that doesn't exist, or a repeat outside
  that hour, stops the partition.
- Each day must have 23, 24 or 25 unique UTC hours per zone, the number the calendar says, and 253, 264
  or 275 zonal rows. No duplicate (zone, UTC hour) keys and no non-finite values.
- The latest day is checked value by value against NYISO's HTML report.
- NYISO publishes congestion with the sign it subtracts: LBMP = energy + losses − congestion. This was
  checked on the data (energy = LBMP − losses + congestion is the same in every zone each hour). The raw
  columns are kept as published.

Plants:

- New York generators with status OP, deduplicated on (plant code, generator ID), summed by plant;
  the plant sums must equal the filtered generator total.
- Coordinates must not look reversed and must fall in New York, or within about 10 km of the outline
  (waterfront), or be listed in `shoreline_review.csv` after a manual look (South Fork Wind, offshore).
- `county_fips` is set only when the point falls in exactly one county whose name matches EIA's.
- Plants are not assigned to market zones: a label point can't do that, and EIA's RTO location field
  is free text.

Lines:

- Kept: ways that touch the New York outline and whose highest voltage is 100 kV or more. OSM tags
  voltage in volts, one value per circuit; a non-numeric tag is rejected and counted, and values under
  1 kV are counted apart as possible unit mistakes.
- HVDC is a line whose frequency tag is 0, as in Open Infrastructure Map's style.
- A kept line is cut off 0.25 degrees beyond the outline. Lengths are route kilometres (a double-circuit
  line counts once), measured before simplifying.
- The answer must be complete (no Overpass remark, more than 10,000 ways in the box) and every voltage
  band New York uses must have lines.
- Substations: highest voltage 100 kV or more, plotted at the centre of the mapped outline.
- OSM is mapped by volunteers. It is not a utility or NYISO record, and the page says so.

Boundaries: 62 counties, valid and non-empty; counties add up to the state's area (EPSG:5070);
counties are simplified together as one coverage, and the state outline is their union, checked
against the Census state polygon.

## Licenses

NYISO's legal notice grants no license to site content and bars republishing its images; it doesn't
address market data. The page republishes numeric prices (facts) with attribution and links to the
source files, and reproduces no NYISO images or maps. Census and EIA data are U.S. government works in
the public domain. OpenStreetMap data is © OpenStreetMap contributors under the Open Database License;
`lines.geojson` and `substations.geojson` are extracts of it and stay under that license. Open
Infrastructure Map's code is BSD-3-Clause and its map design CC BY 4.0; only its voltage colour bands
are reused, with credit.
