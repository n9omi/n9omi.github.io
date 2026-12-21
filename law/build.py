"""Build law/data.json: recent federal laws, rules and executive actions by topic.

Sources, all public and keyless:
  - Federal Register API: final rules, proposed rules and presidential
    documents (executive orders, proclamations, memoranda) from the last 45 days.
  - GovInfo bulk data: public laws of the current Congress (PLAW) and, for each,
    the bill status file (BILLSTATUS) with its Congressional Research Service
    policy area, subjects and summary. Laws are cached in law/cache.json, so
    each run only fetches new ones.

Topics come from the CRS policy area when Congress has one (laws), and from
the classifier in law/ml/ otherwise (Federal Register documents).

    python3 law/build.py
"""
import datetime as dt
import html
import json
import pathlib
import re
import sys
import time
import urllib.parse
import urllib.request
import xml.etree.ElementTree as ET

HERE = pathlib.Path(__file__).parent
sys.path.insert(0, str(HERE / "ml"))
from classify import PolicyAreaModel  # noqa: E402

OUT, CACHE = HERE / "data.json", HERE / "cache.json"
CONGRESS = 119 + max(0, (dt.date.today().year - 2025) // 2)
UA = {"User-Agent": "n9omi.github.io law tracker", "Accept": "application/json"}
DAYS = 45

TOPICS = [
    ("ai", "AI"), ("tech", "Technology and privacy"), ("energy", "Energy"), ("environment", "Environment"),
    ("finance", "Finance and tax"), ("labor", "Labor"), ("health", "Health"), ("defense", "Military and defense"),
    ("rights", "Civil rights"), ("trade", "Trade"), ("immigration", "Immigration"), ("other", "Everything else"),
]
AREA_TOPIC = {
    "Science, Technology, Communications": "tech", "Energy": "energy", "Environmental Protection": "environment",
    "Public Lands and Natural Resources": "environment", "Water Resources Development": "environment",
    "Finance and Financial Sector": "finance", "Economics and Public Finance": "finance", "Taxation": "finance",
    "Labor and Employment": "labor", "Health": "health", "Armed Forces and National Security": "defense",
    "Civil Rights and Liberties, Minority Issues": "rights", "Foreign Trade and International Finance": "trade",
    "Immigration": "immigration",
}
AI = re.compile(r"artificial intelligence|machine learning|\bA\.?I\.?\b(?! ?[-–] ?\d)|large language model|generative model|"
                r"deepfake|automated decision|algorithmic|neural network", re.I)
ROUTINE = re.compile(r"\b(Airworthiness Directives|Safety Zones?|Security Zones?|Special Local Regulations?|Drawbridge Operation|"
                     r"Standard Instrument Approach|Class [A-E](,? (and|or) Class [A-E])* Airspace|Fisheries of the|Highly Migratory|"
                     r"Marine Mammals Incidental|Special Conditions|IFR Altitudes|Anchorage Grounds?|Regattas?|Pesticide Tolerances?|"
                     r"Air Plan( Partial)? Approval|Approval and Promulgation of (Air Quality )?Implementation Plans?)", re.I)
SIDENOTE = re.compile(r"\s*(Jan|Feb|Mar|Apr|May|June?|July?|Aug|Sept?|Oct|Nov|Dec)\.? \d{1,2}, \d{4}\s*\[[^\]]*\]\s*$")


def get(url, accept_json=True, tries=3):
    for attempt in range(tries):
        try:
            with urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=60) as r:
                body = r.read()
            return json.loads(body) if accept_json else body
        except Exception as e:
            err = e
            time.sleep(3 * (attempt + 1))
    raise RuntimeError(f"{url}: {err}")


def strip_html(s):
    s = re.sub(r"<[^>]+>", " ", s or "")
    return re.sub(r"\s+", " ", html.unescape(s)).strip()


def fr_entities(s):
    """The Federal Register writes some characters as [uuml], [supreg], [sect] and so on."""
    def sub(m):
        c = {"supreg": "®", "suptm": "™"}.get(m.group(1)) or html.unescape(f"&{m.group(1)};")
        return m.group(0) if c.startswith("&") else c
    return re.sub(r"\[([a-zA-Z]{2,8})\]", sub, s or "")


def clip(s, n):
    """Shorten s to about n characters at a word break, ending with an ellipsis, so a summary never stops mid-word."""
    s = s or ""
    if len(s) <= n:
        return s
    cut = s[:n + 1].rsplit(" ", 1)[0] if " " in s[:n + 1] else s[:n]
    return cut.rstrip(" ,;:([{-–—") + "…"


def topics_for(area, text, extra_ai=False):
    t = [AREA_TOPIC.get(area, "other")]
    if extra_ai or AI.search(text):
        t.insert(0, "ai")
        if t[1] == "other":
            t.pop()
    return t


# ------------------------------------------------------------- Federal Register
FIELDS = ["title", "type", "subtype", "abstract", "publication_date", "agencies", "html_url", "document_number",
          "significant", "executive_order_number", "comments_close_on", "effective_on", "action"]


def federal_register(model):
    since = (dt.date.today() - dt.timedelta(days=DAYS)).isoformat()
    q = [("conditions[type][]", t) for t in ("RULE", "PRORULE", "PRESDOCU")]
    q += [("conditions[publication_date][gte]", since), ("per_page", "1000"), ("order", "newest")]
    q += [("fields[]", f) for f in FIELDS]
    url = "https://www.federalregister.gov/api/v1/documents.json?" + urllib.parse.urlencode(q)
    docs = []
    while url:
        d = get(url)
        docs += d.get("results", [])
        url = d.get("next_page_url")
    out = []
    for r in docs:
        title, abstract = fr_entities(r["title"]).strip(), fr_entities(r.get("abstract")).strip()
        text = f"{title}. {abstract}"
        (area, p), (area2, p2) = model.predict(text)
        kind = {"Rule": "rule", "Proposed Rule": "proposed"}.get(r["type"], "presidential")
        if r.get("subtype") == "Executive Order":
            kind = "eo"
        agencies = []
        for a in r.get("agencies") or []:
            name = a.get("name") or a.get("raw_name", "").title()
            if name and name not in agencies:
                agencies.append(name)
        out.append({
            "src": "fr", "kind": kind, "date": r["publication_date"], "title": title,
            "subtype": r.get("subtype"), "eo": r.get("executive_order_number"), "url": r["html_url"],
            "id": r["document_number"], "who": agencies[:2], "abstract": "" if ROUTINE.search(title) else clip(abstract, 500),
            "significant": bool(r.get("significant")), "comments": r.get("comments_close_on"),
            "effective": r.get("effective_on"), "routine": bool(ROUTINE.search(title)),
            "area": area, "p": p, "area2": area2, "p2": p2, "topics": topics_for(area, text), "label": "model",
        })
    return out


# ------------------------------------------------------------- public laws
def bill_status(bill):
    m = re.match(r"(H\.\s*R\.|S\.|H\.\s*J\.\s*Res\.|S\.\s*J\.\s*Res\.)\s*(\d+)", bill)
    if not m:
        return {}
    kind = {"H.R.": "hr", "S.": "s", "H.J.Res.": "hjres", "S.J.Res.": "sjres"}[re.sub(r"\s", "", m.group(1))]
    xml = get(f"https://www.govinfo.gov/bulkdata/BILLSTATUS/{CONGRESS}/{kind}/BILLSTATUS-{CONGRESS}{kind}{m.group(2)}.xml",
              accept_json=False)
    b = ET.fromstring(xml).find("bill")
    summaries = b.findall("summaries/summary")
    return {
        "name": b.findtext("title"),
        "area": b.findtext("policyArea/name"),
        "subjects": [s.findtext("name") for s in b.findall("subjects/legislativeSubjects/item")][:12],
        "summary": strip_html(summaries[-1].findtext("text"))[:900] if summaries else "",
        "sponsor": b.findtext("sponsors/item/fullName"),
        "url": f"https://www.congress.gov/bill/{CONGRESS}th-congress/"
               f"{ {'hr': 'house-bill', 's': 'senate-bill', 'hjres': 'house-joint-resolution', 'sjres': 'senate-joint-resolution'}[kind] }/{m.group(2)}",
    }


def public_laws(cache):
    listing = get(f"https://www.govinfo.gov/bulkdata/json/PLAW/{CONGRESS}/public")
    new = 0
    for f in listing.get("files", []):
        name = f["justFileName"]
        m = re.match(rf"PLAW-{CONGRESS}publ(\d+)\.xml", name)
        if not m or name in cache:
            continue
        try:
            raw = get(f["link"], accept_json=False).decode("utf-8")
            plaw = ET.fromstring(raw)
            ns = {"u": "http://schemas.gpo.gov/xml/uslm", "dc": "http://purl.org/dc/elements/1.1/"}
            cover = (plaw.findtext(".//u:coverTitle", "", ns) or "").strip()
            official = re.sub(r"\s+", " ", "".join(plaw.find(".//u:officialTitle", ns).itertext())).strip() if plaw.find(".//u:officialTitle", ns) is not None else ""
            hist = plaw.find(".//u:legislativeHistory", ns)
            bill = re.search(r"(H\.\s*R\.|S\.|H\.\s*J\.\s*Res\.|S\.\s*J\.\s*Res\.)\s*\d+", "".join(hist.itertext()) if hist is not None else "")
            entry = {
                "law": f"Public Law {CONGRESS}–{m.group(1)}", "n": int(m.group(1)),
                "date": plaw.findtext(".//u:approvedDate", "", ns),
                "title": cover.title() if cover and cover.isupper() else cover, "official": official,
                "bill": bill.group(0) if bill else "",
                "text": f"https://www.govinfo.gov/app/details/PLAW-{CONGRESS}publ{m.group(1)}",
            }
            if bill:
                entry.update(bill_status(bill.group(0)))
            cache[name] = entry
            new += 1
            time.sleep(0.2)
        except Exception as e:
            print("skip", name, e)
    return new


def main():
    model = PolicyAreaModel()
    cache = json.loads(CACHE.read_text()) if CACHE.exists() else {}
    try:
        new = public_laws(cache)
        CACHE.write_text(json.dumps(cache, ensure_ascii=False, indent=0, sort_keys=True) + "\n", encoding="utf-8")
        print(f"{new} new laws; {len(cache)} cached")
    except Exception as e:
        print("laws skipped:", e)

    laws, hits, scored = [], 0, 0
    for e in sorted(cache.values(), key=lambda x: (x.get("date", ""), x["n"]), reverse=True):
        e["official"] = SIDENOTE.sub("", e.get("official", ""))
        text = f"{e['title']}. {e.get('official', '')}. {e.get('summary', '')}"
        (pred, p), _ = model.predict(text)
        if e.get("area") in model.classes:
            scored += 1
            hits += pred == e["area"]
        area = e.get("area") or pred
        ai = any("Artificial intelligence" in s for s in e.get("subjects", []))
        laws.append({
            "src": "law", "kind": "law", "date": e.get("date"), "title": e.get("name") or e["title"] or e.get("official"),
            "official": e.get("official"), "id": e["law"], "bill": e.get("bill"), "url": e.get("url") or e["text"],
            "text": e["text"], "who": [e["sponsor"]] if e.get("sponsor") else [], "abstract": clip(e.get("summary", ""), 600),
            "area": area, "label": "crs" if e.get("area") else "model", "p": None if e.get("area") else p,
            "pred": pred, "predP": p, "topics": topics_for(area, text, ai),
        })

    try:
        rules = federal_register(model)
    except Exception as e:
        print("Federal Register skipped:", e)
        old = json.loads(OUT.read_text()) if OUT.exists() else {}
        rules = old.get("rules", [])

    m = model.metrics
    data = {
        "updated": dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%dT%H:%MZ"),
        "congress": CONGRESS, "days": DAYS,
        "topics": [{"id": k, "name": n} for k, n in TOPICS],
        "laws": laws, "rules": rules,
        "model": {**m, "laws": {"n": scored, "accuracy": round(hits / scored, 3) if scored else None}},
    }
    OUT.write_text(json.dumps(data, ensure_ascii=False, separators=(",", ":")) + "\n", encoding="utf-8")
    print(f"{len(laws)} laws, {len(rules)} Federal Register documents; model right on {hits}/{scored} laws")


if __name__ == "__main__":
    main()
