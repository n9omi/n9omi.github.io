"""Build labor/minimum-wage/data.json: state minimum wages, restaurant and hospitality jobs
and pay by state, every qualifying state minimum-wage increase since 2001, and a pooled
(stacked) difference-in-differences across all of them.

Sources, all through FRED's public CSV download (no key):
  STTMINWG{ST}              state minimum wage by year, Department of Labor;
                            states with none (Alabama, Louisiana, Mississippi, South Carolina,
                            Tennessee) follow the federal minimum, FEDMINNFRWG
  SMU{fips}00007072200001SA restaurant jobs: food services and drinking places, seasonally adjusted, BLS
  {ST}LEIH                  leisure and hospitality jobs, seasonally adjusted, BLS
  SMU{fips}00007000000003   average hourly earnings in leisure and hospitality, BLS, from 2007

Each run fetches about 200 series, so it skips itself if data.json is under six days old
(pass --force to rebuild anyway). Runs from .github/workflows/refresh.yml.

    python3 labor/minimum-wage/build.py [--force] [--reuse]

--reuse recomputes events and estimates from the series already in data.json, without fetching.
"""
import csv
import datetime as dt
import io
import json
import math
import pathlib
import sys
import time
import urllib.request

import numpy as np

OUT = pathlib.Path(__file__).with_name("data.json")
FRED = "https://fred.stlouisfed.org/graph/fredgraph.csv?id="
UA = {"User-Agent": "n9omi.github.io labor dashboard"}
FIRST_YEAR = 2001          # the Labor Department's table gives every year's rate from 2000 on
MIN_RISE = 0.05            # an increase must be at least 5% to count as an event
WIN = 24                   # months on each side of the event

STATES = {  # postal: (fips, name)
    "AL": ("01", "Alabama"), "AK": ("02", "Alaska"), "AZ": ("04", "Arizona"), "AR": ("05", "Arkansas"),
    "CA": ("06", "California"), "CO": ("08", "Colorado"), "CT": ("09", "Connecticut"), "DE": ("10", "Delaware"),
    "DC": ("11", "District of Columbia"), "FL": ("12", "Florida"), "GA": ("13", "Georgia"), "HI": ("15", "Hawaii"),
    "ID": ("16", "Idaho"), "IL": ("17", "Illinois"), "IN": ("18", "Indiana"), "IA": ("19", "Iowa"),
    "KS": ("20", "Kansas"), "KY": ("21", "Kentucky"), "LA": ("22", "Louisiana"), "ME": ("23", "Maine"),
    "MD": ("24", "Maryland"), "MA": ("25", "Massachusetts"), "MI": ("26", "Michigan"), "MN": ("27", "Minnesota"),
    "MS": ("28", "Mississippi"), "MO": ("29", "Missouri"), "MT": ("30", "Montana"), "NE": ("31", "Nebraska"),
    "NV": ("32", "Nevada"), "NH": ("33", "New Hampshire"), "NJ": ("34", "New Jersey"), "NM": ("35", "New Mexico"),
    "NY": ("36", "New York"), "NC": ("37", "North Carolina"), "ND": ("38", "North Dakota"), "OH": ("39", "Ohio"),
    "OK": ("40", "Oklahoma"), "OR": ("41", "Oregon"), "PA": ("42", "Pennsylvania"), "RI": ("44", "Rhode Island"),
    "SC": ("45", "South Carolina"), "SD": ("46", "South Dakota"), "TN": ("47", "Tennessee"), "TX": ("48", "Texas"),
    "UT": ("49", "Utah"), "VT": ("50", "Vermont"), "VA": ("51", "Virginia"), "WA": ("53", "Washington"),
    "WV": ("54", "West Virginia"), "WI": ("55", "Wisconsin"), "WY": ("56", "Wyoming"),
}
# states that share a land border (Alaska and Hawaii have none)
BORDERS = {
    "AL": "FL GA MS TN", "AZ": "CA CO NM NV UT", "AR": "LA MO MS OK TN TX", "CA": "AZ NV OR",
    "CO": "AZ KS NE NM OK UT WY", "CT": "MA NY RI", "DE": "MD NJ PA", "DC": "MD VA", "FL": "AL GA",
    "GA": "AL FL NC SC TN", "ID": "MT NV OR UT WA WY", "IL": "IA IN KY MO WI", "IN": "IL KY MI OH",
    "IA": "IL MN MO NE SD WI", "KS": "CO MO NE OK", "KY": "IL IN MO OH TN VA WV", "LA": "AR MS TX",
    "ME": "NH", "MD": "DC DE PA VA WV", "MA": "CT NH NY RI VT", "MI": "IN OH WI", "MN": "IA ND SD WI",
    "MS": "AL AR LA TN", "MO": "AR IA IL KS KY NE OK TN", "MT": "ID ND SD WY", "NE": "CO IA KS MO SD WY",
    "NV": "AZ CA ID OR UT", "NH": "MA ME VT", "NJ": "DE NY PA", "NM": "AZ CO OK TX", "NY": "CT MA NJ PA VT",
    "NC": "GA SC TN VA", "ND": "MN MT SD", "OH": "IN KY MI PA WV", "OK": "AR CO KS MO NM TX",
    "OR": "CA ID NV WA", "PA": "DE MD NJ NY OH WV", "RI": "CT MA", "SC": "GA NC", "SD": "IA MN MT ND NE WY",
    "TN": "AL AR GA KY MO MS NC VA", "TX": "AR LA NM OK", "UT": "AZ CO ID NV WY", "VT": "MA NH NY",
    "VA": "DC KY MD NC TN WV", "WA": "ID OR", "WV": "KY MD OH PA VA", "WI": "IA IL MI MN", "WY": "CO ID MT NE SD UT",
}
OUTCOMES = {
    "rest": ("Restaurant jobs", lambda st, f: f"SMU{f}000007072200001SA"),
    "lh": ("Leisure and hospitality jobs", lambda st, f: f"{st}LEIH"),
    "pay": ("Leisure and hospitality hourly pay", lambda st, f: f"SMU{f}000007000000003"),
}


def fred(code):
    err = None
    for attempt in range(4):
        try:
            with urllib.request.urlopen(urllib.request.Request(FRED + code, headers=UA), timeout=60) as r:
                text = r.read().decode()
            out = {}
            for row in list(csv.reader(io.StringIO(text)))[1:]:
                if len(row) == 2 and row[1] not in (".", ""):
                    out[row[0][:7]] = float(row[1])
            return out
        except Exception as e:  # rate limit or network hiccup; a 404 means FRED has no such series
            err = e
            if getattr(e, "code", None) == 404:
                break
            time.sleep(3 * (attempt + 1))
    print(f"  no data for {code}: {err}")
    return {}


def mi(k):
    return int(k[:4]) * 12 + int(k[5:7]) - 1


def mk(i):
    return f"{i // 12}-{i % 12 + 1:02d}"


def pack(d):
    if not d:
        return None
    ks = sorted(d)
    a, b = mi(ks[0]), mi(ks[-1])
    return {"start": ks[0], "v": [None if mk(i) not in d else round(d[mk(i)], 3) for i in range(a, b + 1)]}


def unpack(p):
    return {mk(mi(p["start"]) + j): v for j, v in enumerate(p["v"]) if v is not None} if p else {}


def find_events(mw):
    """A state's increase of at least MIN_RISE in its January 1 rate, with a clean window: no
    increase in the two years before, and at least one neighbor whose rate stayed put from two
    years before to two years after. Increases that only matched a federal rise are skipped."""
    fed = {2008: 5.85, 2009: 6.55, 2010: 7.25}
    events = []
    for st, rates in mw.items():
        for y in range(FIRST_YEAR + 2, max(rates) + 1):
            old, new = rates.get(y - 1), rates.get(y)
            if old is None or new is None or new < old * (1 + MIN_RISE):
                continue
            if rates.get(y - 2) != old:
                continue  # rose the year before too: no clean before-period
            if fed.get(y) is not None and abs(new - fed[y]) < 0.005:
                continue  # just followed the federal minimum
            ctrl = [n for n in BORDERS.get(st, "").split() if n in mw and
                    all(mw[n].get(z) == mw[n].get(y - 2) and mw[n].get(z) is not None for z in range(y - 2, y + 3))]
            if ctrl:
                # a window from two years before to two years after that runs into 2020–2021
                covid = y - 2 <= 2021 and y + 1 >= 2020
                events.append({"st": st, "year": y, "from": old, "to": new, "ctrl": sorted(ctrl), "covid": covid})
    return sorted(events, key=lambda e: (e["year"], e["st"]))


def stacked(events, series, outcome):
    """Pooled DiD: each event's treated state and its clean neighbors, 24 months either side,
    log outcome, with event-by-state and event-by-month effects; standard errors clustered by state.
    Returns the overall estimate and quarter-by-quarter event-study estimates."""
    rows = []  # (event id, state, rel month, y, treated)
    used = []
    for k, e in enumerate(events):
        if e["covid"]:
            continue  # the pandemic hit states' hospitality jobs too unevenly to compare across
        e0 = (e["year"] * 12)  # January of the event year
        units = [(e["st"], 1)] + [(c, 0) for c in e["ctrl"]]
        block, ok_treated, n_ctrl = [], False, 0
        for st, tr in units:
            d = series[outcome].get(st, {})
            vals = [d.get(mk(e0 + r)) for r in range(-WIN, WIN)]
            if any(v is None or v <= 0 for v in vals):
                continue  # a state without the full window drops out of this event
            block += [(k, st, r, math.log(v), tr) for r, v in zip(range(-WIN, WIN), vals)]
            ok_treated = ok_treated or tr == 1
            n_ctrl += tr == 0
        if ok_treated and n_ctrl:
            rows += block
            used.append(k)
    if len(used) < 3:
        return None
    ev = np.array([r[0] for r in rows]); st = np.array([r[1] for r in rows]); rel = np.array([r[2] for r in rows])
    y = np.array([r[3] for r in rows]); tr = np.array([r[4] for r in rows], dtype=float)
    unit = np.array([f"{a}|{b}" for a, b in zip(ev, st)]); cell = np.array([f"{a}|{b}" for a, b in zip(ev, rel)])

    def within(x):  # two-way demeaning; exact because each event's panel is balanced
        x = np.asarray(x, dtype=float)
        mu_u = {u: x[unit == u].mean() for u in np.unique(unit)}
        mu_t = {c: x[cell == c].mean() for c in np.unique(cell)}
        mu_e = {k: x[ev == k].mean() for k in np.unique(ev)}
        return x - np.array([mu_u[u] for u in unit]) - np.array([mu_t[c] for c in cell]) + np.array([mu_e[k] for k in ev])

    def ols_cluster(Y, X):
        XtX = X.T @ X
        b = np.linalg.solve(XtX, X.T @ Y)
        e = Y - X @ b
        inv = np.linalg.inv(XtX)
        meat = np.zeros_like(XtX)
        groups = np.unique(st)
        for g in groups:
            s = X[st == g].T @ e[st == g]
            meat += np.outer(s, s)
        G, n, k = len(groups), len(Y), X.shape[1]
        c = G / (G - 1) * (n - 1) / (n - k)  # the usual small-sample factor, as statsmodels applies it
        V = c * inv @ meat @ inv
        return b, np.sqrt(np.diag(V)), G

    Y = within(y)
    post = (rel >= 0).astype(float)
    b, se, G = ols_cluster(Y, within(tr * post)[:, None])
    # event study by quarter from the event, the quarter before it left out
    qs = [q for q in range(-WIN // 3, WIN // 3) if q != -1]
    q_of = np.floor_divide(rel, 3)
    Xq = np.column_stack([within(tr * (q_of == q)) for q in qs])
    bq, seq, _ = ols_cluster(Y, Xq)
    from math import erf, sqrt
    p = 2 * (1 - 0.5 * (1 + erf(abs(b[0] / se[0]) / sqrt(2))))
    return {
        "est": float(b[0]), "se": float(se[0]), "p": float(p), "events": len(used), "states": int(G), "n": int(len(Y)),
        "used": used,
        "quarters": [{"q": q, "est": float(e), "se": float(s)} for q, e, s in zip(qs, bq, seq)] + [{"q": -1, "est": 0.0, "se": 0.0}],
    }


def main():
    force = "--force" in sys.argv
    if OUT.exists() and not force:
        try:
            built = dt.datetime.fromisoformat(json.loads(OUT.read_text())["built"].replace("Z", "+00:00"))
            if dt.datetime.now(dt.timezone.utc) - built < dt.timedelta(days=6):
                print("minimum-wage data is under six days old; skipping (use --force)")
                return
        except Exception:
            pass
    if "--reuse" in sys.argv:
        old = json.loads(OUT.read_text())
        mw = {st: {int(y): v for y, v in s["mw"].items()} for st, s in old["states"].items()}
        series = {k: {st: unpack(s[k]) for st, s in old["states"].items()} for k in OUTCOMES}
        return finish(mw, series)
    from concurrent.futures import ThreadPoolExecutor
    jobs = []
    for st, (fips, name) in STATES.items():
        jobs.append(("mw", st, f"STTMINWG{st}"))
        jobs += [(key, st, code(st, fips)) for key, (_, code) in OUTCOMES.items()]
    jobs.append(("fed", "US", "FEDMINNFRWG"))
    with ThreadPoolExecutor(max_workers=6) as pool:  # a few at a time, to stay polite to FRED
        got = list(pool.map(lambda j: fred(j[2]), jobs))
    mw, series = {}, {k: {} for k in OUTCOMES}
    fed = {}
    for (key, st, code), d in zip(jobs, got):
        if key == "fed":
            fed = {int(k[:4]): round(v, 2) for k, v in d.items() if k[5:7] == "01" and int(k[:4]) >= FIRST_YEAR - 1}
    for (key, st, code), d in zip(jobs, got):
        if key == "fed":
            continue
        if key == "mw":
            mw[st] = {int(k[:4]): round(v, 2) for k, v in d.items() if int(k[:4]) >= FIRST_YEAR - 1}
        else:
            series[key][st] = d
    no_state_rate = [st for st in STATES if not mw[st]]
    for st in no_state_rate:
        mw[st] = dict(fed)  # no state minimum: the federal one applies
    # where a state's rate is below the federal minimum, the federal one applies
    for st in STATES:
        mw[st] = {y: max(v, fed.get(y, 0)) for y, v in mw[st].items()}
    missing = [f"{k}:{st}" for k in OUTCOMES for st in STATES if not series[k][st]]
    print("federal minimum used for", no_state_rate)
    print(f"fetched {len(jobs)} series; missing: {missing or 'none'}")
    finish(mw, series)


def finish(mw, series):
    # carry each state's last listed rate forward to the latest year in the table
    last = max(max(r) for r in mw.values() if r)
    for st, rates in mw.items():
        cur = None
        for y in range(FIRST_YEAR - 1, last + 1):
            if y in rates:
                cur = rates[y]
            elif cur is not None:
                rates[y] = cur
    events = find_events(mw)
    pooled = {k: stacked(events, series, k) for k in OUTCOMES}
    out = {
        "built": dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%dT%H:%MZ"),
        "win": WIN, "minRise": MIN_RISE, "firstYear": FIRST_YEAR,
        "states": {st: {"name": STATES[st][1], "mw": mw[st], "borders": BORDERS.get(st, "").split(),
                        **{k: pack(series[k][st]) for k in OUTCOMES}} for st in STATES},
        "outcomes": {k: v[0] for k, v in OUTCOMES.items()},
        "events": events,
        "pooled": pooled,
    }
    OUT.write_text(json.dumps(out, separators=(",", ":")) + "\n", encoding="utf-8")
    print(f"wrote {OUT}: {len(events)} events; pooled restaurant jobs {pooled['rest'] and round(pooled['rest']['est'] * 100, 2)}%")


if __name__ == "__main__":
    main()
