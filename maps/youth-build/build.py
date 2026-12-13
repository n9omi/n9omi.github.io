"""Youth disconnection by county from ACS 2020–2024 5-year microdata (PUMS).

Disconnected youth, as Measure of America defines them: people 16 to 24 who are
neither working nor in school. In PUMS terms: AGEP 16–24, not enrolled in the
last three months (SCH = 1), and unemployed or out of the labor force
(ESR = 3 or 6). Members of the armed forces count as working.

PUMS identifies Public Use Microdata Areas (PUMAs), not counties. Where a county
holds one or more whole PUMAs the estimate is the county's own; where a PUMA
spans several counties, those counties are pooled into one area and share an
estimate. Margins of error use the 80 replicate weights (successive difference
replication).

    python3 build.py WORKDIR GEO_DIR
WORKDIR holds downloads (each state's zip is deleted after it is read);
GEO_DIR has cb_2024_us_county_20m.zip. Writes maps/data/youth/youth.json.
"""
import io
import json
import math
import pathlib
import re
import sys
import time
import urllib.request
import zipfile
from collections import defaultdict

import numpy as np
import pyarrow.csv as pc

ROOT = pathlib.Path(__file__).resolve().parents[2]
work, geo = pathlib.Path(sys.argv[1]), pathlib.Path(sys.argv[2])
work.mkdir(parents=True, exist_ok=True)
BASE = "https://www2.census.gov/programs-surveys/acs/data/pums/2024/5-Year/"
REPS = [f"PWGTP{i}" for i in range(1, 81)]
COLS = ["STATE", "PUMA", "AGEP", "SCH", "ESR", "SEX", "HISP", "RAC1P", "PWGTP"] + REPS


def fetch(url, dest):
    for attempt in range(4):
        try:
            with urllib.request.urlopen(url, timeout=600) as r, open(dest, "wb") as f:
                while chunk := r.read(1 << 20):
                    f.write(chunk)
            return dest
        except Exception as e:
            err = e
            time.sleep(10 * (attempt + 1))
    raise RuntimeError(f"{url}: {err}")


def se(est, reps):
    return math.sqrt(4 / 80 * float(np.sum((np.asarray(reps) - est) ** 2)))


# ---------------------------------------------------------------- microdata
listing = urllib.request.urlopen(BASE, timeout=60).read().decode()
states = sorted(set(re.findall(r'href="(csv_p[a-z]{2})\.zip"', listing)) - {"csv_pus"})
puma = {}                       # (st, puma) -> [N, D, N reps (80), D reps (80)]
nat = defaultdict(lambda: np.zeros(162))  # group -> [N, D, N reps, D reps]
partial = work / "puma_sums.json"
if partial.exists():
    saved = json.loads(partial.read_text())
    puma = {tuple(k.split("-")): np.array(v) for k, v in saved["puma"].items()}
    for k, v in saved["nat"].items():
        nat[k] = np.array(v)
    done = set(saved["done"])
else:
    done = set()

def add_batch(df, national):
    disc = ((df.SCH == 1) & df.ESR.isin([3, 6])).to_numpy()
    W = df[["PWGTP"] + REPS].to_numpy(dtype=np.float64)
    for (st, pm), idx in df.groupby(["STATE", "PUMA"]).indices.items():
        w = W[idx]
        n = w.sum(axis=0)
        d = w[disc[idx]].sum(axis=0)
        k = (f"{int(st):02d}", f"{int(pm):05d}")
        v = np.concatenate([[n[0], d[0]], n[1:], d[1:]])
        puma[k] = puma[k] + v if k in puma else v
    if national:  # national figures: 50 states and DC
        race = np.where(df.HISP != 1, "Latino", df.RAC1P.map({1: "White", 2: "Black", 3: "Native American", 4: "Native American",
                                                              5: "Native American", 6: "Asian"}).fillna("Other"))
        groups = {"All": np.ones(len(df), bool), "Women": (df.SEX == 2).to_numpy(), "Men": (df.SEX == 1).to_numpy()}
        for r in ("Native American", "Black", "Latino", "White", "Asian"):
            groups[r] = race == r
        for g, m in groups.items():
            n = W[m].sum(axis=0)
            d = W[m & disc].sum(axis=0)
            nat[g] += np.concatenate([[n[0], d[0]], n[1:], d[1:]])


for s in states:
    if s in done:
        continue
    t0 = time.time()
    z = fetch(BASE + s + ".zip", work / (s + ".zip"))
    rows = 0
    with zipfile.ZipFile(z) as zf:
        name = [n for n in zf.namelist() if n.endswith(".csv")][0]
        with zf.open(name) as f:
            # stream in blocks so the largest states fit in memory
            reader = pc.open_csv(f, read_options=pc.ReadOptions(block_size=32 << 20),
                                 convert_options=pc.ConvertOptions(include_columns=COLS))
            for batch in reader:
                df = batch.to_pandas()
                df = df[(df.AGEP >= 16) & (df.AGEP <= 24)]
                rows += len(df)
                add_batch(df, s != "csv_ppr")
    z.unlink()
    done.add(s)
    partial.write_text(json.dumps({"puma": {"-".join(k): v.tolist() for k, v in puma.items()},
                                   "nat": {k: v.tolist() for k, v in nat.items()}, "done": sorted(done)}))
    print(f"{s}: {rows:,} youth records, {time.time() - t0:.0f}s", flush=True)

# ---------------------------------------------------------------- PUMA <-> county
rel = work / "tract_puma.txt"
if not rel.exists():
    fetch("https://www2.census.gov/geo/docs/maps-data/data/rel2020/2020_Census_Tract_to_2020_PUMA.txt", rel)
links = set()
for line in rel.read_text(encoding="utf-8-sig").splitlines()[1:]:
    st, co, tr, pm = line.split(",")
    if st != "09":
        links.add((st + co, (st, pm)))

# Connecticut's counties became planning regions in 2022, after the 2020
# relationship file. Tract codes stayed the same, so look each tract up in the
# 2024 tract boundaries to find its planning region.
import geopandas as gpd  # noqa: E402
ct = work / "cb_2024_09_tract_500k.zip"
if not ct.exists():
    fetch("https://www2.census.gov/geo/tiger/GENZ2024/shp/cb_2024_09_tract_500k.zip", ct)
region_of = dict(zip(*gpd.read_file(f"zip://{ct}", ignore_geometry=True)[["TRACTCE", "COUNTYFP"]].T.values))
unmatched = 0
for line in rel.read_text(encoding="utf-8-sig").splitlines()[1:]:
    st, co, tr, pm = line.split(",")
    if st == "09":
        if tr in region_of:
            links.add(("09" + region_of[tr], (st, pm)))
        else:
            unmatched += 1
print("Connecticut tracts without a 2024 match:", unmatched)
counties = gpd.read_file(f"zip://{geo / 'cb_2024_us_county_20m.zip'}", ignore_geometry=True)

# connected components: counties and PUMAs that share any territory
parent = {}


def find(x):
    parent.setdefault(x, x)
    while parent[x] != x:
        parent[x] = parent[parent[x]]
        x = parent[x]
    return x


for c, p in links:
    parent[find(("c", c))] = find(("p", p))
comp_c, comp_p = defaultdict(set), defaultdict(set)
for c, p in links:
    comp_c[find(("c", c))].add(c)
    comp_p[find(("c", c))].add(p)

names = dict(zip(counties.GEOID, counties.NAMELSAD))
areas, county_area, missing = [], {}, 0
for root, cs in comp_c.items():
    ps = [p for p in comp_p[root] if p in puma]
    if not ps:
        missing += 1
        continue
    tot = np.sum([puma[p] for p in ps], axis=0)
    n, d, nr, dr = tot[0], tot[1], tot[2:82], tot[82:]
    rate = d / n
    rm = 1.645 * se(rate, dr / nr)
    i = len(areas)
    areas.append({"r": round(100 * rate, 1), "m": round(100 * rm, 1), "y": round(n), "d": round(d),
                  "c": sorted(cs), "p": len(ps)})
    for c in cs:
        county_area[c] = i

out = {}
for g, v in nat.items():
    n, d, nr, dr = v[0], v[1], v[2:82], v[82:]
    out[g] = {"r": round(100 * d / n, 1), "m": round(164.5 * se(d / n, dr / nr), 1), "y": round(n), "d": round(d)}

dest = ROOT / "maps" / "data" / "youth"
dest.mkdir(parents=True, exist_ok=True)
(dest / "youth.json").write_text(json.dumps({
    "source": "ACS 2020–2024 5-year Public Use Microdata Sample",
    "national": out, "areas": areas, "county": county_area,
    "names": {c: names.get(c, c) for c in county_area},
}, separators=(",", ":")))
sizes = [len(a["c"]) for a in areas]
print(f"{len(areas)} areas for {len(county_area)} counties; {sum(1 for s in sizes if s == 1)} single-county; "
      f"largest pools {sorted(sizes)[-5:]}; components without PUMS data: {missing}")
print(json.dumps(out))
