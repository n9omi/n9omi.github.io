# Policy-area classifier for federal legal documents

A legal ML project that powers the topic tags on [/law/](https://n9omi.github.io/law/).
The full write-up, with charts and a version that runs in the browser, is the
[Legislation Tracker](https://n9omi.github.io/law/legislation-tracker/) page.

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
python3 law/ml/train.py train.parquet test.parquet      # writes model.json and metrics.json
python3 law/ml/evaluate.py train.parquet test.parquet   # writes report.json for the project page
```

`evaluate.py` scores the deployed model exactly as the tracker runs it (16-bit
coefficients), and adds per-area precision and recall, the largest confusions,
calibration, coverage against accuracy, a duplicate-title check, the heaviest
terms per area, a learning curve and a comparison with naive Bayes and a linear
SVM.

## Results

| Test set | Accuracy |
| --- | --- |
| Held-out bills, 117th Congress (n = 3,792) | 90.8% (macro F1 0.86) |
| Same, titles only | 85.2% |
| Public laws of the 119th Congress, never seen (n = 152) | 88.2% |

The held-out bills flatter the model: 28.6% of them share a title with a training bill
(House and Senate companions, reintroductions). It gets 97.2% of those right and 88.2%
of the rest, which matches the out-of-time laws, so about 88% is the fair number. The
build recomputes the out-of-time accuracy every day as new laws arrive.

On bills the probabilities are underconfident (expected calibration error 0.118):
bills it gives 40–50% are right 76% of the time. On Federal Register documents its
median confidence is about half what it is on bills, a sign of the domain shift.

Weakest areas are the small ones: Sports and Recreation, and Arts, Culture, Religion
(F1 under 0.5), then Civil Rights and Liberties (0.75), which the model confuses with
Crime and Law Enforcement and Government Operations.

## Next steps

1. **Measure it where it's used.** Federal Register documents have no CRS label, so hand-label
   200 of them (rules, proposed rules, executive orders) and report accuracy on that set.
   Agency rules use different language from bills; this is the real test.
2. **Calibrate.** Fit temperature scaling on a validation split so the percentages on
   the tracker mean what they say.
3. **More Congresses.** Add the 115th, 116th and 118th from GovInfo bill status bulk data,
   split by Congress (train on older, test on newer) and track drift.
4. **Stronger models.** Compare with a fine-tuned legal language model (for example
   Legal-BERT or a small modern encoder) on the same splits.
5. **Beyond topics.** Predict which bills get a floor vote or become law from text, sponsors
   and committee; or which proposed rules become final rules, and how long it takes.
6. **Comment-period analytics.** Pull Regulations.gov comment counts for proposed rules
   and model what draws public comment.
