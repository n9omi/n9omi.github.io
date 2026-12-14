"""Build commodities/econometrics/data.json: monthly open-data series for the model lab.

Every series is monthly. Most come from FRED's public CSV download (no key), which
republishes EIA spot prices, the IMF's Primary Commodity Prices, BLS price indexes and
Federal Reserve data. Daily FRED series are averaged by calendar month, and the current
month is left out until it is over. The Geopolitical Risk Index comes from Dario Caldara
and Matteo Iacoviello's spreadsheet and needs xlrd (`pip install xlrd`).

If a series can't be fetched, the last good copy in data.json is kept and the series is
listed under "stale". Runs every weekday from .github/workflows/refresh.yml; run by hand
with `python3 commodities/econometrics/build.py`.
"""
import csv
import datetime as dt
import io
import json
import pathlib
import time
import urllib.request

OUT = pathlib.Path(__file__).with_name("data.json")
UA = {"User-Agent": "Mozilla/5.0 (compatible; n9omi.github.io econometrics lab)"}
FRED = "https://fred.stlouisfed.org/graph/fredgraph.csv?id="
GPR_URL = "https://www.matteoiacoviello.com/gpr_files/data_gpr_export.xls"

SOURCES = [
    {"id": "eia", "name": "EIA", "long": "U.S. Energy Information Administration spot prices",
     "via": "FRED", "url": "https://www.eia.gov/dnav/pet/pet_pri_spt_s1_m.htm"},
    {"id": "imf", "name": "IMF", "long": "IMF Primary Commodity Prices, monthly averages",
     "via": "FRED", "url": "https://www.imf.org/en/Research/commodity-prices"},
    {"id": "bls", "name": "BLS", "long": "Bureau of Labor Statistics consumer and producer price indexes",
     "via": "FRED", "url": "https://www.bls.gov/"},
    {"id": "fed", "name": "Federal Reserve", "long": "Interest rates, the dollar and industrial production",
     "via": "FRED", "url": "https://www.federalreserve.gov/data.htm"},
    {"id": "gpr", "name": "Geopolitical risk", "long": "Caldara and Iacoviello Geopolitical Risk Index",
     "via": None, "url": "https://www.matteoiacoviello.com/gpr.htm"},
]

# id, source, code, name, unit, kind, daily
#   kind "price": always positive, so logs and % changes make sense
#   kind "rate": can sit at or near zero, so the lab uses differences instead
SERIES = [
    ("wti", "eia", "MCOILWTICO", "WTI crude oil, Cushing", "$/bbl", "price", False),
    ("brent", "eia", "MCOILBRENTEU", "Brent crude oil", "$/bbl", "price", False),
    ("henryhub", "eia", "MHHNGSP", "Henry Hub natural gas", "$/MMBtu", "price", False),
    ("gasoline", "eia", "DGASNYH", "Gasoline, New York Harbor", "$/gal", "price", True),
    ("diesel", "eia", "DDFUELNYH", "Ultra-low-sulfur diesel, New York Harbor", "$/gal", "price", True),
    ("copper", "imf", "PCOPPUSDM", "Copper", "$/t", "price", False),
    ("aluminum", "imf", "PALUMUSDM", "Aluminum", "$/t", "price", False),
    ("nickel", "imf", "PNICKUSDM", "Nickel", "$/t", "price", False),
    ("ironore", "imf", "PIORECRUSDM", "Iron ore", "$/t", "price", False),
    ("wheat", "imf", "PWHEAMTUSDM", "Wheat", "$/t", "price", False),
    ("maize", "imf", "PMAIZMTUSDM", "Corn", "$/t", "price", False),
    ("soybeans", "imf", "PSOYBUSDM", "Soybeans", "$/t", "price", False),
    ("coffee", "imf", "PCOFFOTMUSDM", "Coffee, mild arabica", "¢/lb", "price", False),
    ("cocoa", "imf", "PCOCOUSDM", "Cocoa", "$/t", "price", False),
    ("sugar", "imf", "PSUGAISAUSDM", "Sugar No. 11", "¢/lb", "price", False),
    ("cotton", "imf", "PCOTTINDUSDM", "Cotton", "¢/lb", "price", False),
    ("allcomm", "imf", "PALLFNFINDEXM", "All commodities index", "2016 = 100", "price", False),
    ("energyidx", "imf", "PNRGINDEXM", "Energy price index", "2016 = 100", "price", False),
    ("metalsidx", "imf", "PMETAINDEXM", "Metals price index", "2016 = 100", "price", False),
    ("foodidx", "imf", "PFOODINDEXM", "Food price index", "2016 = 100", "price", False),
    ("cpi", "bls", "CPIAUCSL", "Consumer prices, all items", "1982–84 = 100", "price", False),
    ("cpienergy", "bls", "CPIENGSL", "Consumer prices, energy", "1982–84 = 100", "price", False),
    ("ppi", "bls", "PPIACO", "Producer prices, all commodities", "1982 = 100", "price", False),
    ("ppicrude", "bls", "WPU0561", "Producer prices, crude petroleum", "1982 = 100", "price", False),
    ("fedfunds", "fed", "FEDFUNDS", "Federal funds rate", "%", "rate", False),
    ("gs10", "fed", "GS10", "10-year Treasury yield", "%", "rate", False),
    ("breakeven", "fed", "T10YIE", "10-year breakeven inflation", "%", "rate", True),
    ("dollar", "fed", "TWEXBGSMTH", "Broad dollar index", "Jan 2006 = 100", "price", False),
    ("indpro", "fed", "INDPRO", "Industrial production", "2022 = 100", "price", False),
    ("gpr", "gpr", "GPR", "Geopolitical risk", "1985–2019 = 100", "price", False),
    ("gprt", "gpr", "GPRT", "Geopolitical threats", "1985–2019 = 100", "price", False),
    ("gpra", "gpr", "GPRA", "Geopolitical acts", "1985–2019 = 100", "price", False),
]
FIRST_MONTH = "1985-01"


def get(url, tries=4):
    err = None
    for attempt in range(tries):
        try:
            with urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=60) as r:
                return r.read()
        except Exception as e:  # network hiccup or rate limit: back off and retry
            err = e
            time.sleep(3 * (attempt + 1))
    raise RuntimeError(f"{url}: {err}")


def monthly(rows, daily, this_month):
    """rows: [(YYYY-MM-DD, value)] -> {YYYY-MM: value}, averaging days within a month."""
    sums, counts = {}, {}
    for day, v in rows:
        m = day[:7]
        sums[m] = sums.get(m, 0.0) + v
        counts[m] = counts.get(m, 0) + 1
    out = {}
    for m in sums:
        if m < FIRST_MONTH or (daily and m >= this_month):
            continue
        out[m] = sums[m] / counts[m]
    return out


def fred(code, daily, this_month):
    text = get(FRED + code).decode("utf-8")
    rows = []
    for rec in csv.reader(io.StringIO(text)):
        if len(rec) < 2 or not rec[0][:4].isdigit():
            continue
        try:
            rows.append((rec[0], float(rec[1])))
        except ValueError:  # "." marks a missing day
            pass
    if not rows:
        raise RuntimeError(f"{code}: no rows")
    return monthly(rows, daily, this_month)


def gpr_all():
    import xlrd  # only this source needs it

    book = xlrd.open_workbook(file_contents=get(GPR_URL))
    sheet = book.sheet_by_index(0)
    head = [str(h).strip() for h in sheet.row_values(0)]
    col = {h: i for i, h in enumerate(head)}
    out = {"GPR": {}, "GPRT": {}, "GPRA": {}}
    for r in range(1, sheet.nrows):
        row = sheet.row_values(r)
        serial = row[col["month"]]
        if not isinstance(serial, float) or serial < 20000:
            continue
        m = (dt.date(1899, 12, 30) + dt.timedelta(days=int(serial))).isoformat()[:7]
        if m < FIRST_MONTH:
            continue
        for code in out:
            v = row[col[code]]
            if isinstance(v, float):
                out[code][m] = v
    return out


def pack(values):
    """{YYYY-MM: v} -> start month and a dense list with nulls for gaps."""
    months = sorted(values)
    start, end = months[0], months[-1]
    y, m = int(start[:4]), int(start[5:])
    dense = []
    while True:
        key = f"{y:04d}-{m:02d}"
        v = values.get(key)
        dense.append(None if v is None else float(f"{v:.6g}"))
        if key == end:
            break
        m += 1
        if m == 13:
            y, m = y + 1, 1
    return start, dense


def main():
    old = {}
    if OUT.exists():
        try:
            old = {s["id"]: s for s in json.loads(OUT.read_text())["series"]}
        except Exception:
            old = {}
    this_month = dt.date.today().isoformat()[:7]
    gpr, gpr_err = None, None
    out, stale = [], []
    for sid, src, code, name, unit, kind, daily in SERIES:
        meta = {"id": sid, "src": src, "code": code, "name": name, "unit": unit, "kind": kind}
        try:
            if src == "gpr":
                if gpr is None and gpr_err is None:
                    try:
                        gpr = gpr_all()
                    except Exception as e:
                        gpr_err = e
                if gpr_err is not None:
                    raise gpr_err
                vals = gpr[code]
            else:
                vals = fred(code, daily, this_month)
                time.sleep(0.4)
            if len(vals) < 60:
                raise RuntimeError(f"{code}: only {len(vals)} months")
            meta["start"], meta["v"] = pack(vals)
            meta["daily"] = daily
        except Exception as e:
            print(f"keeping old {sid}: {e}")
            if sid not in old:
                continue
            meta = old[sid]
            stale.append(sid)
        out.append(meta)
    data = {
        "built": dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%dT%H:%MZ"),
        "sources": SOURCES,
        "series": out,
        "stale": stale,
    }
    OUT.write_text(json.dumps(data, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    print(f"wrote {OUT} with {len(out)} series ({len(stale)} stale)")


if __name__ == "__main__":
    main()
