# Mapping Power: build

`build.py` builds every layer of the Mapping Power page (`../mapping-power/`) from public sources and
writes it to `../mapping-power/data/`, with a `manifest.json` that records each source file's URL,
retrieval time, SHA-256, row counts, rejects and license review.

```bash
pip install geopandas pandas openpyxl
python build.py           # everything
python build.py prices    # prices only: what the weekday refresh runs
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
| Transmission lines | not published: the source checks weren't completed | |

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

Boundaries: 62 counties, valid and non-empty; counties add up to the state's area (EPSG:5070);
counties are simplified together as one coverage, and the state outline is their union, checked
against the Census state polygon.

## Licenses

NYISO's legal notice grants no license to site content and bars republishing its images; it doesn't
address market data. The page republishes numeric prices (facts) with attribution and links to the
source files, and reproduces no NYISO images or maps. Census and EIA data are U.S. government works in
the public domain.
