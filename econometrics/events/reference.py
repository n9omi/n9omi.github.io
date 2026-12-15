"""Reference results for the event-study page, computed in Python from data.json.

The page does its sums in the browser (engine.js). This script repeats them
independently with numpy and scipy, so the two can be checked against each other:

    python3 econometrics/events/reference.py              # a table per event
    python3 econometrics/events/reference.py --json f.json  # every default number

Method, as in both papers: for each firm, a market model r = a + b·m is fitted by
least squares on its home-market index over an estimation window that ends where the
event window starts (day -10). Abnormal returns are the firm's return minus the model's
prediction. Cumulative abnormal returns (CARs) add them up over a window of the firm's
own trading days, day 0 being the first trading day on or after the event date.
"""
import bisect
import datetime as dt
import json
import math
import pathlib
import sys

import numpy as np
from scipy import stats

HERE = pathlib.Path(__file__).parent
D = json.loads((HERE / "data.json").read_text())
DAYS = D["days"]
ORD = np.array([dt.date.fromisoformat(d).toordinal() for d in DAYS])
PRE, POST = 10, 20
WINDOWS = [(-1, 1), (0, 1), (0, 5), (-5, 5), (0, 10), (-10, 10), (0, 20)]
TRIM = 0.10
PLACEBO_FROM, PLACEBO_TO, PLACEBO_GAP = "2022-03-01", "2026-05-01", 45

FIRMS = []
for f in D["firms"]:
    ix = D["indexes"][f["ix"]]["r"]
    pos = [i for i, v in enumerate(f["r"]) if v is not None and ix[i] is not None]
    FIRMS.append({**{k: v for k, v in f.items() if k != "r"}, "pos": pos,
                  "y": np.array([f["r"][i] for i in pos], float) / 1e4,
                  "x": np.array([ix[i] for i in pos], float) / 1e4,
                  "od": ORD[pos]})


def setup(F, target, L):
    k0 = bisect.bisect_left(F["pos"], target)
    lo, n = k0 - PRE - L, len(F["pos"])
    if lo < 0 or k0 + POST >= n:
        return None
    od = F["od"]
    if od[k0 - PRE - 1] - od[lo] > 1.75 * L or od[k0 + POST] - od[k0 - PRE] > 60:
        return None
    return k0


def coefs(F, k0, L, model):
    if model == "raw":
        return 0.0, 0.0
    if model == "madj":
        return 0.0, 1.0
    sl = slice(k0 - PRE - L, k0 - PRE)
    b, a = np.polyfit(F["x"][sl], F["y"][sl], 1)
    return a, b


def run(date, u, L, model):
    target = bisect.bisect_left(DAYS, date)
    rows = []
    for F in FIRMS:
        if F["u"] != u:
            continue
        k0 = setup(F, target, L)
        if k0 is None:
            continue
        a, b = coefs(F, k0, L, model)
        ev, es = slice(k0 - PRE, k0 + POST + 1), slice(k0 - PRE - L, k0 - PRE)
        rows.append({"F": F, "ar": F["y"][ev] - a - b * F["x"][ev], "est": F["y"][es] - a - b * F["x"][es]})
    return rows


def car(ar, w):
    return float(ar[w[0] + PRE: w[1] + PRE + 1].sum())


def summary(v):
    v = np.asarray(v, float)
    n = len(v)
    m = v.mean()
    se = v.std(ddof=1) / math.sqrt(n)
    # Yuen's trimmed-mean test against zero
    s = np.sort(v)
    g = int(math.floor(TRIM * n))
    h = n - 2 * g
    tm = s[g:n - g].mean()
    wv = np.clip(s, s[g], s[n - g - 1])
    se_y = math.sqrt((n - 1) * wv.var(ddof=1) / (h * (h - 1)))
    return {"n": n, "mean": m, "se": se, "p": 2 * stats.t.sf(abs(m / se), n - 1),
            "tmean": tm, "p_tmean": 2 * stats.t.sf(abs(tm / se_y), h - 1),
            "median": float(np.median(v)),
            "p_median": float(stats.wilcoxon(v, zero_method="wilcox", correction=True, method="approx").pvalue),
            "pos": float((v > 0).mean())}


def dependence_adjusted(rows, w, L):
    port = np.mean([r["est"] for r in rows], axis=0)
    m = np.mean([car(r["ar"], w) for r in rows])
    t = m / (port.std(ddof=1) * math.sqrt(w[1] - w[0] + 1))
    return 2 * stats.t.sf(abs(t), L - 1)


def mean_path(rows):
    cum = np.array([np.cumsum(r["ar"]) for r in rows])
    m = cum.mean(axis=0)
    se = cum.std(axis=0, ddof=1) / math.sqrt(len(rows))
    return m, m - 1.96 * se, m + 1.96 * se


def placebo(u, L, model, w):
    skip = [dt.date.fromisoformat(e["date"]).toordinal() for e in D["events"]]
    first, last = bisect.bisect_left(DAYS, PLACEBO_FROM), bisect.bisect_left(DAYS, PLACEBO_TO)
    pool = [F for F in FIRMS if F["u"] == u]
    means, paths = [], []
    for i in range(first, last):
        if any(abs(ORD[i] - s) <= PLACEBO_GAP for s in skip):
            continue
        cars, cums = [], []
        for F in pool:
            k0 = setup(F, i, L)
            if k0 is None:
                continue
            a, b = coefs(F, k0, L, model)
            ev = slice(k0 - PRE, k0 + POST + 1)
            ar = F["y"][ev] - a - b * F["x"][ev]
            cars.append(car(ar, w))
            cums.append(np.cumsum(ar))
        if len(cars) >= 10:
            means.append(np.mean(cars))
            paths.append(np.mean(cums, axis=0))
    means, paths = np.array(means), np.array(paths)
    return means, np.quantile(paths, 0.025, axis=0), np.quantile(paths, 0.975, axis=0)


def group_stats(rows, key, w):
    g = {}
    for r in rows:
        g.setdefault(key(r["F"]), []).append(car(r["ar"], w))
    return {k: summary(v) for k, v in g.items() if len(v) >= 3}


def study(e, L=None, model="mm", w=None, with_placebo=True):
    L = L or (126 if e["u"] == "arms" else 250)
    w = tuple(w or ((0, 20) if e["u"] == "arms" else (-5, 5)))
    rows = run(e["date"], e["u"], L, model)
    res = {"n": len(rows), "L": L, "w": list(w), "model": model,
           "windows": {}, "main": summary([car(r["ar"], w) for r in rows])}
    res["main"]["p_dep"] = dependence_adjusted(rows, w, L)
    for win in WINDOWS:
        s = summary([car(r["ar"], win) for r in rows])
        s["p_dep"] = dependence_adjusted(rows, win, L)
        res["windows"][f"{win[0]},{win[1]}"] = s
    m, lo, hi = mean_path(rows)
    res["path"] = {"mean": m.tolist(), "lo": lo.tolist(), "hi": hi.tolist()}
    res["region"] = group_stats(rows, lambda F: F["reg"], w)
    res["europe"] = group_stats(rows, lambda F: "Europe" if F["reg"] == "Europe" else "Elsewhere", w)
    if e["u"] != "arms":
        res["segment"] = group_stats(rows, lambda F: F["seg"], w)
    res["firms"] = {r["F"]["s"]: car(r["ar"], w) for r in rows}
    if with_placebo:
        means, plo, phi = placebo(e["u"], L, model, w)
        res["placebo"] = {"n": len(means), "p": float((np.abs(means) >= abs(res["main"]["mean"]) - 1e-12).mean()),
                          "q025": float(np.quantile(means, 0.025)), "q975": float(np.quantile(means, 0.975)),
                          "env_lo": plo.tolist(), "env_hi": phi.tolist()}
    return res


def pct(v):
    return f"{v * 100:6.2f}%"


def main():
    report = {}
    for e in D["events"]:
        res = study(e)
        report[e["id"]] = res
        print(f"\n{e['date']}  {e['name']}  ({e['u']}, n={res['n']}, estimation {res['L']} days)")
        for k, s in res["windows"].items():
            print(f"  [{k:>6}]  mean {pct(s['mean'])} p={s['p']:.3f} dep={s['p_dep']:.3f}   "
                  f"trim {pct(s['tmean'])} p={s['p_tmean']:.3f}   median {pct(s['median'])} p={s['p_median']:.3f}"
                  f"   >0 {s['pos'] * 100:4.0f}%")
        for name in ("region", "segment"):
            for g, s in sorted(res.get(name, {}).items()):
                print(f"    {g:<20} n={s['n']:>3} mean {pct(s['mean'])} p={s['p']:.3f}  median {pct(s['median'])}")
        pl = res["placebo"]
        print(f"  placebo on [{res['w'][0]},{res['w'][1]}]: {pl['n']} dates, 95% of means in "
              f"[{pct(pl['q025'])}, {pct(pl['q975'])}], share at least as large: {pl['p']:.3f}")
    if "--json" in sys.argv:
        pathlib.Path(sys.argv[sys.argv.index("--json") + 1]).write_text(json.dumps(report, default=float))


if __name__ == "__main__":
    main()
