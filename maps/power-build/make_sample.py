"""Write the QA fixture used by ?s=sample: one July day where, at 14:00 EDT, zone J is $62.00 and
zone A is $44.00 (so J - A = +$18.00). The 03:00 hour is missing for every zone and zone G has no
value at 14:00, to test gaps. Not real prices."""
import json
from datetime import datetime, timedelta, timezone
from pathlib import Path

OUT = Path(__file__).resolve().parent.parent / "mapping-power" / "test"
real = json.loads((OUT.parent / "data" / "manifest.json").read_text())
day = "2026-07-15"
base = {"A": 40, "B": 41, "C": 41.5, "D": 39, "E": 42, "F": 45, "G": 47, "H": 49, "I": 51, "J": 55, "K": 58}
rows = []
for h in range(24):
    if h == 3:
        continue  # a missing hour
    local = datetime(2026, 7, 15, h, tzinfo=timezone(timedelta(hours=-4)))
    u = local.astimezone(timezone.utc).strftime("%Y-%m-%dT%H:%MZ")
    lab = local.strftime("%Y-%m-%dT%H:%M") + "-04:00"
    for z, b in base.items():
        v = round(b + 8 * (1 if 12 <= h <= 19 else 0) + (h % 5) * 0.37, 2)
        if h == 14:
            v = {"J": 62.0, "A": 44.0}.get(z, v)
        q = "ok"
        if h == 14 and z == "G":
            v, q = None, "missing"
        rows.append([z, u, lab, v, 1.0 if v is not None else None, -2.0 if z in "JK" and v is not None else (0.0 if v is not None else None), q])
month = {"schema": "mapping-power/1", "month": "2026-07", "complete_month": False, "source": "SAMPLE FIXTURE, not NYISO data",
         "fields": ["zone_id", "utc_start", "local_label", "lbmp", "loss_raw", "congestion_raw", "quality"], "rows": rows,
         "days": {day: {"hours": 24, "rows": len(rows), "missing_lbmp": 1}}}
OUT.mkdir(exist_ok=True)
(OUT / "sample-2026-07.json").write_text(json.dumps(month, separators=(",", ":")))
man = dict(real)
man["release_id"] = "sample"
man["prices"] = {**real["prices"], "months": {"2026-07": {"path": "test/sample-2026-07.json", "days": [day], "complete_month": False, "rows": len(rows),
                 "source": {"url": "about:blank", "file": "sample-2026-07.json", "retrieved_utc": "n/a", "sha256": "0" * 64, "external_proxy_rows": 0, "quarantined": []}}},
                 "first_day": day, "latest_complete_day": day, "default_local_hour": "14:00"}
(OUT / "sample-manifest.json").write_text(json.dumps(man, indent=1))
print("sample fixture:", len(rows), "rows")
