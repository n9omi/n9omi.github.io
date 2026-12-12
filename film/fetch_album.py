"""Snapshot a Flickr album into film/shuffle.json for the 35mm panel on the homepage.

The browser can't read Flickr albums directly (no keyless feed for albums, and
Flickr pages send no CORS headers), so the panel reads this snapshot instead.
Rerun the script and commit film/shuffle.json to pick up new photos.

Two ways to read the album:

* With a Flickr API key in the FLICKR_API_KEY environment variable, it uses
  flickr.photosets.getPhotos and gets every photo.
* Without one, it reads the public album pages. Flickr only embeds the first 25
  photos of each 100-photo page there, so this gets roughly a quarter of a
  large album.

Usage: python film/fetch_album.py
Standard library only.
"""

import datetime as dt
import json
import math
import os
import re
import sys
import urllib.parse
import urllib.request

USER = "kuruntang"                 # flickr.com/photos/<USER>/
USER_NSID = "142443797@N05"
ALBUM_ID = "72177720323354601"     # the "Shuffle" album
OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "shuffle.json")

ALBUM_URL = f"https://www.flickr.com/photos/{USER}/albums/{ALBUM_ID}"
# Flickr sizes to keep, by long side: n 320, z 640, c 800, l 1024. n and z are required.
SIZES = ["n", "z", "c", "l"]
UA = "Mozilla/5.0 (compatible; n9omi.github.io album snapshot)"

# Scanner and camera file names make poor alt text.
FILENAME_TITLE = re.compile(r"(img|dsc|dscf|pxl|scan|cnv)?[_\- ]?\d[\w\-. ]*", re.I)


def get(url):
    req = urllib.request.Request(url, headers={"User-Agent": UA})
    with urllib.request.urlopen(req, timeout=30) as r:
        return r.read().decode("utf-8")


def alt_text(title):
    title = (title or "").strip()
    if not title or FILENAME_TITLE.fullmatch(title):
        return ""
    title = re.sub(r"_\d{6,}_o$", "", title)   # Flickr's export suffix
    return re.sub(r"[_-]+", " ", title).strip()


def photo_page(pid):
    return f"https://www.flickr.com/photos/{USER}/{pid}/in/album-{ALBUM_ID}/"


def via_api(key):
    photos, page, pages = [], 1, 1
    while page <= pages:
        q = urllib.parse.urlencode({
            "method": "flickr.photosets.getPhotos", "api_key": key,
            "photoset_id": ALBUM_ID, "user_id": USER_NSID,
            "extras": ",".join(f"url_{k}" for k in SIZES), "per_page": 500, "page": page,
            "format": "json", "nojsoncallback": 1,
        })
        data = json.loads(get("https://api.flickr.com/services/rest/?" + q))
        if data.get("stat") != "ok":
            sys.exit(f"Flickr API error: {data.get('message')}")
        ps = data["photoset"]
        pages = int(ps["pages"])
        for p in ps["photo"]:
            if not p.get("url_n") or not p.get("url_z"):
                continue
            photo = {"page": photo_page(p["id"]), "alt": alt_text(p.get("title"))}
            for k in SIZES:
                if p.get(f"url_{k}"):
                    photo[k] = [p[f"url_{k}"], int(p[f"width_{k}"]), int(p[f"height_{k}"])]
            photos.append(photo)
        page += 1
    return photos, int(ps["total"])


def model_export(html):
    m = re.search(r"modelExport:\s*(\{.*?\})\s*,\s*auth:", html, re.S)
    return json.loads(m.group(1)) if m else None


def photo_models(node, out):
    if isinstance(node, dict):
        if node.get("_flickrModelRegistry") == "photo-models" and "sizes" in node:
            out.append(node)
        for v in node.values():
            photo_models(v, out)
    elif isinstance(node, list):
        for v in node:
            photo_models(v, out)


def size(model, key):
    s = model["sizes"]["data"].get(key)
    if not s:
        return None
    s = s["data"]
    url = s["url"] if s["url"].startswith("http") else "https:" + s["url"]
    return [url, int(s["width"]), int(s["height"])]


def via_pages():
    first = get(ALBUM_URL)
    m = re.search(r'"photoCount":\s*(\d+)', first)
    total = int(m.group(1)) if m else 0
    pages = max(1, math.ceil(total / 100))
    photos, seen = [], set()
    for page in range(1, pages + 1):
        html = first if page == 1 else get(f"{ALBUM_URL}/page{page}")
        data = model_export(html)
        if data is None:
            break
        models = []
        photo_models(data, models)
        for p in models:
            if p["id"] in seen or not size(p, "n") or not size(p, "z"):
                continue
            seen.add(p["id"])
            photo = {"page": photo_page(p["id"]), "alt": alt_text(p.get("title"))}
            for k in SIZES:
                if size(p, k):
                    photo[k] = size(p, k)
            photos.append(photo)
    return photos, total


def main():
    key = os.environ.get("FLICKR_API_KEY", "").strip()
    photos, total = via_api(key) if key else via_pages()
    if not photos:
        sys.exit("No photos found; leaving the existing snapshot alone.")
    snapshot = {
        "album": ALBUM_URL,
        "title": "Shuffle",
        "total": total,
        "source": "api" if key else "album pages",
        "photos": photos,
    }
    # Only touch the file (and its date) when the photos themselves changed.
    try:
        with open(OUT) as f:
            old = json.load(f)
        if old.get("photos") == photos and old.get("total") == total:
            print(f"No change ({len(photos)} of {total} photos).")
            return
    except (FileNotFoundError, json.JSONDecodeError):
        pass
    snapshot["updated"] = dt.date.today().isoformat()
    with open(OUT, "w") as f:
        json.dump(snapshot, f, indent=1, ensure_ascii=False)
        f.write("\n")
    print(f"Wrote {len(photos)} of {total} photos to {OUT} (from {snapshot['source']}).")


if __name__ == "__main__":
    main()
