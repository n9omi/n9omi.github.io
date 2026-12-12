"""Download the public inputs for the contested-borders map into raw/.

Sources
- FieldMaps International (CC0 collection): admin-0 lines, label points and the polygons of every
  area the U.S. Department of State's LSIB leaves undetermined, read in place from Source Cooperative
  with DuckDB so only the needed row groups are fetched
- FieldMaps Subnational (ODbL): admin-1 polygons for the countries that hold a hotspot
- USGS Mineral Commodity Summaries 2026 data release (ScienceBase, public domain)

EIA chokepoint volumes are typed in eia_chokepoints.csv from the published tables, since EIA serves them
as HTML rather than as a file.
"""
import json
import sys
import time
from pathlib import Path

import duckdb
import requests

HERE = Path(__file__).parent
RAW = HERE / "raw"
RAW.mkdir(exist_ok=True)

FM_INTL = "https://data.source.coop/fieldmaps/international/cc0"
FM_SUB = "https://data.source.coop/fieldmaps/subnational/iso3"
USGS_CSV = ("https://www.sciencebase.gov/catalog/file/get/69837e43b66b01367d7ec7c7"
            "?f=__disk__d3%2Fac%2F84%2Fd3ac8466552946c5e8caa2c2c6338d9e1aff655d")

# Areas drawn as disputed: everything LSIB marks Undetermined, plus the two non-self-governing
# territories whose sovereignty is in dispute (Western Sahara, Falklands/Malvinas).
EXTRA_AREAS = ["ESH", "FLK"]


def get(url, tries=4):
    for i in range(tries):
        try:
            r = requests.get(url, timeout=300)
            r.raise_for_status()
            return r
        except Exception as e:  # noqa: BLE001
            if i == tries - 1:
                raise
            print("  retry", i + 1, e, file=sys.stderr)
            time.sleep(3 * (i + 1))


def main():
    con = duckdb.connect()
    con.sql("INSTALL httpfs; LOAD httpfs; INSTALL spatial; LOAD spatial;")

    # Lines and points are small enough to copy whole.
    for view, kind in [("disaggregated", "lines"), ("disaggregated", "points"), ("humanitarian", "points")]:
        out = RAW / f"intl_{view}_{kind}.parquet"
        out.write_bytes(get(f"{FM_INTL}/{view}/adm0-{kind}/adm0_{kind}.parquet").content)
        print(f"{out.name}: {out.stat().st_size / 1e6:.1f} MB")

    # Polygons: one area per row group, so a filtered read only pulls the disputed areas.
    pts = f"{RAW / 'intl_disaggregated_points.parquet'}"
    codes = [r[0] for r in con.sql(
        f"SELECT adm0_src FROM '{pts}' WHERE status_nm = 'Undetermined' OR adm0_src IN {tuple(EXTRA_AREAS)}").fetchall()]
    q = (f"SELECT * FROM '{FM_INTL}/disaggregated/adm0-polygons/adm0_polygons.parquet' "
         f"WHERE adm0_src IN ({', '.join(repr(c) for c in codes)})")
    con.sql(f"COPY ({q}) TO '{RAW / 'intl_disputed_polygons.parquet'}' (FORMAT parquet)")
    print(f"intl_disputed_polygons.parquet: {len(codes)} areas")

    # Admin-1 polygons for the hotspot countries.
    cfg = json.loads((HERE / "hotspots.json").read_text())
    isos = sorted({h["adm1"]["iso3"] for h in cfg if "adm1" in h})
    for iso in isos:
        out = RAW / f"adm1_{iso}.parquet"
        con.sql(f"COPY (SELECT adm0_pcode, adm1_pcode, adm1_name, geometry FROM "
                f"'{FM_SUB}/{iso}/adm1_polygons.parquet') TO '{out}' (FORMAT parquet)")
        n = con.execute(f"SELECT count(*) FROM '{out}'").fetchall()[0][0]
        print(f"{out.name}: {n} regions")

    out = RAW / "MCS2026_Commodities_Data.csv"
    out.write_bytes(get(USGS_CSV).content)
    print(f"{out.name}: {out.stat().st_size / 1e6:.1f} MB")


if __name__ == "__main__":
    main()
