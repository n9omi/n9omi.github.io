"""Build the US contracts series and backtest for the Cybersecurity page from the files fetch.py saved.

    python fetch.py 2026-12-15      # one vintage of raw files in raw/2026-12-15/
    python build.py 2026-12-15      # monthly.csv, predictions.csv, manifest.json in ../cybersecurity/data/

The US view is published only if every check below passes; otherwise the manifest says why and the
page shows a research note instead of numbers.
"""
import csv
import hashlib
import io
import json
import subprocess
import sys
from collections import defaultdict
from datetime import date, datetime, timedelta, timezone
from decimal import Decimal
from pathlib import Path

import numpy as np

HERE = Path(__file__).resolve().parent
OUT = HERE.parent / "cybersecurity" / "data"
LAG_DAYS = 120          # months ending fewer than this many days before retrieval are left out
MIN_TRAIN = 36          # first origin: 36 consecutive months
HORIZONS = [1, 3, 6, 12]
MIN_PAIRS = 12          # origins needed before the selection rule can pick the challenger
GAIN_NEEDED = 0.05      # challenger must cut MAE by at least 5%
API = "https://api.usaspending.gov/api/v2"


def ym(d):
    return f"{d.year:04d}-{d.month:02d}"


def add_months(s, k):
    y, m = map(int, s.split("-"))
    m += k
    y += (m - 1) // 12
    m = (m - 1) % 12 + 1
    return f"{y:04d}-{m:02d}"


def month_end(s):
    y, m = map(int, s.split("-"))
    nxt = date(y + (m == 12), m % 12 + 1, 1)
    return nxt - timedelta(days=1)


def months_between(a, b):
    out, s = [], a
    while s <= b:
        out.append(s)
        s = add_months(s, 1)
    return out


def sha(b):
    return hashlib.sha256(b).hexdigest()


# ------------------------------------------------------------------ ingest
def ingest(vintage):
    raw = HERE / "raw" / vintage
    files = sorted(raw.glob("tx_*.json"))
    if not files:
        raise SystemExit(f"no raw files in {raw}")
    checks, quarantine, dup_collapsed = {}, [], 0
    monthly = {}
    hashes = {}
    required = {"Award ID", "Mod", "Action Date", "Transaction Amount", "generated_internal_id", "product_or_service_code", "Awarding Agency"}
    for f in files:
        body = f.read_bytes()
        hashes[f.name] = sha(body)
        rec = json.loads(body)
        m = rec["month"]
        rows = rec["rows"]
        for r in rows:
            missing = required - set(r)
            if missing:
                raise SystemExit(f"schema drift in {f.name}: missing {sorted(missing)}")
        complete = len(rows) == rec["reported_count"]
        groups = defaultdict(list)
        bad_psc = 0
        for r in rows:
            psc = (r["product_or_service_code"] or "").strip().upper()
            if psc != "DJ01":
                bad_psc += 1
                continue
            if not r["Action Date"] or r["Action Date"][:7] != m:
                raise SystemExit(f"{f.name}: action date {r['Action Date']} outside {m}")
            key = (str(r["generated_internal_id"]), str(r["Mod"]), r["Action Date"])
            amt = Decimal(str(r["Transaction Amount"] if r["Transaction Amount"] is not None else "0"))
            groups[key].append((amt, r.get("Action Type"), r.get("Awarding Agency")))
        net, n, awards, agencies = Decimal("0"), 0, set(), set()
        for key, versions in groups.items():
            if len(set(versions)) > 1:
                # rows that share a key but disagree: quarantined, none counted, until the revision order is known
                quarantine.append({"month": m, "award": key[0], "mod": key[1], "date": key[2], "amounts": [str(v[0]) for v in versions]})
                continue
            dup_collapsed += len(versions) - 1
            net += versions[0][0]
            agencies.add(versions[0][2])
            awards.add(key[0])
            n += 1
        monthly[m] = {"net_usd": net, "transaction_count": n, "award_count": len(awards), "complete_download": complete,
                      "rows": len(rows), "reported_count": rec["reported_count"], "retrieved_utc": rec["retrieved_utc"], "non_dj01": bad_psc, "agencies": agencies}
    return monthly, quarantine, dup_collapsed, hashes


# ------------------------------------------------------------------ reconcile with USAspending's own totals
def reconcile(vintage, monthly):
    raw = HERE / "raw" / vintage
    tm = json.loads((raw / "totals_month.json").read_text())
    tf = json.loads((raw / "totals_fiscal_year.json").read_text())
    api_month = {}
    for r in tm["results"]:
        fy, fm = int(r["time_period"]["fiscal_year"]), int(r["time_period"]["month"])
        y = fy - 1 if fm <= 3 else fy
        mo = fm + 9 if fm <= 3 else fm - 3
        api_month[f"{y:04d}-{mo:02d}"] = Decimal(str(r["Contract_Obligations"]))
    diffs = {}
    for m, v in monthly.items():
        a = api_month.get(m, Decimal("0"))
        diffs[m] = float(v["net_usd"] - a)
    fy_sum = defaultdict(Decimal)
    for m, v in monthly.items():
        y, mo = map(int, m.split("-"))
        fy_sum[y + 1 if mo >= 10 else y] += v["net_usd"]
    fy_api = {int(r["time_period"]["fiscal_year"]): Decimal(str(r["Contract_Obligations"])) for r in tf["results"]}
    fy_diff = {fy: float(fy_sum[fy] - fy_api.get(fy, Decimal("0"))) for fy in sorted(fy_sum)}
    return diffs, fy_diff, {fy: float(v) for fy, v in fy_api.items()}, sha((raw / "totals_month.json").read_bytes()), sha((raw / "totals_fiscal_year.json").read_bytes())


# ------------------------------------------------------------------ models
def design(months_idx, months):
    """Intercept, linear trend, 11 calendar-month dummies (January is the reference)."""
    X = []
    for t, m in zip(months_idx, months):
        mo = int(m[5:7])
        row = [1.0, float(t)] + [1.0 if mo == k else 0.0 for k in range(2, 13)]
        X.append(row)
    return np.array(X)


def forecast(model, y, months, origin_i, h):
    """Forecast y at origin_i + h using y[0..origin_i] only (USD millions)."""
    target = origin_i + h
    if model == "snaive":
        j = target - 12
        return y[j] if 0 <= j <= origin_i else None
    if model == "last":
        return y[origin_i]
    if model == "ols":
        idx = list(range(origin_i + 1))
        X = design(idx, [months[i] for i in idx])
        beta, *_ = np.linalg.lstsq(X, np.array(y[: origin_i + 1]), rcond=None)
        tm = add_months(months[origin_i], h)
        return float(design([target], [tm])[0] @ beta)
    raise ValueError(model)


def backtest(series_months, y):
    preds = []
    n = len(y)
    for oi in range(MIN_TRAIN - 1, n):
        for h in range(1, 13):
            ti = oi + h
            for model in ("snaive", "ols", "last"):
                f = forecast(model, y, series_months, oi, h)
                if f is None:
                    continue
                actual = y[ti] if ti < n else None
                preds.append({"origin": series_months[oi], "target_month": add_months(series_months[oi], h), "horizon": h, "model": model,
                              "forecast": f, "actual": actual})
    return preds


def scores(preds):
    out = {}
    for h in HORIZONS:
        by = defaultdict(dict)
        for p in preds:
            if p["horizon"] == h and p["actual"] is not None:
                by[p["origin"]][p["model"]] = (p["forecast"], p["actual"])
        origins = sorted(o for o, d in by.items() if all(k in d for k in ("snaive", "ols", "last")))  # identical origins for every model
        row = {"cases": len(origins)}
        for model in ("snaive", "ols", "last"):
            e = np.array([by[o][model][0] - by[o][model][1] for o in origins]) if origins else np.array([])
            row[model] = {"mae": float(np.mean(np.abs(e))) if len(e) else None, "rmse": float(np.sqrt(np.mean(e ** 2))) if len(e) else None}
        base = row["snaive"]["mae"]
        for model in ("ols", "last"):
            row[model]["gain"] = (1 - row[model]["mae"] / base) if base and row[model]["mae"] is not None else None
        g = row["ols"]["gain"]
        row["decision"] = ("ols" if (g is not None and g >= GAIN_NEEDED and len(origins) >= MIN_PAIRS) else "snaive")
        row["exploratory"] = len(origins) < MIN_PAIRS
        out[h] = row
    return out


# ------------------------------------------------------------------ main
def main():
    vintage = sys.argv[1] if len(sys.argv) > 1 else datetime.now(timezone.utc).strftime("%Y-%m-%d")
    vdate = date.fromisoformat(vintage)
    monthly, quarantine, dups, hashes = ingest(vintage)
    diffs, fy_diff, fy_api, h_m, h_f = reconcile(vintage, monthly)
    cfg = json.loads((HERE / "series.json").read_text())
    first = cfg["first_month"]
    eligible = [m for m in sorted(monthly) if m >= first and (month_end(m) + timedelta(days=LAG_DAYS)) <= vdate]
    last = eligible[-1] if eligible else None
    problems = []
    if not eligible:
        problems.append("no eligible months")
    span = months_between(first, last) if last else []
    missing = [m for m in span if m not in monthly or not monthly[m]["complete_download"]]
    if missing:
        problems.append(f"unverified months: {missing}")
    rec_bad = {m: d for m, d in diffs.items() if m in span and abs(d) > 1.0}
    if rec_bad:
        problems.append(f"monthly totals differ from USAspending's by more than $1 in {len(rec_bad)} months")
    if quarantine:
        problems.append(f"{len(quarantine)} conflicting transaction versions")
    y = [float(monthly[m]["net_usd"]) / 1e6 for m in span]
    if len(y) < MIN_TRAIN + 1:
        problems.append(f"only {len(y)} eligible months; the backtest needs at least {MIN_TRAIN + 1}")
    preds = backtest(span, y) if len(y) >= MIN_TRAIN + 1 else []
    sc = scores(preds) if preds else {}
    # exceptions to document: negative months, September spikes, agency coverage by fiscal year
    negatives = [m for m in span if monthly[m]["net_usd"] < 0]
    fy_of = lambda m: int(m[:4]) + (1 if int(m[5:]) >= 10 else 0)
    sept = {}
    agencies_fy = defaultdict(set)
    for m in span:
        agencies_fy[fy_of(m)] |= monthly[m]["agencies"]
    for fy in sorted({fy_of(m) for m in span}):
        ms = [m for m in span if fy_of(m) == fy]
        if f"{fy - 1}-09" in ms or f"{fy}-09" in ms:
            sep = f"{fy}-09"
            if sep in ms:
                mean = sum(float(monthly[x]["net_usd"]) for x in ms) / len(ms)
                sept[str(fy)] = round(float(monthly[sep]["net_usd"]) / mean, 2) if mean else None
    tx_jump = [m for m in span if monthly[m]["transaction_count"] > 1000]
    status = "published" if not problems else "in review"

    stage = HERE / "stage"
    stage.mkdir(exist_ok=True)
    # monthly.csv
    buf = io.StringIO()
    w = csv.writer(buf, lineterminator="\n")
    w.writerow(["month", "net_usd", "transaction_count", "award_count", "coverage", "vintage"])
    for m in span:
        v = monthly[m]
        w.writerow([m, f"{v['net_usd']:.2f}", v["transaction_count"], v["award_count"], "verified" if v["complete_download"] else "missing", vintage])
    monthly_csv = buf.getvalue().encode()
    # predictions.csv: the backtest, then the forward forecast from the last eligible month
    buf = io.StringIO()
    w = csv.writer(buf, lineterminator="\n")
    w.writerow(["origin", "target_month", "horizon", "model", "forecast_usd", "actual_usd", "vintage"])
    for p in preds:
        w.writerow([p["origin"], p["target_month"], p["horizon"], p["model"], f"{p['forecast'] * 1e6:.2f}", "" if p["actual"] is None else f"{p['actual'] * 1e6:.2f}", vintage])
    pred_csv = buf.getvalue().encode()
    # self-test: a known seasonal fixture must come back exactly from the seasonal naive model
    fx_m = months_between("2020-01", "2024-12")
    fx_y = [10.0 + (5.0 if m.endswith("-09") else 0.0) + 0.0 for m in fx_m]
    fx = backtest(fx_m, fx_y)
    assert all(abs(p["forecast"] - p["actual"]) < 1e-9 for p in fx if p["model"] == "snaive" and p["actual"] is not None), "seasonal fixture failed"
    fx_ols = [p for p in fx if p["model"] == "ols" and p["actual"] is not None]
    assert all(abs(p["forecast"] - p["actual"]) < 1e-6 for p in fx_ols), "OLS fixture failed"

    try:
        commit = subprocess.run(["git", "rev-parse", "--short", "HEAD"], cwd=HERE, capture_output=True, text=True, check=True).stdout.strip()
    except Exception:
        commit = None
    scen = (OUT / "scenarios.json").read_bytes()
    stamp = datetime.now(timezone.utc)
    manifest = {
        "release_id": stamp.strftime("c%Y%m%dT%H%MZ"), "built_utc": stamp.strftime("%Y-%m-%dT%H:%M:%SZ"), "code_version": commit,
        "scenarios": {"file": "scenarios.json", "sha256": sha(scen), "source_url": json.loads(scen)["source_url"], "source_date": json.loads(scen)["source_date"]},
        "us_contracts": {
            "status": status, "problems": problems,
            "series_label": "US federal DJ01 obligations", "units": "USD, nominal; models in USD millions",
            "vintage": vintage, "retrieval": {"api": API, "endpoint": "search/spending_by_transaction", "filter": {"award_type_codes": ["A", "B", "C", "D"], "psc_codes": ["DJ01"]},
                                               "first_retrieved_utc": min(v["retrieved_utc"] for v in monthly.values()), "last_retrieved_utc": max(v["retrieved_utc"] for v in monthly.values()),
                                               "raw_file_sha256": hashes},
            "coverage": {"first_month": first, "last_month": last, "months": len(span), "missing": missing},
            "cutoff": last, "lag_days": LAG_DAYS,
            "files": {"monthly.csv": {"sha256": sha(monthly_csv), "rows": len(span)}, "predictions.csv": {"sha256": sha(pred_csv), "rows": len(preds)}},
            "checks": {"reconciliation_monthly_max_abs_diff_usd": max((abs(d) for m, d in diffs.items() if m in span), default=None),
                       "reconciliation_fy_diff_usd": fy_diff, "usaspending_fy_totals_usd": fy_api, "totals_sha256": {"month": h_m, "fiscal_year": h_f},
                       "identical_duplicates_collapsed": dups, "conflicting_versions_quarantined": quarantine[:50], "conflicting_versions_count": len(quarantine),
                       "seasonal_fixture": "passed", "negative_months": negatives,
                       "september_vs_fy_mean": sept, "agencies_by_fy": {str(k): len(v) for k, v in sorted(agencies_fy.items())},
                       "months_over_1000_transactions": tx_jump,
                       "exceptions_note": "September is the last month of the federal fiscal year and is usually the largest; the seasonal models keep it. From September 2023 to July 2024 the number of transactions rose to about 770 to 2,600 a month while dollars stayed in their usual range: many small actions, not a jump in spending. Dollars, not counts, are modelled.", "non_dj01_rows": sum(v["non_dj01"] for v in monthly.values())},
            "exclusions": cfg["exclusions"],
            "scores": {str(h): v for h, v in sc.items()},
            "evaluation_label": "retrospective, revised data",
            "build": {
                "first_month": first, "last_month": last,
                "start_rule": cfg["start_rule"], "start_sources": cfg["start_sources"],
                "lag_rule": f"Months are used only once {LAG_DAYS} days have passed since the month ended, and only when the download for the month is complete. This buffer can’t guarantee completeness; it will be extended if successive snapshots show material revisions.",
                "reconciliation": "Monthly sums of the downloaded transactions are compared with USAspending’s own monthly and fiscal-year totals for the same filter (prime contracts, PSC DJ01). Fiscal years run October to September.",
                "revisions": f"Only one snapshot ({vintage}) exists so far, so every score is retrospective, computed on revised data. Each refresh saves its own vintage for real-time evaluation later.",
                "evaluation": f"Expanding window: the first origin has {MIN_TRAIN} consecutive months. At each origin every model is fit only on data through that month, then forecasts 1 to 12 months ahead; a forecast is scored once its target month is observed. All models are scored on the same origins.",
                "decision_rule": f"Seasonal naive stays the default unless the challenger cuts MAE by at least {int(GAIN_NEEDED * 100)}% at the selected horizon over {MIN_PAIRS} or more paired origins. This is a proposed rule; with fewer origins the comparison is marked exploratory.",
            },
        },
    }
    if status != "published":
        manifest["us_contracts"]["note"] = "The monthly series for PSC DJ01 is in review and isn’t shown yet: " + "; ".join(problems) + "."
    # archive this vintage, and compare it with the one before it
    vdir = OUT / "vintages"
    prev = sorted(p for p in vdir.glob("monthly_*.csv") if p.stem.split("_")[1] < vintage) if vdir.exists() else []
    rev = {"previous_vintage": None}
    if prev:
        old = {r["month"]: float(r["net_usd"]) for r in csv.DictReader(io.StringIO(prev[-1].read_text()))}
        changes = {m: round(float(monthly[m]["net_usd"]) - old[m], 2) for m in span if m in old and abs(float(monthly[m]["net_usd"]) - old[m]) > 0.005}
        material = {m: d for m, d in changes.items() if old[m] and abs(d / old[m]) > 0.01}
        rev = {"previous_vintage": prev[-1].stem.split("_")[1], "months_revised": len(changes), "months_revised_over_1pct": sorted(material),
               "note": "If revisions over 1% keep reaching months older than the 120-day buffer, the buffer will be extended."}
    manifest["us_contracts"]["revisions_vs_previous"] = rev
    (stage / "manifest.json").write_text(json.dumps(manifest, indent=1, ensure_ascii=False))
    if status == "published":
        vdir.mkdir(exist_ok=True)
        (vdir / f"monthly_{vintage}.csv").write_bytes(monthly_csv)
    (stage / "monthly.csv").write_bytes(monthly_csv)
    (stage / "predictions.csv").write_bytes(pred_csv)
    (stage / "manifest.json").write_text(json.dumps(manifest, indent=1, ensure_ascii=False))
    published = (OUT / "manifest.json").exists() and json.loads((OUT / "manifest.json").read_text()).get("us_contracts", {}).get("status") == "published"
    if status != "published" and published:
        # keep the last good release in place; record why this attempt wasn't published
        (OUT / "last_attempt.json").write_text(json.dumps({"vintage": vintage, "built_utc": manifest["built_utc"], "status": status, "problems": problems}, indent=1))
    else:
        for f in ("monthly.csv", "predictions.csv", "manifest.json"):
            if status != "published" and f != "manifest.json":
                (OUT / f).unlink(missing_ok=True)
                continue
            (stage / f).replace(OUT / f)
        (OUT / "last_attempt.json").unlink(missing_ok=True)
    print(status, problems, "months", len(span), "preds", len(preds))
    for h, v in sc.items():
        print(h, v)


if __name__ == "__main__":
    main()
