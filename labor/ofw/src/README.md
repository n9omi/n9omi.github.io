# OFW

**After Empire, the Visa**  
*The postcolonial political economy of Overseas Filipino Workers*  
Naomi Tinga · Research in progress

About 2.05 million Filipinos worked abroad between April and September 2025, according to the Philippine Statistics Authority. Women made up 58 percent. Three occupation groups held 72 percent of these workers: elementary occupations (41.8 percent), service and sales (16.1 percent), and plant and machine operators (13.9 percent).

The project follows three occupations. The deployment counts below come from the Department of Migrant Workers and the Philippine Overseas Employment Administration, which it absorbed.

| Occupation | Early 1990s | 2000 | 2025 | Change since early 1990s | Change since 2000 |
|---|---:|---:|---:|---:|---:|
| Seafarers | 111,212 | 198,324 | 567,359 | +410% | +186% |
| Nurses | 6,744 | 7,683 | 7,812 | +16% | +2% |
| Domestic workers | 71,079 | 68,270 | 201,542 | +184% | +195% |

Seafarer counts include every deployment and start in 1990. Nurse and domestic worker counts cover new hires only and start in 1993, the earliest year in the agency's online occupation tables. The endpoints hide large swings. Nurse new hires reached 13,536 in 2001.

| Occupation | Who the 2025 count covers | Context |
|---|---|---|
| Seafarers | 129,002 officers, 208,979 ratings and 229,378 non-marine crew | More than half went to ships flagged in the Bahamas, Panama, Liberia or the Marshall Islands. The ILO minimum basic wage for an able seafarer is 690 US dollars a month, rising to 704 on 1 January 2027. |
| Nurses | Newly hired nursing professionals | The Professional Regulation Commission passed 47,627 nurses in its two 2025 licensure exams. |
| Domestic workers | 123,904 newly hired domestic cleaners and helpers and 77,638 domestic housekeepers, together 52 percent of all land-based new hires | The department raised its wage floor from 400 to 500 US dollars a month in 2025, the first increase since 2006, and phased it in voluntarily. Hong Kong requires at least HK$5,220 a month on contracts signed from 3 October 2026. |

Seafarer deployments fell sharply in 2026: 155,966 from January to August, 57 percent below the same months of 2025. The survey estimates workers, while deployment counts come from processed contracts. All 2025 and 2026 deployment figures are preliminary. [Sources and limits](data/README.md#preface-figures)

A cargo ship arrives in port. The cargo clears customs. What determines whether a Filipino crew member can step ashore, leave the job, or take another contract?

OFW studies how migration rules shape the bargaining power of Filipino workers and how the gains and costs of overseas employment travel back to the Philippines. It brings three occupations into conversation. Seafarers move goods, nurses move professional expertise, and domestic workers sustain households across borders. Who takes over their work at home?

## First observation

In Qatar, Philippine land-based deployments rose by 17,806 between 2024 and 2025. Rehires rose by 29,664 while new hires fell by 11,858. Looking only at the total would hide a contraction in new hiring. The same split appears in Hong Kong and the UAE. In Saudi Arabia, the increase in rehires was too small to offset the decline in new hires.

[See the four comparisons](results/deployments.md) · [Check the source and definitions](data/README.md)

The Department of Migrant Workers marks 2025 as preliminary. These counts track deployments. They cannot establish how many people migrated for the first time, changed employers or gained bargaining power.

## Research guide

| Start here | Question |
|---|---|
| [The Archipelago of Labor](research/history.md) | How could colonial institutions persist after independence? |
| [Three occupations and six settings](research/cases.md) | Who can leave a job, and at what cost? |
| [The Price of Mobility](research/methods.md) | How could we measure wage gaps, reform effects and oil shocks? |
| [Visa Restrictiveness Index](research/index.md) | Which rules constrain workers, and how should we score them? |
| [Reading seminar](research/readings.md) | Where do Filipino scholarship and political economy meet? |
| [Oral histories](research/fieldwork.md) | What would a worker add to the administrative record? |

## Reproduce the pilot

Run from the repository root with Python 3.9 or later. No packages or network connection required.

```sh
python3 analysis/deployments.py
python3 -m unittest discover -s analysis
```

## Roadmap

- [x] Reconcile four destination totals against new hires and rehires.
- [ ] Extend the series with complete destination tables and a revision log. Build a migration atlas in QGIS and MapLibre.
- [ ] Double-code visa rules and publish the supporting legal excerpts or section references.
- [ ] Assess access to wage microdata before estimating wage gaps or reform effects.
- [ ] Model oil shocks and evaluate remittance forecasts out of sample.
- [ ] Build a separate seafarer network by vessel flag, vessel type and port where records permit.
- [ ] Develop participant-reviewed oral histories, a research paper and a policy brief.

Only the deployment pilot reports empirical results. Other chapters describe proposed research. Keep private records out of Git, including issues and pull requests.
