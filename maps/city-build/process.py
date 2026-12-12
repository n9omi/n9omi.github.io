"""Build the four city-government map layers from public data.

Unit of analysis: a city-owned tax lot (BBL) in COLP with ownership code C.
Outputs go to OUT (the maps site's data/city folder).
"""
import json
import re
from collections import Counter
from pathlib import Path

import geopandas as gpd
import numpy as np
import pandas as pd
import shapely
from shapely.geometry import Point

RAW = Path(__file__).parent / "raw"
OUT = Path(__file__).resolve().parent.parent / "data" / "city"
OUT.mkdir(parents=True, exist_ok=True)
SP = "EPSG:2263"  # NY State Plane Long Island, feet
WGS = "EPSG:4326"
stats = {}

# ------------------------------------------------------------------ COLP -> lots
colp = pd.DataFrame(json.loads((RAW / "colp.json").read_text()))
colp["bbl"] = colp["bbl"].astype(float).astype("int64").astype(str)
own = colp[colp["non_city_ownership"] == "C"].copy()
stats["colp_records_city_owned"] = int(len(own))
stats["colp_records_all"] = int(len(colp))
for c in ("latitude", "longitude"):
    own[c] = own[c].astype(float)

PARKLIKE = re.compile(r"\bPARK\b|PARK STRIP|NATURAL AREA|WETLAND|GARDEN|PLAYGROUND|PLAYING FIELD|SITTING AREA|MALL/TRIANGLE|"
                      r"OPEN SPACE|CEMETERY|BEACH|GOLF|ROAD/HIGHWAY|RAIL LINE|TRANSIT WAY|WATERFRONT|MARINA|PIER|"
                      r"BRIDGE|TUNNEL|ZOO|BOTANICAL", re.I)
PARKING = re.compile(r"PARKING", re.I)


def first(s):
    s = s.dropna()
    return s.iloc[0] if len(s) else None


lots = own.groupby("bbl").agg(
    n_records=("bbl", "size"),
    name=("parcel_name", first),
    address=("address", first),
    agency=("agency", lambda s: ", ".join(sorted(set(s.dropna())))),
    uses=("use_type", lambda s: "; ".join(sorted(set(s.dropna())))),
    category=("category_code", lambda s: min(s.dropna().astype(int)) if s.notna().any() else None),
    excat=("excatdesc", first),
    cd=("cd", first),
    lat=("latitude", first),
    lon=("longitude", first),
).reset_index()
stats["city_owned_lots"] = int(len(lots))

# ------------------------------------------------------------------ PLUTO join
pl = pd.DataFrame(json.loads((RAW / "pluto_all.json").read_text()))
pl["bbl"] = pl["bbl"].astype(float).astype("int64").astype(str)
for c in ("lotarea", "bldgarea", "numfloors", "numbldgs"):
    pl[c] = pd.to_numeric(pl[c], errors="coerce").fillna(0)
stats["pluto_version"] = str(pl["version"].dropna().iloc[0])
stats["pluto_lots_all"] = int(len(pl))
stats["pluto_lotarea_all_sqft"] = float(pl["lotarea"].sum())
stats["pluto_ownertype_C_lots"] = int((pl["ownertype"] == "C").sum())
stats["pluto_ownertype_C_lotarea_sqft"] = float(pl.loc[pl["ownertype"] == "C", "lotarea"].sum())
keep = ["bbl", "borough", "lotarea", "bldgarea", "numfloors", "numbldgs", "landmark", "histdist", "pfirm15_flag", "ownertype"]
lots = lots.merge(pl[keep], on="bbl", how="left")
stats["lots_matched_to_pluto"] = int(lots["lotarea"].notna().sum())
lots["lotarea"] = lots["lotarea"].fillna(0)
lots["bldgarea"] = lots["bldgarea"].fillna(0)

# ------------------------------------------------------------------ footprints
fp_rows = json.loads((RAW / "footprints_city_geom.json").read_text())
fp = gpd.GeoDataFrame(
    [{"bbl": str(int(float(r["base_bbl"]))), "roof": float(r.get("shape_area") or 0),
      "height": float(r.get("height_roof") or 0)} for r in fp_rows],
    geometry=[shapely.geometry.shape(r["the_geom"]) if r.get("the_geom") else None for r in fp_rows], crs=WGS,
).dropna(subset=["geometry"]).to_crs(SP)
roof = fp.groupby("bbl").agg(roof_sqft=("roof", "sum"), n_bldg=("roof", "size"), max_h=("height", "max")).reset_index()
lots = lots.merge(roof, on="bbl", how="left")
lots["roof_sqft"] = lots["roof_sqft"].fillna(0)
lots["n_bldg"] = lots["n_bldg"].fillna(0).astype(int)
# where no footprint matched, estimate the footprint from PLUTO floor area / floors
est = np.where(lots["numfloors"].fillna(0) > 0, lots["bldgarea"] / lots["numfloors"].replace(0, np.nan), 0)
lots["footprint_sqft"] = np.where(lots["roof_sqft"] > 0, lots["roof_sqft"], np.nan_to_num(est))
lots["open_sqft"] = (lots["lotarea"] - lots["footprint_sqft"]).clip(lower=0)
lots["has_building"] = (lots["roof_sqft"] > 0) | (lots["bldgarea"] > 0)
lots["parklike"] = lots["uses"].fillna("").str.contains(PARKLIKE) | (lots["agency"] == "PARKS")
lots["parking"] = lots["uses"].fillna("").str.contains(PARKING)
lots["no_use"] = lots["category"] == 3
lots["tenant"] = (lots["excat"] == "LEASED OUT TO PRIVATE TENANT") | lots["uses"].fillna("").str.contains("IN USE-TENANTED")

g = gpd.GeoDataFrame(lots, geometry=[Point(xy) for xy in zip(lots["lon"], lots["lat"])], crs=WGS).to_crs(SP)
g["expo_geom"] = None

# ------------------------------------------------------------------ Con Ed networks
net = gpd.read_file(RAW / "coned_networks.geojson").to_crs(SP)
stats["coned_networks_all"] = int(len(net))
net = net[net["BOROUGH"] != "Westchester"].copy()
net["geometry"] = net.geometry.make_valid()
stats["coned_networks_nyc"] = int(len(net))
cap_date = pd.to_datetime(net["CapacityRangeDate"].dropna().iloc[0], unit="ms").date().isoformat()
stats["coned_capacity_date"] = cap_date
net["constrained"] = net["CapacityRange"] == "0-24.99"
stats["coned_constrained_nyc"] = int(net["constrained"].sum())
j = gpd.sjoin(g[["bbl", "geometry"]], net[["NETWORK", "BOROUGH", "CapacityRange", "constrained", "geometry"]],
              how="left", predicate="within").drop_duplicates("bbl")
g = g.merge(j[["bbl", "NETWORK", "CapacityRange", "constrained"]], on="bbl", how="left")
g["constrained"] = g["constrained"].fillna(False).astype(bool)

# ------------------------------------------------------------------ DAC
dac = gpd.read_file(RAW / "dac_nyc.geojson").to_crs(SP)
dac = dac[dac["dac_designation"].str.contains("Designated", na=False) & ~dac["dac_designation"].str.contains("Not", na=False)]
stats["dac_tracts_nyc"] = int(len(dac))
jd = gpd.sjoin(g[["bbl", "geometry"]], dac[["geoid", "geometry"]], how="left", predicate="within").drop_duplicates("bbl")
g["dac"] = g["bbl"].map(jd.set_index("bbl")["geoid"].notna())

# ------------------------------------------------------------------ flood (computed by flood.py)
H = {k: set(v) for k, v in json.loads((RAW / "flood_hits.json").read_text()).items()}
h_pf1 = H["pf1"] | H["pf1_pluto"]


def flood_class(b):
    if b in h_pf1:
        return 1   # today's 1% annual chance floodplain (2015 PFIRM)
    if b in H["pf02"]:
        return 2   # today's 0.2% floodplain
    if b in H["slr2080"]:
        return 3   # inside the 2080s 100-year floodplain
    if b in H["sw2050"]:
        return 4   # stormwater flooding, moderate storm with 2050 sea level rise
    if b in H["sw2080"]:
        return 5   # stormwater flooding only in the extreme storm with 2080 sea level rise
    return 0


g["flood"] = g["bbl"].map(flood_class)
g["sw50"] = g["bbl"].isin(H["sw2050"])
g = g.drop(columns=["expo_geom"])

# ------------------------------------------------------------------ flags and scores inputs
g["storage_room"] = (g["open_sqft"] >= 2500) & ~g["parklike"]
g["roof_ok"] = g["roof_sqft"] >= 2500
g["heritage"] = g["landmark"].notna() | g["histdist"].notna()
g["rooftop_candidate"] = g["roof_ok"] & ~g["heritage"]
g["canopy_candidate"] = (g["parking"] | g["no_use"]) & (g["lotarea"] >= 10000) & ~g["parklike"]
W_PER_SQFT = 0.5 * 10  # 50% of roof usable at ~10 W per sq ft of panel
g["rooftop_kw"] = np.where(g["rooftop_candidate"], g["roof_sqft"] * W_PER_SQFT / 1000, 0)
HEAD = {"0-24.99": 0, "25-49.99": 1, "50-99.99": 2, "> 100": 3}
g["headroom"] = g["CapacityRange"].map(HEAD)  # NaN = outside Con Ed networks

# ------------------------------------------------------------------ stats
land = gpd.read_file(RAW / "boroughs.geojson").to_crs(SP)
stats["nyc_land_area_sqft"] = float(land.geometry.area.sum())
stats["city_owned_lotarea_sqft"] = float(g["lotarea"].sum())
stats["city_owned_share_of_land_pct"] = round(100 * stats["city_owned_lotarea_sqft"] / stats["nyc_land_area_sqft"], 1)
airports = g["bbl"].isin(["4142600001", "4009260001"])  # JFK and LaGuardia lots
stats["airports_lotarea_sqft"] = float(g.loc[airports, "lotarea"].sum())
stats["city_owned_share_of_land_ex_airports_pct"] = round(100 * (stats["city_owned_lotarea_sqft"] - stats["airports_lotarea_sqft"]) / stats["nyc_land_area_sqft"], 1)
stats["city_owned_share_of_lotarea_pct"] = round(100 * stats["city_owned_lotarea_sqft"] / stats["pluto_lotarea_all_sqft"], 1)

con = g[g["constrained"]]
stats["con"] = {
    "lots": int(len(con)),
    "networks_with_lots": int(con["NETWORK"].nunique()),
    "both": int((con["storage_room"] & con["dac"]).sum()),
    "storage_only": int((con["storage_room"] & ~con["dac"]).sum()),
    "dac_only": int((~con["storage_room"] & con["dac"]).sum()),
    "neither": int((~con["storage_room"] & ~con["dac"]).sum()),
    "by_borough": con["borough"].value_counts().to_dict(),
    "top_networks": con["NETWORK"].value_counts().head(8).to_dict(),
    "outside_coned": int(g["NETWORK"].isna().sum()),
}
fl = g["flood"]
stats["flood"] = {
    "pf1": int((fl == 1).sum()), "pf02": int((fl == 2).sum()), "slr2080": int((fl == 3).sum()),
    "sw2050": int((fl == 4).sum()), "sw2080": int((fl == 5).sum()), "none": int((fl == 0).sum()),
    "buildings_pf1": int(((fl == 1) & g["has_building"]).sum()),
    "by_agency_pf1": g.loc[fl == 1, "agency"].value_counts().head(8).to_dict(),
    "by_borough_any": g.loc[fl > 0, "borough"].value_counts().to_dict(),
}
stats["solar"] = {
    "records": stats["colp_records_city_owned"],
    "lots": stats["city_owned_lots"],
    "with_building": int(g["has_building"].sum()),
    "with_footprint": int((g["roof_sqft"] > 0).sum()),
    "roof_ok": int(g["roof_ok"].sum()),
    "rooftop_candidates": int(g["rooftop_candidate"].sum()),
    "rooftop_roof_sqft": float(g.loc[g["rooftop_candidate"], "roof_sqft"].sum()),
    "rooftop_mw": round(float(g["rooftop_kw"].sum()) / 1000, 1),
    "canopy_candidates": int(g["canopy_candidate"].sum()),
    "canopy_acres": round(float(g.loc[g["canopy_candidate"], "lotarea"].sum()) / 43560, 0),
    "canopy_parking": int((g["canopy_candidate"] & g["parking"]).sum()),
}
print(json.dumps(stats, indent=1, default=str))
(OUT / "stats.json").write_text(json.dumps(stats, default=str))

# ------------------------------------------------------------------ web: properties
gw = g.to_crs(WGS)
FIELDS = ["bbl", "lat", "lon", "name", "address", "agency", "uses", "boro", "network", "cap", "dac", "storage",
          "open", "lot", "roof", "bsf", "bld", "flood", "sw50", "heritage", "roofc", "kw", "canopy", "parking", "nouse", "tenant"]
BORO = {"MN": "Manhattan", "BX": "Bronx", "BK": "Brooklyn", "QN": "Queens", "SI": "Staten Island"}
rows = []
for r in gw.itertuples():
    rows.append([
        r.bbl, round(r.geometry.y, 5), round(r.geometry.x, 5), (r.name if isinstance(r.name, str) else "").title()[:60], (r.address if isinstance(r.address, str) else "").title()[:60],
        r.agency, (r.uses or "").capitalize()[:90], {"1": "Manhattan", "2": "Bronx", "3": "Brooklyn", "4": "Queens", "5": "Staten Island"}[r.bbl[0]], r.NETWORK if isinstance(r.NETWORK, str) else "",
        -1 if pd.isna(r.headroom) else int(r.headroom), int(bool(r.dac)), int(bool(r.storage_room)),
        int(r.open_sqft), int(r.lotarea), int(r.roof_sqft), int(r.bldgarea), int(bool(r.has_building)), int(r.flood), int(bool(r.sw50)),
        int(bool(r.heritage)), int(bool(r.rooftop_candidate)), round(float(r.rooftop_kw)), int(bool(r.canopy_candidate)),
        int(bool(r.parking)), int(bool(r.no_use)), int(bool(r.tenant)),
    ])
(OUT / "properties.json").write_text(json.dumps({"fields": FIELDS, "rows": rows}, separators=(",", ":")))


# ------------------------------------------------------------------ web: layers
def web(gdf, name, tol, props):
    w = gdf[props + ["geometry"]].copy()
    w["geometry"] = w.geometry.simplify(tol, preserve_topology=True)
    w = w[~w.geometry.is_empty].to_crs(WGS)
    w.to_file(OUT / name, driver="GeoJSON", COORDINATE_PRECISION=5)
    print(name, round((OUT / name).stat().st_size / 1e6, 2), "MB")


net["as_of"] = cap_date
web(net, "coned_networks.geojson", 15, ["NETWORK", "BOROUGH", "CapacityRange", "as_of"])
dac_d = dac.dissolve()[["geometry"]]
web(dac_d.assign(k=1), "dac.geojson", 25, ["k"])


# ------------------------------------------------------------------ overview dots (a few real sites per map)
def pick(df, n=8):
    return [[round(p.y, 5), round(p.x, 5), (nm if isinstance(nm, str) else "").title()[:50]] for p, nm in zip(df.geometry, df["name"])][:n]


netc = net[net["constrained"]].to_crs(WGS)
pts = netc.geometry.representative_point()
overview = {
    "coned": [[round(p.y, 5), round(p.x, 5), f"{n} network"] for p, n in zip(pts, netc["NETWORK"])],
    "flood": pick(gw[(gw["flood"] == 1) & gw["has_building"]].sort_values("roof_sqft", ascending=False)),
    "solar": pick(gw[gw["rooftop_candidate"]].sort_values("rooftop_kw", ascending=False)),
}
# suitability, default solar-and-storage weights (mirrors maps.js)
cand = gw[gw["has_building"] & gw["headroom"].notna() & ~gw["tenant"]].copy()
fs = cand["flood"].map({0: 1, 5: 0.8, 4: 0.6, 3: 0.5, 2: 0.3, 1: 0})
size = cand["roof_sqft"].rank(pct=True)
cand["score"] = ((1 - cand["headroom"] / 3) * 2 + fs * 2 + size * 1 + cand["dac"].astype(float) * 1) / 6
overview["suit"] = pick(cand.sort_values("score", ascending=False))
stats["suit_candidates"] = int(len(cand))
(OUT / "overview.json").write_text(json.dumps(overview))
(OUT / "stats.json").write_text(json.dumps(stats, default=str))
print("suit candidates", len(cand))
