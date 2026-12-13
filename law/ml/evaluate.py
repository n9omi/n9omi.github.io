"""Evaluate the policy-area classifier and write report.json for the project page.

Scores the deployed model (model.json, float16 coefficients) exactly as the
tracker runs it, and compares it with simpler and alternative models trained
on the same split.

    python3 law/ml/evaluate.py train.parquet test.parquet

train/test.parquet: the Hugging Face dataset hheiden/us-congress-117-bills.
The out-of-time test set is law/cache.json (public laws of the 119th Congress
with their CRS policy areas), written by law/build.py.
"""
import base64
import json
import pathlib
import re
import sys
import time
from collections import Counter

import numpy as np
from sklearn.dummy import DummyClassifier
from sklearn.feature_extraction.text import TfidfVectorizer
from sklearn.linear_model import LogisticRegression
from sklearn.metrics import accuracy_score, confusion_matrix, f1_score, precision_recall_fscore_support
from sklearn.naive_bayes import ComplementNB
from sklearn.svm import LinearSVC

sys.path.insert(0, str(pathlib.Path(__file__).parent))
from train import load  # noqa: E402  same text construction and label filter as training

HERE = pathlib.Path(__file__).parent
SIDENOTE = re.compile(r"\s*(Jan|Feb|Mar|Apr|May|June?|July?|Aug|Sept?|Oct|Nov|Dec)\.? \d{1,2}, \d{4}\s*\[[^\]]*\]\s*$")  # as in build.py


def r3(x):
    return round(float(x), 3)


def deployed():
    """Rebuild the exported model as a scikit-learn vectorizer plus a weight matrix."""
    m = json.loads((HERE / "model.json").read_text())
    vec = TfidfVectorizer(lowercase=True, stop_words=sorted(m["stopWords"]), ngram_range=(1, 2),
                          sublinear_tf=True, vocabulary=m["vocab"], dtype=np.float32)
    vec.fit(["placeholder text"])
    vec.idf_ = np.array(m["idf"], dtype=np.float32)
    n = len(m["vocab"])
    W = np.stack([np.frombuffer(base64.b64decode(r), dtype="<f2", count=n).astype(np.float32) for r in m["coef"]])
    return vec, W, np.array(m["intercept"], dtype=np.float32), m["classes"], m["vocab"]


def softmax(s):
    s = s - s.max(axis=1, keepdims=True)
    e = np.exp(s)
    return e / e.sum(axis=1, keepdims=True)


def norm_title(t):
    return re.sub(r"[^a-z0-9 ]", "", t.lower()).strip()


def laws119(classes):
    cache = json.loads((HERE.parent / "cache.json").read_text())
    return [{"area": e["area"], "text": f"{e.get('title', '')}. {SIDENOTE.sub('', e.get('official', ''))}. {e.get('summary', '')}"}
            for e in cache.values() if e.get("area") in classes]


def main():
    t0 = time.time()
    Xtr, ytr = load(sys.argv[1])
    Xte, yte = load(sys.argv[2])
    ytr, yte = np.array(ytr), np.array(yte)
    print(f"loaded {len(ytr)} train, {len(yte)} test bills in {time.time() - t0:.0f}s")

    vec, W, b, classes, vocab = deployed()
    C = np.array(classes)
    ci = {c: i for i, c in enumerate(classes)}

    def score(texts):
        return softmax(vec.transform(texts) @ W.T + b)

    P = score(Xte)
    pred = C[P.argmax(1)]
    conf = P.max(1)
    right = pred == yte
    top2 = np.argsort(-P, axis=1)[:, :2]
    report = {
        "data": {
            "train": int(len(ytr)), "test": int(len(yte)), "classes": len(classes), "features": len(vocab),
            "trainCounts": {c: int(n) for c, n in Counter(ytr).most_common()},
            "medianWords": int(np.median([len(t.split()) for t in Xtr])),
        },
        "test": {
            "accuracy": r3(right.mean()),
            "macroF1": r3(f1_score(yte, pred, average="macro")),
            "weightedF1": r3(f1_score(yte, pred, average="weighted")),
            "top2": r3(np.mean([ci[y] in t for y, t in zip(yte, top2)])),
            "medianConfidence": r3(np.median(conf)),
            "logLoss": r3(-np.mean(np.log(np.clip(P[np.arange(len(yte)), [ci[y] for y in yte]], 1e-12, 1)))),
        },
    }

    # per policy area
    pr, rc, f1, sup = precision_recall_fscore_support(yte, pred, labels=classes, zero_division=0)
    report["perClass"] = sorted([
        {"area": c, "precision": r3(p), "recall": r3(r), "f1": r3(f), "test": int(s), "train": int((ytr == c).sum())}
        for c, p, r, f, s in zip(classes, pr, rc, f1, sup)], key=lambda d: -d["f1"])

    # where it goes wrong: the largest off-diagonal cells of the confusion matrix
    cm = confusion_matrix(yte, pred, labels=classes)
    off = [(cm[i, j], i, j) for i in range(len(classes)) for j in range(len(classes)) if i != j and cm[i, j]]
    off.sort(reverse=True)
    report["confusions"] = [{"true": classes[i], "pred": classes[j], "n": int(n), "shareOfTrue": r3(n / cm[i].sum())}
                            for n, i, j in off[:15]]
    report["errorsTotal"] = int((~right).sum())

    # calibration: is a 70% prediction right about 70% of the time?
    edges = np.linspace(0, 1, 11)
    bins = []
    for lo, hi in zip(edges[:-1], edges[1:]):
        k = (conf >= lo) & ((conf < hi) | (hi == 1))
        if k.sum():
            bins.append({"lo": r3(lo), "hi": r3(hi), "n": int(k.sum()), "conf": r3(conf[k].mean()), "acc": r3(right[k].mean())})
    report["calibration"] = {"bins": bins, "ece": r3(sum(d["n"] * abs(d["conf"] - d["acc"]) for d in bins) / len(yte))}

    # selective classification: accept only predictions above a confidence threshold
    report["selective"] = [{"t": r3(t), "coverage": r3((conf >= t).mean()), "acc": r3(right[conf >= t].mean())}
                           for t in np.arange(0, 0.96, 0.05) if (conf >= t).any()]

    # leakage check: test bills whose title also appears in training (companion bills, reintroductions)
    seen = {norm_title(t.split(". ")[0]) for t in Xtr}
    dup = np.array([norm_title(t.split(". ")[0]) in seen for t in Xte])
    report["duplicates"] = {"share": r3(dup.mean()), "n": int(dup.sum()),
                            "accDup": r3(right[dup].mean()), "accNew": r3(right[~dup].mean()), "nNew": int((~dup).sum())}

    # titles only, closer to a Federal Register title with a short abstract
    short = [t.split(". ")[0] + ". " + (t.split(". ")[1] if ". " in t else "") for t in Xte]
    report["test"]["titleOnly"] = r3((C[score(short).argmax(1)] == yte).mean())

    # out of time: public laws of the 119th Congress, which the model never saw
    laws = laws119(classes)
    PL = score([x["text"] for x in laws])
    lpred, lconf = C[PL.argmax(1)], PL.max(1)
    ly = np.array([x["area"] for x in laws])
    report["laws119"] = {
        "n": len(laws), "accuracy": r3((lpred == ly).mean()),
        "macroF1": r3(f1_score(ly, lpred, average="macro", labels=sorted(set(ly)))),
        "meanConfidence": r3(lconf.mean()),
    }  # the law-by-law results are recomputed daily in law/data.json
    print("deployed model:", report["test"], "laws119", report["laws119"]["accuracy"])

    # what the model learned: heaviest positive weights per area
    V = np.array(vocab)
    report["topTerms"] = {c: V[np.argsort(-W[i])[:10]].tolist() for i, c in enumerate(classes)}

    # alternatives, trained on the same split with the training vectorizer settings
    tv = TfidfVectorizer(lowercase=True, stop_words="english", ngram_range=(1, 2), min_df=3,
                         max_features=20000, sublinear_tf=True, dtype=np.float32)
    A, B = tv.fit_transform(Xtr), None
    B, LB = tv.transform(Xte), tv.transform([x["text"] for x in laws])
    models = [
        ("Majority class", "Always predicts the most common area (Health)", DummyClassifier(strategy="most_frequent")),
        ("Naive Bayes", "Complement naive Bayes on the same features", ComplementNB(alpha=0.3)),
        ("Linear SVM", "Linear support vector machine, same features", LinearSVC(C=0.5, class_weight="balanced")),
        ("Logistic regression", "Class-balanced, C = 8, coefficients stored as 16-bit floats", None),
    ]
    comp = []
    for name, about, mdl in models:
        if mdl is None:
            comp.append({"model": name, "about": about, "accuracy": report["test"]["accuracy"],
                         "macroF1": report["test"]["macroF1"], "laws119": report["laws119"]["accuracy"], "deployed": True})
            continue
        s = time.time()
        mdl.fit(A, ytr)
        p, lp = mdl.predict(B), mdl.predict(LB)
        comp.append({"model": name, "about": about, "accuracy": r3(accuracy_score(yte, p)),
                     "macroF1": r3(f1_score(yte, p, average="macro")), "laws119": r3(accuracy_score(ly, lp))})
        print(name, comp[-1], f"{time.time() - s:.0f}s")
    report["comparison"] = comp

    # learning curve: does more labeled data still help?
    rng = np.random.default_rng(0)
    order = rng.permutation(len(ytr))
    curve = []
    for frac in (0.05, 0.1, 0.25, 0.5, 1.0):
        k = order[: int(frac * len(ytr))]
        s = time.time()
        lr = LogisticRegression(C=8.0, max_iter=2000, class_weight="balanced").fit(A[k], ytr[k])
        curve.append({"n": int(len(k)), "acc": r3(accuracy_score(yte, lr.predict(B))),
                      "macroF1": r3(f1_score(yte, lr.predict(B), average="macro"))})
        print("learning curve", curve[-1], f"{time.time() - s:.0f}s")
    report["learningCurve"] = curve

    report["generated"] = time.strftime("%Y-%m-%d")
    (HERE / "report.json").write_text(json.dumps(report, ensure_ascii=False, separators=(",", ":")) + "\n", encoding="utf-8")
    print(f"report.json {(HERE / 'report.json').stat().st_size / 1e3:.0f} kB in {time.time() - t0:.0f}s")


if __name__ == "__main__":
    main()
