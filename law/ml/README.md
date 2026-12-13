# Policy-area classifier for federal legal documents

A legal ML project that powers the topic tags on [/law/](https://n9omi.github.io/law/).

## The problem

Congress files every bill under one of 33 policy areas assigned by the Congressional
Research Service (CRS). Federal Register documents (agency rules, proposed rules,
executive orders) have no such label, so there's no common way to ask "what happened
in labor law this month" across Congress, agencies and the White House.

This model learns the CRS labels from bills and applies them to everything else.

## Data

- **Training:** every bill and joint resolution of the 117th Congress (2021–22) with
  its CRS policy area, title and latest CRS summary, from the Hugging Face dataset
  [hheiden/us-congress-117-bills](https://huggingface.co/datasets/hheiden/us-congress-117-bills)
  (MIT license): 11,373 training and 3,792 test bills, 31 areas (Private Legislation and
  Social Sciences and History are dropped for having too few examples).
- **Out-of-time test:** the public laws of the 119th Congress, with CRS policy areas
  from GovInfo bill status files (`../cache.json`, rebuilt by `../build.py`).

## Model

TF-IDF over words and word pairs (20,000 features, sublinear term frequency, English
stop words removed) and a class-balanced multinomial logistic regression. `train.py`
fits it with scikit-learn and exports it to `model.json` (coefficients as float16);
`classify.py` runs it in plain Python so the daily build needs no ML libraries.

```sh
python3 law/ml/train.py train.parquet test.parquet   # writes model.json and metrics.json
```

## Results

| Test set | Accuracy |
| --- | --- |
| Held-out bills, 117th Congress (n = 3,792) | 90.8% (macro F1 0.86) |
| Same, titles only | 85.2% |
| Public laws of the 119th Congress, never seen (n = 152) | 88.2% |

The held-out bills flatter the model: House and Senate companion bills often share a
title, so near-duplicates land on both sides of a random split. The out-of-time laws
are the fairer number, and the build recomputes it every day as new laws arrive.

Weakest areas are the small ones: Sports and Recreation, and Arts, Culture, Religion
(F1 under 0.5), then Civil Rights and Liberties (0.75), which the model confuses with
Crime and Law Enforcement and Government Operations.

## Next steps

1. **Measure it where it's used.** Federal Register documents have no CRS label, so hand-label
   200 of them (rules, proposed rules, executive orders) and report accuracy on that set.
   Agency rules use different language from bills; this is the real test.
2. **More Congresses.** Add the 115th, 116th and 118th from GovInfo bill status bulk data,
   split by Congress (train on older, test on newer) and track drift.
3. **Stronger models.** Compare with a fine-tuned legal language model (for example
   Legal-BERT or a small modern encoder) on the same splits, and calibrate the
   probabilities the tracker shows.
4. **Beyond topics.** Predict which bills get a floor vote or become law from text, sponsors
   and committee; or which proposed rules become final rules, and how long it takes.
5. **Comment-period analytics.** Pull Regulations.gov comment counts for proposed rules
   and model what draws public comment.
