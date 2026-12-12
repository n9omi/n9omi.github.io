"""Building footprints (outline, roof area, height) for every city-owned BBL in COLP, by base_bbl."""
import json, time, requests
from pathlib import Path
RAW = Path(__file__).parent / "raw"
colp = json.loads((RAW / "colp.json").read_text())
bbls = sorted({str(int(float(r["bbl"]))) for r in colp if r.get("bbl") and r.get("non_city_ownership") == "C"})
print(len(bbls), "city-owned BBLs")
S = requests.Session(); out = []
for i in range(0, len(bbls), 200):
    chunk = bbls[i:i + 200]
    where = "base_bbl in(" + ",".join(f"'{b}'" for b in chunk) + ")"
    for t in range(4):
        try:
            r = S.get("https://data.cityofnewyork.us/resource/5zhs-2jue.json",
                      params={"$select": "bin,base_bbl,shape_area,height_roof,the_geom",
                              "$where": where, "$limit": 50000}, timeout=120)
            r.raise_for_status(); out += r.json(); break
        except Exception as e:
            print("retry", e); time.sleep(3 * (t + 1))
    if i % 2000 == 0: print(i, len(out), flush=True)
(RAW / "footprints_city_geom.json").write_text(json.dumps(out)); print("footprints:", len(out))
