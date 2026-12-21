"""Build commodities/data.json: prices, risk and supply-chain spreads.

Prices are daily closes of front-month futures from Yahoo Finance's public
chart endpoint (no key). Runs every weekday from .github/workflows/refresh.yml;
run by hand with `python3 commodities/build.py`.

If a symbol can't be fetched, the previous day's numbers for it are kept and
it is listed under "stale" so the page can say so.
"""
import datetime as dt
import json
import math
import pathlib
import statistics
import time
import urllib.parse
import urllib.request
from zoneinfo import ZoneInfo

OUT = pathlib.Path(__file__).with_name("data.json")
UA = {"User-Agent": "Mozilla/5.0 (compatible; n9omi.github.io commodities dashboard)"}

# symbol, name, unit, group
FUTURES = [
    ("CL=F", "WTI crude oil", "$/bbl", "Energy"),
    ("BZ=F", "Brent crude oil", "$/bbl", "Energy"),
    ("RB=F", "RBOB gasoline", "$/gal", "Energy"),
    ("HO=F", "Heating oil (diesel)", "$/gal", "Energy"),
    ("NG=F", "Henry Hub natural gas", "$/MMBtu", "Energy"),
    ("TTF=F", "Dutch TTF natural gas", "€/MWh", "Energy"),
    ("GC=F", "Gold", "$/oz", "Metals"),
    ("SI=F", "Silver", "$/oz", "Metals"),
    ("PL=F", "Platinum", "$/oz", "Metals"),
    ("PA=F", "Palladium", "$/oz", "Metals"),
    ("HG=F", "Copper", "$/lb", "Metals"),
    ("ALI=F", "Aluminum", "$/t", "Metals"),
    ("ZC=F", "Corn", "¢/bu", "Grains and oilseeds"),
    ("ZW=F", "Wheat (Chicago)", "¢/bu", "Grains and oilseeds"),
    ("ZS=F", "Soybeans", "¢/bu", "Grains and oilseeds"),
    ("ZM=F", "Soybean meal", "$/short ton", "Grains and oilseeds"),
    ("ZL=F", "Soybean oil", "¢/lb", "Grains and oilseeds"),
    ("KC=F", "Coffee", "¢/lb", "Softs"),
    ("CC=F", "Cocoa", "$/t", "Softs"),
    ("SB=F", "Sugar", "¢/lb", "Softs"),
    ("CT=F", "Cotton", "¢/lb", "Softs"),
    ("LE=F", "Live cattle", "¢/lb", "Livestock"),
    ("GF=F", "Feeder cattle", "¢/lb", "Livestock"),
    ("HE=F", "Lean hogs", "¢/lb", "Livestock"),
]
HELPERS = [("EURUSD=X", "Euro in dollars"), ("DX-Y.NYB", "US dollar index"), ("BDRY", "Dry bulk freight (BDRY)")]
CORR = ["CL=F", "BZ=F", "NG=F", "TTF=F", "GC=F", "SI=F", "HG=F", "ALI=F", "ZC=F", "ZW=F", "ZS=F", "KC=F", "LE=F", "DX-Y.NYB"]
CORR_NAMES = {"DX-Y.NYB": "US dollar"}

# Futures curves: root, exchange suffix, name, unit, how many months, months traded
MONTH_CODES = "FGHJKMNQUVXZ"
CURVES = [
    ("CL", "NYM", "WTI crude oil", "$/bbl", 12, MONTH_CODES),
    ("NG", "NYM", "Henry Hub natural gas", "$/MMBtu", 12, MONTH_CODES),
    ("ZC", "CBT", "Corn", "¢/bu", 6, "HKNUZ"),
    ("HG", "CMX", "Copper", "$/lb", 6, "HKNUZ"),
]


def chart(symbol, rng="2y"):
    url = ("https://query1.finance.yahoo.com/v8/finance/chart/" + urllib.parse.quote(symbol)
           + f"?range={rng}&interval=1d")
    for attempt in range(4):
        try:
            with urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=30) as r:
                res = json.load(r)["chart"]["result"][0]
            closes = res["indicators"]["quote"][0]["close"]
            tz = ZoneInfo(res["meta"].get("exchangeTimezoneName") or "UTC")
            raw = [(dt.datetime.fromtimestamp(t, tz), c)
                   for t, c in zip(res.get("timestamp", []), closes) if c is not None]
            # Completed daily bars share one time of day (midnight for futures, the 9:30 open for
            # funds). A last point at any other time is a live quote from a session still trading,
            # e.g. after futures reopen at 6 pm New York time, so it is not a close: leave it out.
            if len(raw) >= 2 and raw[-1][0].time() != raw[-2][0].time():
                raw.pop()
            pts = [(d.date().isoformat(), c) for d, c in raw]
            # Yahoo can return two bars for the same day; keep the last.
            series = list(dict(pts).items())
            return res["meta"], series
        except Exception as e:  # network hiccup or rate limit: back off and retry
            err = e
            time.sleep(2 * (attempt + 1))
    raise RuntimeError(f"{symbol}: {err}")


def log_returns(values):
    return [math.log(b / a) for a, b in zip(values, values[1:]) if a > 0 and b > 0]


def stdev_ann(r):
    return statistics.stdev(r) * math.sqrt(252) if len(r) > 2 else None


def pct(a, b):
    return None if a in (None, 0) or b is None else (b / a - 1) * 100


def close_on_or_before(series, day):
    best = None
    for d, v in series:
        if d <= day:
            best = v
        else:
            break
    return best


def risk(series):
    """Realized volatility, its 1-year percentile, 1-day VaR/ES and drawdown."""
    vals = [v for _, v in series]
    year = vals[-253:]
    r = log_returns(year)
    vol = stdev_ann(r[-21:])
    rolling = [stdev_ann(r[i - 21:i]) for i in range(21, len(r) + 1)]
    vol_pct = None
    if vol is not None and rolling:
        vol_pct = round(100 * sum(1 for x in rolling if x <= vol) / len(rolling))
    out = {"vol": vol and round(vol * 100, 1), "volPct": vol_pct}
    if len(r) >= 100:
        srt = sorted(r)
        k = max(1, int(0.05 * len(srt)))
        out["var95"] = round(-(math.exp(srt[k - 1]) - 1) * 100, 2)
        out["es95"] = round(-(math.exp(statistics.mean(srt[:k])) - 1) * 100, 2)
    peak, mdd = year[0], 0.0
    for v in year:
        peak = max(peak, v)
        mdd = min(mdd, v / peak - 1)
    out["mdd"] = round(mdd * 100, 1)
    return out


def row(symbol, name, unit, meta, series):
    last_day, price = series[-1]
    prev = series[-2][1] if len(series) > 1 else None
    day = dt.date.fromisoformat(last_day)
    # Yahoo's continuous "=F" series follows the front month. Its shortName
    # sometimes names the next contract before the price rolls, so no
    # contract month is shown.
    return {
        "sym": symbol, "name": name, "unit": unit,
        "exchange": meta.get("exchangeName"), "date": last_day,
        "price": price, "chg": None if prev is None else price - prev, "pct": pct(prev, price),
        "m1": pct(close_on_or_before(series, (day - dt.timedelta(days=30)).isoformat()), price),
        "ytd": pct(close_on_or_before(series, f"{day.year - 1}-12-31"), price),
        "y1": pct(close_on_or_before(series, (day - dt.timedelta(days=365)).isoformat()), price),
        "spark": [round(v, 4) for _, v in series[-66:]],  # about three months
        **risk(series),
    }


def aligned(series_by_sym, syms):
    """Dates where every symbol has a close, and each symbol's closes on them."""
    common = None
    for s in syms:
        d = {k for k, _ in series_by_sym[s]}
        common = d if common is None else common & d
    days = sorted(common or [])
    maps = {s: dict(series_by_sym[s]) for s in syms}
    return days, {s: [maps[s][d] for d in days] for s in syms}


def spread(series_by_sym, syms, fn, days_back=365):
    days, v = aligned(series_by_sym, syms)
    start = (dt.date.fromisoformat(days[-1]) - dt.timedelta(days=days_back)).isoformat() if days else ""
    pts = [[d, round(fn(*(v[s][i] for s in syms)), 4)] for i, d in enumerate(days) if d >= start]
    vals = [p[1] for p in pts]
    z = None
    if len(vals) > 20 and statistics.stdev(vals) > 0:
        z = round((vals[-1] - statistics.mean(vals)) / statistics.stdev(vals), 2)
    return {"series": pts, "last": vals[-1] if vals else None, "z": z}


SPREADS = [
    {"id": "crack", "name": "3-2-1 crack spread", "unit": "$/bbl", "syms": ["CL=F", "RB=F", "HO=F"],
     "fn": lambda cl, rb, ho: (2 * rb * 42 + ho * 42 - 3 * cl) / 3,
     "what": "What a refiner earns turning three barrels of crude into two of gasoline and one of diesel. "
             "Wide spreads mean products are scarce relative to crude."},
    {"id": "brentwti", "name": "Brent minus WTI", "unit": "$/bbl", "syms": ["BZ=F", "CL=F"],
     "fn": lambda bz, cl: bz - cl,
     "what": "The premium for seaborne crude over US inland crude. It has to cover shipping for US exports to flow."},
    {"id": "lng", "name": "Europe minus US gas (TTF − Henry Hub)", "unit": "$/MMBtu",
     "syms": ["TTF=F", "EURUSD=X", "NG=F"],
     "fn": lambda ttf, eur, ng: ttf * eur / 3.41214 - ng,
     "what": "The gap that pays for liquefying, shipping and regasifying US LNG to Europe. "
             "TTF is converted from €/MWh at the day's euro rate."},
    {"id": "crush", "name": "Soybean board crush", "unit": "$/bu", "syms": ["ZM=F", "ZL=F", "ZS=F"],
     "fn": lambda zm, zl, zs: zm * 0.022 + zl * 0.11 - zs / 100,
     "what": "A crusher's margin: 44 lb of meal plus 11 lb of oil from a 60 lb bushel, minus the bean. "
             "Soybean oil demand from renewable diesel has pushed it around."},
    {"id": "cugold", "name": "Copper-to-gold ratio", "unit": "ratio × 1,000",
     "syms": ["HG=F", "GC=F"], "fn": lambda hg, gc: hg / gc * 1000,
     "what": "Industrial demand against safe-haven demand. It tends to rise when markets expect growth."},
    {"id": "freight", "name": "Dry bulk freight (BDRY)", "unit": "$ per share", "syms": ["BDRY"],
     "fn": lambda b: b,
     "what": "An exchange-traded fund holding freight futures for ships that carry grain, coal and iron ore. "
             "A rough read on what it costs to move bulk commodities."},
    {"id": "dollar", "name": "US dollar index", "unit": "index", "syms": ["DX-Y.NYB"], "fn": lambda d: d,
     "what": "Most commodities are priced in dollars, so a stronger dollar makes them dearer everywhere else."},
]


def curve(root, exch, n, months, today):
    pts, y, m = [], today.year, today.month
    tried = 0
    while len(pts) < n and tried < 30:
        code = MONTH_CODES[m - 1]
        if code in months:
            sym = f"{root}{code}{str(y)[-2:]}.{exch}"
            try:
                meta, series = chart(sym, "5d")
                if series:
                    pts.append({"label": dt.date(y, m, 1).strftime("%b %y"), "sym": sym, "price": series[-1][1]})
            except Exception:
                pass  # expired or not listed yet
            time.sleep(0.3)
        tried += 1
        m += 1
        if m == 13:
            m, y = 1, y + 1
    return pts


def main():
    old = json.loads(OUT.read_text()) if OUT.exists() else {}
    old_rows = {r["sym"]: r for g in old.get("groups", []) for r in g["rows"]}
    series, metas, stale = {}, {}, []
    for sym, *_ in FUTURES + [(h, None) for h, _ in HELPERS]:
        try:
            metas[sym], series[sym] = chart(sym)
        except Exception as e:
            print("skip", e)
            stale.append(sym)
        time.sleep(0.3)
    if not series:
        raise SystemExit("No prices fetched; leaving data.json as it was.")

    groups = {}
    for sym, name, unit, group in FUTURES:
        r = row(sym, name, unit, metas[sym], series[sym]) if sym in series else old_rows.get(sym)
        if r:
            groups.setdefault(group, []).append(r)

    spreads = []
    for s in SPREADS:
        if all(x in series for x in s["syms"]):
            spreads.append({k: s[k] for k in ("id", "name", "unit", "what")}
                           | spread(series, s["syms"], s["fn"]))
        else:
            prev = next((p for p in old.get("spreads", []) if p["id"] == s["id"]), None)
            if prev:
                spreads.append(prev)

    corr_syms = [s for s in CORR if s in series]
    days, v = aligned(series, corr_syms)
    rets = {s: log_returns(v[s][-91:]) for s in corr_syms}
    names = {sym: name for sym, name, *_ in FUTURES} | CORR_NAMES
    matrix = [[round(statistics.correlation(rets[a], rets[b]), 2) for b in corr_syms] for a in corr_syms]

    today = dt.date.fromisoformat(max(s[-1][0] for s in series.values()))
    curves = []
    for root, exch, name, unit, n, months in CURVES:
        pts = curve(root, exch, n, months, today)
        if len(pts) >= 3:
            curves.append({"root": root, "name": name, "unit": unit, "points": pts})
        else:
            prev = next((c for c in old.get("curves", []) if c["root"] == root), None)
            if prev:
                curves.append(prev)

    data = {
        "updated": dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%dT%H:%MZ"),
        "asOf": today.isoformat(),
        "groups": [{"name": g, "rows": rows} for g, rows in groups.items()],
        "spreads": spreads,
        "corr": {"syms": corr_syms, "names": [names.get(s, s) for s in corr_syms], "days": len(days[-91:]) - 1,
                 "matrix": matrix},
        "curves": curves,
        "stale": stale,
    }
    OUT.write_text(json.dumps(data, ensure_ascii=False, separators=(",", ":")) + "\n", encoding="utf-8")
    print(f"wrote {OUT} as of {today}; stale: {stale or 'none'}")


if __name__ == "__main__":
    main()
