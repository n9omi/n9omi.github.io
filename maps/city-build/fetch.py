"""Download the public layers for the city-government maps into raw/.

Sources
- Con Edison network load-capacity layer (ArcGIS FeatureServer, public)
- NYC Open Data: PLUTO, COLP, Community Districts, Borough Boundaries, building footprints,
  2015 Preliminary FIRM, 2080s 100-year floodplain, DEP Stormwater Flood Maps
- NY State Open Data: Final Disadvantaged Communities (2023)
"""
import json
import sys
import time
from pathlib import Path

import requests

RAW = Path(__file__).parent / "raw"
RAW.mkdir(exist_ok=True)
S = requests.Session()
NYC = "https://data.cityofnewyork.us"


def get(url, params=None, tries=4, **kw):
    for i in range(tries):
        try:
            r = S.get(url, params=params, timeout=300, **kw)
            r.raise_for_status()
            return r
        except Exception as e:  # noqa: BLE001
            if i == tries - 1:
                raise
            print("  retry", i + 1, e, file=sys.stderr)
            time.sleep(3 * (i + 1))


def save(name, obj):
    (RAW / name).write_text(json.dumps(obj))
    n = len(obj["features"]) if isinstance(obj, dict) and "features" in obj else len(obj)
    print(f"{name}: {n} records")


def soda_all(dataset, select=None, where=None, page=50000, domain=NYC):
    rows, off = [], 0
    while True:
        p = {"$limit": page, "$offset": off, "$order": ":id"}
        if select:
            p["$select"] = select
        if where:
            p["$where"] = where
        chunk = get(f"{domain}/resource/{dataset}.json", p).json()
        rows += chunk
        if len(chunk) < page:
            return rows
        off += page


def soda_geojson(dataset, where=None, domain=NYC, page=5000):
    feats, off = [], 0
    while True:
        p = {"$limit": page, "$offset": off, "$order": ":id"}
        if where:
            p["$where"] = where
        chunk = get(f"{domain}/resource/{dataset}.geojson", p).json()["features"]
        feats += chunk
        if len(chunk) < page:
            return {"type": "FeatureCollection", "features": feats}
        off += page


step = sys.argv[1] if len(sys.argv) > 1 else "all"

if step in ("all", "coned"):
    url = "https://services.arcgis.com/ciPnsNFi1JLWVjva/ArcGIS/rest/services/CECONY_NetworkLCSD_Prod/FeatureServer/0/query"
    g = get(url, {"where": "1=1", "outFields": "*", "outSR": 4326, "f": "geojson"}).json()
    save("coned_networks.geojson", g)

if step in ("all", "pluto"):
    # every lot, attributes only (for citywide land-area totals and owner types)
    cols = ("bbl,borough,cd,address,ownertype,ownername,landuse,bldgclass,lotarea,bldgarea,numbldgs,numfloors,"
            "histdist,landmark,firm07_flag,pfirm15_flag,latitude,longitude,version")
    rows = soda_all("64uk-42ks", select=cols)
    save("pluto_all.json", rows)

if step in ("all", "colp"):
    save("colp.json", soda_all("fn4k-qyk2"))

if step in ("all", "bounds"):
    save("community_districts.geojson", soda_geojson("5crt-au7u"))
    save("boroughs.geojson", soda_geojson("gthc-hcne"))

if step in ("all", "dac"):
    save("dac_nyc.geojson", soda_geojson("2e6c-s6fp", where="nyc_region='NYC'", domain="https://data.ny.gov"))

if step in ("all", "flood"):
    save("pfirm2015.geojson", soda_geojson("yjk7-iq8y", page=2000))
    save("slr_2080s_100yr.geojson", soda_geojson("ek8y-fsqz", page=500))
    r = get(f"{NYC}/api/views/9i7c-xyvv/files/" + json.loads(get(f"{NYC}/api/views/9i7c-xyvv.json").text)["blobId"],
            stream=True)
    with open(RAW / "stormwater.zip", "wb") as f:
        for b in r.iter_content(1 << 20):
            f.write(b)
    print("stormwater.zip", (RAW / "stormwater.zip").stat().st_size)
