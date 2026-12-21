#!/usr/bin/env python3
"""Build the After Empire, the Visa pages under /labor/ofw/ from the Markdown in src/.

src/ mirrors the project's own repository (README.md, research/, results/, data/), so a
file can be copied over from there unchanged and the pages rebuilt:

    pip install markdown latex2mathml
    python3 labor/ofw/build.py

Writes labor/ofw/index.html (the overview, from README.md) and one folder per chapter.
Relative links between the Markdown files become links between the pages; an unknown
relative link stops the build. $...$ and $$...$$ become MathML.

On the web the overview leaves out README's "Reproduce the pilot" section, because the
analysis code is not part of this site, and its "Roadmap" to-do list. WEB_EDITS below swaps
the repository name "OFW" for "This project" where it opens a sentence and drops notes
meant for the repository rather than readers.
"""
import html
import posixpath
import re
from pathlib import Path

import markdown
from latex2mathml.converter import convert as tex_to_mathml

HERE = Path(__file__).resolve().parent
SRC = HERE / "src"
BASE = "/labor/ofw/"
REPO = "https://github.com/n9omi/n9omi.github.io/tree/main/labor/ofw"
NAME = "After Empire, the Visa"
# When the project first went up on the site; shown under the chapter list on every page.
PUBLISHED = ("2026-12-13", "December 13, 2026")

# (source, folder, short label for the chapter list)
PAGES = [
    ("README.md", "", "Overview"),
    ("research/history.md", "history", "The Archipelago of Labor"),
    ("research/cases.md", "cases", "Three occupations"),
    ("research/methods.md", "methods", "The Price of Mobility"),
    ("research/index.md", "visa-index", "Visa Restrictiveness Index"),
    ("research/readings.md", "readings", "Reading seminar"),
    ("research/fieldwork.md", "oral-histories", "Oral histories"),
    ("data/README.md", "evidence", "Evidence register"),
]
URL = {src: BASE + (slug + "/" if slug else "") for src, slug, _ in PAGES}
URL["results/deployments.md"] = BASE + "#four-comparisons"

SKIP_SECTIONS = {"README.md": {"Reproduce the pilot", "Roadmap"}}
# Web-only edits. Besides the "OFW" swaps, these drop notes that serve the repository and its
# to-do list (file names, data cleaning, reminders, where private records are kept), which a
# reader of the site doesn't need. The repository's own Markdown keeps them.
WEB_EDITS = {
    "README.md": [("OFW studies how", "This project studies how")],
    "research/history.md": [("OFW examines how", "This project examines how")],
    "research/methods.md": [(" The pilot lacks individual pay and visa records.", "")],
    "research/fieldwork.md": [("Keep recordings, contact details, transcripts and consent records outside Git in separate access-controlled storage. ", "")],
    "data/README.md": [
        ("is the source for `deployments.csv`.", "is the source for the deployment counts."),
        (" Commas were removed and names title-cased.", ""),
        (" Preserve this snapshot when later estimates appear.", ""),
        (" Replace with the advisory text.", ""),
        (" Enforcement after the transition period has not been checked.", ""),
        (" Replace with the DMW table once posted.", ""),
    ],
}


def url_for(src, href):
    """Map a link in src to its address on the site."""
    if re.match(r"^(https?:|mailto:|#|/)", href):
        return href
    path, _, frag = href.partition("#")
    target = posixpath.normpath(posixpath.join(posixpath.dirname(src), path))
    if target not in URL:
        raise SystemExit(f"{src}: no page for the link {href!r}")
    out = URL[target]
    return out + ("#" + frag if frag and "#" not in out else "")


def tex(s, display):
    s = re.sub(r"_\{([A-Za-z]{5,})\}", r"_{\\text{\1}}", s)  # word subscripts set upright
    s = s.replace(r"\log ", r"\log\, ")
    return tex_to_mathml(s.strip(), display="block" if display else "inline")


def render(src, text):
    """Markdown to HTML with math, site links, task lists and table classes."""
    maths = []

    def keep(m, display):
        maths.append(tex(m.group(1), display))
        return f"MATHTOKEN{len(maths) - 1}X"

    text = re.sub(r"\$\$(.+?)\$\$", lambda m: "\n\n" + keep(m, True) + "\n\n", text, flags=re.S)
    text = re.sub(r"\$(?=\S)([^$\n]+?)(?<=\S)\$", lambda m: keep(m, False), text)
    out = markdown.markdown(text, extensions=["tables", "toc", "sane_lists"], output_format="html")
    for i, m in enumerate(maths):
        out = out.replace(f"<p>MATHTOKEN{i}X</p>", f'<div class="eq">{m}</div>').replace(f"MATHTOKEN{i}X", m)
    out = re.sub(r'href="([^"]+)"', lambda m: 'href="' + html.escape(url_for(src, html.unescape(m.group(1)))) + '"', out)
    out = out.replace("<li>[x] ", '<li class="done"><span class="vh">Done: </span>')
    out = out.replace("<li>[ ] ", '<li class="todo"><span class="vh">To do: </span>')
    out = re.sub(r"<ul>(\s*<li class=\"(?:done|todo)\")", r'<ul class="tasks">\1', out)
    out = re.sub(r"<table>(.*?)</table>", r'<div class="tbl-wrap"><table class="text">\1</table></div>', out, flags=re.S)
    return out


def split_title(text):
    m = re.match(r"\s*# (.+)\n", text)
    return (m.group(1).strip(), text[m.end():]) if m else ("", text)


def plain(s, n=158):
    s = re.sub(r"\s+", " ", html.unescape(re.sub(r"<[^>]+>", "", s))).strip()
    return s if len(s) <= n else s[:n].rsplit(" ", 1)[0].rstrip(",;:") + "…"


def read(src):
    text = (SRC / src).read_text(encoding="utf-8")
    for a, b in WEB_EDITS.get(src, []):
        if a not in text:
            raise SystemExit(f"{src}: WEB_EDITS text not found: {a!r}")
        text = text.replace(a, b)
    return text


# ---------------------------------------------------------------- deployments chart

def deployments():
    """Rows of results/deployments.md as (destination, total, new hires, rehires)."""
    rows = []
    for line in read("results/deployments.md").splitlines():
        cells = [c.strip() for c in line.strip().strip("|").split("|")]
        if len(cells) != 4 or not re.match(r"^[+-]?[\d,]+$", cells[1]):
            continue
        name, *nums = cells
        total, new, re_ = (int(n.replace(",", "")) for n in nums)
        if total != new + re_:
            raise SystemExit(f"deployments.md: {name} total {total} is not {new} + {re_}")
        rows.append((name, total, new, re_))
    if not rows:
        raise SystemExit("deployments.md: no table rows found")
    return rows


def signed(v):
    return ("+" if v > 0 else "−" if v < 0 else "") + f"{abs(v):,}"


def chart(rows):
    rows = sorted(rows, key=lambda r: -r[1])
    vals = [v for r in rows for v in r[1:]] + [0]
    lo, hi = min(vals), max(vals)
    pos = lambda v: round((v - lo) / (hi - lo) * 100, 2)
    z = pos(0)
    lis = []
    for name, total, new, re_ in rows:
        bars = []
        for v, cls in ((new, "nh"), (re_, "rh")):
            if v == 0:
                continue
            a, b = sorted((pos(v), z))
            bars.append(f'<span class="bar {cls}{" neg" if v < 0 else ""}" style="left:{a}%;width:{round(b - a, 2)}%"></span>')
            if v < 0:
                bars.append(f'<span class="v" style="right:calc({round(100 - a, 2)}% + 6px)">{signed(v)}</span>')
            else:
                bars.append(f'<span class="v" style="left:calc({b}% + 6px)">{signed(v)}</span>')
        tip = (f"<b>{html.escape(name)}</b><br>New hires {signed(new)}<br>Rehires {signed(re_)}"
               f"<br>Total {signed(total)}")
        lis.append(
            f'<li data-tip="{html.escape(tip)}" data-x="{pos(total)}"><span class="name">{html.escape(name)}'
            f'<small>Total {signed(total)}</small></span>'
            f'<span class="plot" style="--z:{z}%">{"".join(bars)}'
            f'<span class="tot" style="left:{pos(total)}%"></span></span></li>')
    label = "; ".join(f"{n}: total {signed(t)}, new hires {signed(a)}, rehires {signed(b)}" for n, t, a, b in rows)
    return (
        '<figure class="dchart" role="img" aria-label="Change in land-based deployments, 2024 to 2025. '
        + html.escape(label) + '">\n'
        '<ul class="legend" aria-hidden="true"><li><i class="k nh"></i>New hires</li>'
        '<li><i class="k rh"></i>Rehires</li><li><i class="k kt"></i>Total</li></ul>\n'
        '<ol aria-hidden="true">' + "".join(lis) + "</ol>\n"
        f'<p class="zero" aria-hidden="true"><span class="name"></span><span class="plot"><span style="left:{z}%">0</span></span></p>\n'
        "</figure>")


# ---------------------------------------------------------------- page shell

STYLE = """
  .kicker { margin: 0 0 2px; color: var(--ink-3); font-size: 14px; }
  .kicker a { color: var(--ink-3); }
  .subnav a[aria-current="true"] { color: var(--ink); border-bottom-color: var(--ink); }
  .toc { display: flex; flex-wrap: wrap; gap: 4px 16px; margin: 14px 0 8px; font-size: 14px; }
  .toc a { color: var(--ink-3); }
  .toc a:hover { color: var(--ink); }
  .toc a[aria-current="page"] { color: var(--ink); font-weight: 700; }
  .toc.chapters { margin: -8px 0 16px; }
  h2.title { margin-top: 0; }
  .dash .prose > h2:first-child { margin-top: 28px; }
  .prose > p, .prose > ul, .prose > ol, .prose > h3 { max-width: 720px; }
  .prose p, .prose li { margin: 0 0 12px; }
  .prose h3 { margin: 28px 0 6px; font-size: 17px; }
  .dash .prose h2 { scroll-margin-top: 16px; }
  .prose .tbl-wrap { margin: 8px 0 24px; max-width: 980px; }
  table.text { border-collapse: collapse; width: 100%; font-size: 15px; line-height: 1.5; }
  table.text th, table.text td { text-align: left; vertical-align: top; padding: 8px 18px 8px 0; border-bottom: 1px solid var(--rule); }
  table.text thead th { font-weight: 400; color: var(--ink-3); font-size: 13px; border-bottom-color: var(--ink); vertical-align: bottom; }
  table.text td:last-child, table.text th:last-child { padding-right: 0; }
  table.text td[style*="right"], table.text th[style*="right"] { font-variant-numeric: tabular-nums; }
  .eq { margin: 18px 0 20px; max-width: 720px; overflow-x: auto; }
  .eq math { font-size: 1.15em; }
  ul.tasks { list-style: none; padding-left: 0; }
  ul.tasks li { position: relative; padding-left: 26px; }
  ul.tasks li::before { position: absolute; left: 0; top: 0; width: 18px; text-align: center; }
  ul.tasks li.done::before { content: "✓"; color: var(--up); }
  ul.tasks li.todo::before { content: "○"; color: var(--ink-3); }
  .pager { display: flex; justify-content: space-between; gap: 20px; margin: 48px 0 0; padding-top: 12px; border-top: 1px solid var(--rule); font-size: 15px; max-width: 720px; }
  .pager span { color: var(--ink-3); font-size: 13px; display: block; }
  .pager .next { text-align: right; margin-left: auto; }
  .foot { color: var(--ink-3); font-size: 14px; margin: 18px 0 0; max-width: 720px; }
"""

CHART_STYLE = """
  .dchart { margin: 18px 0 18px; max-width: 900px; }
  h3#four-comparisons { margin: 32px 0 2px; font-size: 17px; }
  .dchart .legend { display: flex; flex-wrap: wrap; gap: 4px 18px; list-style: none; margin: 0 0 10px; padding: 0; font-size: 13px; color: var(--ink-2); }
  .dchart .k { display: inline-block; width: 10px; height: 10px; border-radius: 2px; margin-right: 6px; vertical-align: -1px; }
  .dchart .k.kt { width: 2px; height: 14px; border-radius: 0; background: var(--ink); vertical-align: -3px; margin: 0 8px 0 4px; }
  .dchart ol { list-style: none; margin: 0; padding: 0; }
  .dchart ol > li, .dchart .zero { display: grid; grid-template-columns: 190px 1fr; gap: 12px; align-items: center; }
  .dchart ol > li { padding: 6px 0; position: relative; }
  .dchart .name { font-size: 15px; line-height: 1.25; }
  .dchart .name small { display: block; color: var(--ink-3); font-size: 13px; font-variant-numeric: tabular-nums; }
  .dchart .plot { position: relative; height: 26px; margin: 0 66px; }
  .dchart li .plot::before { content: ""; position: absolute; left: var(--z); top: -6px; bottom: -6px; width: 1px; background: #999; }
  .dchart .bar { position: absolute; top: 6px; height: 14px; border-radius: 0 4px 4px 0; }
  .dchart .bar.neg { border-radius: 4px 0 0 4px; }
  .dchart .nh { background: var(--series-2); }
  .dchart .rh { background: var(--series-1); }
  .dchart .tot { position: absolute; top: 1px; height: 24px; width: 2px; margin-left: -1px; background: var(--ink); box-shadow: 0 0 0 1px #fff; }
  .dchart .v { position: absolute; top: 3px; font-size: 13px; color: var(--ink-2); font-variant-numeric: tabular-nums; white-space: nowrap; }
  .dchart .zero { margin: 0; font-size: 12px; color: var(--ink-3); }
  .dchart .zero .plot { height: 16px; }
  .dchart .zero .plot span { position: absolute; transform: translateX(-50%); }
  .dchart ol > li:hover .name { font-weight: 700; }
  .dchart .tip { left: 0; top: 0; }
  @media (max-width: 640px) {
    .dchart ol > li, .dchart .zero { grid-template-columns: 1fr; gap: 2px; }
    .dchart .zero .name { display: none; }
    .dchart .plot { margin: 0 58px; }
  }
"""

CHART_SCRIPT = """<script>
(function () {
  var tip = document.createElement("div"), fig = document.querySelector(".dchart");
  if (!fig) return;
  tip.className = "tip"; tip.hidden = true; fig.style.position = "relative"; fig.appendChild(tip);
  Array.prototype.forEach.call(fig.querySelectorAll("li[data-tip]"), function (li) {
    li.addEventListener("mouseenter", function () {
      var plot = li.querySelector(".plot"), fb = fig.getBoundingClientRect(), pb = plot.getBoundingClientRect();
      tip.innerHTML = li.dataset.tip; tip.hidden = false;
      var x = pb.left - fb.left + pb.width * li.dataset.x / 100, w = tip.offsetWidth;
      tip.style.left = Math.max(0, Math.min(fig.clientWidth - w, x - w / 2)) + "px";
      tip.style.top = (li.offsetTop - 4) + "px";
    });
    li.addEventListener("mouseleave", function () { tip.hidden = true; });
  });
})();
</script>"""


def shell(title, desc, body, current, extra_style="", script=""):
    cur = ' aria-current="page"'
    nav = "\n".join(f'  <a href="{URL[src]}"{cur if src == current else ""}>{label}</a>' for src, _, label in PAGES)
    sub_cur = 'aria-current="page"' if current == "README.md" else 'aria-current="true"'
    crumb = '<a href="/">Naomi Luna-Tinga</a> / <a href="/labor/">Labor</a>'
    if current != "README.md":
        crumb += f' / <a href="{BASE}">{NAME}</a>'
    return f"""<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>{html.escape(title)} | Naomi Luna-Tinga</title>
<meta name="description" content="{html.escape(desc)}">
<link rel="stylesheet" href="/site.css">
<link rel="stylesheet" href="/assets/dash.css">
<style>{STYLE}{extra_style}</style>
</head>
<body class="dash">
<!-- Built by labor/ofw/build.py from labor/ofw/src/. Edit the Markdown, then rebuild. -->
<p class="home">{crumb}</p>

<h1>Labor</h1>
<nav class="subnav" aria-label="Labor sections">
  <a href="/labor/">US labor market</a>
  <a href="/labor/nyc-jobs/">NYC job market</a>
  <a href="/labor/inequity/">Wealth and income inequity</a>
  <a href="/labor/poverty/">Poverty</a>
  <a href="/labor/minimum-wage/">Minimum wage</a>
  <a href="/labor/market-value/">Market value and social value</a>
  <a href="{BASE}" {sub_cur}>{NAME}<span class="tag-ml">research project</span></a>
  <a href="/labor/nyc/">Who Gets to Work in New York?<span class="tag-ml">research project</span></a>
</nav>
<nav class="toc chapters" aria-label="Chapters">
{nav}
</nav>
<p class="published">Published <time datetime="{PUBLISHED[0]}">{PUBLISHED[1]}</time></p>

{body}
{script}
</body>
</html>
"""


def overview():
    text = read("README.md")
    _, text = split_title(text)
    head, *sections = re.split(r"(?m)^## ", text)
    blocks = [b.strip() for b in re.split(r"\n\s*\n", head.strip()) if b.strip()]
    title_block, intro = blocks[0], "\n\n".join(blocks[1:])
    name = re.search(r"\*\*(.+?)\*\*", title_block).group(1)
    sub = re.search(r"(?m)^\*([^*].*?)\*\s*$", title_block).group(1)

    dep_title, dep_body = split_title(read("results/deployments.md"))
    table = render("results/deployments.md", dep_body)  # subtitle, table, note
    table = table.replace('class="text"', 'class="data"')
    table = re.sub(r">-(\d)", r">−\1", table)
    figure = chart(deployments())

    parts = [render("README.md", intro)]
    for sec in sections:
        head_line, _, body = sec.partition("\n")
        head_line = head_line.strip()
        if head_line in SKIP_SECTIONS["README.md"]:
            continue
        html_body = render("README.md", body)
        if head_line == "First observation":
            caption, _, rest = table.partition("</p>")
            html_body += (f'\n<h3 id="four-comparisons">{html.escape(dep_title)}</h3>\n'
                          + caption + "</p>\n" + figure + "\n" + rest)
        slug = re.sub(r"[^a-z0-9]+", "-", head_line.lower()).strip("-")
        parts.append(f'<h2 id="{slug}">{html.escape(head_line)}</h2>\n{html_body}')

    body = (f'<h2 class="title">{html.escape(name)}</h2>\n'
            f'<p class="lede">{html.escape(sub)}</p>\n\n'
            '<div class="prose">\n' + "\n\n".join(parts) + "\n</div>\n"
            f'<p class="foot">Data: <a href="{URL["data/README.md"]}">Department of Migrant Workers, Table 7</a>, '
            f'2024 and preliminary 2025. Text and code: <a href="{REPO}">labor/ofw/</a>.</p>\n')
    desc = f"{name}: {sub}. " + plain(render("README.md", intro), 120)
    return shell(name, plain(desc), body, "README.md", CHART_STYLE, CHART_SCRIPT)


def chapter(i):
    src, slug, label = PAGES[i]
    title, text = split_title(read(src))
    body_html = render(src, text)
    prev_, next_ = PAGES[i - 1], PAGES[i + 1] if i + 1 < len(PAGES) else None
    pager = f'<a class="prev" href="{URL[prev_[0]]}"><span>Previous</span>{prev_[2]}</a>'
    if next_:
        pager += f'<a class="next" href="{URL[next_[0]]}"><span>Next</span>{next_[2]}</a>'
    body = (f'<h2 class="title">{html.escape(title)}</h2>\n\n'
            f'<div class="prose">\n{body_html}\n</div>\n'
            f'<nav class="pager" aria-label="Chapter">{pager}</nav>\n'
            f'<p class="foot">Written in Markdown: <a href="{REPO.replace('/tree/', '/blob/')}/src/{src}">src/{src}</a>.</p>\n')
    return shell(f"{title} · {NAME}", plain(f"{NAME}. " + plain(body_html, 300)), body, src)


def main():
    out = HERE / "index.html"
    out.write_text(overview(), encoding="utf-8")
    written = [out]
    for i in range(1, len(PAGES)):
        out = HERE / PAGES[i][1] / "index.html"
        out.parent.mkdir(exist_ok=True)
        out.write_text(chapter(i), encoding="utf-8")
        written.append(out)
    for p in written:
        print(p.relative_to(HERE.parent.parent))


if __name__ == "__main__":
    main()
