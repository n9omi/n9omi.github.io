"""Build the county data for the labor inequality map and the state table on /labor/.

Inputs (download first; see README.md in this folder):
  ACS 2024 5-year table-based summary files: acsdt5y2024-{b19083,b23025,b20017,b20002,c17002}.dat
  Census cartographic boundaries 2024, 1:20m: cb_2024_us_county_20m.zip, cb_2024_us_state_20m.zip
  Felten, Raj and Seamans AI exposure appendix: AIOE_DataAppendix.xlsx

    python3 build.py ACS_DIR GEO_DIR AIOE_XLSX
Writes maps/data/labor/counties.json, maps/data/labor/states.json and labor/acs_states.json.
"""
import json
import math
import pathlib
import sys

import geopandas as gpd
import openpyxl
from shapely.geometry import mapping

ROOT = pathlib.Path(__file__).resolve().parents[2]
acs_dir, geo_dir, aioe = (pathlib.Path(p) for p in sys.argv[1:4])


def read_table(name):
    """GEO_ID -> {column: float or None} for one ACS summary-file table."""
    out = {}
    with open(acs_dir / f"acsdt5y2024-{name}.dat", encoding="utf-8") as f:
        head = f.readline().rstrip("\n").split("|")
        for line in f:
            parts = line.rstrip("\n").split("|")
            gid = parts[0]
            if not (gid.startswith("0500000US") or gid.startswith("0400000US") or gid.startswith("0100000US")):
                continue
            row = {}
            for k, v in zip(head[1:], parts[1:]):
                try:
                    x = float(v)
                except ValueError:
                    x = None
                # Census writes nine-digit negative codes where a value can't be shown
                row[k] = None if x is None or x <= -100000000 else x
            out[gid] = row
    return out


T = {t: read_table(t) for t in ("b19083", "b23025", "b20017", "b20002", "c17002")}


def prop(x, mx, y, my):
    """Proportion x/y in percent, with its 90% margin of error (ACS handbook formula)."""
    if None in (x, y, mx, my) or y == 0:
        return None, None
    p = x / y
    rad = mx * mx - p * p * my * my
    if rad < 0:  # handbook: fall back to the ratio formula
        rad = mx * mx + p * p * my * my
    return round(100 * p, 1), round(100 * math.sqrt(rad) / y, 1)


def ratio(x, mx, y, my):
    if None in (x, y, mx, my) or y == 0:
        return None, None
    r = x / y
    return round(100 * r, 1), round(100 * math.sqrt(mx * mx + r * r * my * my) / y, 1)


def measures(gid):
    g, e, s, m, c = (T[t].get(gid, {}) for t in ("b19083", "b23025", "b20017", "b20002", "c17002"))
    u, um = prop(e.get("B23025_E005"), e.get("B23025_M005"), e.get("B23025_E003"), e.get("B23025_M003"))
    lf, lfm = prop(e.get("B23025_E002"), e.get("B23025_M002"), e.get("B23025_E001"), e.get("B23025_M001"))
    w, wm = ratio(s.get("B20017_E006"), s.get("B20017_M006"), s.get("B20017_E003"), s.get("B20017_M003"))
    pov_x = None if None in (c.get("C17002_E002"), c.get("C17002_E003")) else c["C17002_E002"] + c["C17002_E003"]
    pov_mx = None if None in (c.get("C17002_M002"), c.get("C17002_M003")) else math.hypot(c["C17002_M002"], c["C17002_M003"])
    p, pm = prop(pov_x, pov_mx, c.get("C17002_E001"), c.get("C17002_M001"))
    return {
        "g": g.get("B19083_E001"), "gm": g.get("B19083_M001"),
        "u": u, "um": um, "lf": lf, "lfm": lfm,
        "e": m.get("B20002_E001"), "em": m.get("B20002_M001"),
        "w": w, "wm": wm, "p": p, "pm": pm,
    }


# Felten, Raj and Seamans (2021), Appendix C: AI geographic exposure by county FIPS (2019 counties)
wb = openpyxl.load_workbook(aioe, read_only=True)
aige = {}
for fips, _, score in list(wb["Appendix C"].iter_rows(values_only=True))[1:]:
    if fips is not None and score is not None and int(fips) % 1000:
        aige[f"{int(fips):05d}"] = round(float(score), 3)

states = gpd.read_file(f"zip://{geo_dir / 'cb_2024_us_state_20m.zip'}")
abbr = dict(zip(states.STATEFP, states.STUSPS))
counties = gpd.read_file(f"zip://{geo_dir / 'cb_2024_us_county_20m.zip'}")


def rounded(geom, nd=3):
    def r(coords):
        if isinstance(coords[0], (int, float)):
            return [round(coords[0], nd), round(coords[1], nd)]
        return [r(c) for c in coords]
    m = mapping(geom)
    return {"type": m["type"], "coordinates": r(m["coordinates"])}


feats = []
for _, row in counties.iterrows():
    fips = row.GEOID
    props = {"id": fips, "n": f"{row.NAMELSAD}, {abbr.get(row.STATEFP, '')}"}
    props.update({k: v for k, v in measures("0500000US" + fips).items() if v is not None})
    if fips in aige:
        props["ai"] = aige[fips]
    feats.append({"type": "Feature", "properties": props,
                  "geometry": rounded(row.geometry.simplify(0.004, preserve_topology=True))})

out = ROOT / "maps" / "data" / "labor"
out.mkdir(parents=True, exist_ok=True)
(out / "counties.json").write_text(json.dumps({"type": "FeatureCollection", "features": feats}, separators=(",", ":")))

# state outlines as lines, for context over the counties
lines = states.boundary.simplify(0.004)
(out / "states.json").write_text(json.dumps({"type": "FeatureCollection", "features": [
    {"type": "Feature", "properties": {"s": s}, "geometry": rounded(g)} for s, g in zip(states.STUSPS, lines)]},
    separators=(",", ":")))

# state table for the Labor page
rows = []
for _, st in states.sort_values("NAME").iterrows():
    m = measures("0400000US" + st.STATEFP)
    rows.append({"st": st.STUSPS, "name": st.NAME, **m})
us = {"st": "US", "name": "United States", **measures("0100000US")}
(ROOT / "labor").mkdir(exist_ok=True)
(ROOT / "labor" / "acs_states.json").write_text(json.dumps({"source": "ACS 2024 5-year estimates (2020–2024)", "us": us, "states": rows},
                                                         separators=(",", ":")))
have = sum(1 for f in feats if "g" in f["properties"])
print(f"{len(feats)} counties ({have} with ACS data, {sum(1 for f in feats if 'ai' in f['properties'])} with AI exposure); {len(rows)} states")
