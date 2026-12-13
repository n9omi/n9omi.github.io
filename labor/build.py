"""Build labor/data.json from the BLS public API.

Runs every weekday from .github/workflows/refresh.yml. Without a key the BLS API
allows 25 requests a day and 10 years per request; this uses two. Set
BLS_API_KEY (a free key from https://data.bls.gov/registrationEngine/) to use
version 2 of the API instead.

    python3 labor/build.py
"""
import datetime as dt
import json
import os
import pathlib
import time
import urllib.request

OUT = pathlib.Path(__file__).with_name("data.json")

MONTHLY = {
    "LNS14000000": "Unemployment rate",
    "LNS13327709": "U-6 underemployment rate",
    "CES0000000001": "Nonfarm payroll employment (thousands)",
    "LNS12300060": "Employment-population ratio, ages 25–54",
    "LNS11300000": "Labor force participation rate",
    "CES0500000003": "Average hourly earnings, private (dollars)",
    "CUUR0000SA0": "CPI-U, all items (1982–84 = 100)",
    "JTS000000000000000JOR": "Job openings rate",
    "JTS000000000000000QUR": "Quits rate",
    "JTS000000000000000LDR": "Layoffs and discharges rate",
    "LNS14000003": "Unemployment rate, White",
    "LNS14000006": "Unemployment rate, Black or African American",
    "LNS14000009": "Unemployment rate, Hispanic or Latino",
    "LNU04032183": "Unemployment rate, Asian (not seasonally adjusted)",
    "LNS14000001": "Unemployment rate, men",
    "LNS14000002": "Unemployment rate, women",
    "WSU100": "Major work stoppages beginning in the month",
    "WSU001": "Days idle from major work stoppages in effect (thousands)",
    "LUU0204899600": "Union members, percent of employed",
    "LUU0204899700": "Represented by unions, percent of employed",
}
# These four also get the decade before, for longer union and strike histories.
LONG = ["LUU0204899600", "LUU0204899700", "WSU100", "WSU001"]


def fetch(series, start, end):
    key = os.environ.get("BLS_API_KEY")
    url = f"https://api.bls.gov/publicAPI/{'v2' if key else 'v1'}/timeseries/data/"
    body = {"seriesid": series, "startyear": str(start), "endyear": str(end)}
    if key:
        body["registrationkey"] = key
    req = urllib.request.Request(url, data=json.dumps(body).encode(), headers={"Content-Type": "application/json"})
    for attempt in range(3):
        try:
            with urllib.request.urlopen(req, timeout=60) as r:
                d = json.load(r)
            if d.get("status") != "REQUEST_SUCCEEDED":
                raise RuntimeError(d.get("message"))
            return d["Results"]["series"]
        except Exception as e:
            err = e
            time.sleep(5 * (attempt + 1))
    raise SystemExit(f"BLS request failed: {err}")


def points(s):
    """[[YYYY-MM or YYYY, value], ...] oldest first. Missing months (a value of "-") are skipped."""
    out = []
    for o in s["data"]:
        p = o["period"]
        if o["value"] in ("-", ""):
            continue
        if p.startswith("M") and p != "M13":
            out.append([f"{o['year']}-{p[1:]}", float(o["value"])])
        elif p == "A01":
            out.append([o["year"], float(o["value"])])
    return sorted(out)


def main():
    year = dt.date.today().year
    series = {s["seriesID"]: points(s) for s in fetch(list(MONTHLY), year - 9, year)}
    time.sleep(2)
    for s in fetch(LONG, year - 19, year - 10):
        series[s["seriesID"]] = sorted(points(s) + series.get(s["seriesID"], []))
    data = {
        "updated": dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%dT%H:%MZ"),
        "titles": MONTHLY,
        "series": series,
    }
    OUT.write_text(json.dumps(data, separators=(",", ":")) + "\n", encoding="utf-8")
    latest = series["LNS14000000"][-1]
    print(f"wrote {OUT}; unemployment {latest[1]}% in {latest[0]}")


if __name__ == "__main__":
    main()
