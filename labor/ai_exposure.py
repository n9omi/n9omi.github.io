"""Build labor/ai_exposure.json from Eloundou, Manning, Mishkin and Rock (2023),
"GPTs are GPTs" (github.com/openai/GPTs-are-GPTs): occupation exposure scores,
weighted by May 2021 OEWS national employment, which the same repository ships.

    python3 labor/ai_exposure.py path/to/GPTs-are-GPTs/data
"""
import csv
import json
import math
import pathlib
import statistics
import sys
from collections import defaultdict

data = pathlib.Path(sys.argv[1])
OUT = pathlib.Path(__file__).with_name("ai_exposure.json")

# Office work: SOC major groups whose jobs are mostly done at a desk, working with information.
# Everything else (care, teaching, sales floors, trades, production, transport) counts as non-office.
# Mixed groups: arts/design/media and life/physical/social science are counted as office; sales as non-office.
OFFICE = {"11", "13", "15", "17", "19", "23", "27", "43"}


def num(s):
    s = (s or "").replace(",", "").strip()
    try:
        return float(s)
    except ValueError:
        return None  # '*' not published, '#' above the top of the wage range


# exposure: average the O*NET occupations within each 6-digit SOC code
acc = defaultdict(list)
with open(data / "occ_level.csv", encoding="utf-8") as f:
    for r in csv.DictReader(f):
        acc[r["O*NET-SOC Code"][:7]].append((float(r["dv_rating_beta"]), float(r["human_rating_beta"])))
expo = {k: (statistics.mean(v[0] for v in vs), statistics.mean(v[1] for v in vs)) for k, vs in acc.items()}

occs, majors = [], {}
with open(data / "national_May2021_dl.csv", encoding="utf-8-sig") as f:
    for r in csv.DictReader(f):
        if r["O_GROUP"] == "major":
            majors[r["OCC_CODE"][:2]] = {"title": r["OCC_TITLE"], "emp": num(r["TOT_EMP"]), "wage": num(r["A_MEDIAN"])}
        elif r["O_GROUP"] == "detailed" and r["OCC_CODE"] in expo and num(r["TOT_EMP"]):
            gpt, human = expo[r["OCC_CODE"]]
            occs.append({"soc": r["OCC_CODE"], "title": r["OCC_TITLE"], "emp": num(r["TOT_EMP"]),
                         "wage": num(r["A_MEDIAN"]), "gpt": gpt, "human": human})

groups = []
for code, m in majors.items():
    rows = [o for o in occs if o["soc"][:2] == code]
    w = sum(o["emp"] for o in rows)
    if not w:
        continue
    groups.append({"code": code, "title": m["title"].replace(" Occupations", ""), "emp": m["emp"], "wage": m["wage"],
                   "gpt": round(sum(o["gpt"] * o["emp"] for o in rows) / w, 3),
                   "human": round(sum(o["human"] * o["emp"] for o in rows) / w, 3),
                   "covered": round(w / m["emp"], 3), "office": code in OFFICE})
groups.sort(key=lambda g: -g["gpt"])

total = sum(o["emp"] for o in occs)
half = sum(o["emp"] for o in occs if o["gpt"] >= 0.5) / total
paid = [o for o in occs if o["wage"]]
lw = [math.log(o["wage"]) for o in paid]
r = statistics.correlation(lw, [o["gpt"] for o in paid])


def side(rows):
    w = sum(o["emp"] for o in rows)
    return {"workers": w, "gpt": round(sum(o["gpt"] * o["emp"] for o in rows) / w, 3),
            "shareHalf": round(sum(o["emp"] for o in rows if o["gpt"] >= 0.5) / w, 3)}


split = {"office": side([o for o in occs if o["soc"][:2] in OFFICE]),
         "other": side([o for o in occs if o["soc"][:2] not in OFFICE])}

OUT.write_text(json.dumps({
    "source": "Eloundou, Manning, Mishkin and Rock (2023), GPTs are GPTs; OEWS May 2021",
    "measure": "beta",
    "workers": total,
    "shareHalf": round(half, 3),
    "wageCorr": round(r, 2),
    "split": split,
    "groups": groups,
    "occs": [[o["title"], o["wage"], round(o["gpt"], 3), o["emp"], o["soc"][:2]] for o in sorted(occs, key=lambda o: o["title"])],
}, separators=(",", ":")) + "\n", encoding="utf-8")
print(f"{len(occs)} occupations, {total:,.0f} workers; {half:.1%} in jobs with beta >= 0.5; r(log wage, beta) = {r:.2f}")
for k, v in split.items():
    print(k, f"{v['workers']:,.0f} workers, mean beta {v['gpt']}, {v['shareHalf']:.1%} with beta >= 0.5")
for g in groups[:4] + groups[-3:]:
    print(g["title"], g["gpt"], g["human"], g["covered"])
