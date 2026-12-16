"""Build the long-run data behind three Labor pages.

    labor/history.json          real wages against GDP and corporate wealth, since 1964
    labor/inequity/data.json    wealth and income inequity
    labor/poverty/data.json     poverty since 1959

None of the sources needs a key: FRED's CSV download, the Census Bureau's
historical income and poverty tables, and the Federal Reserve's Distributional
Financial Accounts. Runs from .github/workflows/refresh.yml with the other
dashboard builds. Needs openpyxl (pip install openpyxl).

    python3 labor/long_build.py
"""
import csv
import datetime as dt
import io
import json
import pathlib
import re
import time
import urllib.request
import zipfile

import openpyxl

HERE = pathlib.Path(__file__).parent
UA = {"User-Agent": "n9omi.github.io labor dashboard (github.com/n9omi/n9omi.github.io)"}
CENSUS = "https://www2.census.gov/programs-surveys"
DFA = "https://www.federalreserve.gov/releases/z1/dataviz/download/zips/dfa.zip"
# Robert Shiller's monthly S&P 500 data, kept current as CSV by the Datasets project (public domain).
SP500 = "https://raw.githubusercontent.com/datasets/s-and-p-500/main/data/data.csv"


def get(url):
    err = None
    for attempt in range(3):
        try:
            req = urllib.request.Request(url, headers=UA)
            with urllib.request.urlopen(req, timeout=90) as r:
                return r.read()
        except Exception as e:  # network hiccups: try again, then give up loudly
            err = e
            time.sleep(4 * (attempt + 1))
    raise SystemExit(f"download failed: {url}: {err}")


def fred(series_id):
    """{'YYYY-MM': value} from FRED's CSV download. Missing values ('.') are skipped."""
    text = get(f"https://fred.stlouisfed.org/graph/fredgraph.csv?id={series_id}").decode()
    out = {}
    for row in list(csv.reader(io.StringIO(text)))[1:]:
        if len(row) == 2 and row[1] not in (".", ""):
            out[row[0][:7]] = float(row[1])
    if not out:
        raise SystemExit(f"FRED returned no data for {series_id}")
    return out


def quarterly(monthly):
    """Average the months of each quarter, keyed by the quarter's first month.
    A quarter missing a month (the October 2025 shutdown gap) averages the rest,
    but the newest quarter is dropped until all three months are in."""
    sums = {}
    for k, v in monthly.items():
        y, m = k.split("-")
        q = f"{y}-{(int(m) - 1) // 3 * 3 + 1:02d}"
        s = sums.setdefault(q, [0.0, 0])
        s[0] += v
        s[1] += 1
    keys = sorted(sums)
    if sums[keys[-1]][1] < 3:
        keys = keys[:-1]
    return {k: sums[k][0] / sums[k][1] for k in keys}


def pts(d, digits, keys=None):
    return [[k, round(d[k], digits)] for k in (keys or sorted(d)) if k in d]


def year_of(cell):
    """2024, '2024 (2)' -> 2024; anything else -> None."""
    m = re.match(r"^\s*(\d{4})(\s*\(\d+\))*\s*$", str(cell)) if cell is not None else None
    return int(m.group(1)) if m else None


def num(v):
    return float(v) if isinstance(v, (int, float)) else None


def sheet(path):
    wb = openpyxl.load_workbook(io.BytesIO(get(f"{CENSUS}/{path}")), read_only=True, data_only=True)
    return [list(r) for r in wb.worksheets[0].iter_rows(values_only=True)]


def sections(rows):
    """Split a Census historical table into {section title: [rows]} at the
    one-cell title rows ('All Races', 'Black Alone', ...)."""
    out, cur = {}, None
    for r in rows:
        filled = [c for c in r if c is not None]
        if len(filled) == 1 and isinstance(filled[0], str) and r[0] == filled[0] and len(filled[0]) < 70:
            cur = filled[0].strip()
            out[cur] = []
        elif cur:
            out[cur].append(r)
    return out


def by_year(rows, col):
    """{year: value} from one column. Census lists a year twice where a survey
    change happened (2013, 2017); the first row listed matches later years, so
    keep that one."""
    out = {}
    for r in rows:
        y = year_of(r[0])
        if y is not None and y not in out and col < len(r) and num(r[col]) is not None:
            out[y] = num(r[col])
    return out


def ypts(d, digits=1):
    return [[str(y), round(d[y], digits)] for y in sorted(d)]


# ---------------------------------------------------------------------------
# Real wages, GDP and corporate wealth (main Labor page)

def history():
    wage_m = fred("AHETPI")        # avg hourly earnings, production & nonsupervisory, total private, $
    cpi_m = fred("CPIAUCSL")       # CPI-U, all items, SA
    wage, cpi = quarterly(wage_m), quarterly(cpi_m)
    gdp = fred("GDPC1")            # real GDP, billions of chained 2017 $, SAAR
    gdppc = fred("A939RX0Q048SBEA")  # real GDP per capita, chained 2017 $
    ngdp = fred("GDP")             # nominal GDP, billions $, SAAR
    equity = fred("NCBEILQ027S")   # nonfinancial corporate business; corporate equities; liability, millions $
    profits = fred("CPATAX")       # corporate profits after tax with IVA and CCAdj, billions $, SAAR
    sp_m = {}
    for r in csv.DictReader(io.StringIO(get(SP500).decode())):
        if r.get("SP500"):
            sp_m[r["Date"][:7]] = float(r["SP500"])   # monthly average of daily closes
    sp = quarterly(sp_m)

    start = min(wage)              # the wage series begins January 1964
    keys = [k for k in sorted(wage) if k >= start and k in cpi and k in gdp and k in equity and k in profits and k in sp]
    base = keys[-1]
    b = cpi[base]
    real = lambda d, k, scale=1.0: d[k] * b / cpi[k] * scale
    out = {
        "updated": dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%dT%H:%MZ"),
        "base": base,
        "firstMonth": min(wage_m),
        "series": {
            "wage": [[k, round(real(wage, k), 2)] for k in keys],
            "wageNominal": [[k, round(wage[k], 2)] for k in keys],
            "gdp": [[k, round(gdp[k], 1)] for k in keys],
            "gdppc": [[k, round(gdppc[k], 0)] for k in keys],
            "equity": [[k, round(real(equity, k, 1e-6), 3)] for k in keys],
            "profits": [[k, round(real(profits, k), 1)] for k in keys],
            "sp500": [[k, round(real(sp, k), 0)] for k in keys],
        },
        # Real GDP growth if GDP were deflated with the CPI like the other lines, for the methods note.
        "gdpCpiMultiple": round((ngdp[base] / cpi[base]) / (ngdp[keys[0]] / cpi[keys[0]]), 2),
        "gdpMultiple": round(gdp[base] / gdp[keys[0]], 2),
    }
    (HERE / "history.json").write_text(json.dumps(out, separators=(",", ":")) + "\n", encoding="utf-8")
    print(f"history.json: {keys[0]} to {base}, real wage {out['series']['wage'][-1][1]}")


# ---------------------------------------------------------------------------
# Wealth and income inequity

def dfa_rows(z, name):
    rows = list(csv.reader(io.TextIOWrapper(z.open(name), encoding="utf-8")))
    head = rows[0]
    out = []
    for r in rows[1:]:
        y, q = r[0].split(":Q")
        out.append({"date": f"{y}-{(int(q) - 1) * 3 + 1:02d}", "cat": r[1],
                    **{h: (float(v) if v not in ("", None) else None) for h, v in zip(head[2:], r[2:])}})
    return out


def inequity():
    z = zipfile.ZipFile(io.BytesIO(get(DFA)))
    shares = dfa_rows(z, "dfa-networth-shares.csv")
    levels = dfa_rows(z, "dfa-networth-levels.csv")
    race = dfa_rows(z, "dfa-race-levels-detail.csv")

    groups = {"top1": ["TopPt1", "RemainingTop1"], "next9": ["Next9"], "next40": ["Next40"], "bottom50": ["Bottom50"]}
    ws = {g: {} for g in groups}
    for r in shares:
        for g, cats in groups.items():
            if r["cat"] in cats:
                ws[g][r["date"]] = ws[g].get(r["date"], 0) + r["Net worth"]
    last = max(r["date"] for r in levels)
    lv = {g: sum(r["Net worth"] for r in levels if r["date"] == last and r["cat"] in cats) / 1e6 for g, cats in groups.items()}

    nw, hh = {}, {}
    for r in race:
        nw.setdefault(r["cat"], {})[r["date"]] = r["Net worth"]
        hh.setdefault(r["cat"], {})[r["date"]] = r["Household count"]
    per_hh = {c: {d: nw[c][d] * 1e6 / hh[c][d] for d in nw[c] if hh[c].get(d)} for c in nw}
    tot_nw = {d: sum(nw[c][d] for c in nw) for d in nw["White"]}
    tot_hh = {d: sum(hh[c][d] for c in hh) for d in hh["White"]}
    race_latest = {c: {"wealth": round(nw[c][last] / tot_nw[last] * 100, 1),
                       "households": round(hh[c][last] / tot_hh[last] * 100, 1),
                       "perHH": round(per_hh[c][last], -3)} for c in nw}

    gini_f = {int(k[:4]): v for k, v in fred("GINIALLRF").items()}  # families, Census table F-4
    h4 = sheet("cps/tables/time-series/historical-income-households/h04.xlsx")
    gini_h = by_year(h4, 1)

    h1 = sheet("cps/tables/time-series/historical-income-households/h01ar.xlsx")
    real_rows = h1[next(i for i, r in enumerate(h1) if isinstance(r[0], str) and r[0].strip().endswith("Dollars") and not r[0].startswith("Current")):]
    dollar_year = re.match(r"(\d{4})", real_rows[0][0]).group(1)
    pct = {name: by_year(real_rows, col) for name, col in [("p20", 2), ("p40", 3), ("p60", 4), ("p80", 5), ("p95", 6)]}

    h2 = sheet("cps/tables/time-series/historical-income-households/h02ar.xlsx")
    qs = {name: by_year(h2, col) for name, col in [("q1", 2), ("q2", 3), ("q3", 4), ("q4", 5), ("q5", 6), ("top5", 7)]}

    coe, gdi, prof = fred("COE"), fred("GDI"), fred("CPATAX")
    qk = [k for k in sorted(gdi) if k in coe and k in prof]

    out = {
        "updated": dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%dT%H:%MZ"),
        "wealth": {"last": last, "shares": {g: pts(ws[g], 1) for g in ws}, "trillions": {g: round(v, 2) for g, v in lv.items()}},
        "race": {"last": last, "latest": race_latest,
                 "perHH": {c: pts(per_hh[c], -2) for c in ("White", "Black", "Hispanic")}},
        "gini": {"families": ypts(gini_f, 3), "households": ypts(gini_h, 3)},
        "percentiles": {"dollarYear": dollar_year, **{k: ypts(v, 0) for k, v in pct.items()}},
        "incomeShares": {k: ypts(v, 1) for k, v in qs.items()},
        "nationalIncome": {"labor": [[k, round(coe[k] / gdi[k] * 100, 1)] for k in qk],
                           "profits": [[k, round(prof[k] / gdi[k] * 100, 1)] for k in qk]},
    }
    p = HERE / "inequity" / "data.json"
    p.parent.mkdir(exist_ok=True)
    p.write_text(json.dumps(out, separators=(",", ":")) + "\n", encoding="utf-8")
    print(f"inequity/data.json: wealth through {last}, top 1% {out['wealth']['shares']['top1'][-1][1]}%")


# ---------------------------------------------------------------------------
# Poverty

def splice(secs, *names):
    """One race series across the 2002 change in race categories: the 'alone'
    section from 2002 on, the older section before."""
    out = {}
    for name in names:
        for y, v in by_year(secs.get(name, []), 3).items():
            out.setdefault(y, v)
    return out


def poverty():
    t2 = sections(sheet("cps/tables/time-series/historical-poverty-people/hstpov2.xlsx"))
    t3 = sections(sheet("cps/tables/time-series/historical-poverty-people/hstpov3.xlsx"))
    t1 = sheet("cps/tables/time-series/historical-poverty-people/hstpov1.xlsx")
    allr = t2["All Races"]

    mw = fred("FEDMINNFRWG")
    mw_year = {}
    for k, v in mw.items():
        mw_year.setdefault(int(k[:4]), []).append(v)
    mw_annual = {y: sum(v) / len(v) * 2080 for y, v in mw_year.items() if len(v) == 12}

    spm = sheet("supplemental-poverty-measure/tables/time-series/State_OPM_and_SPM_Rates.xlsx")
    spm_year = max(r[0] for r in spm if isinstance(r[0], int))
    states = []
    for r in spm:
        if r[0] == spm_year and r[1] in ("State", "United States"):
            states.append({"name": r[2], "opm": num(r[6]), "opmMoe": num(r[7]), "spm": num(r[10]), "spmMoe": num(r[11])})

    out = {
        "updated": dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%dT%H:%MZ"),
        "rate": ypts(by_year(allr, 3)),
        "number": ypts(by_year(allr, 2), 0),
        "age": {"u18": ypts(by_year(t3["All Races"], 4)), "a18": ypts(by_year(t3["All Races"], 12)),
                "a65": ypts(by_year(t3["All Races"], 16))},
        "race": {"black": ypts(splice(t2, "Black Alone", "Black")),
                 "hispanic": ypts(splice(t2, "Hispanic (any race)")),
                 "asian": ypts(splice(t2, "Asian Alone", "Asian and Pacific Islander")),
                 "whiteNH": ypts(splice(t2, "White Alone, Not Hispanic", "White, Not Hispanic"))},
        "threshold3": ypts(by_year(t1, 7), 0),
        "threshold4": ypts(by_year(t1, 8), 0),
        "minWageFT": ypts(mw_annual, 0),
        "minWageNow": round(mw[max(mw)], 2),
        "states": {"year": spm_year, "rows": states},
    }
    p = HERE / "poverty" / "data.json"
    p.parent.mkdir(exist_ok=True)
    p.write_text(json.dumps(out, separators=(",", ":")) + "\n", encoding="utf-8")
    print(f"poverty/data.json: {out['rate'][0]} to {out['rate'][-1]}")


def main():
    failed = []
    for step in (history, inequity, poverty):
        try:
            step()
        except (Exception, SystemExit) as e:  # one source down shouldn't block the others
            failed.append(f"{step.__name__}: {e}")
    if failed:
        raise SystemExit("; ".join(failed))


if __name__ == "__main__":
    main()
