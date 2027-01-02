"""Build ml/hidden-correlation/data.json.

Fifteen long-short equity signals from the Kenneth R. French Data Library
(monthly, value-weighted, US stocks), then:
  1. the correlation matrix and its clusters,
  2. PCA: how many independent bets the fifteen signals amount to,
  3. the same in calm and in stressed months,
  4. a validation of four risk models on portfolios built from the signals.

Run by hand: python3 ml/hidden-correlation/build.py   (needs numpy)
"""
import csv
import datetime as dt
import io
import json
import pathlib
import urllib.request
import zipfile

import numpy as np

OUT = pathlib.Path(__file__).with_name("data.json")
BASE = "https://mba.tuck.dartmouth.edu/pages/faculty/ken.french/ftp/"
UA = {"User-Agent": "Mozilla/5.0 (compatible; n9omi.github.io research)"}

# key, label, family, file, how to build it
SIGNALS = [
    ("HML", "Book-to-market", "Value", "F-F_Research_Data_5_Factors_2x3", ("col", "HML")),
    ("EP", "Earnings yield", "Value", "Portfolios_Formed_on_E-P", ("hi-lo",)),
    ("CFP", "Cash-flow yield", "Value", "Portfolios_Formed_on_CF-P", ("hi-lo",)),
    ("DP", "Dividend yield", "Value", "Portfolios_Formed_on_D-P", ("hi-lo",)),
    ("LTR", "Long-term reversal", "Value", "F-F_LT_Reversal_Factor", ("col", "LT_Rev")),
    ("RMW", "Profitability", "Quality", "F-F_Research_Data_5_Factors_2x3", ("col", "RMW")),
    ("CMA", "Low investment", "Quality", "F-F_Research_Data_5_Factors_2x3", ("col", "CMA")),
    ("AC", "Low accruals", "Quality", "Portfolios_Formed_on_AC", ("lo-hi",)),
    ("NI", "Low share issuance", "Quality", "Portfolios_Formed_on_NI", ("lo-hi",)),
    ("BETA", "Low beta", "Low risk", "Portfolios_Formed_on_BETA", ("lo-hi",)),
    ("VAR", "Low variance", "Low risk", "Portfolios_Formed_on_VAR", ("lo-hi",)),
    ("RESVAR", "Low residual variance", "Low risk", "Portfolios_Formed_on_RESVAR", ("lo-hi",)),
    ("MOM", "Momentum", "Price trend", "F-F_Momentum_Factor", ("col", "Mom")),
    ("STR", "Short-term reversal", "Price trend", "F-F_ST_Reversal_Factor", ("col", "ST_Rev")),
    ("SMB", "Small size", "Size", "F-F_Research_Data_5_Factors_2x3", ("col", "SMB")),
]
WINDOW = 60          # months of history a risk model sees
_cache = {}


def monthly_table(name):
    """First monthly table in a French CSV: {yyyymm: {column: value}}."""
    if name in _cache:
        return _cache[name]
    req = urllib.request.Request(BASE + name + "_CSV.zip", headers=UA)
    raw = urllib.request.urlopen(req, timeout=90).read()
    z = zipfile.ZipFile(io.BytesIO(raw))
    text = z.read(z.namelist()[0]).decode("latin-1")
    rows, header = {}, None
    for line in text.splitlines():
        cells = [c.strip() for c in next(csv.reader([line]))] if line.strip() else []
        if header is None:
            if len(cells) > 1 and cells[0] == "":
                header = cells[1:]
            continue
        if not cells or not (cells[0].isdigit() and len(cells[0]) == 6):
            break                                   # end of the first monthly table
        vals = {}
        for h, c in zip(header, cells[1:]):
            v = float(c)
            vals[h] = None if v <= -99 else v
        rows[cells[0]] = vals
    _cache[name] = rows
    return rows


def series(file, how):
    t = monthly_table(file)
    out = {}
    for ym, r in t.items():
        if how[0] == "col":
            v = r.get(how[1])
        else:
            hi, lo = r.get("Hi 20"), r.get("Lo 20")
            v = None if hi is None or lo is None else (hi - lo if how[0] == "hi-lo" else lo - hi)
        if v is not None:
            out[ym] = v
    return out


def eff_bets(corr):
    """Effective number of independent bets: exp of the entropy of the eigenvalue shares."""
    w = np.clip(np.linalg.eigvalsh(corr), 1e-12, None)
    p = w / w.sum()
    return float(np.exp(-(p * np.log(p)).sum()))


def ledoit_wolf(X):
    """Ledoit-Wolf (2004) shrinkage of the sample covariance toward a scaled identity."""
    T, N = X.shape
    Xc = X - X.mean(0)
    S = Xc.T @ Xc / T
    mu = np.trace(S) / N
    d2 = ((S - mu * np.eye(N)) ** 2).sum() / N
    b2 = 0.0
    for t in range(T):
        x = Xc[t][:, None]
        b2 += ((x @ x.T - S) ** 2).sum() / N
    b2 = min(b2 / T ** 2, d2)
    return (b2 / d2) * mu * np.eye(N) + (1 - b2 / d2) * S


def pca_model(X, k=3):
    """k principal components plus signal-specific variance."""
    S = np.cov(X, rowvar=False)
    w, V = np.linalg.eigh(S)
    idx = np.argsort(w)[::-1][:k]
    low = (V[:, idx] * w[idx]) @ V[:, idx].T
    return low + np.diag(np.clip(np.diag(S - low), 1e-10, None))


def main():
    data = {k: series(f, how) for k, _, _, f, how in SIGNALS}
    mkt = series("F-F_Research_Data_5_Factors_2x3", ("col", "Mkt-RF"))
    months = sorted(set.intersection(*[set(v) for v in data.values()], set(mkt)))
    keys = [s[0] for s in SIGNALS]
    X = np.array([[data[k][m] for k in keys] for m in months])
    M = np.array([mkt[m] for m in months])
    T, N = X.shape
    iso = [m[:4] + "-" + m[4:] for m in months]

    corr = np.corrcoef(X, rowvar=False)
    w, V = np.linalg.eigh(corr)
    order = np.argsort(w)[::-1]
    w, V = w[order], V[:, order]
    if V[:, 0].sum() < 0:
        V[:, 0] *= -1
    pc1 = ((X - X.mean(0)) / X.std(0)) @ V[:, 0]

    # market exposure hidden in each "market-neutral" signal
    betas = [float(np.cov(X[:, j], M)[0, 1] / M.var(ddof=1)) for j in range(N)]
    mcorr = [float(np.corrcoef(X[:, j], M)[0, 1]) for j in range(N)]

    # within-family and across-family average correlation
    fam = [s[2] for s in SIGNALS]
    within, across = [], []
    for i in range(N):
        for j in range(i + 1, N):
            (within if fam[i] == fam[j] else across).append(corr[i, j])

    # calm versus stressed months: stress = market's own trailing 12-month volatility in its top fifth
    vol12 = np.array([M[max(0, t - 11):t + 1].std(ddof=1) if t >= 11 else np.nan for t in range(T)])
    cut = np.nanquantile(vol12, 0.8)
    stress = vol12 >= cut
    calm = (~stress) & ~np.isnan(vol12)

    def regime(mask):
        c = np.corrcoef(X[mask], rowvar=False)
        off = c[np.triu_indices(N, 1)]
        ww = np.sort(np.linalg.eigvalsh(c))[::-1]
        return {"months": int(mask.sum()), "eff_bets": round(eff_bets(c), 2),
                "pc1_share": round(float(ww[0] / N), 3), "mean_abs_corr": round(float(np.abs(off).mean()), 3),
                "corr": [[round(float(v), 2) for v in row] for row in c]}

    # rolling effective bets and share of variance in the first component
    roll = []
    for t in range(WINDOW - 1, T):
        c = np.corrcoef(X[t - WINDOW + 1:t + 1], rowvar=False)
        ww = np.linalg.eigvalsh(c)
        roll.append([iso[t], round(eff_bets(c), 2), round(float(ww[-1] / N), 3)])

    # validation: forecast next month's volatility of two portfolios from the trailing window
    models = {
        "independent": lambda W: np.diag(np.var(W, axis=0, ddof=1)),
        "sample": lambda W: np.cov(W, rowvar=False),
        "shrunk": ledoit_wolf,
        "pca3": pca_model,
    }
    z = {m: {"risk_parity": [], "min_var": []} for m in models}
    realized = {m: {"risk_parity": [], "min_var": []} for m in models}
    z_dates = []
    for t in range(WINDOW, T):
        W = X[t - WINDOW:t]
        z_dates.append(iso[t])
        for name, fn in models.items():
            C = fn(W)
            sd = np.sqrt(np.diag(C))
            rp = (1 / sd) / (1 / sd).sum()                       # equal risk per signal
            inv = np.linalg.solve(C, np.ones(N))
            mv = inv / inv.sum()                                 # minimum variance under this model
            for port, wts in (("risk_parity", rp), ("min_var", mv)):
                pred = float(np.sqrt(wts @ C @ wts))
                r = float(wts @ X[t])
                z[name][port].append(r / pred)
                realized[name][port].append(r)

    def bias(v):
        return round(float(np.std(v, ddof=1)), 3)

    stress_oos = stress[WINDOW:]
    validation = []
    labels = {"independent": "Signals assumed independent", "sample": "Sample covariance",
              "shrunk": "Ledoit–Wolf shrinkage", "pca3": "Three principal components"}
    for name in models:
        row = {"key": name, "model": labels[name]}
        for port in ("risk_parity", "min_var"):
            zz = np.array(z[name][port])
            row[port] = {"bias": bias(zz), "bias_stress": bias(zz[stress_oos]), "bias_calm": bias(zz[~stress_oos]),
                         "realized_vol": round(float(np.std(realized[name][port], ddof=1) * np.sqrt(12)), 2),
                         "beyond_2sd": round(float((np.abs(zz) > 2).mean()), 4)}
        validation.append(row)

    # rolling 10-year bias of the independence model versus shrinkage, risk-parity portfolio
    rb = []
    zi, zs = np.array(z["independent"]["risk_parity"]), np.array(z["shrunk"]["risk_parity"])
    for t in range(119, len(zi)):
        rb.append([z_dates[t], bias(zi[t - 119:t + 1]), bias(zs[t - 119:t + 1])])

    # the five worst months for the equal-risk portfolio, with how many standard deviations the naive model called them
    zz = np.array(z["independent"]["risk_parity"])
    zs_ = np.array(z["shrunk"]["risk_parity"])
    rr = np.array(realized["independent"]["risk_parity"])
    worst = [{"month": z_dates[i], "ret": round(float(rr[i]), 2), "z_independent": round(float(zz[i]), 1),
              "z_shrunk": round(float(zs_[i]), 1)} for i in np.argsort(rr)[:6]]

    out = {
        "built": dt.date.today().isoformat(),
        "source": "Kenneth R. French Data Library",
        "start": iso[0], "end": iso[-1], "months": T,
        "signals": [{"key": k, "name": n, "family": f, "ann_ret": round(float(X[:, i].mean() * 12), 2),
                     "ann_vol": round(float(X[:, i].std(ddof=1) * np.sqrt(12)), 2),
                     "mkt_beta": round(betas[i], 2), "mkt_corr": round(mcorr[i], 2),
                     "pc1": round(float(V[i, 0]), 3), "pc2": round(float(V[i, 1]), 3)}
                    for i, (k, n, f, _, _) in enumerate(SIGNALS)],
        "corr": [[round(float(v), 2) for v in row] for row in corr],
        "eigen_share": [round(float(v / N), 4) for v in w],
        "eff_bets": round(eff_bets(corr), 2),
        "within_family": round(float(np.mean(within)), 3), "across_family": round(float(np.mean(across)), 3),
        "pc1_mkt_corr": round(float(np.corrcoef(pc1, M)[0, 1]), 3),
        "stress_cut_vol": round(float(cut * np.sqrt(12)), 1),
        "calm": regime(calm), "stress": regime(stress),
        "rolling": roll,
        "validation": validation, "oos_start": z_dates[0], "oos_months": len(z_dates),
        "rolling_bias": rb, "worst": worst,
    }
    OUT.write_text(json.dumps(out, separators=(",", ":")) + "\n")
    print("months", T, iso[0], iso[-1], "eff bets", out["eff_bets"], "bytes", OUT.stat().st_size)


if __name__ == "__main__":
    main()
