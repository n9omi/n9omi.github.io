# City government maps: build

These scripts rebuild the four NYC maps on the gallery page (Con Ed constrained areas, capital-project
site suitability, flood exposure, solar suitability) from public data only. They write to `../data/city/`.

```bash
pip install geopandas pyogrio requests openpyxl
python fetch.py              # Con Ed networks, PLUTO, COLP, boundaries, DAC, flood maps -> raw/
python fetch_footprints.py   # building footprints for every city-owned lot -> raw/
python flood.py              # flood exposure per lot + web flood layers
python process.py            # everything else + properties.json, stats.json
```

## Sources

| Layer | Source |
| --- | --- |
| Network capacity | Con Edison `CECONY_NetworkLCSD_Prod` (ArcGIS FeatureServer), capacity ranges as of September 17, 2026 |
| City-owned property | City Owned and Leased Property (COLP), NYC Open Data `fn4k-qyk2`, records with ownership code C |
| Lot attributes | PLUTO 26v3, NYC Open Data `64uk-42ks` |
| Building footprints | NYC Open Data `5zhs-2jue` |
| Disadvantaged communities | NYS Final Disadvantaged Communities (2023), data.ny.gov `2e6c-s6fp` |
| Coastal flooding | 2015 Preliminary FIRM (`yjk7-iq8y`), 2080s 100-year floodplain (`ek8y-fsqz`) |
| Stormwater flooding | DEP NYC Stormwater Flood Maps (`9i7c-xyvv`): moderate storm with 2050 sea level rise, extreme storm with 2080 sea level rise |
| Land area | Borough Boundaries (`gthc-hcne`) |

## Definitions

- **Unit:** a city-owned tax lot (BBL). COLP has 14,894 city-owned records on 13,080 distinct lots.
- **Constrained network:** Con Edison capacity range of 0 to 24.99 MW. Westchester networks are left out.
- **Room for storage:** at least 2,500 sq ft of lot area outside building footprints, on a lot that is not
  parkland, a garden, a road, rail or waterfront. A first screen, not a siting study.
- **Flood exposure:** a lot is exposed when any of its building footprints (or its COLP point if it has no
  buildings) touches the zone. PLUTO's lot-level 2015 PFIRM flag is added for large lots. Each lot is tagged
  with its most immediate exposure: today's 1% floodplain, today's 0.2% floodplain, the 2080s 100-year
  floodplain, stormwater flooding in the moderate 2050 storm, then the extreme 2080 storm.
- **Suitability score:** computed in the browser from grid fit (capacity range), flood safety, size (roof
  area for solar, floor area for electrification) and disadvantaged-community status, with user weights.
  Buildings leased to private tenants are left out.
- **Rooftop solar:** roofs of 2,500 sq ft or more, not landmarks or in historic districts; capacity assumes
  half the roof is usable at about 10 W per sq ft of panel.
- **Canopy or storage lots:** parking or no-use lots of 10,000 sq ft or more that are not parkland.
