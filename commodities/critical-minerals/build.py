"""Build commodities/critical-minerals/data.json.

Who produces the critical minerals, how concentrated and how clustered is that
production, and can a sharp fall in a country's output be forecast a year ahead?

Data
  * British Geological Survey, World Mineral Statistics (production by country
    and year from 1970), through its OGC API.
  * World Bank, Worldwide Governance Indicators: political stability and
    absence of violence (estimate).

Run by hand: python3 commodities/critical-minerals/build.py [cached_bgs.json]
Needs numpy. The BGS download takes about fifteen minutes.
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
UA = {"User-Agent": "Mozilla/5.0 (compatible; n9omi.github.io research)"}
BGS = "https://ogcapi.bgs.ac.uk/collections/world-mineral-statistics/items"
WGI = "https://api.worldbank.org/v2/country/all/indicator/GOV_WGI_PV.EST?format=json&per_page=20000&date=1996:2030"

# key, label, stage, BGS commodity, BGS sub-commodity (None = the undivided series)
MINERALS = [
    ("cobalt_mine", "Cobalt", "mine", "cobalt, mine", None),
    ("cobalt_ref", "Cobalt", "refined", "cobalt, refined", None),
    ("nickel_mine", "Nickel", "mine", "nickel, mine", None),
    ("nickel_ref", "Nickel", "refined", "nickel, smelter/refinery", None),
    ("copper_mine", "Copper", "mine", "copper, mine", None),
    ("copper_ref", "Copper", "refined", "copper, refined", None),
    ("graphite", "Graphite", "mine", "graphite", None),
    ("manganese", "Manganese ore", "mine", "manganese ore", None),
    ("ree", "Rare earth oxides", "mine", "rare earth oxides", None),
    ("tungsten", "Tungsten", "mine", "tungsten, mine", None),
    ("antimony", "Antimony", "mine", "antimony, mine", None),
    ("vanadium", "Vanadium", "mine", "vanadium, mine", None),
    ("gallium", "Gallium", "refined", "gallium, primary", None),
    ("germanium", "Germanium", "refined", "germanium metal", None),
    ("indium", "Indium", "refined", "indium, refinery", None),
    ("magnesium", "Magnesium metal", "refined", "magnesium metal, primary", None),
    ("bauxite", "Bauxite", "mine", "bauxite", None),
    ("chromium", "Chromium ore", "mine", "chromium ores and concentrates", None),
    ("tin", "Tin", "mine", "tin, mine", None),
    ("molybdenum", "Molybdenum", "mine", "molybdenum, mine", None),
    ("platinum", "Platinum", "mine", "platinum group metals, mine", "Platinum"),
    ("palladium", "Palladium", "mine", "platinum group metals, mine", "Palladium"),
    ("fluorspar", "Fluorspar", "mine", "fluorspar", None),
]
DROP = -0.25          # a disruption: output falls by a quarter or more in one year
MIN_SHARE = 0.01      # ... at a producer with at least 1% of world output the year before
FIRST, VALID, SPLIT = 1999, 2010, 2016
NEAR_KM = 2000.0


def get_json(url, tries=8):
    for a in range(tries):
        try:
            return json.load(urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=180))
        except Exception as e:                      # noqa: BLE001
            err = e
            time.sleep(3 + 2 * a)
    raise err


def fetch_bgs():
    rows = []
    for commodity in sorted({m[3] for m in MINERALS}):
        off = 0
        while True:
            q = urllib.parse.urlencode({"f": "json", "limit": 2000, "offset": off, "bgs_statistic_type_trans": "Production",
                                        "bgs_commodity_trans": commodity})
            fs = get_json(BGS + "?" + q)["features"]
            for f in fs:
                p = f["properties"]
                rows.append([p["bgs_commodity_trans"], p["bgs_sub_commodity_trans"], p["country_trans"], p["country_iso3_code"],
                             p["year"][:4], p["quantity"], p["units"], p["data_precision_description"],
                             p["pole_of_inaccessibility_longitude"], p["pole_of_inaccessibility_latitude"]])
            if len(fs) < 2000:
                break
            off += 2000
    return rows


def km(a, b):
    (lo1, la1), (lo2, la2) = a, b
    p1, p2 = math.radians(la1), math.radians(la2)
    h = math.sin((p2 - p1) / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(math.radians(lo2 - lo1) / 2) ** 2
    return 2 * 6371.0 * math.asin(math.sqrt(h))


def logit_fit(X, y, ridge=1.0, iters=50):
    """Logistic regression by Newton's method with a small ridge penalty (not on the intercept)."""
    Xb = np.column_stack([np.ones(len(X)), X])
    b = np.zeros(Xb.shape[1])
    pen = np.eye(Xb.shape[1]) * ridge
    pen[0, 0] = 0
    for _ in range(iters):
        p = 1 / (1 + np.exp(-Xb @ b))
        H = Xb.T @ (Xb * (p * (1 - p))[:, None]) + pen
        step = np.linalg.solve(H, Xb.T @ (y - p) - pen @ b)
        b += step
        if np.abs(step).max() < 1e-8:
            break
    cov = np.linalg.inv(H)
    return b, np.sqrt(np.diag(cov))


def auc(y, s):
    order = np.argsort(s)
    ranks = np.empty(len(s))
    ranks[order] = np.arange(1, len(s) + 1)
    for v in np.unique(s):                          # average ranks over ties
        m = s == v
        if m.sum() > 1:
            ranks[m] = ranks[m].mean()
    n1 = y.sum()
    n0 = len(y) - n1
    return float((ranks[y == 1].sum() - n1 * (n1 + 1) / 2) / (n1 * n0))


def main():
    rows = json.load(open(sys.argv[1])) if len(sys.argv) > 1 else fetch_bgs()
    wanted = {(m[3], m[4]): m[0] for m in MINERALS}
    q = {m[0]: {} for m in MINERALS}                 # mineral -> iso3 -> year -> quantity
    names, where = {}, {}
    for com, sub, country, iso3, year, qty, units, prec, lon, lat in (r[:10] for r in rows):
        key = wanted.get((com, sub))
        if key is None or not iso3 or qty is None:
            continue
        y = int(year)
        q[key].setdefault(iso3, {})
        q[key][iso3][y] = q[key][iso3].get(y, 0.0) + float(qty)
        names[iso3] = country
        if lon is not None and lat is not None:
            where[iso3] = (float(lon), float(lat))

    pv = {}                                          # iso3 -> year -> political stability estimate
    for r in get_json(WGI)[1]:
        if r["countryiso3code"] and r["value"] is not None:
            pv.setdefault(r["countryiso3code"], {})[int(r["date"])] = float(r["value"])

    def stability(iso3, year):
        s = pv.get(iso3, {})
        ys = [y for y in s if y <= year]
        return s[max(ys)] if ys else None

    def world(key, y):
        return sum(v.get(y, 0.0) for v in q[key].values())

    def share(key, iso3, y):
        w = world(key, y)
        return q[key][iso3].get(y, 0.0) / w if w > 0 else 0.0

    # the latest year in which every series is reported about as fully as the year before
    last = max(y for m in q.values() for c in m.values() for y in c)
    while any(sum(1 for c in q[k].values() if c.get(last, 0) > 0) < 0.85 * sum(1 for c in q[k].values() if c.get(last - 1, 0) > 0) for k in q):
        last -= 1

    # ---- disruption events and their predictors --------------------------------------
    def fell(key, iso3, t):
        """True/False if producer had >= MIN_SHARE in t-1 and output is known in t; else None."""
        a, b = q[key][iso3].get(t - 1), q[key][iso3].get(t)
        if a is None or b is None or a <= 0 or share(key, iso3, t - 1) < MIN_SHARE:
            return None
        return b / a - 1 <= DROP

    ev = {(k, c, t): fell(k, c, t) for k in q for c in q[k] for t in range(FIRST - 1, last + 1)}
    near = {c: [d for d in where if d != c and km(where[c], where[d]) <= NEAR_KM] for c in where}

    def features(key, iso3, t):
        """Predictors known at the end of year t-1 for an event in year t."""
        s = q[key][iso3]
        logs = [math.log(s[y]) for y in range(t - 6, t) if s.get(y, 0) > 0 and s.get(y - 1, 0) > 0 and (y - 1) in s]
        diffs = [math.log(s[y] / s[y - 1]) for y in range(t - 5, t) if s.get(y, 0) > 0 and s.get(y - 1, 0) > 0]
        st = stability(iso3, t - 1)
        if len(diffs) < 3 or st is None or not logs:
            return None
        own = [ev.get((k, iso3, t - 1)) for k in q if k != key and iso3 in q[k]]
        own = [x for x in own if x is not None]
        reg = [ev.get((k, d, t - 1)) for d in near.get(iso3, []) for k in q if d in q[k]]
        reg = [x for x in reg if x is not None]
        return [math.log(share(key, iso3, t - 1)), float(np.std(diffs)), 1.0 if ev.get((key, iso3, t - 1)) else 0.0,
                math.log(s[t - 1] / s[t - 3]) if s.get(t - 3, 0) > 0 else 0.0, st,
                float(np.mean(own)) if own else 0.0, float(np.mean(reg)) if reg else 0.0]

    FEATS = ["Share of world output (log)", "Volatility of own output, past five years", "Fell by a quarter the year before",
             "Growth over the past two years (log)", "Political stability", "Share of the country’s other minerals that fell last year",
             "Share of producers within 2,000 km that fell last year"]
    obs = []
    for (k, c, t), e in ev.items():
        if e is None or t < FIRST:
            continue
        f = features(k, c, t)
        if f is not None:
            obs.append((k, c, t, f, 1.0 if e else 0.0))
    X = np.array([o[3] for o in obs])
    y = np.array([o[4] for o in obs])
    yr = np.array([o[2] for o in obs])
    tr, te = yr < SPLIT, yr >= SPLIT

    def fit_predict(cols, fit_mask, out_mask):
        mu, sd = X[fit_mask][:, cols].mean(0), X[fit_mask][:, cols].std(0)
        b, se = logit_fit((X[fit_mask][:, cols] - mu) / sd, y[fit_mask])
        p = 1 / (1 + np.exp(-(b[0] + ((X[out_mask][:, cols] - mu) / sd) @ b[1:])))
        return p, b, se, mu, sd

    # choose the predictor set inside the training years: fit to 2009, score 2010-15
    CANDIDATES = [("Volatility only", [1]), ("Volatility and size", [0, 1]), ("Volatility, size and last year’s fall", [0, 1, 2]),
                  ("All seven predictors", list(range(7)))]
    inner_fit, inner_val = yr < VALID, (yr >= VALID) & tr
    chosen, rows_sel = None, []
    for name, cols in CANDIDATES:
        pv_, *_ = fit_predict(cols, inner_fit, inner_val)
        pt_, *_ = fit_predict(cols, tr, te)
        rows_sel.append({"model": name, "k": len(cols), "auc_validation": round(auc(y[inner_val], pv_), 3), "auc_test": round(auc(y[te], pt_), 3),
                         "brier_test": round(float(((pt_ - y[te]) ** 2).mean()), 4)})
    best = max(range(len(CANDIDATES)), key=lambda i: rows_sel[i]["auc_validation"])
    rows_sel[best]["chosen"] = True
    cols = CANDIDATES[best][1]
    p_te, b, se, _, _ = fit_predict(cols, tr, te)
    _, b_all, se_all, _, _ = fit_predict(list(range(7)), tr, te)
    base = y[tr].mean()
    order = np.argsort(-p_te)
    tenth = max(1, len(order) // 10)
    quintiles = [{"predicted": round(float(p_te[ch].mean()), 3), "observed": round(float(y[te][ch].mean()), 3), "n": int(len(ch))}
                 for ch in np.array_split(np.argsort(p_te), 5)]
    model = {
        "train": {"n": int(tr.sum()), "events": int(y[tr].sum()), "years": [FIRST, SPLIT - 1], "validation_from": VALID},
        "test": {"n": int(te.sum()), "events": int(y[te].sum()), "years": [SPLIT, last], "base_rate": round(float(y[te].mean()), 3),
                 "auc": round(auc(y[te], p_te), 3), "brier": round(float(((p_te - y[te]) ** 2).mean()), 4),
                 "brier_base": round(float(((base - y[te]) ** 2).mean()), 4),
                 "top_tenth_rate": round(float(y[te][order[:tenth]].mean()), 3), "top_tenth_n": int(tenth)},
        "selection": rows_sel, "chosen": CANDIDATES[best][0],
        "coef": [{"term": n, "odds": round(float(math.exp(v)), 2), "lo": round(float(math.exp(v - 1.96 * e)), 2),
                  "hi": round(float(math.exp(v + 1.96 * e)), 2)} for n, v, e in zip(FEATS, b_all[1:], se_all[1:])],
        "quintiles": quintiles,
    }

    # refit the chosen model on every year for the forecast of the year after the data end
    everything = np.ones(len(y), bool)
    _, b2, _, mu2, sd2 = fit_predict(cols, everything, everything)

    def forecast(key, iso3):
        f = features(key, iso3, last + 1)
        if f is None:
            return None
        return float(1 / (1 + math.exp(-(b2[0] + ((np.array(f)[cols] - mu2) / sd2) @ b2[1:]))))

    # ---- structure in the latest year --------------------------------------------------
    minerals, shares = [], {}
    for key, label, stage, _, _ in MINERALS:
        sh = {c: share(key, c, last) for c in q[key] if q[key][c].get(last, 0) > 0}
        shares[key] = sh
        top = sorted(sh.items(), key=lambda kv: -kv[1])
        lead = top[0][0]
        nearby = sum(v for c, v in sh.items() if c == lead or (c in where and lead in where and km(where[c], where[lead]) <= NEAR_KM))
        stab = [(stability(c, last), v) for c, v in sh.items() if stability(c, last) is not None]
        producers = []
        at_risk = 0.0
        for c, v in top:
            p = forecast(key, c) if v >= MIN_SHARE else None
            if p is not None:
                at_risk += v * p
            if v >= 0.005 and c in where:
                producers.append([c, names[c], round(where[c][0], 2), round(where[c][1], 2), round(v, 4), None if p is None else round(p, 3)])
        prev = {c: share(key, c, last - 10) for c in q[key]}
        hhi10 = sum(v * v for v in prev.values())
        minerals.append({"key": key, "name": label, "stage": stage, "producers_n": len(sh),
                         "hhi": round(sum(v * v for v in sh.values()), 3), "hhi_10y_ago": round(hhi10, 3),
                         "top": [[names[c], round(v, 3)] for c, v in top[:3]],
                         "within_km": round(nearby, 3),
                         "stability": round(sum(s * v for s, v in stab) / sum(v for _, v in stab), 2),
                         "expected_loss": round(at_risk, 4), "producers": producers})

    # ---- the network: countries and minerals --------------------------------------------
    keys = [m[0] for m in MINERALS]
    countries = sorted({c for k in keys for c in shares[k]})
    A = np.array([[shares[k].get(c, 0.0) for c in countries] for k in keys])     # minerals x countries
    norm = np.linalg.norm(A, axis=1)
    sim = (A @ A.T) / np.outer(norm, norm)
    central = []
    for j, c in enumerate(countries):
        col = A[:, j]
        if col.max() < 0.05:
            continue
        central.append({"iso3": c, "name": names[c], "sum_share": round(float(col.sum()), 2), "lead_in": int((col >= A.max(1) - 1e-12).sum()),
                        "over_30": [[MINERALS[i][1] + (" (refined)" if MINERALS[i][2] == "refined" and MINERALS[i][1] in ("Cobalt", "Nickel", "Copper") else ""), round(float(col[i]), 2)]
                                    for i in np.argsort(-col) if col[i] >= 0.30],
                        "stability": None if stability(c, last) is None else round(stability(c, last), 2)})
    central.sort(key=lambda r: -r["sum_share"])

    # disruptions on record: the largest by world share lost since the test period began
    big = []
    for (k, c, t), e in ev.items():
        if e and t >= SPLIT:
            a, bq = q[k][c][t - 1], q[k][c][t]
            big.append({"mineral": next(m[1] + (" (refined)" if m[2] == "refined" and m[1] in ("Cobalt", "Nickel", "Copper") else "") for m in MINERALS if m[0] == k),
                        "country": names[c], "year": t, "change": round(bq / a - 1, 2), "share_before": round(share(k, c, t - 1), 3),
                        "world_loss": round(share(k, c, t - 1) * (1 - bq / a), 3)})
    big.sort(key=lambda r: -r["world_loss"])

    rate_by_year = []
    for t in range(FIRST, last + 1):
        m = yr == t
        if m.sum():
            rate_by_year.append([str(t), round(float(y[m].mean()), 3), int(m.sum())])

    out = {"built": dt.date.today().isoformat(), "year": last, "drop": DROP, "min_share": MIN_SHARE, "near_km": NEAR_KM,
           "minerals": minerals, "similarity": [[round(float(v), 2) for v in row] for row in sim],
           "countries": central[:15], "model": model, "events": big[:12], "rate_by_year": rate_by_year}
    OUT.write_text(json.dumps(out, separators=(",", ":")) + "\n")
    print("latest year", last, "obs", len(obs), "events", int(y.sum()), "test auc", model["test"]["auc"], "bytes", OUT.stat().st_size)


if __name__ == "__main__":
    main()
