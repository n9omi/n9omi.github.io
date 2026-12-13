# Labor inequality map: build

`build.py` turns American Community Survey county estimates and Census boundaries into
`maps/data/labor/counties.json` and `states.json`, and writes the state table that
`/labor/` reads (`labor/acs_states.json`).

## Inputs

```sh
mkdir -p acs geo
base=https://www2.census.gov/programs-surveys/acs/summary_file/2024/table-based-SF/data/5YRData
for t in b19083 b23025 b20017 b20002 c17002; do curl -O --output-dir acs "$base/acsdt5y2024-$t.dat"; done
curl -O --output-dir geo https://www2.census.gov/geo/tiger/GENZ2024/shp/cb_2024_us_county_20m.zip
curl -O --output-dir geo https://www2.census.gov/geo/tiger/GENZ2024/shp/cb_2024_us_state_20m.zip
git clone --depth 1 https://github.com/AIOE-Data/AIOE   # AIOE_DataAppendix.xlsx
python3 build.py acs geo AIOE/AIOE_DataAppendix.xlsx
```

Needs `geopandas` and `openpyxl`. The ACS 5-year estimates come out each December; change
`2024` in the file names (and in `build.py`) to update.

## Measures

| Field | Measure | Table |
| --- | --- | --- |
| `w` | Women's median earnings as % of men's, full-time year-round workers | B20017 (006 ÷ 003) |
| `g` | Gini index of household income | B19083 |
| `u` | Unemployment rate | B23025 (005 ÷ 003) |
| `lf` | Labor force participation rate | B23025 (002 ÷ 001) |
| `e` | Median earnings, all workers with earnings | B20002 |
| `p` | Poverty rate | C17002 ((002 + 003) ÷ 001) |
| `ai` | AI Geographic Exposure (Felten, Raj and Seamans 2021) | Appendix C |

Fields ending in `m` are 90% margins of error, using the Census Bureau's formulas for
proportions, ratios and sums.
