"""Build econometrics/did/data.json: the Card–Krueger (1994) New Jersey–Pennsylvania
fast-food survey, store by store, from David Card's replication files.

The data never change, so this runs by hand, not in the daily refresh:

    python3 econometrics/did/build.py

Source: https://davidcard.berkeley.edu/data_sets.html (njmin.zip: public.dat and codebook).
Variables follow the codebook; the page computes everything else in the browser.
"""
import io
import json
import pathlib
import urllib.request
import zipfile

URL = "https://davidcard.berkeley.edu/data_sets/njmin.zip"
OUT = pathlib.Path(__file__).with_name("data.json")
COLS = ("sheet chain co_owned state southj centralj northj pa1 pa2 shore ncalls empft emppt nmgrs wage_st "
        "inctime firstinc bonus pctaff meals open hrsopen psoda pfry pentree nregs nregs11 type2 status2 date2 "
        "ncalls2 empft2 emppt2 nmgrs2 wage_st2 inctime2 firstin2 special2 meals2 open2r hrsopen2 psoda2 pfry2 "
        "pentree2 nregs2 nregs112").split()
KEEP = ("sheet chain co_owned state southj centralj northj pa1 pa2 status2 empft emppt nmgrs wage_st hrsopen "
        "psoda pfry pentree empft2 emppt2 nmgrs2 wage_st2 hrsopen2 psoda2 pfry2 pentree2").split()


def main():
    req = urllib.request.Request(URL, headers={"User-Agent": "n9omi.github.io replication"})
    with urllib.request.urlopen(req, timeout=60) as r:
        z = zipfile.ZipFile(io.BytesIO(r.read()))
    rows = []
    for line in z.read("public.dat").decode("latin-1").splitlines():
        f = line.split()
        if not f:
            continue
        if len(f) != len(COLS):
            raise SystemExit(f"unexpected row: {line!r}")
        rec = dict(zip(COLS, f))
        rows.append([None if rec[c] == "." else float(rec[c]) for c in KEEP])
    if len(rows) != 410:
        raise SystemExit(f"expected 410 stores, got {len(rows)}")
    OUT.write_text(json.dumps({"source": URL, "cols": KEEP, "rows": rows}, separators=(",", ":")) + "\n", encoding="utf-8")
    print(f"wrote {OUT} with {len(rows)} stores")


if __name__ == "__main__":
    main()
