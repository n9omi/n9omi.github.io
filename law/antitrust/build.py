"""Build law/antitrust/data.json.

Three questions about US merger review, each with its own method:
  1. How likely is a second request, given the size of the deal?
     Beta-binomial (Bayesian) estimates from the Hart-Scott-Rodino annual reports.
  2. Which agency will review it? A naive Bayes text classifier trained on the
     market descriptions in 30 years of merger consent notices.
  3. If a challenge is coming, when? Survival analysis of the time from the
     merger agreement to the agency's action, with dates read from the notices.

Data
  * FTC and DOJ, Hart-Scott-Rodino Annual Reports for fiscal years 2024 and
    2025 (Appendix A and Exhibit A, Table I). Entered below.
  * Federal Register notices: DOJ proposed final judgments with competitive
    impact statements, and FTC analyses to aid public comment. The list comes
    from the Federal Register API, the text from govinfo.gov.

Run by hand: python3 law/antitrust/build.py [cache_dir]
Needs numpy and statsmodels. The first run downloads about 1,800 notices.
"""
import collections
import datetime as dt
import html
import json
import math
import pathlib
import re
import sys
import time
import urllib.parse
import urllib.request

import numpy as np
from statsmodels.duration.hazard_regression import PHReg

OUT = pathlib.Path(__file__).with_name("data.json")
UA = {"User-Agent": "Mozilla/5.0 (compatible; n9omi.github.io research)"}

# Appendix A: fiscal year, adjusted transactions, second requests (FTC, DOJ)
HSR_YEARS = [(2015, 1754, 20, 27), (2016, 1772, 25, 29), (2017, 1992, 33, 18), (2018, 2028, 26, 19), (2019, 2030, 30, 31),
             (2020, 1580, 23, 25), (2021, 3413, 43, 23), (2022, 3029, 25, 22), (2023, 1735, 26, 11), (2024, 1973, 30, 29),
             (2025, 1944, 20, 21)]
# Exhibit A, Table I: size band ($ millions), transactions and second requests in FY2024 and FY2025
HSR_SIZE = [("Under $200 million", 448, 4, 347, 4), ("$200–300 million", 237, 2, 195, 0), ("$300–500 million", 235, 3, 236, 5),
            ("$500 million–$1 billion", 548, 11, 548, 12), ("$1–10 billion", 488, 31, 599, 16), ("Over $10 billion", 17, 8, 19, 4)]
# merger enforcement actions reported for the fiscal year (FTC + DOJ)
HSR_CHALLENGES = {2024: 18 + 14, 2025: 8 + 10}

MON = "January|February|March|April|May|June|July|August|September|October|November|December"
DATE = r"((?:%s) \d{1,2}, ?\d{4})" % MON
AGREE = [
    r"(?:[Aa]greement|Agreement and Plan of Merger|[Ll]etter of [Ii]ntent|[Cc]ontract|[Tt]ender [Oo]ffer)[^.;]{0,90}?"
    r"(?:dated|dated as of|executed on|signed on|entered into on|announced on) (?:as of )?" + DATE,
    r"[Oo]n (?:or about )?" + DATE + r",[^.;]{0,160}?(?:agreed to (?:acquire|merge|purchase|buy|sell)|entered into an? [^.;]{0,60}?agreement"
    r"|signed an? [^.;]{0,60}?agreement|announced (?:that )?(?:it|they|its|their|a|an|the) [^.;]{0,80}?(?:acqui|merge))",
]
ERAS = [(1994, 2004, "1994–2004"), (2005, 2014, "2005–14"), (2015, 2020, "2015–20"), (2021, 2026, "2021–26")]
# words about procedure rather than the business, kept out of the classifier
STOP = set("""commission commission's ftc federal trade respondent respondents order orders consent agreement decision proposed complaint
united states america department justice division antitrust defendant defendants plaintiff plaintiffs court judgment final decree tunney
appa section clayton act acquisition acquire acquired acquiring merger merge transaction parties party divest divestiture divested divestitures
assets asset buyer purchaser acquirer relevant market markets product products geographic competition competitive competitor competitors
anticompetitive effects entry would could shall will also such that this with from have been which their there other than these into more
most only within under upon over between among after before about each both because through where while when what whose those being were
does including includes include pursuant public comment comments record days thirty sixty monitor trustee hold separate interim maintain
provide provides provided required requires require likely substantially lessen lessening violation alleged alleges alleging filed civil
paragraph paragraphs analysis purpose purposes terms term party's prices price customers customer consumers consumer sales firms firm
company companies corporation business businesses services service approximately percent million billion meaning lessened
magnitude discretion satisfy challenges certain several various located area areas used uses following described""".split())


def get(url, raw=False, tries=6):
    for a in range(tries):
        try:
            b = urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=90).read()
            return b if raw else json.loads(b)
        except Exception as e:                      # noqa: BLE001
            err = e
            time.sleep(2 + 2 * a)
    raise err


def listing(term, agency):
    out, page = [], 1
    while True:
        q = [("per_page", "1000"), ("page", str(page)), ("order", "oldest"), ("conditions[term]", term),
             ("conditions[agencies][]", agency), ("conditions[type][]", "NOTICE")]
        q += [("fields[]", f) for f in ("title", "publication_date", "document_number", "html_url")]
        d = get("https://www.federalregister.gov/api/v1/documents.json?" + urllib.parse.urlencode(q))
        out += d.get("results", [])
        if page >= d.get("total_pages", 1):
            return out
        page += 1


def notice_text(cache, r):
    p = cache / (r["document_number"] + ".htm")
    if not p.exists() or p.stat().st_size < 2000:
        url = "https://www.govinfo.gov/content/pkg/FR-%s/html/%s.htm" % (r["publication_date"], r["document_number"])
        try:
            p.write_bytes(get(url, raw=True, tries=3))
        except Exception:                           # noqa: BLE001
            return ""
    t = html.unescape(re.sub(r"<[^>]+>", " ", p.read_text(errors="ignore")))
    return re.sub(r"\s+", " ", re.sub(r"\[\[Page \d+\]\]", " ", t))


def pdate(s):
    try:
        return dt.datetime.strptime(re.sub(r",\s*", ", ", s), "%B %d, %Y").date()
    except ValueError:
        return None


def market_words(t):
    """The few words that follow a phrase naming the line of business ("market for ...", "manufacturer of ...")."""
    words = []
    for m in re.finditer(r"(?:markets? for|manufacture[rs]? of|provision of|sale of|production of|suppl(?:y|ier|iers) of|provider[s]? of|operat(?:es|or|ors) of)", t):
        words += re.findall(r"[a-z]{4,}", t[m.end():m.end() + 70].lower())
    return [w for w in words if w not in STOP]


def beta_interval(a, b, n=40000, seed=0):
    x = np.random.default_rng(seed).beta(a, b, n)
    return float(np.quantile(x, 0.05)), float(np.quantile(x, 0.95))


def main():
    cache = pathlib.Path(sys.argv[1]) if len(sys.argv) > 1 else pathlib.Path("/tmp/antitrust_notices")
    cache.mkdir(parents=True, exist_ok=True)
    docs = {}
    for term, ag in (('"Competitive Impact Statement"', "antitrust-division"), ('"Aid Public Comment"', "federal-trade-commission")):
        for r in listing(term, ag):
            r["agency"] = "DOJ" if ag.startswith("anti") else "FTC"
            docs[r["document_number"]] = r

    # ---- read the notices ---------------------------------------------------------------
    rows, seen = [], set()
    n_merger = 0
    for r in sorted(docs.values(), key=lambda r: r["publication_date"]):
        t = notice_text(cache, r)
        ti = r["title"]
        if not re.search(r"Section 7 of the Clayton Act", t, re.I):
            continue
        if re.search(r"Response (of|to)|Public Comments? |^\s*(Response|Amended Response)", ti):
            continue
        if r["agency"] == "DOJ" and "Competitive Impact Statement" not in t:
            continue
        stem = re.sub(r"[^a-z]", "", re.split(r";|Proposed Final|Analysis|Consent", ti)[0].lower())[:40]
        pub = dt.date.fromisoformat(r["publication_date"])
        end = pub
        if r["agency"] == "DOJ":
            m = re.search(r"filed (?:a|its|this)? ?(?:civil )?(?:antitrust )?(?:[Cc]omplaint|suit|action)[^.;]{0,40}? on " + DATE, t)
            if m and pdate(m.group(1)) and 0 <= (pub - pdate(m.group(1))).days < 120:
                end = pdate(m.group(1))
        agree = None
        for pat in AGREE:
            for m in re.finditer(pat, t):
                d = pdate(m.group(1))
                if d and 0 < (end - d).days < 365 * 5:
                    agree = d
                    break
            if agree:
                break
        key = (r["agency"], str(agree) if agree else stem)
        if key in seen or (r["agency"], stem) in seen:
            continue
        seen.update({key, (r["agency"], stem)})
        n_merger += 1
        rows.append({"agency": r["agency"], "title": ti, "pub": pub, "end": end, "agree": agree, "words": market_words(t),
                     "months": None if agree is None else (end - agree).days / 30.4375})

    # ---- 1. second requests: beta-binomial ------------------------------------------------
    tot_n = sum(a + c for _, a, _, c, _ in HSR_SIZE)
    tot_k = sum(b + d for _, _, b, _, d in HSR_SIZE)
    prior_strength = 20.0                            # prior worth 20 deals at the overall rate
    a0, b0 = prior_strength * tot_k / tot_n, prior_strength * (1 - tot_k / tot_n)
    ch_k, ch_n = sum(HSR_CHALLENGES.values()), sum(f + d for y, _, f, d in HSR_YEARS if y in HSR_CHALLENGES)
    p_ch = (ch_k + 1) / (ch_n + 2)
    size = []
    for label, n1, k1, n2, k2 in HSR_SIZE:
        n, k = n1 + n2, k1 + k2
        a, b = a0 + k, b0 + n - k
        lo, hi = beta_interval(a, b)
        size.append({"band": label, "n": n, "second_requests": k, "raw": round(k / n, 4), "post": round(a / (a + b), 4),
                     "lo": round(lo, 4), "hi": round(hi, 4), "challenge": round(a / (a + b) * p_ch, 4),
                     "lift": round((a / (a + b)) / (tot_k / tot_n), 2)})
    years = []
    for y, n, f, d in HSR_YEARS:
        lo, hi = beta_interval(1 + f + d, 1 + n - f - d, seed=y)
        years.append({"fy": y, "n": n, "k": f + d, "ftc": f, "doj": d, "rate": round((f + d) / n, 4), "lo": round(lo, 4), "hi": round(hi, 4)})

    # ---- 2. which agency: multinomial naive Bayes ------------------------------------------
    usable = [r for r in rows if len(r["words"]) >= 8]
    train = [r for r in usable if r["pub"].year < 2015]
    test = [r for r in usable if r["pub"].year >= 2015]
    df = collections.Counter(w for r in train for w in set(r["words"]))
    vocab = sorted(w for w, c in df.items() if c >= 4)
    idx = {w: i for i, w in enumerate(vocab)}

    def vec(r):
        v = np.zeros(len(vocab))
        for w in r["words"]:
            if w in idx:
                v[idx[w]] += 1
        return v

    Xtr = np.array([vec(r) for r in train])
    ytr = np.array([r["agency"] == "FTC" for r in train])
    logp = {}
    for cls in (True, False):
        c = Xtr[ytr == cls].sum(0) + 1.0
        logp[cls] = np.log(c / c.sum())
    prior = math.log(ytr.mean() / (1 - ytr.mean()))
    llr = logp[True] - logp[False]

    def score(r):
        return prior + vec(r) @ llr

    pred = np.array([score(r) > 0 for r in test])
    yte = np.array([r["agency"] == "FTC" for r in test])
    order = np.argsort(llr)
    weight = Xtr.sum(0)
    strong = [i for i in order if weight[i] >= 25]
    nb = {"train_n": len(train), "test_n": len(test), "vocab": len(vocab),
          "accuracy": round(float((pred == yte).mean()), 3), "baseline": round(float(max(yte.mean(), 1 - yte.mean())), 3),
          "ftc_recall": round(float(pred[yte].mean()), 3), "doj_recall": round(float((~pred[~yte]).mean()), 3),
          "ftc_words": [vocab[i] for i in strong[::-1][:18]], "doj_words": [vocab[i] for i in strong[:18]]}

    # ---- 3. timing: survival analysis -------------------------------------------------------
    dated = [r for r in rows if r["months"] is not None]
    timed = [r for r in dated if r["months"] <= 36]
    m = np.array([r["months"] for r in timed])
    grid = [x * 0.5 for x in range(0, 73)]

    def curve(v):
        return [round(float((v <= g).mean()), 4) for g in grid]

    def summary(v):
        return {"n": int(len(v)), "median": round(float(np.median(v)), 1), "p25": round(float(np.quantile(v, .25)), 1),
                "p75": round(float(np.quantile(v, .75)), 1), "p90": round(float(np.quantile(v, .9)), 1)}

    groups = {"all": dict(summary(m), curve=curve(m))}
    for ag in ("FTC", "DOJ"):
        v = np.array([r["months"] for r in timed if r["agency"] == ag])
        groups[ag] = dict(summary(v), curve=curve(v))
    eras = []
    for lo, hi, label in ERAS:
        v = np.array([r["months"] for r in timed if lo <= r["end"].year <= hi])
        eras.append(dict(summary(v), era=label, curve=curve(v)))
    by_year = []
    for y in range(1995, 2027):
        v = [r["months"] for r in timed if r["end"].year == y]
        if len(v) >= 5:
            by_year.append([str(y), round(float(np.median(v)), 1), len(v)])
    waiting = []
    for w in (3, 6, 9, 12, 18):
        rest = m[m > w] - w
        waiting.append({"waited": w, "still_open": round(float((m > w).mean()), 3), "median_more": round(float(np.median(rest)), 1),
                        "within_3": round(float((rest <= 3).mean()), 3)})
    X = np.column_stack([[r["agency"] == "DOJ" for r in timed]] + [[lo <= r["end"].year <= hi for r in timed] for lo, hi, _ in ERAS[1:]]).astype(float)
    fit = PHReg(m, X, status=np.ones(len(m)), ties="efron").fit(disp=False)
    cox = [{"term": n, "hr": round(float(math.exp(b)), 2), "lo": round(float(math.exp(b - 1.96 * s)), 2), "hi": round(float(math.exp(b + 1.96 * s)), 2)}
           for n, b, s in zip(["DOJ rather than FTC"] + ["Action in " + e[2] for e in ERAS[1:]], fit.params, fit.bse)]
    mu, sg = float(np.log(m).mean()), float(np.log(m).std(ddof=1))

    per_year = collections.Counter((r["end"].year, r["agency"]) for r in rows)
    out = {
        "built": dt.date.today().isoformat(),
        "hsr": {"size": size, "years": years, "overall": round(tot_k / tot_n, 4), "n": tot_n, "k": tot_k,
                "challenge_given_sr": round(p_ch, 3), "challenges": ch_k, "challenge_srs": ch_n, "prior_strength": prior_strength},
        "notices": {"listed": len(docs), "merger": n_merger, "dated": len(dated), "timed": len(timed), "over_3y": len(dated) - len(timed),
                    "first": str(min(r["pub"] for r in rows)), "last": str(max(r["pub"] for r in rows)),
                    "ftc": sum(1 for r in rows if r["agency"] == "FTC"), "doj": sum(1 for r in rows if r["agency"] == "DOJ"),
                    "per_year": [[str(y), per_year.get((y, "FTC"), 0), per_year.get((y, "DOJ"), 0)] for y in range(1995, 2027)]},
        "classifier": nb,
        "timing": {"grid": grid, "groups": groups, "eras": eras, "by_year": by_year, "waiting": waiting, "cox": cox,
                   "lognormal": {"mu": round(mu, 3), "sigma": round(sg, 3)}},
    }
    OUT.write_text(json.dumps(out, separators=(",", ":")) + "\n")
    print("notices", len(docs), "merger", n_merger, "dated", len(dated), "timed", len(timed), "nb acc", nb["accuracy"], "base", nb["baseline"])


if __name__ == "__main__":
    main()
