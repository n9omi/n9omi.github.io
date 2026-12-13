"""Refresh radio/tracks.json from the Spotify playlists listed below.

Reads each playlist's public embed page (no Spotify account or API key
needed) and keeps the track id, title and artist. The embed page lists up to
100 tracks per playlist.

    python3 radio/fetch_playlists.py            # fetch from Spotify
    python3 radio/fetch_playlists.py page.html  # parse saved embed pages
"""
import json
import pathlib
import re
import sys
import urllib.request

PLAYLISTS = [
    "1ZCQr5K5USFvrMiqfXIk78",  # AGGRO DRIFT
]
OUT = pathlib.Path(__file__).with_name("tracks.json")
NEXT_DATA = re.compile(r'<script id="__NEXT_DATA__" type="application/json">(.*?)</script>', re.S)


def parse(html):
    entity = json.loads(NEXT_DATA.search(html).group(1))["props"]["pageProps"]["state"]["data"]["entity"]
    tracks = []
    for t in entity.get("trackList", []):
        uri = t.get("uri", "")
        if not uri.startswith("spotify:track:"):
            continue  # skips podcast episodes and local files
        tracks.append({"id": uri.split(":")[-1], "title": t.get("title", ""), "artist": t.get("subtitle", "")})
    return entity.get("name", ""), tracks


def fetch(playlist_id):
    req = urllib.request.Request(f"https://open.spotify.com/embed/playlist/{playlist_id}",
                                 headers={"User-Agent": "Mozilla/5.0"})
    with urllib.request.urlopen(req, timeout=30) as r:
        return r.read().decode("utf-8")


def main():
    pages = [pathlib.Path(p).read_text(encoding="utf-8") for p in sys.argv[1:]] or [fetch(p) for p in PLAYLISTS]
    playlists, seen, tracks = [], set(), []
    for pid, html in zip(PLAYLISTS, pages):
        name, found = parse(html)
        playlists.append({"id": pid, "name": name, "url": f"https://open.spotify.com/playlist/{pid}"})
        for t in found:
            if t["id"] not in seen:
                seen.add(t["id"])
                tracks.append(t)
    if not tracks:
        sys.exit("No tracks found; leaving tracks.json as it was.")
    OUT.write_text(json.dumps({"playlists": playlists, "tracks": tracks}, ensure_ascii=False, indent=0) + "\n",
                   encoding="utf-8")
    print(f"{len(tracks)} tracks from {len(playlists)} playlist(s) -> {OUT}")


if __name__ == "__main__":
    main()
