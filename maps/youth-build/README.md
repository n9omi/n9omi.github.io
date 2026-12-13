# Disconnected youth map: build

`build.py` remakes the youth disconnection map from Measure of America's
[*A Decade Undone*](https://ssrc-static.s3.amazonaws.com/moa/ADecadeUndone.pdf) (2020)
for every US county, from the American Community Survey 2020–2024 5-year Public Use
Microdata Sample (PUMS). It writes `maps/data/youth/youth.json`; the map draws it on the
county boundaries in `maps/data/labor/counties.json`.

```sh
python3 build.py /tmp/pums path/to/geo   # geo holds cb_2024_us_county_20m.zip
```

It downloads each state's person file in turn (about 2.3 GB in all), reads it in blocks,
keeps people aged 16 to 24 and deletes the download. Needs `pyarrow`, `pandas`, `numpy`
and `geopandas`. Progress is saved in `puma_sums.json`, so a stopped run picks up where it left off.

## Definition

Disconnected youth are people aged 16 to 24 who are neither working nor in school:
not enrolled in the past three months (`SCH = 1`) and unemployed or out of the labor
force (`ESR` 3 or 6). Members of the armed forces count as working; people in group
quarters are included.

## From microdata areas to counties

PUMS identifies Public Use Microdata Areas (PUMAs) of at least 100,000 people, not
counties. Using the Census 2020 tract-to-PUMA relationship file, counties and PUMAs that
share any territory are joined into one area (connected components of the county–PUMA
graph). A county holding only whole PUMAs is its own area, so big-city counties get their
own estimate; rural counties that share a PUMA are pooled and share one rate. This
gives 1,030 areas for 3,222 counties, 448 of them single counties. Connecticut's tracts
are matched to its 2022 planning regions by tract code.

Rates use the person weight `PWGTP`; 90% margins of error use the 80 replicate weights
(successive difference replication: SE² = 4/80 · Σ(rᵢ − r)²).
