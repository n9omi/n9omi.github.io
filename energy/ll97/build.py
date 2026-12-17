"""Build energy/ll97/data.json: did Local Law 97 make buildings over their emissions cap cut
emissions faster than buildings already under it?

Source: the city's Local Law 84 benchmarking disclosures on NYC Open Data, one dataset per
year to calendar 2021 and one for 2022 on. No key needed. Columns are looked up by their
display names, which stay the same from year to year while the API field names don't.

Each building's emissions are recomputed from its reported energy use with Local Law 97's
2024–2029 coefficients (Administrative Code § 28-320.3.1.1) for every year, so changes over
time reflect how much energy a building used and which fuels, not a cleaner grid. Its cap is
its floor area times the 2024–2029 limit for its type (§ 28-320.3.1; 1 RCNY § 103-14).

Only aggregates are written: no building-level records. The disclosures come out once a
year, so the build skips itself if data.json is under 30 days old (--force to rebuild).

    python3 energy/ll97/build.py [--force]
"""
import datetime as dt
import json
import math
import pathlib
import sys
import time
import urllib.parse
import urllib.request

import numpy as np

OUT = pathlib.Path(__file__).with_name("data.json")
UA = {"User-Agent": "n9omi.github.io energy page"}
API = "https://data.cityofnewyork.us"
BY_YEAR = {2015: "77q4-nkfh", 2016: "utpj-74fz", 2017: "4t62-jm4m", 2018: "4tys-3tzj",
           2019: "wcm8-aq5w", 2020: "usc3-8zwd", 2021: "7x5e-2fxh"}
RECENT = "5zyy-y8am"  # calendar 2022 on, one row per building and year
WANT = {
    "pid": ["Property Id", "Property ID"],
    "type": ["Largest Property Use Type"],
    "type_gfa": ["Largest Property Use Type - Gross Floor Area (ft²)"],
    "gfa": ["Property GFA - Self-Reported (ft²)"],
    "elec": ["Electricity Use - Grid Purchase (kBtu)"],
    "gas": ["Natural Gas Use (kBtu)"],
    "oil2": ["Fuel Oil #2 Use (kBtu)"],
    "oil4": ["Fuel Oil #4 Use (kBtu)"],
    "steam": ["District Steam Use (kBtu)"],
    "eui": ["Weather Normalized Site EUI (kBtu/ft²)"],
    "eui_raw": ["Site EUI (kBtu/ft²)"],
    "year": ["Calendar Year"],
}
# tCO2e per unit, 2024–2029 (§ 28-320.3.1.1); electricity is per kWh, the rest per kBtu
COEF = {"elec_kwh": 0.000288962, "gas": 0.00005311, "oil2": 0.00007421, "oil4": 0.00007529, "steam": 0.00004493}
# 2024–2029 limits, tCO2e per square foot (§ 28-320.3.1): office is group B, apartments R-2
TYPES = {"Multifamily Housing": ("mf", 0.00675), "Office": ("office", 0.00846)}
BASE_YEARS = (2015, 2016)  # sets which buildings start over their cap
REF = 2018                 # the last full year before the law passed in May 2019
FIRST_EST = 2017           # estimation starts after the years that set the groups
MIN_GFA = 50_000           # buildings this size have reported every year since 2015


def get_json(url):
    err = None
    for attempt in range(4):
        try:
            with urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=180) as r:
                return json.loads(r.read())
        except Exception as e:
            err = e
            time.sleep(5 * (attempt + 1))
    raise SystemExit(f"{url}: {err}")


def num(v):
    try:
        x = float(v)
        return x if math.isfinite(x) else None
    except (TypeError, ValueError):
        return None


def fetch(dataset, year=None):
    cols = get_json(f"{API}/api/views/{dataset}.json")["columns"]
    by_name = {c["name"].strip(): c["fieldName"] for c in cols}
    fields = {}
    for key, names in WANT.items():
        for n in names:
            if n in by_name:
                fields[key] = by_name[n]
                break
    missing = [k for k in WANT if k not in fields and k != "year"]
    if missing:
        raise SystemExit(f"{dataset}: no column for {missing}")
    rows, offset = [], 0
    while True:
        q = {"$select": ",".join(fields.values()), "$limit": 50000, "$offset": offset, "$order": ":id"}
        batch = get_json(f"{API}/resource/{dataset}.json?" + urllib.parse.urlencode(q))
        for b in batch:
            rec = {k: b.get(f) for k, f in fields.items()}
            rec["year"] = int(num(rec.get("year"))) if year is None and num(rec.get("year")) else year
            rows.append(rec)
        if len(batch) < 50000:
            break
        offset += 50000
    print(f"  {dataset}: {len(rows)} rows")
    return rows


def clean(rows):
    """One record per building and year, in the two building types, with usable energy data."""
    out = {}
    for r in rows:
        t = TYPES.get((r.get("type") or "").strip())
        pid, y, gfa, tg, elec = r.get("pid"), r.get("year"), num(r.get("gfa")), num(r.get("type_gfa")), num(r.get("elec"))
        if not t or not pid or not y or not gfa or gfa < MIN_GFA or not tg or tg / gfa < 0.9 or not elec or elec <= 0:
            continue
        fuel = {k: max(num(r.get(k)) or 0.0, 0.0) for k in ("gas", "oil2", "oil4", "steam")}
        tco2 = elec / 3.412 * COEF["elec_kwh"] + sum(fuel[k] * COEF[k] for k in fuel)
        ghg = tco2 / gfa
        eui = num(r.get("eui")) or num(r.get("eui_raw"))
        if not (0.001 < ghg < 0.05) or not eui or not (10 < eui < 400):
            continue  # implausible reports: unit mix-ups, missing fuels, vacant floors
        key = (str(pid).strip(), y)
        if key not in out or gfa > out[key]["gfa"]:
            out[key] = {"pid": key[0], "year": y, "t": t[0], "limit": t[1], "gfa": gfa, "ghg": ghg, "eui": eui}
    return list(out.values())


def demean(x, groups, iters=200, tol=1e-10):
    """Remove several sets of fixed effects by alternating projections (works on unbalanced panels)."""
    x = x.astype(float).copy()
    for _ in range(iters):
        before = x.copy()
        for g in groups:
            sums = np.bincount(g, weights=x)
            counts = np.bincount(g)
            x -= (sums / np.maximum(counts, 1))[g]
        if np.max(np.abs(x - before)) < tol:
            break
    return x


def estimate(panel, outcome, years):
    """Event study and difference-in-differences with building and type-by-year effects,
    standard errors clustered by building."""
    pid = np.unique([p["pid"] for p in panel], return_inverse=True)[1]
    ty = np.unique([f'{p["t"]}|{p["year"]}' for p in panel], return_inverse=True)[1]
    y = np.log([p[outcome] for p in panel])
    yr = np.array([p["year"] for p in panel])
    tr = np.array([p["over"] for p in panel], dtype=float)
    groups = [pid, ty]
    Y = demean(y, groups)

    def fit(cols):
        X = np.column_stack([demean(c, groups) for c in cols])
        XtX = X.T @ X
        b = np.linalg.solve(XtX, X.T @ Y)
        e = Y - X @ b
        inv = np.linalg.inv(XtX)
        G = pid.max() + 1
        S = np.zeros((X.shape[1],) * 2)
        scores = np.zeros((G, X.shape[1]))
        np.add.at(scores, pid, X * e[:, None])
        S = scores.T @ scores
        n, k = len(Y), X.shape[1]
        V = G / (G - 1) * (n - 1) / (n - k) * inv @ S @ inv
        return b, np.sqrt(np.diag(V))

    ev_years = [t for t in years if t != REF]
    b, se = fit([tr * (yr == t) for t in ev_years])
    study = [{"year": t, "est": float(e), "se": float(s)} for t, e, s in zip(ev_years, b, se)] + [{"year": REF, "est": 0.0, "se": 0.0}]
    b2, se2 = fit([tr * ((yr >= 2019) & (yr <= 2023)), tr * (yr >= 2024)])
    b3, se3 = fit([tr * (yr >= 2019)])
    return {
        "study": sorted(study, key=lambda s: s["year"]),
        "law": {"est": float(b2[0]), "se": float(se2[0])},
        "caps": {"est": float(b2[1]), "se": float(se2[1])},
        "all": {"est": float(b3[0]), "se": float(se3[0])},
        "n": int(len(Y)), "buildings": int(pid.max() + 1), "over": int(len({p["pid"] for p in panel if p["over"]})),
    }


def main():
    if OUT.exists() and "--force" not in sys.argv:
        try:
            built = dt.datetime.fromisoformat(json.loads(OUT.read_text())["built"].replace("Z", "+00:00"))
            if dt.datetime.now(dt.timezone.utc) - built < dt.timedelta(days=30):
                print("LL97 data is under 30 days old; skipping (use --force)")
                return
        except Exception:
            pass
    rows = []
    for year, ds in BY_YEAR.items():
        rows += fetch(ds, year)
    rows += fetch(RECENT)
    recs = clean(rows)
    years = sorted({r["year"] for r in recs})
    by_b = {}
    for r in recs:
        by_b.setdefault(r["pid"], {})[r["year"]] = r

    # descriptive: share of buildings over their 2024–2029 cap, every reporting building each year
    share = {}
    for key in ("all", "mf", "office"):
        share[key] = []
        for y in years:
            g = [r for r in recs if r["year"] == y and (key == "all" or r["t"] == key)]
            if g:
                share[key].append({"year": y, "over": round(100 * sum(r["ghg"] > r["limit"] for r in g) / len(g), 1), "n": len(g)})

    # the panel: buildings with both base years, the reference year and at least one year from 2019
    out = {"built": dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%dT%H:%MZ"), "years": years, "ref": REF,
           "baseYears": list(BASE_YEARS), "limits": {v[0]: v[1] for v in TYPES.values()}, "coef": COEF,
           "share": share, "variants": {}, "paths": {}}
    for sample in ("all", "near"):
        for key in ("all", "mf", "office"):
            panel = []
            for pid, ys in by_b.items():
                if not all(b in ys for b in BASE_YEARS) or REF not in ys or not any(y >= 2019 for y in ys):
                    continue
                t = ys[REF]["t"]
                if key != "all" and t != key:
                    continue
                if any(ys[b]["t"] != t for b in BASE_YEARS):
                    continue
                ratio = sum(ys[b]["ghg"] for b in BASE_YEARS) / len(BASE_YEARS) / ys[REF]["limit"]
                if sample == "near" and not (0.75 <= ratio <= 1.25):
                    continue  # buildings within a quarter of their cap, on either side
                for y, r in ys.items():
                    if y >= FIRST_EST and r["t"] == t:
                        panel.append({**r, "over": ratio > 1, "ratio": ratio})
            est_years = [y for y in years if y >= FIRST_EST]
            for outcome in ("ghg", "eui"):
                out["variants"][f"{sample}|{key}|{outcome}"] = estimate(panel, outcome, est_years)
            # average log outcome by group and year, against REF, for the chart
            for outcome in ("ghg", "eui"):
                path = {}
                for grp in (True, False):
                    ref = {p["pid"]: math.log(p[outcome]) for p in panel if p["over"] == grp and p["year"] == REF}
                    pts = []
                    for y in est_years:
                        d = [math.log(p[outcome]) - ref[p["pid"]] for p in panel if p["over"] == grp and p["year"] == y and p["pid"] in ref]
                        if d:
                            pts.append({"year": y, "v": round(100 * (math.exp(sum(d) / len(d)) - 1), 2), "n": len(d)})
                    path["over" if grp else "under"] = pts
                out["paths"][f"{sample}|{key}|{outcome}"] = path
            v = out["variants"][f"{sample}|{key}|ghg"]
            print(f"{sample:5s} {key:7s} buildings {v['buildings']:6d} over {v['over']:5d}  law {100*v['law']['est']:+.1f}  caps {100*v['caps']['est']:+.1f}")
    OUT.write_text(json.dumps(out, separators=(",", ":")) + "\n", encoding="utf-8")
    print(f"wrote {OUT}")


if __name__ == "__main__":
    main()
