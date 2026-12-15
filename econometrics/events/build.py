"""Build econometrics/events/data.json: daily returns for the event-study page.

Three groups of listed firms, each with its home-market index:

  arms      the 64 publicly traded firms in Kaja & Foster's arms-industry study
            (their Appendix Table A, drawn from the SIPRI Top 100)
  chips     about 120 semiconductor firms in the three NAICS lines that Kaja, Brits
            & Foster study (machinery 333242, devices 334413, test and measurement
            334515), across the same countries. Their sample is 892 firms from CRSP
            and LSEG; this one is the larger, more liquid end of it.
  minerals  producers of rare earths, magnets, gallium, germanium and antimony, the
            materials China put under export control from 2023 on

Prices are Yahoo Finance daily closes adjusted for splits and dividends, in local
currency; index levels are plain closes. Each return is the change since the
security's previous trading day. Returns are stored as whole basis points, which
keeps the file small and changes no result at the precision shown.

The data are historical, so this is not part of the weekday refresh. Run it by hand:
`python3 econometrics/events/build.py`. Downloads are cached in .cache/ beside this
file; delete the folder to fetch everything again.
"""
import datetime as dt
import json
import pathlib
import time
import urllib.parse
import urllib.request

HERE = pathlib.Path(__file__).parent
OUT = HERE / "data.json"
CACHE = HERE / ".cache"
UA = {"User-Agent": "Mozilla/5.0 (compatible; n9omi.github.io econometrics lab)"}
START, END = "2021-01-01", "2026-06-30"

# Home-market index for each exchange suffix (no suffix = a U.S. listing).
INDEX = {
    "": ("^GSPC", "S&P 500"), ".TO": ("^GSPTSE", "S&P/TSX Composite"),
    ".DE": ("^GDAXI", "DAX"), ".PA": ("^FCHI", "CAC 40"), ".MI": ("FTSEMIB.MI", "FTSE MIB"),
    ".L": ("^FTSE", "FTSE 100"), ".ST": ("^OMX", "OMX Stockholm 30"), ".OL": ("OSEBX.OL", "Oslo Børs Benchmark"),
    ".IS": ("XU100.IS", "BIST 100"), ".AS": ("^AEX", "AEX"), ".BR": ("^BFX", "BEL 20"),
    ".T": ("^N225", "Nikkei 225"), ".KS": ("^KS11", "KOSPI"), ".KQ": ("^KQ11", "KOSDAQ"),
    ".TW": ("^TWII", "TAIEX"), ".TWO": ("^TWII", "TAIEX"), ".HK": ("^HSI", "Hang Seng"),
    ".SS": ("000001.SS", "Shanghai Composite"), ".SZ": ("399001.SZ", "Shenzhen Component"),
    ".NS": ("^NSEI", "Nifty 50"), ".AX": ("^AXJO", "S&P/ASX 200"), ".SI": ("^STI", "Straits Times"),
    ".TA": ("TA35.TA", "TA-35"),
}

REGION = {
    "US": "U.S. & Canada", "CA": "U.S. & Canada",
    "DE": "Europe", "FR": "Europe", "IT": "Europe", "UK": "Europe", "SE": "Europe", "NO": "Europe",
    "TR": "Europe", "NL": "Europe", "BE": "Europe", "IE": "Europe",
    "CN": "China & Hong Kong", "HK": "China & Hong Kong", "TW": "Taiwan", "KR": "South Korea",
    "JP": "Japan", "IN": "Other", "AU": "Other", "SG": "Other", "IL": "Other",
}
COUNTRY = {
    "US": "United States", "CA": "Canada", "DE": "Germany", "FR": "France", "IT": "Italy",
    "UK": "United Kingdom", "SE": "Sweden", "NO": "Norway", "TR": "Turkey", "NL": "Netherlands",
    "BE": "Belgium", "IE": "Ireland", "CN": "China", "HK": "Hong Kong", "TW": "Taiwan",
    "KR": "South Korea", "JP": "Japan", "IN": "India", "AU": "Australia", "SG": "Singapore",
    "IL": "Israel",
}

# symbol, name, country (headquarters)
ARMS = [
    ("AIR.PA", "Airbus", "FR"), ("APH", "Amphenol", "US"), ("ASELS.IS", "ASELSAN", "TR"),
    ("ASB.AX", "Austal", "AU"), ("BAB.L", "Babcock International", "UK"), ("BA.L", "BAE Systems", "UK"),
    ("BALL", "Ball Corp.", "US"), ("BEL.NS", "Bharat Electronics", "IN"), ("BA", "Boeing", "US"),
    ("BAH", "Booz Allen Hamilton", "US"), ("BWXT", "BWX Technologies", "US"), ("CACI", "CACI International", "US"),
    ("CAE.TO", "CAE", "CA"), ("CW", "Curtiss-Wright", "US"), ("AM.PA", "Dassault Aviation", "FR"),
    ("ETN", "Eaton", "US"), ("ESLT", "Elbit Systems", "IL"), ("FCT.MI", "Fincantieri", "IT"),
    ("6702.T", "Fujitsu", "JP"), ("GD", "General Dynamics", "US"), ("GE", "General Electric", "US"),
    ("012450.KS", "Hanwha Aerospace", "KR"), ("HEI", "HEICO", "US"), ("HAG.DE", "Hensoldt", "DE"),
    ("HII", "HII", "US"), ("HAL.NS", "Hindustan Aeronautics", "IN"), ("HON", "Honeywell International", "US"),
    ("HWM", "Howmet Aerospace", "US"), ("7013.T", "IHI", "JP"), ("J", "Jacobs", "US"),
    ("7012.T", "Kawasaki Heavy Industries", "JP"), ("KBR", "KBR", "US"), ("KOG.OL", "Kongsberg Gruppen", "NO"),
    ("047810.KS", "Korea Aerospace Industries", "KR"), ("LHX", "L3Harris Technologies", "US"),
    ("LDOS", "Leidos", "US"), ("LDO.MI", "Leonardo", "IT"), ("079550.KS", "LIG Nex1", "KR"),
    ("LMT", "Lockheed Martin", "US"), ("MAZDOCK.NS", "Mazagon Dock Shipbuilders", "IN"),
    ("MRO.L", "Melrose Industries", "UK"), ("MRCY", "Mercury Systems", "US"),
    ("7011.T", "Mitsubishi Heavy Industries", "JP"), ("MOG-A", "Moog", "US"), ("NOC", "Northrop Grumman", "US"),
    ("OSK", "Oshkosh", "US"), ("PH", "Parker-Hannifin", "US"), ("PSN", "Parsons", "US"),
    ("QQ.L", "QinetiQ", "UK"), ("RTX", "RTX (Raytheon)", "US"), ("RHM.DE", "Rheinmetall", "DE"),
    ("RR.L", "Rolls-Royce", "UK"), ("SAAB-B.ST", "Saab", "SE"), ("SAF.PA", "Safran", "FR"),
    ("SAIC", "Science Applications International", "US"), ("SRP.L", "Serco Group", "UK"),
    ("S63.SI", "ST Engineering", "SG"), ("TDY", "Teledyne Technologies", "US"), ("TXT", "Textron", "US"),
    ("HO.PA", "Thales", "FR"), ("TKA.DE", "ThyssenKrupp", "DE"), ("TDG", "TransDigm Group", "US"),
    ("TTMI", "TTM Technologies", "US"), ("VVX", "V2X", "US"),
]

# symbol, name, country, segment: eq = semiconductor machinery (NAICS 333242),
# dev = semiconductors and related devices (334413), test = test and measurement (334515).
CHIPS = [
    # machinery
    ("AMAT", "Applied Materials", "US", "eq"), ("LRCX", "Lam Research", "US", "eq"),
    ("KLAC", "KLA", "US", "eq"), ("ONTO", "Onto Innovation", "US", "eq"), ("ACLS", "Axcelis", "US", "eq"),
    ("VECO", "Veeco", "US", "eq"), ("UCTT", "Ultra Clean", "US", "eq"), ("ICHR", "Ichor", "US", "eq"),
    ("KLIC", "Kulicke & Soffa", "US", "eq"), ("ACMR", "ACM Research", "US", "eq"),
    ("CAMT", "Camtek", "IL", "eq"), ("NVMI", "Nova", "IL", "eq"),
    ("ASML.AS", "ASML", "NL", "eq"), ("ASM.AS", "ASM International", "NL", "eq"), ("BESI.AS", "BE Semiconductor", "NL", "eq"),
    ("AIXA.DE", "Aixtron", "DE", "eq"),
    ("8035.T", "Tokyo Electron", "JP", "eq"), ("7735.T", "SCREEN Holdings", "JP", "eq"), ("6920.T", "Lasertec", "JP", "eq"),
    ("6146.T", "Disco", "JP", "eq"), ("7729.T", "Tokyo Seimitsu", "JP", "eq"), ("6315.T", "Towa", "JP", "eq"),
    ("6323.T", "Rorze", "JP", "eq"),
    ("042700.KS", "Hanmi Semiconductor", "KR", "eq"), ("240810.KQ", "Wonik IPS", "KR", "eq"),
    ("036930.KQ", "Jusung Engineering", "KR", "eq"), ("319660.KQ", "PSK", "KR", "eq"),
    ("084370.KQ", "Eugene Technology", "KR", "eq"), ("039030.KQ", "EO Technics", "KR", "eq"), ("095610.KQ", "TES", "KR", "eq"),
    ("3680.TWO", "Gudeng Precision", "TW", "eq"), ("3131.TWO", "Grand Process Technology", "TW", "eq"),
    ("6187.TWO", "All Ring Tech", "TW", "eq"),
    ("002371.SZ", "Naura Technology", "CN", "eq"), ("688012.SS", "AMEC", "CN", "eq"), ("688072.SS", "Piotech", "CN", "eq"),
    ("688082.SS", "ACM Research (Shanghai)", "CN", "eq"), ("300316.SZ", "Jingsheng Mechanical", "CN", "eq"),
    ("688037.SS", "Kingsemi", "CN", "eq"), ("0522.HK", "ASMPT", "HK", "eq"),
    # devices
    ("NVDA", "NVIDIA", "US", "dev"), ("AMD", "AMD", "US", "dev"), ("INTC", "Intel", "US", "dev"),
    ("MU", "Micron", "US", "dev"), ("TXN", "Texas Instruments", "US", "dev"), ("QCOM", "Qualcomm", "US", "dev"),
    ("AVGO", "Broadcom", "US", "dev"), ("ADI", "Analog Devices", "US", "dev"), ("MRVL", "Marvell", "US", "dev"),
    ("ON", "onsemi", "US", "dev"), ("MCHP", "Microchip", "US", "dev"), ("NXPI", "NXP", "NL", "dev"),
    ("MPWR", "Monolithic Power", "US", "dev"), ("SWKS", "Skyworks", "US", "dev"),
    ("LSCC", "Lattice", "US", "dev"), ("GFS", "GlobalFoundries", "US", "dev"), ("SLAB", "Silicon Labs", "US", "dev"),
    ("POWI", "Power Integrations", "US", "dev"), ("CRUS", "Cirrus Logic", "US", "dev"), ("AMKR", "Amkor", "US", "dev"),
    ("SITM", "SiTime", "US", "dev"),
    ("IFX.DE", "Infineon", "DE", "dev"), ("STMPA.PA", "STMicroelectronics", "FR", "dev"), ("SOI.PA", "Soitec", "FR", "dev"),
    ("NOD.OL", "Nordic Semiconductor", "NO", "dev"),
    ("2330.TW", "TSMC", "TW", "dev"), ("2303.TW", "UMC", "TW", "dev"), ("2454.TW", "MediaTek", "TW", "dev"),
    ("3711.TW", "ASE Technology", "TW", "dev"), ("3034.TW", "Novatek", "TW", "dev"), ("2379.TW", "Realtek", "TW", "dev"),
    ("2408.TW", "Nanya Technology", "TW", "dev"), ("2344.TW", "Winbond", "TW", "dev"),
    ("5347.TWO", "Vanguard International", "TW", "dev"), ("6488.TWO", "GlobalWafers", "TW", "dev"),
    ("6770.TW", "Powerchip", "TW", "dev"), ("3443.TW", "Global Unichip", "TW", "dev"), ("3661.TW", "Alchip", "TW", "dev"),
    ("2449.TW", "King Yuan Electronics", "TW", "dev"), ("6415.TW", "Silergy", "TW", "dev"),
    ("5274.TWO", "ASPEED", "TW", "dev"), ("4966.TWO", "Parade Technologies", "TW", "dev"),
    ("005930.KS", "Samsung Electronics", "KR", "dev"), ("000660.KS", "SK hynix", "KR", "dev"),
    ("000990.KS", "DB HiTek", "KR", "dev"), ("108320.KS", "LX Semicon", "KR", "dev"),
    ("6723.T", "Renesas", "JP", "dev"), ("6963.T", "Rohm", "JP", "dev"), ("3436.T", "SUMCO", "JP", "dev"),
    ("6526.T", "Socionext", "JP", "dev"),
    ("0981.HK", "SMIC", "HK", "dev"), ("1347.HK", "Hua Hong Semiconductor", "HK", "dev"),
    ("603501.SS", "Will Semiconductor", "CN", "dev"), ("603986.SS", "GigaDevice", "CN", "dev"),
    ("688008.SS", "Montage Technology", "CN", "dev"), ("300661.SZ", "SG Micro", "CN", "dev"),
    ("600703.SS", "Sanan Optoelectronics", "CN", "dev"), ("600584.SS", "JCET", "CN", "dev"),
    ("002049.SZ", "Unigroup Guoxin", "CN", "dev"), ("300782.SZ", "Maxscend", "CN", "dev"),
    ("688256.SS", "Cambricon", "CN", "dev"), ("600460.SS", "Silan Microelectronics", "CN", "dev"),
    ("603290.SS", "StarPower", "CN", "dev"), ("002156.SZ", "Tongfu Microelectronics", "CN", "dev"),
    ("600745.SS", "Wingtech", "CN", "dev"),
    # test and measurement
    ("TER", "Teradyne", "US", "test"), ("KEYS", "Keysight", "US", "test"), ("FORM", "FormFactor", "US", "test"),
    ("COHU", "Cohu", "US", "test"), ("AEHR", "Aehr Test Systems", "US", "test"),
    ("6857.T", "Advantest", "JP", "test"), ("6871.T", "Micronics Japan", "JP", "test"), ("6866.T", "Hioki", "JP", "test"),
    ("2360.TW", "Chroma ATE", "TW", "test"), ("6223.TWO", "MPI", "TW", "test"),
    ("6510.TWO", "Chunghwa Precision Test", "TW", "test"),
    ("058470.KQ", "Leeno Industrial", "KR", "test"), ("095340.KQ", "ISC", "KR", "test"),
    ("089030.KQ", "Techwing", "KR", "test"), ("140860.KQ", "Park Systems", "KR", "test"),
    ("688200.SS", "Accotest", "CN", "test"), ("300604.SZ", "Hangzhou Changchuan", "CN", "test"),
]

# symbol, name, country, what it produces
MINERALS = [
    ("MP", "MP Materials", "US", "rare earths"), ("UUUU", "Energy Fuels", "US", "rare earths"),
    ("UAMY", "United States Antimony", "US", "antimony"), ("PPTA", "Perpetua Resources", "US", "antimony"),
    ("LYC.AX", "Lynas Rare Earths", "AU", "rare earths"), ("ILU.AX", "Iluka Resources", "AU", "rare earths"),
    ("ARU.AX", "Arafura Rare Earths", "AU", "rare earths"), ("VNP.TO", "5N Plus", "CA", "germanium"),
    ("NEO.TO", "Neo Performance Materials", "CA", "magnets"), ("UMI.BR", "Umicore", "BE", "germanium"),
    ("600111.SS", "China Northern Rare Earth", "CN", "rare earths"),
    ("000831.SZ", "China Rare Earth Resources", "CN", "rare earths"),
    ("600392.SS", "Shenghe Resources", "CN", "rare earths"), ("300748.SZ", "JL Mag Rare-Earth", "CN", "magnets"),
    ("600366.SS", "Ningbo Yunsheng", "CN", "magnets"), ("000970.SZ", "Beijing Zhong Ke San Huan", "CN", "magnets"),
    ("600549.SS", "Xiamen Tungsten", "CN", "rare earths"), ("002428.SZ", "Yunnan Germanium", "CN", "germanium"),
    ("601600.SS", "Aluminum Corp. of China", "CN", "gallium"), ("002155.SZ", "Hunan Gold", "CN", "antimony"),
]


# The events. day 0 is each market's first trading day on or after the date.
# paper: "chips" = Kaja, Brits & Foster (2026); "arms" = Kaja & Foster (2025); None = new here.
EVENTS = [
    {"id": "bis2022", "src": "https://www.bis.gov/press-release/commerce-implements-new-export-controls-advanced-computing-semiconductor-manufacturing-items-peoples", "date": "2022-10-07", "u": "chips", "paper": "chips",
     "name": "U.S. chip export controls", "long": "BIS's Advanced Computing and Semiconductor Manufacturing rule"},
    {"id": "bis2023", "date": "2023-10-17", "u": "chips", "paper": "chips",
     "name": "U.S. chip controls tightened", "long": "BIS's update closing the 2022 rule's loopholes"},
    {"id": "gage2023", "src": "https://www.iea.org/policies/17893-announcement-on-the-implementation-of-export-control-of-items-related-to-gallium-and-germanium", "date": "2023-07-03", "u": "minerals", "paper": None,
     "name": "China licenses gallium and germanium", "long": "MOFCOM and Customs announce export licensing from August 1"},
    {"id": "bis2024", "src": "https://bis.gov/press-release/commerce-strengthens-export-controls-restrict-chinas-capability-produce-advanced-semiconductors-military", "date": "2024-12-02", "u": "chips", "paper": None,
     "name": "U.S. rule on HBM and tools; China's mineral ban", "long": "BIS adds HBM, 24 kinds of tools and 140 entities; the next day China bans gallium, germanium and antimony exports to the U.S."},
    {"id": "aidiff2025", "src": "https://bis.gov/advanced-compute-resources", "date": "2025-01-13", "u": "chips", "paper": None,
     "name": "U.S. AI diffusion rule", "long": "BIS caps advanced-chip exports by country tier",
     "note": "DeepSeek's selloff (January 27) falls on day +9 in the U.S., so windows past +8 mix the two."},
    {"id": "ree2025", "src": "https://cset.georgetown.edu/publication/mofcom-notice-2025-61/", "date": "2025-10-09", "u": "minerals", "paper": None,
     "name": "China's rare-earth controls go extraterritorial", "long": "MOFCOM Notices 61 and 62: licenses for foreign-made goods with Chinese rare earths",
     "note": "The next day (October 10) the U.S. threatened 100% tariffs on China and markets fell, so day +1 mixes the two. On October 30 the two sides agreed a truce and China suspended these controls for a year: day +15."},
    {"id": "ukraine2022", "src": "https://germanhistorydocs.org/a-new-germany-1990-2023/zeitenwende-policy-statement-by-chancellor-olaf-scholz-february-27-2022", "date": "2022-02-24", "u": "arms", "paper": "arms",
     "name": "Russia invades Ukraine", "long": "Full-scale invasion. Germany's Zeitenwende speech, pledging a €100 billion defense fund, follows on Sunday, February 27 (day +2)"},
    {"id": "hamas2023", "date": "2023-10-07", "u": "arms", "paper": "arms",
     "name": "Hamas attacks Israel", "long": "Surprise attack on a Saturday; first trading day October 9 in most markets"},
    {"id": "rearm2025", "src": "https://www.defensenews.com/global/europe/2025/03/05/european-defense-stocks-soar-amid-re-armament-talk/", "date": "2025-03-03", "u": "arms", "paper": None,
     "name": "Europe moves to rearm", "long": "After the March 2 London summit; ReArm Europe announced March 4"},
    {"id": "iran2025", "src": "https://www.nato.int/en/about-us/official-texts-and-resources/official-texts/2025/06/25/the-hague-summit-declaration", "date": "2025-06-13", "u": "arms", "paper": None,
     "name": "Israel strikes Iran", "long": "Twelve-day war begins",
     "note": "Windows past day +5 also take in the U.S. strikes on Iran (June 21-22), the ceasefire (June 24) and NATO's 5% pledge (June 25)."},
    {"id": "iran2026", "src": "https://www.centcom.mil/MEDIA/PUBLIC-RELEASES/Article/4418396/us-forces-launch-operation-epic-fury/", "date": "2026-02-28", "u": "arms", "paper": None,
     "name": "U.S. and Israel go to war with Iran", "long": "Operation Epic Fury begins on a Saturday; first trading day March 2"},
]


def suffix(sym):
    if "." not in sym:
        return ""
    return "." + sym.rsplit(".", 1)[1]


def get(url, tries=4):
    err = None
    for attempt in range(tries):
        try:
            with urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=60) as r:
                return r.read()
        except Exception as e:  # network hiccup or rate limit: back off and retry
            err = e
            time.sleep(4 * (attempt + 1))
    raise RuntimeError(f"{url}: {err}")


def epoch(day):
    return int(dt.datetime.strptime(day, "%Y-%m-%d").replace(tzinfo=dt.timezone.utc).timestamp())


def closes(sym, adjusted):
    """{YYYY-MM-DD: close} from Yahoo's chart API, cached on disk."""
    CACHE.mkdir(exist_ok=True)
    path = CACHE / (sym.replace("^", "_") + ".json")
    if path.exists():
        raw = json.loads(path.read_text())
    else:
        url = ("https://query1.finance.yahoo.com/v8/finance/chart/" + urllib.parse.quote(sym)
               + f"?period1={epoch(START)}&period2={epoch(END) + 86400}&interval=1d"
               + "&events=div%2Csplit&includeAdjustedClose=true")
        raw = json.loads(get(url))
        path.write_text(json.dumps(raw))
        time.sleep(0.8)
    res = (raw.get("chart") or {}).get("result")
    if not res:
        raise RuntimeError(f"{sym}: {raw.get('chart', {}).get('error')}")
    res = res[0]
    ts = res.get("timestamp") or []
    gmt = res["meta"].get("gmtoffset", 0)
    ind = res["indicators"]
    vals = (ind.get("adjclose") or [{}])[0].get("adjclose") if adjusted else None
    if not vals:
        vals = ind["quote"][0]["close"]
    out = {}
    for t, v in zip(ts, vals):
        if v is None or v <= 0:
            continue
        day = dt.datetime.fromtimestamp(t + gmt, dt.timezone.utc).date().isoformat()
        if START <= day <= END:
            out[day] = v
    return out


def returns(px):
    """{day: close} -> {day: simple return since the previous close}."""
    days = sorted(px)
    return {b: px[b] / px[a] - 1 for a, b in zip(days, days[1:])}


def main():
    firms = []
    for sym, name, cc in ARMS:
        firms.append({"s": sym, "n": name, "u": "arms", "c": cc})
    for sym, name, cc, seg in CHIPS:
        firms.append({"s": sym, "n": name, "u": "chips", "c": cc, "seg": seg})
    for sym, name, cc, what in MINERALS:
        firms.append({"s": sym, "n": name, "u": "minerals", "c": cc, "seg": what})

    index_px, firm_ret, problems = {}, {}, []
    for f in firms:
        ix, ixname = INDEX[suffix(f["s"])]
        f["ix"] = ix
        if ix not in index_px:
            index_px[ix] = (ixname, closes(ix, adjusted=False))
        try:
            r = returns(closes(f["s"], adjusted=True))
        except Exception as e:
            problems.append(f"{f['s']}: {e}")
            continue
        # Drop absurd single-day moves (bad ticks); real ones above 60% are rare in this set.
        firm_ret[f["s"]] = {d: v for d, v in r.items() if -0.6 < v < 1.5}
        print(f"{f['s']:<11} {len(r):>5} days")

    index_ret = {ix: returns(px) for ix, (_, px) in index_px.items()}
    days = sorted(set().union(*[set(r) for r in firm_ret.values()], *[set(r) for r in index_ret.values()]))
    pos = {d: i for i, d in enumerate(days)}

    def pack(r):
        arr = [None] * len(days)
        for d, v in r.items():
            arr[pos[d]] = round(v * 10000)  # basis points
        return arr

    out_firms = []
    for f in firms:
        if f["s"] not in firm_ret:
            continue
        f["reg"] = REGION[f["c"]]
        f["cn"] = COUNTRY[f["c"]]
        # A firm's day only counts if its index also traded that day.
        r = {d: v for d, v in firm_ret[f["s"]].items() if d in index_ret[f["ix"]]}
        f["r"] = pack(r)
        out_firms.append(f)

    data = {
        "built": dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%dT%H:%MZ"),
        "unit": "basis points",
        "days": days,
        "indexes": {ix: {"n": name, "r": pack(index_ret[ix])} for ix, (name, _) in index_px.items()},
        "firms": out_firms,
        "events": EVENTS,
        "missing": problems,
    }
    OUT.write_text(json.dumps(data, separators=(",", ":")))
    print(f"wrote {OUT} ({OUT.stat().st_size / 1e6:.2f} MB): {len(out_firms)} firms, {len(days)} days")
    if problems:
        print("could not fetch:", *problems, sep="\n  ")


if __name__ == "__main__":
    main()
