"""Train the policy-area classifier the law tracker uses to tag documents.

Labels come from the Congressional Research Service, which files every bill
under one of 33 policy areas. Training data: all bills and joint resolutions
of the 117th Congress (2021–22) with their CRS policy area, title and latest
CRS summary, from the Hugging Face dataset hheiden/us-congress-117-bills (MIT).

The model is deliberately simple: TF-IDF over words and word pairs, and a
multinomial logistic regression. It is exported to model.json so the daily
build can run it in plain Python (see classify.py) without scikit-learn.

    python3 law/ml/train.py train.parquet test.parquet [laws_119.json]

laws_119.json, if given, is an out-of-time test set: enacted laws of the
119th Congress with their CRS policy areas (law/cache.json from build.py).
"""
import base64
import json
import pathlib
import sys

import numpy as np
import pyarrow.parquet as pq
from sklearn.feature_extraction.text import ENGLISH_STOP_WORDS, TfidfVectorizer
from sklearn.linear_model import LogisticRegression
from sklearn.metrics import accuracy_score, classification_report, f1_score

HERE = pathlib.Path(__file__).parent
DROP = {"Private Legislation", "Social Sciences and History"}  # too few examples to learn


def load(path):
    df = pq.read_table(path, columns=["policy_areas", "title", "titles_official", "cur_summary"]).to_pandas().fillna("")
    df = df[(df.policy_areas != "") & ~df.policy_areas.isin(DROP)]
    text = (df.title + ". " + df.titles_official + ". " + df.cur_summary.str.slice(0, 2000)).tolist()
    return text, df.policy_areas.tolist()


def main():
    Xtr, ytr = load(sys.argv[1])
    Xte, yte = load(sys.argv[2])
    vec = TfidfVectorizer(lowercase=True, stop_words="english", ngram_range=(1, 2), min_df=3,
                          max_features=20000, sublinear_tf=True, dtype=np.float32)
    A = vec.fit_transform(Xtr)
    clf = LogisticRegression(C=8.0, max_iter=2000, class_weight="balanced")
    clf.fit(A, ytr)

    pred = clf.predict(vec.transform(Xte))
    metrics = {"train": len(ytr), "test": len(yte), "classes": len(clf.classes_),
               "accuracy": round(accuracy_score(yte, pred), 3), "macroF1": round(f1_score(yte, pred, average="macro"), 3)}
    # titles only: closer to a Federal Register title with a short abstract
    short = [t.split(". ")[0] + ". " + (t.split(". ")[1] if ". " in t else "") for t in Xte]
    ps = clf.predict(vec.transform(short))
    metrics["titleOnlyAccuracy"] = round(accuracy_score(yte, ps), 3)
    print(classification_report(yte, pred, digits=3))

    if len(sys.argv) > 3:
        laws = [x for x in json.loads(pathlib.Path(sys.argv[3]).read_text()).values() if x.get("area") in clf.classes_]
        lt = [f"{x['title']}. {x.get('official', '')}. {x.get('summary', '')[:2000]}" for x in laws]
        lp = clf.predict(vec.transform(lt))
        metrics["laws119"] = {"n": len(laws), "accuracy": round(accuracy_score([x["area"] for x in laws], lp), 3)}
    print(metrics)

    vocab = sorted(vec.vocabulary_, key=vec.vocabulary_.get)
    coef = clf.coef_.astype(np.float16)
    model = {
        "about": "TF-IDF (1-2 grams, sublinear tf, l2) + multinomial logistic regression; see train.py",
        "stopWords": sorted(ENGLISH_STOP_WORDS),
        "vocab": vocab,
        "idf": [round(float(x), 4) for x in vec.idf_],
        "classes": clf.classes_.tolist(),
        "intercept": [round(float(x), 4) for x in clf.intercept_],
        "coef": [base64.b64encode(row.tobytes()).decode() for row in coef],  # float16, little-endian
        "metrics": metrics,
    }
    (HERE / "model.json").write_text(json.dumps(model, separators=(",", ":")))
    (HERE / "metrics.json").write_text(json.dumps(metrics, indent=1) + "\n")
    print("model.json", round((HERE / "model.json").stat().st_size / 1e6, 2), "MB")


if __name__ == "__main__":
    main()
