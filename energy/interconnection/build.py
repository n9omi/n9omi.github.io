"""Build energy/interconnection/data.json.

How long does a power project wait in the interconnection queue, how many
never get built, and is the wait different in the counties where data centers
cluster?

Data
  * Lawrence Berkeley National Laboratory, "Queued Up" data file (requests
    through the end of 2024). Pass the path to the workbook as the first
    argument, or it is downloaded.
  * PNNL IM3 Open Source Data Center Atlas (OpenStreetMap-derived facility
    locations), read from its GeoPackage.

Run by hand: python3 energy/interconnection/build.py [queue.xlsx] [atlas.gpkg]
Needs pandas, openpyxl, numpy, statsmodels.
"""
import datetime as dt
import json
import pathlib
import sqlite3
import sys
import tempfile
import urllib.request

import numpy as np
import pandas as pd
from statsmodels.duration.hazard_regression import PHReg

HERE = pathlib.Path(__file__).parent
OUT = HERE / "data.json"
QUEUE_URL = "https://emp.lbl.gov/sites/default/files/2025-08/LBNL_Ix_Queue_Data_File_thru2024.xlsx"
ATLAS_URL = "https://github.com/IMMM-SFA/datacenter-atlas/raw/main/data_center_database/im3_us_data_center_locations.gpkg"
UA = {"User-Agent": "Mozilla/5.0 (compatible; n9omi.github.io research)"}
END = pd.Timestamp("2024-12-31")
REGIONS = ["PJM", "ERCOT", "CAISO"]
TYPES = {"Solar": "Solar", "Wind": "Wind", "Battery": "Battery", "Solar+Battery": "Solar + battery", "Gas": "Gas"}
COHORTS = [(2000, 2009, "2000–09"), (2010, 2014, "2010–14"), (2015, 2019, "2015–19"), (2020, 2024, "2020–24")]
ERCOT_FROM = 2018    # ERCOT withdrawal dates are only reliable from 2018
HUB_MIN = 10          # a "data center county" has at least this many mapped facilities


def fetch(url, suffix):
    path = pathlib.Path(tempfile.gettempdir()) / ("ix_" + suffix)
    if not path.exists():
        path.write_bytes(urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=300).read())
    return path


def excel_date(s):
    return pd.to_datetime(s, unit="D", origin="1899-12-30", errors="coerce")


def cuminc(t, e, grid):
    """Aalen-Johansen cumulative incidence for causes 1 and 2 at the grid times (years)."""
    order = np.argsort(t)
    t, e = t[order], e[order]
    n = len(t)
    surv, c1, c2, i = 1.0, 0.0, 0.0, 0
    out1, out2, g = [], [], 0
    times = np.unique(t)
    k = 0
    for g_t in grid:
        while k < len(times) and times[k] <= g_t:
            at = times[k]
            j = i
            d1 = d2 = 0
            while j < n and t[j] == at:
                d1 += e[j] == 1
                d2 += e[j] == 2
                j += 1
            risk = n - i
            c1 += surv * d1 / risk
            c2 += surv * d2 / risk
            surv *= 1 - (d1 + d2) / risk
            i = j
            k += 1
        out1.append(round(c1, 4))
        out2.append(round(c2, 4))
    return out1, out2


def concordance(score, t, e):
    """Harrell's C for cause 1: higher score should mean earlier completion."""
    idx = np.where(e == 1)[0]
    num = den = 0.0
    for i in idx:
        later = t > t[i]
        den += later.sum()
        num += (score[i] > score[later]).sum() + 0.5 * (score[i] == score[later]).sum()
    return num / den


def main():
    qpath = pathlib.Path(sys.argv[1]) if len(sys.argv) > 1 else fetch(QUEUE_URL, "queue.xlsx")
    apath = pathlib.Path(sys.argv[2]) if len(sys.argv) > 2 else fetch(ATLAS_URL, "atlas.gpkg")
    raw = pd.read_excel(qpath, sheet_name="03. Complete Queue Data", header=1)
    for c in ("q_date", "on_date", "wd_date", "ia_date"):
        raw[c] = excel_date(raw[c])
    raw["mw"] = raw[["mw1", "mw2", "mw3"]].apply(pd.to_numeric, errors="coerce").sum(axis=1)
    raw["fips"] = pd.to_numeric(raw["fips_codes"], errors="coerce").map(lambda v: None if pd.isna(v) else "%05d" % int(v))

    # data centers by county
    con = sqlite3.connect(apath)
    dc = pd.concat([pd.read_sql(f"select state_abb, state_id, county, county_id, operator, name, sqft, lon, lat, type from '{t}'", con)
                    for t in ("building", "point", "campus")])
    dc["fips"] = dc.state_id.str.zfill(2) + dc.county_id.str.zfill(3)
    sites = dc[dc.type != "campus"]                       # campuses overlap their own buildings
    by_county = sites.groupby("fips").agg(n=("name", "size"), sqft=("sqft", "sum"), county=("county", "first"), state=("state_abb", "first"))
    hubs = set(by_county.index[by_county.n >= HUB_MIN])

    # survival sample
    d = raw[raw.region.isin(REGIONS) & raw.q_date.notna()].copy()
    n_all = len(d)
    d["event"] = 0
    d["end"] = END
    op = d.q_status == "operational"
    wd = d.q_status == "withdrawn"
    d.loc[op, "event"] = 1
    d.loc[op, "end"] = d.loc[op, "on_date"]
    d.loc[wd, "event"] = 2
    d.loc[wd, "end"] = d.loc[wd, "wd_date"]
    d = d[d.end.notna() & (d.q_status != "unknown")]
    d["t"] = (d.end - d.q_date).dt.days / 365.25
    late = d.end > END                                   # dated after the data's cutoff: still in the queue at the cutoff
    d.loc[late, "event"] = 0
    d.loc[late, "end"] = END
    d["t"] = (d.end - d.q_date).dt.days / 365.25
    d["q_year"] = d.q_date.dt.year
    d = d[(d.t > 0) & (d.q_year >= 2000) & (d.q_date <= END)]
    completed = d[d.event == 1].copy()                   # operation dates are reliable in all three regions
    d = d[(d.region != "ERCOT") | (d.q_year >= ERCOT_FROM)]
    d["hub"] = d.fips.isin(hubs).astype(int)
    d["type"] = d.type_clean.map(TYPES).fillna("Other")
    dropped = n_all - len(d)

    grid = [round(x * 0.25, 2) for x in range(0, 41)]     # 0 to 10 years
    regions = []
    for r in REGIONS:
        s = d[d.region == r]
        c1, c2 = cuminc(s.t.values, s.event.values, grid)
        done = s[s.event == 1]
        regions.append({"region": r, "n": int(len(s)), "operational": int((s.event == 1).sum()), "withdrawn": int((s.event == 2).sum()),
                        "active": int((s.event == 0).sum()), "online": c1, "withdrawn_ci": c2,
                        "median_built": round(float(done.t.median()), 2),
                        "p25_built": round(float(done.t.quantile(.25)), 2), "p75_built": round(float(done.t.quantile(.75)), 2)})

    # the wait is getting longer: projects reaching operation, by the year they came online
    built = completed
    built["on_year"] = built.end.dt.year
    trend = []
    for r in REGIONS:
        s = built[built.region == r].groupby("on_year").t.agg(["median", "size"])
        trend.append({"region": r, "points": [[str(int(y)), round(float(m), 2), int(k)] for y, (m, k) in s.iterrows() if k >= 8 and y >= 2005]})

    # by entry cohort: share online within five years of the request (cumulative incidence)
    cohorts = []
    for lo, hi, label in COHORTS:
        row = {"cohort": label}
        for r in REGIONS:
            s = d[(d.region == r) & d.q_year.between(lo, hi)]
            if len(s) < 50:
                row[r] = None
                continue
            c1, c2 = cuminc(s.t.values, s.event.values, [3, 5])
            full = hi <= 2019                                # five years of follow-up for the whole cohort
            row[r] = {"n": int(len(s)), "online3": c1[0], "online5": c1[1] if full else None, "wd5": c2[1] if full else None, "wd3": c2[0]}
        cohorts.append(row)

    # Cox model for the hazard of reaching operation (withdrawal treated as censoring)
    def design(frame):
        X = pd.DataFrame(index=frame.index)
        X["ERCOT"] = (frame.region == "ERCOT").astype(float)
        X["CAISO"] = (frame.region == "CAISO").astype(float)
        for ty in ("Wind", "Battery", "Solar + battery", "Gas", "Other"):
            X[ty] = (frame.type == ty).astype(float)
        X["Size (log MW)"] = np.log(frame.mw.clip(lower=1)) - np.log(100)
        X["Entered 2010–14"] = frame.q_year.between(2010, 2014).astype(float)
        X["Entered 2015–19"] = frame.q_year.between(2015, 2019).astype(float)
        X["Entered 2020–24"] = (frame.q_year >= 2020).astype(float)
        X["Data center county"] = frame.hub.astype(float)
        return X

    m = d[d.mw > 0]
    X = design(m)
    fit = PHReg(m.t.values, X.values, status=(m.event == 1).astype(int).values, ties="efron").fit(disp=False)
    cox = [{"term": name, "hr": round(float(np.exp(b)), 3), "lo": round(float(np.exp(b - 1.96 * se)), 3),
            "hi": round(float(np.exp(b + 1.96 * se)), 3), "p": float(p)}
           for name, b, se, p in zip(X.columns, fit.params, fit.bse, fit.pvalues)]

    # out-of-time check: fit on requests before 2015, rank the 2015-19 requests
    v = m[m.region != "ERCOT"]
    train, test = v[v.q_year < 2015], v[v.q_year.between(2015, 2019)]
    cols = [c for c in X.columns if c not in ("ERCOT", "Entered 2015–19", "Entered 2020–24")]
    ft = PHReg(train.t.values, design(train)[cols].values, status=(train.event == 1).astype(int).values, ties="efron").fit(disp=False)
    score = design(test)[cols].values @ ft.params
    c_index = concordance(score, test.t.values, test.event.values)
    top = score >= np.quantile(score, 0.8)
    bottom = score <= np.quantile(score, 0.2)
    e5 = test.event.values == 1
    validation = {"train_n": int(len(train)), "test_n": int(len(test)), "c_index": round(float(c_index), 3),
                  "top_fifth_online": round(float(e5[top].mean()), 3), "bottom_fifth_online": round(float(e5[bottom].mean()), 3),
                  "all_online": round(float(e5.mean()), 3)}

    # data center counties: facilities, active queue, and the record of requests filed there
    allq = raw[raw.q_date.notna()].copy()
    region_of = allq.dropna(subset=["fips"]).groupby("fips").region.agg(lambda s: s.value_counts().index[0])
    active = allq[allq.q_status == "active"].groupby("fips").agg(active_n=("mw", "size"), active_mw=("mw", "sum"))
    counties = []
    for fips, row in by_county.sort_values("n", ascending=False).head(20).iterrows():
        s = allq[allq.fips == fips]
        counties.append({"fips": fips, "county": row.county.replace(" County", ""), "state": row.state, "facilities": int(row.n),
                         "sqft_m": round(float(row.sqft) / 1e6, 1), "region": region_of.get(fips),
                         "active_n": int(active.active_n.get(fips, 0)), "active_gw": round(float(active.active_mw.get(fips, 0)) / 1000, 2),
                         "requests": int(len(s)), "built": int((s.q_status == "operational").sum()),
                         "withdrawn": int((s.q_status == "withdrawn").sum())})

    hub_stats = []
    for flag, label in ((1, "Data center counties"), (0, "Other counties")):
        s = d[(d.hub == flag) & d.fips.notna() & (d.q_year <= 2019)]
        c1, c2 = cuminc(s.t.values, s.event.values, [5])
        done = s[s.event == 1]
        hub_stats.append({"group": label, "n": int(len(s)), "online5": c1[0], "wd5": c2[0], "median_built": round(float(done.t.median()), 2)})

    # requests filed 2015-19, by technology: share online and share withdrawn five years later
    by_type = []
    recent = d[d.q_year.between(2015, 2019)]
    for ty in ("Gas", "Wind", "Solar", "Solar + battery", "Battery"):
        s = recent[recent.type == ty]
        c1, c2 = cuminc(s.t.values, s.event.values, [5])
        by_type.append({"type": ty, "n": int(len(s)), "online5": c1[0], "wd5": c2[0], "median_mw": round(float(s.mw.median()), 0)})

    us_active = raw[raw.q_status == "active"]
    hub_active = us_active[us_active.fips.isin(hubs)]
    pts = sites.dropna(subset=["lon", "lat"])
    out = {
        "built": dt.date.today().isoformat(), "through": "2024-12-31",
        "n": int(len(d)), "dropped": int(dropped), "n_total_us": int(len(raw)),
        "grid": grid, "regions": regions, "trend": trend, "cohorts": cohorts,
        "cox": cox, "cox_n": int(len(m)), "cox_events": int((m.event == 1).sum()), "validation": validation,
        "hub_min": HUB_MIN, "hub_counties": len(hubs), "hub_stats": hub_stats,
        "ercot_from": ERCOT_FROM, "by_type": by_type,
        "active_us_gw": round(float(us_active.mw.sum()) / 1000, 0), "active_hub_gw": round(float(hub_active.mw.sum()) / 1000, 1),
        "hub_sites": int(sites.fips.isin(hubs).sum()),
        "dc_sites": int(len(sites)), "dc_counties": int(len(by_county)), "counties": counties,
        "points": [[round(float(x), 3), round(float(y), 3), int(f in hubs)] for x, y, f in zip(pts.lon, pts.lat, pts.fips)],
    }
    OUT.write_text(json.dumps(out, separators=(",", ":")) + "\n")
    print("sample", len(d), "dropped", dropped, "bytes", OUT.stat().st_size)


if __name__ == "__main__":
    main()
