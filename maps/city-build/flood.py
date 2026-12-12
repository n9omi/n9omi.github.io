"""Flood exposure of city-owned lots, done layer by layer to keep memory low.

Exposure geometry per lot = its building footprints (union) where it has any, else the COLP point.
Writes raw/flood_hits.json and the simplified web flood layers.
"""
import gc
import json
import resource
from pathlib import Path

import geopandas as gpd
import pandas as pd
import pyogrio
import shapely
from shapely.geometry import Point

RAW = Path(__file__).parent / "raw"
OUT = Path(__file__).resolve().parent.parent / "data" / "city"
OUT.mkdir(parents=True, exist_ok=True)
SP, WGS = "EPSG:2263", "EPSG:4326"


def mem():
    return f"{resource.getrusage(resource.RUSAGE_SELF).ru_maxrss / 1024:.0f} MB"


colp = pd.DataFrame(json.loads((RAW / "colp.json").read_text()))
colp = colp[colp["non_city_ownership"] == "C"]
colp["bbl"] = colp["bbl"].astype(float).astype("int64").astype(str)
pts = colp.groupby("bbl")[["longitude", "latitude"]].first().astype(float)
pts_g = gpd.GeoSeries([Point(x, y) for x, y in pts.values], index=pts.index, crs=WGS).to_crs(SP)

fp_rows = json.loads((RAW / "footprints_city_geom.json").read_text())
fp = gpd.GeoDataFrame({"bbl": [str(int(float(r["base_bbl"]))) for r in fp_rows]},
                      geometry=[shapely.geometry.shape(r["the_geom"]) if r.get("the_geom") else None for r in fp_rows],
                      crs=WGS).dropna(subset=["geometry"]).to_crs(SP)
fpu = fp.dissolve(by="bbl").geometry
expo_geom = [fpu.get(b, p) for b, p in zip(pts_g.index, pts_g.values)]
bbls = list(pts_g.index)
tree = shapely.STRtree(expo_geom)
print("lots", len(bbls), mem())


def hits_from(pieces):
    """pieces: iterable of valid 2D polygons -> set of bbls whose exposure geometry intersects."""
    out = set()
    for poly in pieces:
        idx = tree.query(poly, predicate="intersects")
        out.update(bbls[i] for i in idx)
    return out


def pieces_of(geoms):
    for geom in geoms:
        if geom is None or geom.is_empty:
            continue
        geom = shapely.force_2d(geom)
        for p in getattr(geom, "geoms", [geom]):
            if not p.is_valid:
                p = p.buffer(0)
            if not p.is_empty:
                yield p


def web_layer(pieces, name, label, tol):
    simp = [p.simplify(tol, preserve_topology=True) for p in pieces]
    simp = [p for p in simp if not p.is_empty and p.area > 4000]  # drop specks under ~50x50 ft
    gs = gpd.GeoSeries(simp, crs=SP).to_crs(WGS)
    merged = shapely.union_all(gs.values) if len(gs) < 20000 else shapely.MultiPolygon([p for g in gs for p in getattr(g, 'geoms', [g])])
    gpd.GeoDataFrame({"k": [label]}, geometry=[merged], crs=WGS).to_file(OUT / name, driver="GeoJSON", COORDINATE_PRECISION=5)
    print(" ", name, round((OUT / name).stat().st_size / 1e6, 2), "MB", mem())


hits = {}

# 2015 Preliminary FIRM
pf = gpd.read_file(RAW / "pfirm2015.geojson").to_crs(SP)
for key, mask, label in (("pf1", pf["fld_zone"].isin(["AE", "VE", "A", "AO"]), "1% annual chance floodplain (2015 PFIRM)"),
                         ("pf02", pf["fld_zone"].str.contains("0.2 PCT", na=False), "0.2% annual chance floodplain (2015 PFIRM)")):
    pcs = list(pieces_of(pf.loc[mask, "geometry"]))
    hits[key] = hits_from(pcs)
    print(key, len(pcs), "pieces", len(hits[key]), "lots", mem())
    web_layer(pcs, f"flood_{key}.geojson", label, 25)
    del pcs; gc.collect()
del pf; gc.collect()

# PLUTO's own lot-level PFIRM flag catches large lots whose point/footprints miss the zone
pl = pd.DataFrame(json.loads((RAW / "pluto_all.json").read_text()))
pl = pl[pl.get("pfirm15_flag").astype(str) == "1"] if "pfirm15_flag" in pl else pl.iloc[0:0]
pl_flag = {str(int(float(b))) for b in pl["bbl"]}
hits["pf1_pluto"] = pl_flag & set(bbls)
print("pluto pfirm15 flag among city lots:", len(hits["pf1_pluto"]))
del pl; gc.collect()

# 2080s 100-year floodplain (sea level rise)
slr = gpd.read_file(RAW / "slr_2080s_100yr.geojson").to_crs(SP)
pcs = list(pieces_of(slr.geometry))
hits["slr2080"] = hits_from(pcs)
print("slr2080", len(pcs), len(hits["slr2080"]), mem())
web_layer(pcs, "flood_slr2080.geojson", "2080s 100-year floodplain (sea level rise)", 25)
del slr, pcs; gc.collect()

# DEP stormwater flood maps
storm_dir = RAW / "storm" / "NYCFloodStormwaterFloodMaps"
for key, pat in (("sw2050", "Moderate_Flood_2_13_per_hr_with_2050"), ("sw2080", "Extreme_Flood_3_66_inches_per_hr_with_2080")):
    gdb = next(storm_dir.rglob(f"*{pat}*.gdb"))
    layer = pyogrio.list_layers(gdb)[0][0]
    s = gpd.read_file(gdb, layer=layer)
    print(key, list(s["Flooding_Category"]), mem())
    hits[key] = set()
    for cat, geom in zip(s["Flooding_Category"].astype(str), s.geometry):
        if cat == "3":  # 3 = future high tides (tidal, not stormwater ponding)
            continue
        pcs = list(pieces_of([geom]))
        h = hits_from(pcs)
        hits[key] |= h
        hits[f"{key}:{cat}"] = h
        print("  ", cat, len(pcs), "pieces", len(h), "lots", mem())
        if key == "sw2050":
            slug, label = {"1": ("nuisance", "Nuisance flooding, 4 in to 1 ft"), "2": ("deep", "Deep and contiguous flooding, 1 ft or more")}[cat]
            web_layer(pcs, f"flood_storm2050_{slug}.geojson", label, 15)
        del pcs; gc.collect()
    del s; gc.collect()

(RAW / "flood_hits.json").write_text(json.dumps({k: sorted(v) for k, v in hits.items()}))
print({k: len(v) for k, v in hits.items()}, mem())
