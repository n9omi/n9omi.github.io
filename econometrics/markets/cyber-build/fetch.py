"""Download every prime contract transaction coded PSC DJ01 from USAspending, one calendar month at a
time, into raw/<vintage>/. Also saves USAspending's own monthly and fiscal-year totals for the same
filter, used to reconcile the build. Run:  python fetch.py [vintage]   (vintage defaults to today, UTC)"""
import json
import sys
import time
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from datetime import date, datetime, timezone
from pathlib import Path

API = "https://api.usaspending.gov/api/v2"
HERE = Path(__file__).resolve().parent
FIELDS = ["Award ID", "Mod", "Action Date", "Action Type", "Transaction Amount", "Awarding Agency", "Awarding Sub Agency",
          "internal_id", "generated_internal_id", "product_or_service_code", "Award Type"]
FILTER = {"award_type_codes": ["A", "B", "C", "D"], "psc_codes": ["DJ01"]}
START = date(2020, 10, 1)  # FY2021: the first fiscal year of the DJ01 code


def post(path, body, tries=5):
    for k in range(tries):
        try:
            req = urllib.request.Request(f"{API}/{path}", data=json.dumps(body).encode(), headers={"Content-Type": "application/json", "User-Agent": "n9omi.github.io cyber build"})
            with urllib.request.urlopen(req, timeout=120) as r:
                return json.loads(r.read())
        except Exception as e:
            if k == tries - 1:
                raise
            time.sleep(2 * (k + 1))


def month_range(d):
    nxt = date(d.year + (d.month == 12), d.month % 12 + 1, 1)
    return d, date.fromordinal(nxt.toordinal() - 1), nxt


def fetch_month(first, out):
    a, b, _ = month_range(first)
    rows, page = [], 1
    while True:
        r = post("search/spending_by_transaction/", {"filters": {**FILTER, "time_period": [{"start_date": a.isoformat(), "end_date": b.isoformat()}]},
                                                     "fields": FIELDS, "limit": 100, "page": page, "sort": "Action Date", "order": "asc"})
        rows += r["results"]
        if not r["page_metadata"]["hasNext"]:
            break
        page += 1
    count = post("search/spending_by_transaction_count/", {"filters": {**FILTER, "time_period": [{"start_date": a.isoformat(), "end_date": b.isoformat()}]}})
    rec = {"month": a.strftime("%Y-%m"), "retrieved_utc": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
           "endpoint": "search/spending_by_transaction", "filter": FILTER, "reported_count": count["results"]["contracts"], "rows": rows}
    (out / f"tx_{a:%Y-%m}.json").write_text(json.dumps(rec))
    return a, len(rows), count["results"]["contracts"]


def main():
    vintage = sys.argv[1] if len(sys.argv) > 1 else datetime.now(timezone.utc).strftime("%Y-%m-%d")
    out = HERE / "raw" / vintage
    out.mkdir(parents=True, exist_ok=True)
    today = date.fromisoformat(vintage)
    months, d = [], START
    while d <= today:
        months.append(d)
        d = month_range(d)[2]
    todo = [m for m in months if not (out / f"tx_{m:%Y-%m}.json").exists()]
    with ThreadPoolExecutor(4) as ex:
        for a, n, c in ex.map(lambda m: fetch_month(m, out), todo):
            print(a, n, c, "MISMATCH" if n != c else "")
    end = months[-1]
    for group in ("month", "fiscal_year"):
        r = post("search/spending_over_time/", {"group": group, "filters": {**FILTER, "time_period": [{"start_date": START.isoformat(), "end_date": month_range(end)[1].isoformat()}]}})
        (out / f"totals_{group}.json").write_text(json.dumps({"retrieved_utc": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"), "filter": FILTER, **r}))
    print("done", vintage, len(months), "months")


if __name__ == "__main__":
    main()
