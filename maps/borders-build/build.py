"""Build the contested-borders map layers from the files fetch.py saved in raw/.

Outputs (../data/borders/):
  areas.geojson        disputed and undetermined areas (FieldMaps / LSIB, CC0)
  lines.geojson        armistice, special and other non-standard lines, plus the edges of disputed areas
  hotspots.geojson     producing regions on a contested or critical border (FieldMaps subnational, ODbL)
  supply.json          2025 world production by country for 16 minerals (USGS MCS 2026)
  chokepoints.json     quarterly oil and LNG flows through 8 maritime routes (EIA STEO, November 2026)
  stats.json           counts and source dates quoted on the page
"""
import csv
import json
import re
from pathlib import Path

import geopandas as gpd
import numpy as np
import pandas as pd
import shapely

HERE = Path(__file__).parent
RAW = HERE / "raw"
OUT = HERE.parent / "data" / "borders"
OUT.mkdir(parents=True, exist_ok=True)
EQUAL_AREA = "ESRI:54009"  # Mollweide, for areas in km²
stats = {}


def rounded(geom, nd=4):
    return shapely.transform(geom, lambda c: np.round(c, nd))


def simplify(geom, tol):
    g = shapely.make_valid(shapely.simplify(geom, tol, preserve_topology=True))
    return rounded(g)


def clean(v):
    return None if isinstance(v, float) and np.isnan(v) else v


def write_geojson(gdf, name):
    feats = [{"type": "Feature", "properties": {k: clean(v) for k, v in r.items() if k != "geometry"},
              "geometry": json.loads(shapely.to_geojson(r["geometry"]))} for r in gdf.to_dict("records")]
    (OUT / name).write_text(json.dumps({"type": "FeatureCollection", "features": feats}, ensure_ascii=False, allow_nan=False,
                                       separators=(",", ":")))
    print(f"{name}: {len(feats)} features, {(OUT / name).stat().st_size / 1e3:.0f} kB")


# ------------------------------------------------------------------ names
pts = gpd.read_parquet(RAW / "intl_disaggregated_points.parquet")
hpts = gpd.read_parquet(RAW / "intl_humanitarian_points.parquet")
name_by_iso = {"PSE": "Palestinian Territory"}
for src in (pts, hpts):  # an exact adm0_src match wins; the humanitarian view names whole countries
    for r in src.itertuples():
        if r.adm0_src == r.iso3:
            name_by_iso.setdefault(r.iso3, r.adm0_name)
for r in pts.itertuples():
    if r.adm0_src.endswith("_1"):
        name_by_iso.setdefault(r.iso3, r.adm0_name)
SHORT = {  # long UN-style names shortened for popups
    "United Kingdom of Great Britain and Northern Ireland": "United Kingdom", "United States of America": "United States",
    "Iran (Islamic Republic of)": "Iran", "Russian Federation": "Russia", "Syrian Arab Republic": "Syria",
    "Democratic Republic of the Congo": "Congo (Kinshasa)", "Congo": "Congo (Brazzaville)", "Republic of Korea": "South Korea",
    "Democratic People's Republic of Korea": "North Korea", "Bolivia (Plurinational State of)": "Bolivia",
    "Venezuela (Bolivarian Republic of)": "Venezuela", "United Republic of Tanzania": "Tanzania", "Lao People's Democratic Republic": "Laos",
    "Viet Nam": "Vietnam", "Türkiye": "Turkey", "Republic of Moldova": "Moldova",
}


def nm(iso):
    n = name_by_iso.get(iso, iso)
    return SHORT.get(n, n)


# ------------------------------------------------------------------ disputed areas
areas = gpd.read_parquet(RAW / "intl_disputed_polygons.parquet")
lines = gpd.read_parquet(RAW / "intl_disaggregated_lines.parquet")
meta = pts.set_index("adm0_src")
disputed_iso = set(areas["iso3"])

area_km2 = areas.to_crs(EQUAL_AREA).area / 1e6
out = []
for (i, r), km2 in zip(areas.iterrows(), area_km2):
    m = meta.loc[r["adm0_src"]]
    touching = lines[(lines.a_iso3 == r["iso3"]) | (lines.b_iso3 == r["iso3"])]
    sides = sorted({s for s in pd.concat([touching.a_iso3, touching.b_iso3]).dropna() if s != r["iso3"]})
    tol = 0.0005 if km2 < 2000 else 0.002 if km2 < 50000 else 0.01
    out.append({
        "code": r["adm0_src"],
        "name": SHORT.get(m["adm0_name"], m["adm0_name"]),
        "status": m["status_nm"],
        "grouped_with": nm(m["iso3_grp"]) if m["iso3_grp"] != r["iso3"] else None,
        "borders": [nm(s) for s in sides],
        "km2": round(float(km2)) if km2 >= 10 else round(float(km2), 1),
        "note": m["wld_notes"] if isinstance(m["wld_notes"], str) else None,
        "geometry": simplify(r.geometry, tol),
    })
areas_out = gpd.GeoDataFrame(out, crs=4326)
write_geojson(areas_out, "areas.geojson")
stats["disputed_areas"] = int(len(areas_out))
stats["undetermined_areas"] = int((areas_out.status == "Undetermined").sum())

# ------------------------------------------------------------------ contested lines
edge = lines.a_iso3.isin(disputed_iso) | lines.b_iso3.isin(disputed_iso)
sel = lines[(lines.line_type != "international") | edge].copy()
CEASEFIRE = re.compile(r"Armistice|Line of Control|Military Demarcation|DMZ|UNDOF|Provisional", re.I)


def kind(r):
    text = f"{r.label or ''} {r.notes or ''}"
    if CEASEFIRE.search(text) or (isinstance(r.notes, str) and "Neutral Zone" in r.notes):
        return "ceasefire"
    if isinstance(r.label, str) and r.label.endswith("Claim"):
        return "claim"
    if r.line_type == "international":
        return "edge"
    return "other"


sel = sel.astype(object).where(sel.notna(), None)
sel["kind"] = [kind(r) for r in sel.itertuples()]
lout = []
for r in sel.itertuples():
    sides = [nm(s) for s in (r.a_iso3, r.b_iso3) if isinstance(s, str)]
    lout.append({
        "kind": r.kind,
        "label": r.label if isinstance(r.label, str) else None,
        "status": r.status,
        "note": r.notes if isinstance(r.notes, str) else None,
        "sides": sides,
        "geometry": simplify(r.geometry, 0.002),
    })
lines_out = gpd.GeoDataFrame(lout, crs=4326)
write_geojson(lines_out, "lines.geojson")
stats["lines_by_kind"] = lines_out.kind.value_counts().to_dict()
stats["lsib_date"] = str(lines.wld_date.max())
stats["fieldmaps_update"] = str(lines.wld_update.max())

# ------------------------------------------------------------------ hotspots
cfg = json.loads((HERE / "hotspots.json").read_text())
hout = []
for h in cfg:
    if "adm1" in h:
        a1 = gpd.read_parquet(RAW / f"adm1_{h['adm1']['iso3']}.parquet")
        part = a1[a1.adm1_name.isin(h["adm1"]["names"])]
        missing = set(h["adm1"]["names"]) - set(part.adm1_name)
        assert not missing, (h["id"], missing)
        geom = shapely.union_all(part.geometry.values)
        regions = list(h["adm1"]["names"])
    else:
        geom = areas[areas.adm0_src == h["intl"]].geometry.iloc[0]
        regions = []
    g = simplify(geom, 0.01)
    label = shapely.point_on_surface(geom)
    hout.append({
        "id": h["id"], "title": h["title"], "border": h["border"], "commodities": h["commodities"],
        "regions": regions, "text": h["text"], "note": h.get("note"), "sources": h["sources"],
        "label": [round(label.y, 3), round(label.x, 3)], "geometry": g,
    })
hot = gpd.GeoDataFrame(hout, crs=4326)
write_geojson(hot, "hotspots.geojson")

# ------------------------------------------------------------------ supply (USGS MCS 2026)
COMMODITIES = [  # key, label, USGS commodity, statistic detail
    ("cobalt", "Cobalt", "Cobalt", "Mine production"),
    ("rare_earths", "Rare earths", "Rare Earths", "Mine production"),
    ("gallium", "Gallium", "Gallium", "Primary production"),
    ("graphite", "Natural graphite", "Graphite (Natural)", "Mine production"),
    ("lithium", "Lithium", "Lithium", "Mine production"),
    ("nickel", "Nickel", "Nickel", "Mine production"),
    ("copper", "Copper", "Copper", "Mine production"),
    ("tantalum", "Tantalum", "Tantalum", "Mine production"),
    ("tin", "Tin", "Tin", "Mine production"),
    ("tungsten", "Tungsten", "Tungsten", "Mine production"),
    ("antimony", "Antimony", "Antimony", "Mine production"),
    ("platinum", "Platinum", "Platinum", "Mine production: Platinum"),
    ("palladium", "Palladium", "Palladium", "Mine production: Palladium"),
    ("manganese", "Manganese", "Manganese", "Mine production"),
    ("bauxite", "Bauxite", "Bauxite", "Bauxite, mine production"),
    ("phosphate", "Phosphate rock", "Phosphate Rock", "Mine production"),
]
ISO = {
    "United States": "USA", "Australia": "AUS", "Canada": "CAN", "China": "CHN", "Congo (Kinshasa)": "COD", "Cuba": "CUB",
    "Indonesia": "IDN", "Madagascar": "MDG", "Papua New Guinea": "PNG", "Philippines": "PHL", "Russia": "RUS", "Turkey": "TUR",
    "Brazil": "BRA", "Burma": "MMR", "Greenland": "GRL", "India": "IND", "Malaysia": "MYS", "Nigeria": "NGA",
    "South Africa": "ZAF", "Tanzania": "TZA", "Thailand": "THA", "Vietnam": "VNM", "Japan": "JPN", "Austria": "AUT",
    "Germany": "DEU", "Korea, North": "PRK", "Korea, Republic of": "KOR", "Mexico": "MEX", "Mozambique": "MOZ",
    "Norway": "NOR", "Sri Lanka": "LKA", "Ukraine": "UKR", "Argentina": "ARG", "Chile": "CHL", "Mali": "MLI",
    "Portugal": "PRT", "Zimbabwe": "ZWE", "New Caledonia": "NCL", "Kazakhstan": "KAZ", "Peru": "PER", "Poland": "POL",
    "Zambia": "ZMB", "Bolivia": "BOL", "Burundi": "BDI", "Ethiopia": "ETH", "Rwanda": "RWA", "Laos": "LAO",
    "Spain": "ESP", "Guatemala": "GTM", "Iran": "IRN", "Kyrgyzstan": "KGZ", "Pakistan": "PAK", "Tajikistan": "TJK",
    "Gabon": "GAB", "Ghana": "GHA", "Côte d’Ivoire": "CIV", "Guinea": "GIN", "Jamaica": "JAM", "Saudi Arabia": "SAU",
    "Sierra Leone": "SLE", "Algeria": "DZA", "Egypt": "EGY", "Finland": "FIN", "Israel": "ISR", "Jordan": "JOR",
    "Morocco": "MAR", "Senegal": "SEN", "Syria": "SYR", "Togo": "TGO", "Tunisia": "TUN", "Uzbekistan": "UZB",
    "Guyana": "GUY", "Montenegro": "MNE", "Greece": "GRC", "Serbia": "SRB", "Turkmenistan": "TKM",
}
label_pt = {}
for r in hpts.itertuples():
    if r.iso3 not in label_pt or r.adm0_src == r.iso3:
        label_pt[r.iso3] = [round(r.geometry.y, 2), round(r.geometry.x, 2)]


def num(v):
    v = str(v).strip() if isinstance(v, str) else v
    if v is None or (isinstance(v, float) and np.isnan(v)) or v in ("", "W", "NA", "—", "--"):
        return None
    try:
        return float(str(v).replace(",", "").replace(">", "").replace("<", ""))
    except ValueError:
        return None


mcs = pd.read_csv(RAW / "MCS2026_Commodities_Data.csv", encoding="cp1252")
mcs["Country"] = mcs["Country"].str.replace("’", "’").str.replace("\x92", "’")
world = mcs[mcs.Section.str.startswith("World") & (mcs.Statistics == "Production") & (mcs.Year == "2025")]
supply = []
for key, label, com, det in COMMODITIES:
    rows = world[(world.Commodity == com) & (world.Statistics_detail == det)]
    tot = world[(world.Commodity == com) & world.Statistics_detail.str.startswith(det) & world.Statistics_detail.str.contains("rounded")]
    unit = rows.Unit.iloc[0]
    note = str(rows["Other notes"].dropna().iloc[0]) if rows["Other notes"].notna().any() else ""
    basis = re.search(r"\(Data in (.*?)(?:,? unless otherwise specified)?\)(?: --|$)", note)
    producers, other, withheld = [], 0.0, []
    for r in rows.itertuples():
        v = num(r.Value)
        if r.Country == "Other countries":
            other = v or 0.0
        elif v is None:
            if str(r.Value).strip() == "W":
                withheld.append(r.Country)
        else:
            iso = ISO[r.Country]
            producers.append({"name": r.Country, "iso3": iso, "value": v, "ll": label_pt[iso]})
    total = sum(p["value"] for p in producers) + other
    for p in producers:
        p["share"] = round(p["value"] / total, 4)
    producers.sort(key=lambda p: -p["value"])
    shares = [p["value"] / total for p in producers]
    supply.append({
        "key": key, "label": label, "unit": unit, "basis": basis.group(1) if basis else None,
        "world_rounded": num(tot.Value.iloc[0]) if len(tot) else None, "total_listed": total,
        "other": other, "withheld": withheld, "producers": producers,
        "hhi": round(10000 * sum(s * s for s in shares)), "top1": round(shares[0], 4), "top3": round(sum(shares[:3]), 4),
        "critical": bool((rows["Is critical mineral 2025"] == "Yes").any()),
    })
    print(f"  {label:17s} top {producers[0]['name']} {shares[0]:.0%}, HHI {supply[-1]['hhi']}, "
          f"listed {total:,.0f} vs world {supply[-1]['world_rounded']}")
(OUT / "supply.json").write_text(json.dumps(supply, ensure_ascii=False, allow_nan=False, separators=(",", ":")))

# ------------------------------------------------------------------ chokepoints (EIA)
notes = json.loads((HERE / "chokepoints.json").read_text())
QUARTERS = ["2Q25", "3Q25", "4Q25", "1Q26", "2Q26", "3Q26"]
cps = {}
with open(HERE / "eia_chokepoints.csv") as f:
    for r in csv.DictReader(f):
        c = cps.setdefault(r["id"], {"id": r["id"], "name": r["name"], "ll": [float(r["lat"]), float(r["lon"])],
                                     **{k: v for k, v in notes[r["id"]].items()}})
        c[r["series"]] = [float(r[q]) if r[q] else None for q in QUARTERS]
for c in cps.values():
    base, last = c["oil"][2], c["oil"][-1]
    c["oil_change"] = round(last / base - 1, 3)
chok = {"quarters": QUARTERS, "source": notes["_source"], "routes": sorted(cps.values(), key=lambda c: -c["oil"][2])}
(OUT / "chokepoints.json").write_text(json.dumps(chok, ensure_ascii=False, separators=(",", ":")))
print(f"chokepoints.json: {len(cps)} routes")

(OUT / "stats.json").write_text(json.dumps(stats, indent=1))
print(json.dumps(stats))
