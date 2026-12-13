"""Run the exported policy-area model (model.json) in plain Python.

Reproduces scikit-learn's TfidfVectorizer (lowercase, English stop words,
1-2 grams, sublinear tf, l2 norm) and a softmax over the logistic
regression's scores.
"""
import base64
import json
import math
import pathlib
import re
import struct
from collections import Counter

TOKEN = re.compile(r"(?u)\b\w\w+\b")


class PolicyAreaModel:
    def __init__(self, path=pathlib.Path(__file__).with_name("model.json")):
        m = json.loads(pathlib.Path(path).read_text())
        self.stop = set(m["stopWords"])
        self.index = {t: i for i, t in enumerate(m["vocab"])}
        self.idf = m["idf"]
        self.classes = m["classes"]
        self.b = m["intercept"]
        n = len(m["vocab"])
        self.coef = [struct.unpack(f"<{n}e", base64.b64decode(row)) for row in m["coef"]]
        self.metrics = m.get("metrics", {})

    def features(self, text):
        words = [w for w in TOKEN.findall(text.lower()) if w not in self.stop]
        grams = words + [f"{a} {b}" for a, b in zip(words, words[1:])]
        counts = Counter(g for g in grams if g in self.index)
        vec = {self.index[g]: (1 + math.log(c)) * self.idf[self.index[g]] for g, c in counts.items()}
        norm = math.sqrt(sum(v * v for v in vec.values())) or 1.0
        return {i: v / norm for i, v in vec.items()}

    def predict(self, text, top=2):
        x = self.features(text)
        scores = [b + sum(v * row[i] for i, v in x.items()) for row, b in zip(self.coef, self.b)]
        mx = max(scores)
        exp = [math.exp(s - mx) for s in scores]
        z = sum(exp)
        ranked = sorted(zip(self.classes, (e / z for e in exp)), key=lambda p: -p[1])
        return [(c, round(p, 3)) for c, p in ranked[:top]]
