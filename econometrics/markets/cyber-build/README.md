# Cybersecurity market forecasts: build

Builds the US contracts view of `../cybersecurity/`: monthly net US federal prime contract obligations
coded PSC DJ01 (IT and telecom: security and compliance support services, labor), and an
expanding-window backtest. The global scenario view needs no build: its anchor and default rates are in
`../cybersecurity/data/scenarios.json`.

```bash
pip install numpy
python fetch.py 2026-12-15   # every DJ01 prime contract transaction, one month at a time -> raw/2026-12-15/
python build.py 2026-12-15   # monthly.csv, predictions.csv, manifest.json -> ../cybersecurity/data/
```

`raw/` is not committed. Each published build archives its monthly series in
`../cybersecurity/data/vintages/monthly_<vintage>.csv`, so later builds can measure revisions and score
forecasts on the data that was available at the time.

## Source and filter

USAspending API, `search/spending_by_transaction`, award types A to D (prime contracts), PSC DJ01,
by month of action date from November 2020. DJ01 was activated in the October 2020 PSC manual (effective
October 30, 2020) and took in the former code D310; no transaction used it in October 2020.

## Steps

1. **Acquire.** One request series per calendar month; the row count must equal USAspending's own
   transaction count for the month, or the month is marked missing.
2. **Identify.** Award (`generated_internal_id`), modification, action date, amount, action type and
   awarding agency, stored as text. The build stops if a required field is missing.
3. **Deduplicate.** Identical rows are collapsed. Rows that share an award, modification and action date
   but disagree are set aside (none in the 2026-12-15 vintage). Distinct modifications are kept.
4. **Aggregate.** PSC trimmed, upper-cased and matched exactly to DJ01; signed obligations summed by
   calendar month in decimal dollars, deobligations included. Transactions and distinct awards counted.
5. **Verify.** Monthly and fiscal-year sums are compared with USAspending's `spending_over_time` totals
   for the same filter (October to September fiscal years); the 2026-12-15 vintage matches to the cent.
   Negative months, September spikes, agency coverage and the 2023-24 rise in transaction counts are
   recorded in the manifest.

Months that ended fewer than 120 days before retrieval are left out. The US view is published only when
every check passes; otherwise the page shows a research note.

## Models and scoring

From the 36th month, at every origin each model is fit on data through that month only and forecasts
1 to 12 months ahead: seasonal naive (the benchmark: the value 12 months before the target month),
least squares on an intercept, a linear trend and 11 calendar-month indicators (USD millions, January is
the reference), and the last value (a diagnostic). Scores are MAE and RMSE by horizon on identical
origins; relative gain = 1 − MAE(model) / MAE(seasonal naive). Seasonal naive stays the default unless
the challenger cuts MAE by at least 5% over 12 or more paired origins. A known seasonal fixture is tested
on every build. With one vintage so far, all scores are retrospective, on revised data.
