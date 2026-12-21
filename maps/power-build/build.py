"""Build the Mapping Power layers (../mapping-power/data/) from public sources.

    python build.py            # everything: boundaries, zones, plants, projects, prices, manifest
    python build.py prices     # prices only (the weekday refresh); keeps every other layer as it is

Every download is saved under raw/ with its retrieval time and SHA-256, and those go into
manifest.json. A layer is only written after it passes its checks; if a check fails the script
stops and the last good files stay in place.

Sources
  NYISO P-2A day-ahead zonal LBMP     https://mis.nyiso.com/public/P-2Alist.htm
  Census cartographic boundaries 2025  https://www2.census.gov/geo/tiger/GENZ2025/shp/  (1:500,000)
  EIA-860 final 2025                   https://www.eia.gov/electricity/data/eia860/
  Project records                      projects_src.json (each claim with a dated source)
"""
import csv
import hashlib
import html
import io
import json
import re
import subprocess
import sys
import urllib.request
import zipfile
from collections import Counter, defaultdict
from datetime import date, datetime, timedelta, timezone
from pathlib import Path
from zoneinfo import ZoneInfo

HERE = Path(__file__).resolve().parent
RAW = HERE / "raw"
OUT = HERE.parent / "mapping-power" / "data"
NY = ZoneInfo("America/New_York")
SCHEMA = "mapping-power/1"
UA = {"User-Agent": "n9omi.github.io mapping-power build (github.com/n9omi)"}

NYISO = "https://mis.nyiso.com/public"
P2A_INDEX = f"{NYISO}/P-2Alist.htm"
CENSUS = "https://www2.census.gov/geo/tiger/GENZ2025/shp"
EIA860 = "https://www.eia.gov/electricity/data/eia860/xls/eia8602025.zip"
EIA860_YEAR = 2025
EIA860_RELEASE = "2026-09-10"  # "Final 2025 data", per the EIA-860 page

LICENSES = {
    "nyiso": "NYISO's legal notice (nyiso.com/legal-notice) grants no license to site content and bars republishing its images; it says nothing specific about market data. This release republishes numeric prices, which are facts, with attribution and links to the source files, and reproduces no NYISO images or maps. Review before any commercial use.",
    "census": "U.S. Census Bureau cartographic boundary files: U.S. government work, public domain.",
    "eia": "U.S. Energy Information Administration data: U.S. government work, public domain; EIA asks to be cited as the source.",
    "projects": "Links to public filings and reports; short factual summaries only, no documents reproduced.",
}


class CheckFailed(Exception):
    pass


def check(ok, msg):
    if not ok:
        raise CheckFailed(msg)


# ------------------------------------------------------------------ downloads
def fetch(url, name, refresh=True):
    """Save url to raw/name; return (bytes, record for the manifest)."""
    RAW.mkdir(exist_ok=True)
    path, meta = RAW / name, RAW / (name + ".json")
    if refresh or not path.exists():
        req = urllib.request.Request(url, headers=UA)
        with urllib.request.urlopen(req, timeout=180) as r:
            body = r.read()
        path.write_bytes(body)
        meta.write_text(json.dumps({"url": url, "retrieved_utc": now_utc(), "bytes": len(body)}))
    body = path.read_bytes()
    m = json.loads(meta.read_text())
    return body, {"url": url, "file": name, "retrieved_utc": m["retrieved_utc"], "bytes": len(body),
                  "sha256": hashlib.sha256(body).hexdigest()}


def now_utc():
    return datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


STAGE = HERE / "stage"  # every output is written here first and only moved into place once all checks pass


def write_json(rel, obj):
    """Stage one output file; return (bytes, sha256)."""
    body = json.dumps(obj, ensure_ascii=False, allow_nan=False, separators=(",", ":")).encode()
    path = STAGE / rel
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_bytes(body)
    return len(body), hashlib.sha256(body).hexdigest()


def publish_stage():
    for f in sorted(STAGE.rglob("*")):
        if f.is_file():
            dest = OUT / f.relative_to(STAGE)
            dest.parent.mkdir(parents=True, exist_ok=True)
            f.replace(dest)
    import shutil
    shutil.rmtree(STAGE, ignore_errors=True)


def sha_file(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


# ------------------------------------------------------------------ zones (reviewed lookup)
def read_zones():
    rows = list(csv.DictReader(open(HERE / "zones.csv", newline="")))
    check([r["zone_id"] for r in rows] == list("ABCDEFGHIJK"), "zones.csv must list zones A to K in order")
    check(len({r["ptid"] for r in rows}) == 11, "zones.csv: PTIDs must be unique")
    return rows


def build_zones(zones):
    feats = []
    for z in zones:
        lat, lon = float(z["lat"]), float(z["lon"])
        check(40.4 < lat < 45.1 and -79.8 < lon < -71.8, f"zone {z['zone_id']}: point outside New York")
        feats.append({"type": "Feature", "geometry": {"type": "Point", "coordinates": [lon, lat]},
                      "properties": {"zone_id": z["zone_id"], "label": z["label"], "ptid": z["ptid"],
                                     "source_name": z["nyiso_name"], "approximate": True, "placement": z["placement"]}})
    write_json("zones.geojson", {"type": "FeatureCollection", "features": feats})
    return len(feats)


# ------------------------------------------------------------------ prices (NYISO P-2A)
EXTERNAL = {"H Q", "NPX", "O H", "PJM"}  # proxy buses for neighbouring areas, logged separately


def parse_p2a(text, ptid_zone, name_by_ptid):
    """Rows of one daily CSV -> list of dicts, in source order, plus logs."""
    rd = csv.reader(io.StringIO(text))
    head = next(rd)
    want = ["Time Stamp", "Name", "PTID", "LBMP ($/MWHr)", "Marginal Cost Losses ($/MWHr)", "Marginal Cost Congestion ($/MWHr)"]
    check(head == want, f"unexpected P-2A columns: {head}")
    rows, external, quarantine = [], 0, []
    for rec in rd:
        if not rec:
            continue
        ts, name, ptid, lbmp, loss, cong = rec
        if ptid not in ptid_zone:
            if name in EXTERNAL:
                external += 1
            else:
                quarantine.append([ts, name, ptid])
            continue
        check(name == name_by_ptid[ptid], f"PTID {ptid} is named {name!r}, expected {name_by_ptid[ptid]!r}")
        num = lambda s: None if s.strip() == "" else float(s)
        rows.append({"ts": ts, "zone": ptid_zone[ptid], "lbmp": num(lbmp), "loss": num(loss), "cong": num(cong)})
    return rows, external, quarantine


def to_utc(day, rows):
    """Give each row its UTC hour. Time stamps are hour-beginning, Eastern prevailing time, with no
    offset; on the fall-back day the repeated hour appears twice, first EDT and then EST, so the
    source order decides. A spring-forward day has 23 hours. Ambiguity stops the partition."""
    seen = defaultdict(int)  # (zone, local time) -> occurrences so far
    out = []
    for r in rows:
        local = datetime.strptime(r["ts"], "%m/%d/%Y %H:%M")
        check(local.date() == day, f"{day}: row dated {r['ts']}")
        k = (r["zone"], r["ts"])
        fold = seen[k]
        seen[k] += 1
        check(fold <= 1, f"{day}: {r['ts']} appears more than twice for zone {r['zone']}")
        aware = local.replace(tzinfo=NY, fold=fold)
        # round-trip test: a time that doesn't exist (spring gap) or a repeat outside the fall-back hour
        back = aware.astimezone(timezone.utc).astimezone(NY)
        check(back.replace(tzinfo=None) == local, f"{day}: {r['ts']} is not a valid Eastern time")
        if fold:
            check(aware.utcoffset() != local.replace(tzinfo=NY, fold=0).utcoffset(), f"{day}: {r['ts']} repeated outside the fall-back hour")
        u = aware.astimezone(timezone.utc)
        off = aware.utcoffset().total_seconds() / 3600
        out.append({**r, "utc": u.strftime("%Y-%m-%dT%H:%MZ"), "local": aware.strftime("%Y-%m-%dT%H:%M") + f"{int(off):+03d}:00"})
    return out


def day_checks(day, rows):
    """253, 264 or 275 rows; 23, 24 or 25 unique UTC hours per zone, the same for every zone, and
    the number the calendar says the day should have."""
    start = datetime(day.year, day.month, day.day, tzinfo=NY)
    end = datetime.combine(day + timedelta(days=1), datetime.min.time(), tzinfo=NY)
    # aware datetimes that share a tzinfo subtract as wall times, so convert to UTC first
    expected = int((end.astimezone(timezone.utc) - start.astimezone(timezone.utc)).total_seconds() // 3600)
    keys = Counter((r["zone"], r["utc"]) for r in rows)
    check(all(v == 1 for v in keys.values()), f"{day}: duplicate (zone, UTC hour) keys")
    per_zone = Counter(r["zone"] for r in rows)
    check(set(per_zone) == set("ABCDEFGHIJK"), f"{day}: zones present {sorted(per_zone)}")
    check(len(set(per_zone.values())) == 1, f"{day}: zones have different hour counts {dict(per_zone)}")
    n = next(iter(per_zone.values()))
    check(n in (23, 24, 25) and n == expected, f"{day}: {n} hours per zone, calendar says {expected}")
    check(len(rows) in (253, 264, 275), f"{day}: {len(rows)} zonal rows")
    for r in rows:
        for k in ("lbmp", "loss", "cong"):
            v = r[k]
            check(v is None or (v == v and abs(v) < 1e5), f"{day}: non-finite {k} {v}")
    return expected


def html_sample(day, rows, ptid_zone):
    """Compare every LBMP in one day with NYISO's HTML version of the same report."""
    url = f"{NYISO}/htm/damlbmp/{day:%Y%m%d}damlbmp_zone.htm"
    body, rec = fetch(url, f"{day:%Y%m%d}damlbmp_zone.htm")
    text = html.unescape(re.sub(r"<[^>]+>", " ", body.decode("latin-1")))
    text = re.sub(r"\s+", " ", text)
    hours = re.findall(r"\b(\d\d:00) (EST|EDT)\b", text)
    by_zone = defaultdict(list)
    for r in rows:
        by_zone[r["zone"]].append(r["lbmp"])
    checked = 0
    for ptid, z in ptid_zone.items():
        m = re.search(rf"\b{ptid}\b((?: -?\d+\.\d\d)+)", text)
        check(m is not None, f"HTML sample {day}: PTID {ptid} not found")
        vals = [float(v) for v in m.group(1).split()][: len(hours)]
        csv_vals = by_zone[z]
        check(len(vals) == len(csv_vals), f"HTML sample {day}: zone {z} has {len(vals)} hours in HTML, {len(csv_vals)} in CSV")
        for a, b in zip(vals, csv_vals):
            check(b is not None and abs(a - b) < 0.005, f"HTML sample {day}: zone {z} LBMP {a} vs {b}")
            checked += 1
    return {"day": day.isoformat(), "url": url, "values_compared": checked, "hour_labels": f"{hours[0][0]} {hours[0][1]} to {hours[-1][0]} {hours[-1][1]}", "result": "match", "sha256": rec["sha256"]}


def corrected_days(index_html):
    """Dates NYISO marks as corrected (green) or updated (orange) on the P-2A index."""
    out = {"corrected": [], "updated": []}
    for m in re.finditer(r"<A[^>]*HREF=\"csv/damlbmp/(\d{8})damlbmp_zone[^\"]*\"[^>]*>(.*?)</A>", index_html, re.I | re.S):
        tag = m.group(0)
        if re.search(r"color:\s*green", tag, re.I):
            out["corrected"].append(m.group(1))
        elif re.search(r"color:\s*orange", tag, re.I):
            out["updated"].append(m.group(1))
    return out


def build_month(ym, zones, today):
    ptid_zone = {z["ptid"]: z["zone_id"] for z in zones}
    name_by_ptid = {z["ptid"]: z["nyiso_name"] for z in zones}
    url = f"{NYISO}/csv/damlbmp/{ym.replace('-', '')}01damlbmp_zone_csv.zip"
    body, rec = fetch(url, f"{ym.replace('-', '')}01damlbmp_zone_csv.zip")
    zf = zipfile.ZipFile(io.BytesIO(body))
    names = sorted(n for n in zf.namelist() if n.endswith("damlbmp_zone.csv"))
    check(names, f"{ym}: archive is empty")
    rows_out, days, ext_total, quarantine = [], {}, 0, []
    y, m = map(int, ym.split("-"))
    for n in names:
        day = datetime.strptime(n[:8], "%Y%m%d").date()
        check((day.year, day.month) == (y, m), f"{ym}: archive holds {n}")
        if day > today:  # day-ahead prices for a delivery day that hasn't happened yet
            continue
        rows, ext, q = parse_p2a(zf.read(n).decode("utf-8-sig"), ptid_zone, name_by_ptid)
        ext_total += ext
        if q:
            quarantine += q
            continue  # a new identifier stops the day until someone reviews it
        rows = to_utc(day, rows)
        hours = day_checks(day, rows)
        missing = sum(r["lbmp"] is None for r in rows)
        days[day.isoformat()] = {"hours": hours, "rows": len(rows), "missing_lbmp": missing,
                                 "fall_back": hours == 25, "spring_forward": hours == 23}
        for r in rows:
            q_flag = "ok" if r["lbmp"] is not None and r["loss"] is not None and r["cong"] is not None else "missing"
            rows_out.append([r["zone"], r["utc"], r["local"], r["lbmp"], r["loss"], r["cong"], q_flag])
    check(days, f"{ym}: no complete delivery days")
    first = date(y, m, 1)
    month_end = (first.replace(day=28) + timedelta(days=4)).replace(day=1) - timedelta(days=1)
    expected_days = (month_end - first).days + 1
    complete = len(days) == expected_days
    return {
        "schema": SCHEMA, "month": ym, "complete_month": complete,
        "source": "NYISO P-2A, Day-Ahead Market LBMP - Zonal", "source_url": url, "file": rec["file"],
        "sha256": rec["sha256"], "retrieved_utc": rec["retrieved_utc"],
        "units": "USD/MWh", "time": "utc_start is the start of the delivery hour in UTC; local_label is the same instant in Eastern prevailing time with its offset",
        "sign_note": "congestion_raw keeps NYISO's sign: NYISO subtracts it, so LBMP = energy + losses - congestion. Do not add the raw columns to rebuild the price.",
        "fields": ["zone_id", "utc_start", "local_label", "lbmp", "loss_raw", "congestion_raw", "quality"],
        "rows": rows_out, "days": days,
    }, {**rec, "external_proxy_rows": ext_total, "quarantined": quarantine, "days": len(days), "rows": len(rows_out)}


def build_prices(zones, manifest):
    today = datetime.now(NY).date()
    idx_body, idx_rec = fetch(P2A_INDEX, "P-2Alist.htm")
    idx_html = idx_body.decode("latin-1")
    marks = corrected_days(idx_html)
    first_this = today.replace(day=1)
    last_month = (first_this - timedelta(days=1)).replace(day=1)
    months = [last_month.strftime("%Y-%m"), first_this.strftime("%Y-%m")]
    written, recs = {}, {}
    for ym in months:
        try:
            data, rec = build_month(ym, zones, today)
        except CheckFailed as e:
            # keep the last good file for this month and say why
            recs[ym] = {"status": "kept previous release", "reason": str(e)}
            print(f"prices {ym}: CHECK FAILED, kept the last good file: {e}", file=sys.stderr)
            continue
        written[ym] = data
        recs[ym] = rec
    check(written, "no month of prices passed its checks")
    # sample check against the HTML report: the latest included day
    latest_ym = max(written)
    latest_day = max(written[latest_ym]["days"])
    d = date.fromisoformat(latest_day)
    day_rows = [dict(zip(written[latest_ym]["fields"], r)) for r in written[latest_ym]["rows"] if r[2].startswith(latest_day)]
    sample = html_sample(d, [{"zone": r["zone_id"], "lbmp": r["lbmp"]} for r in sorted(day_rows, key=lambda r: r["utc_start"])],
                         {z["ptid"]: z["zone_id"] for z in zones})
    month_files = {}
    for ym, data in written.items():
        size, digest = write_json(f"prices/{ym}.json", data)
        month_files[ym] = {"path": f"prices/{ym}.json", "bytes": size, "sha256": digest,
                           "complete_month": data["complete_month"], "days": sorted(data["days"]),
                           "first_day": min(data["days"]), "last_day": max(data["days"]), "rows": len(data["rows"]),
                           "source": recs[ym]}
    # months that failed keep their previous manifest entry
    old = (manifest.get("prices") or {}).get("months", {})
    for ym in months:
        if ym not in month_files and ym in old:
            month_files[ym] = {**old[ym], "note": recs[ym]}
    # older months that are still published stay listed
    for ym, v in old.items():
        if ym not in month_files and (OUT / v["path"]).exists():
            month_files[ym] = v
    all_days = sorted(d for v in month_files.values() for d in v["days"])
    manifest["prices"] = {
        "source": "NYISO P-2A Day-Ahead Market LBMP - Zonal", "index_url": P2A_INDEX, "index_sha256": idx_rec["sha256"],
        "index_retrieved_utc": idx_rec["retrieved_utc"], "nyiso_marked_days": marks,
        "months": dict(sorted(month_files.items())), "first_day": all_days[0], "latest_complete_day": all_days[-1],
        "html_sample_check": sample, "license_review": LICENSES["nyiso"],
        "rule": "Delivery days up to today (New York time) whose files pass every check. The latest complete calendar month comes from NYISO's corrected monthly archive; the current month is refreshed each weekday.",
    }


# ------------------------------------------------------------------ boundaries (Census 1:500,000)
def build_boundaries(manifest):
    import geopandas as gpd
    import shapely

    srcs = {}
    layers = {}
    for kind in ("state", "county"):
        name = f"cb_2025_us_{kind}_500k.zip"
        body, rec = fetch(f"{CENSUS}/{name}", name, refresh=False)
        srcs[kind] = rec
        g = gpd.read_file(RAW / name)
        g = g[g["STATEFP"] == "36"].copy()
        check(g.crs is not None and g.crs.to_epsg() == 4269, f"{name}: expected NAD83 (EPSG:4269), got {g.crs}")
        layers[kind] = g
    counties, state = layers["county"], layers["state"]
    check(len(state) == 1, "state file: expected one New York polygon")
    check(len(counties) == 62, f"expected 62 New York counties, got {len(counties)}")
    check(counties["GEOID"].is_unique, "duplicate county GEOIDs")
    check(counties.geometry.is_valid.all() and not counties.geometry.is_empty.any(), "invalid or empty county shapes")
    counties = counties.to_crs(4326)
    state = state.to_crs(4326)
    # area check in EPSG:5070: counties must add up to the state
    ca = counties.to_crs(5070).area.sum()
    sa = state.to_crs(5070).area.sum()
    check(abs(ca / sa - 1) < 0.002, f"counties cover {ca / sa:.4f} of the state's area")
    # simplify the counties as one coverage, so shared edges move together; the outline is their union
    simp = shapely.coverage_simplify(counties.geometry.values, tolerance=0.004)
    simp = [shapely.make_valid(shapely.set_precision(g, 0.00001)) for g in simp]
    check(all(not g.is_empty for g in simp), "a county vanished in simplification")
    outline = shapely.set_precision(shapely.union_all(simp), 0.00001)
    # the simplified outline should stay close to the Census state polygon
    diff = state.geometry.iloc[0].symmetric_difference(outline).area / state.geometry.iloc[0].area
    check(diff < 0.01, f"simplified outline differs from the state polygon by {diff:.3%}")
    b = outline.bounds
    check(-80 < b[0] < -79 and 40.4 < b[1] < 40.6 and -72 < b[2] < -71.7 and 45 < b[3] < 45.1, f"outline bounds look wrong: {b}")
    feats = []
    for (_, r), g in zip(counties.iterrows(), simp):
        feats.append({"type": "Feature", "geometry": json.loads(shapely.to_geojson(g)),
                      "properties": {"geoid": r["GEOID"], "name": r["NAME"], "label_pt": [round(c, 4) for c in r.geometry.representative_point().coords[0]]}})
    write_json("ny_counties.geojson", {"type": "FeatureCollection", "features": feats})
    write_json("ny_state.geojson", {"type": "FeatureCollection", "features": [
        {"type": "Feature", "geometry": json.loads(shapely.to_geojson(outline)), "properties": {"name": "New York", "statefp": "36"}}]})
    manifest["boundaries"] = {
        "source": "U.S. Census Bureau, 2025 cartographic boundary files, 1:500,000 (state and county, same vintage)",
        "files": [srcs["state"], srcs["county"]], "filter": "STATEFP = 36", "crs_in": "EPSG:4269 (NAD83)", "crs_out": "EPSG:4326",
        "counties": len(feats), "simplification": "shapely coverage_simplify, tolerance 0.004 degrees, counties simplified together; the state outline is their union",
        "outline_vs_state_polygon": f"{diff:.3%} symmetric difference", "license_review": LICENSES["census"],
    }
    return counties


# ------------------------------------------------------------------ plants (EIA-860)
FUEL_GROUPS = [  # (group, label)
    ("gas", "Natural gas"), ("oil", "Oil"), ("nuclear", "Nuclear"), ("hydro", "Hydro"), ("pumped", "Pumped storage hydro"),
    ("wind", "Wind"), ("solar", "Solar"), ("storage", "Battery and other storage"), ("bio", "Biomass and waste"), ("other", "Other"),
]
SRC_GROUP = {"NG": "gas", "OG": "gas", "BFG": "gas", "SGC": "gas", "PG": "gas",
             "DFO": "oil", "RFO": "oil", "KER": "oil", "JF": "oil", "WO": "oil", "PC": "oil",
             "NUC": "nuclear", "WAT": "hydro", "WND": "wind", "SUN": "solar", "MWH": "storage",
             "LFG": "bio", "MSW": "bio", "WDS": "bio", "WDL": "bio", "OBG": "bio", "OBL": "bio", "OBS": "bio", "AB": "bio", "BLQ": "bio", "SLW": "bio",
             "BIT": "other", "SUB": "other", "OTH": "other", "PUR": "other", "WH": "other", "TDF": "other"}


def fuel_group(tech, src):
    if tech == "Hydroelectric Pumped Storage":
        return "pumped"
    if tech in ("Batteries", "Flywheels"):
        return "storage"
    return SRC_GROUP.get(src, "other")


def norm_county(s):
    s = (s or "").lower().replace("saint ", "st ").replace("st. ", "st ").replace(".", "").strip()
    return re.sub(r"\s+county$", "", s)


def build_plants(counties, manifest):
    import geopandas as gpd
    import pandas as pd

    body, rec = fetch(EIA860, "eia8602025.zip", refresh=False)
    zf = zipfile.ZipFile(io.BytesIO(body))
    plant = pd.read_excel(io.BytesIO(zf.read("2___Plant_Y2025.xlsx")), header=1, dtype=str)
    gen = pd.read_excel(io.BytesIO(zf.read("3_1_Generator_Y2025.xlsx")), sheet_name="Operable", header=1, dtype=str)
    for col in ("Plant Code", "Generator ID", "State", "Status", "Technology", "Energy Source 1", "Nameplate Capacity (MW)", "Operating Year"):
        check(col in gen.columns, f"EIA-860 generator sheet: missing column {col}")
    for col in ("Plant Code", "Plant Name", "State", "County", "Latitude", "Longitude"):
        check(col in plant.columns, f"EIA-860 plant sheet: missing column {col}")
    g = gen[(gen["State"] == "NY") & (gen["Status"] == "OP")].copy()
    g["mw"] = pd.to_numeric(g["Nameplate Capacity (MW)"], errors="coerce")
    check(g["mw"].notna().all(), "EIA-860: non-numeric nameplate capacity")
    n_raw = len(g)
    dups = int(g.duplicated(["Plant Code", "Generator ID"]).sum())
    g = g.drop_duplicates(["Plant Code", "Generator ID"])
    g["group"] = [fuel_group(t, s) for t, s in zip(g["Technology"], g["Energy Source 1"])]
    g["year"] = pd.to_numeric(g["Operating Year"], errors="coerce")
    filtered_total = round(g["mw"].sum(), 1)

    p = plant[plant["State"] == "NY"].set_index("Plant Code")
    missing_plants = sorted(set(g["Plant Code"]) - set(p.index))
    check(not missing_plants, f"generators without a plant record: {missing_plants[:5]}")

    import shapely
    county_geom = counties.set_index("GEOID")
    tree_ids = list(county_geom.index)
    tree = shapely.STRtree(county_geom.geometry.values)
    state_poly = shapely.union_all(county_geom.geometry.values)
    near_shore = state_poly.buffer(0.1)  # about 10 km: offshore and waterfront points get a manual look

    reviewed = {r["plant_id"]: r for r in csv.DictReader(open(HERE / "shoreline_review.csv", newline=""))}
    feats, exceptions, unmatched_county = [], [], []
    for pid, grp in g.groupby("Plant Code", sort=False):
        pr = p.loc[pid]
        lat, lon = float(pr["Latitude"]), float(pr["Longitude"])
        check(lat == lat and lon == lon, f"plant {pid}: no coordinates")
        check(not (-80 < lat < -71 and 40 < lon < 46), f"plant {pid}: latitude and longitude look reversed")
        pt = shapely.Point(lon, lat)
        status = "in_state"
        if not state_poly.contains(pt):
            if pid in reviewed:
                check(reviewed[pid]["decision"] == "keep", f"plant {pid}: reviewed as {reviewed[pid]['decision']}")
                status = "reviewed_offshore"
                note = reviewed[pid]["reason"]
            else:
                check(near_shore.contains(pt), f"plant {pid} ({pr['Plant Name']}): {lat}, {lon} is outside New York and not in shoreline_review.csv")
                status = "shoreline_exception"
                note = "within about 10 km of the state outline (waterfront or simplified shoreline); kept"
            exceptions.append({"plant_id": pid, "name": pr["Plant Name"], "lat": lat, "lon": lon, "eia_county": pr["County"], "note": note})
        hits = tree.query(pt, predicate="intersects")
        fips = None
        if len(hits) == 1:
            geoid = tree_ids[hits[0]]
            if norm_county(county_geom.loc[geoid, "NAME"]) == norm_county(pr["County"]):
                fips = geoid
        if fips is None:
            unmatched_county.append({"plant_id": pid, "name": pr["Plant Name"], "eia_county": pr["County"],
                                     "spatial_county": county_geom.loc[tree_ids[hits[0]], "NAME"] if len(hits) == 1 else None})
        by_group = grp.groupby("group")["mw"].sum().sort_values(ascending=False)
        yrs = grp["year"].dropna()
        feats.append({"type": "Feature", "geometry": {"type": "Point", "coordinates": [round(lon, 5), round(lat, 5)]},
                      "properties": {"year": EIA860_YEAR, "plant_id": str(pid), "name": pr["Plant Name"], "county_fips": fips,
                                     "eia_county": pr["County"], "fuel_groups": list(by_group.index),
                                     "nameplate_mw": round(float(grp["mw"].sum()), 1),
                                     "storage_mw": round(float(grp.loc[grp["group"] == "storage", "mw"].sum()), 1),
                                     "generator_count": int(len(grp)),
                                     "first_year": int(yrs.min()) if len(yrs) else None, "last_year": int(yrs.max()) if len(yrs) else None,
                                     "operator": pr.get("Utility Name") if isinstance(pr.get("Utility Name"), str) else None,
                                     "location_check": status}})
    feats.sort(key=lambda f: -f["properties"]["nameplate_mw"])
    plant_total = round(sum(f["properties"]["nameplate_mw"] for f in feats), 1)
    gen_total_by_plant = round(sum(round(float(v), 1) for v in g.groupby("Plant Code")["mw"].sum()), 1)
    check(abs(plant_total - gen_total_by_plant) < 0.05, f"plant sums {plant_total} != generator sums {gen_total_by_plant}")
    check(abs(plant_total - filtered_total) < 0.5, f"plant sums {plant_total} MW vs filtered generators {filtered_total} MW")
    ids = [f["properties"]["plant_id"] for f in feats]
    check(len(ids) == len(set(ids)), "duplicate plant IDs")
    write_json("plants.geojson", {"type": "FeatureCollection", "features": feats})
    totals = Counter()
    for _, r in g.iterrows():
        totals[r["group"]] += r["mw"]
    manifest["plants"] = {
        "source": f"EIA-860, final {EIA860_YEAR} data (released {EIA860_RELEASE})", "file": rec, "year": EIA860_YEAR,
        "filter": "State = NY and Status = OP (operating), Operable sheet of 3_1_Generator; plants joined from 2___Plant by Plant Code",
        "generators": int(len(g)), "generator_rows_before_dedup": int(n_raw), "duplicate_generator_keys_removed": dups,
        "plants": len(feats), "nameplate_mw_total": plant_total, "filtered_generator_mw_total": filtered_total,
        "mw_by_fuel_group": {k: round(v, 1) for k, v in sorted(totals.items(), key=lambda kv: -kv[1])},
        "fuel_groups": dict(FUEL_GROUPS), "fuel_rule": "Each generator's group comes from Energy Source 1, except pumped-storage hydro and batteries/flywheels, which come from Technology. A plant lists its groups by MW, largest first.",
        "county_fips_rule": "Set only when the plant's point falls in exactly one county and that county's name matches EIA's County field.",
        "county_unmatched": unmatched_county, "shoreline_exceptions": exceptions,
        "zone_assignment": "None. A zone label point cannot place a plant in a market zone, and EIA's RTO location field is free text, not a crosswalk. Plants are not totalled by zone.",
        "license_review": LICENSES["eia"],
    }


# ------------------------------------------------------------------ projects
def build_projects(manifest):
    src = json.loads((HERE / "projects_src.json").read_text())
    need = ["project_id", "title", "sponsor", "stage", "as_of", "case_id", "filing_url", "need", "cost_basis", "payer_evidence", "route_id", "sources"]
    for r in src["records"]:
        for k in need:
            check(k in r, f"project {r.get('project_id')}: missing {k}")
        check(r["route_id"] is None, f"project {r['project_id']}: a route needs a documented approval before it can be drawn")
        check(all(len(s) == 3 and s[0].startswith("https://") for s in r["sources"]), f"project {r['project_id']}: every source needs a URL, a title and a date")
        date.fromisoformat(r["as_of"])
    write_json("projects.json", {"schema": SCHEMA, "records": src["records"]})
    manifest["projects"] = {"records": len(src["records"]), "verified_filings": sum(bool(r["case_id"]) for r in src["records"]),
                            "license_review": LICENSES["projects"]}


# ------------------------------------------------------------------ manifest
def finish(manifest):
    try:
        commit = subprocess.run(["git", "rev-parse", "--short", "HEAD"], cwd=HERE, capture_output=True, text=True, check=True).stdout.strip()
    except Exception:
        commit = None
    stamp = datetime.now(timezone.utc)
    manifest.update({"schema": SCHEMA, "version": stamp.strftime("%Y.%m.%d.%H%M"), "release_id": stamp.strftime("r%Y%m%dT%H%MZ"),
                     "built_utc": now_utc(), "build_commit": commit})
    publish_stage()
    manifest["lines"] = {"published": False, "reason": "Transmission lines are a conditional layer. The distributor, reuse terms, coverage, voltage units and vintage were not confirmed for this release, so no lines are drawn."}
    assets = {}
    for f in sorted(OUT.rglob("*.json")) + sorted(OUT.rglob("*.geojson")):
        if f.name == "manifest.json":
            continue
        rel = f.relative_to(OUT).as_posix()
        meta = {"bytes": f.stat().st_size, "sha256": sha_file(f)}
        if f.suffix == ".geojson":
            meta["features"] = len(json.loads(f.read_text())["features"])
        assets[rel] = meta
    manifest["assets"] = assets
    body = json.dumps(manifest, ensure_ascii=False, allow_nan=False, indent=1).encode()
    (OUT / "manifest.json").write_bytes(body)
    print(f"release {manifest['release_id']}: {len(assets)} assets")


def main():
    import shutil
    shutil.rmtree(STAGE, ignore_errors=True)
    only_prices = len(sys.argv) > 1 and sys.argv[1] == "prices"
    mpath = OUT / "manifest.json"
    manifest = json.loads(mpath.read_text()) if mpath.exists() else {}
    zones = read_zones()
    if not only_prices:
        n = build_zones(zones)
        manifest["zones"] = {"points": n, "lookup": "power-build/zones.csv (reviewed PTID lookup, kept apart from geometry)",
                             "placement_reference": "https://www.nyiso.com/documents/20142/3037451/1-Power-Systems-Fundamentals.pdf/eb28fc43-0ed2-f4f4-6ca5-503a118082a3",
                             "rule": "One label point per zone, placed by hand inside the zone as NYISO draws it, near its main load center. Approximate market locations, not boundaries; no zone polygon file was used and no boundaries were traced."}
        counties = build_boundaries(manifest)
        build_plants(counties, manifest)
        build_projects(manifest)
    build_prices(zones, manifest)
    finish(manifest)


if __name__ == "__main__":
    try:
        main()
    except CheckFailed as e:
        print(f"CHECK FAILED: {e}. Nothing was replaced.", file=sys.stderr)
        sys.exit(1)
