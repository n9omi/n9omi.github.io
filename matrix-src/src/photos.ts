// One photo record for both the wall and the 35mm folder, read from the same
// snapshot the homepage uses (/film/shuffle.json, refreshed by
// film/fetch_album.py). IDs are Flickr photo IDs.

type Size = [string, number, number];
type Raw = { page: string; alt?: string; n: Size; z?: Size; c?: Size; l?: Size };

export type Photo = {
  id: string;
  index: number;
  file: string;
  caption: string;
  alt: string;
  credit: string;
  page: string;
  w: number;
  h: number;
  thumb: string;
  mid: string;
  full: string;
};

export const CREDIT = "35mm · Naomi Luna-Tinga";

let cache: Promise<Photo[]> | null = null;

export function loadPhotos(): Promise<Photo[]> {
  if (!cache) {
    cache = fetch("/film/shuffle.json")
      .then((r) => { if (!r.ok) throw new Error(String(r.status)); return r.json(); })
      .then((data: { photos?: Raw[] }) =>
        (data.photos ?? []).map((p, i): Photo => {
          const id = (p.page.match(/photos\/[^/]+\/(\d+)/) ?? [])[1] ?? String(i);
          const caption = (p.alt ?? "").trim();
          const big = p.l ?? p.c ?? p.z ?? p.n;
          return {
            id, index: i,
            file: "IMG_" + String(i + 1).padStart(3, "0") + ".jpg",
            caption,
            alt: caption ? `35mm photograph, ${caption}` : "35mm photograph",
            credit: CREDIT,
            page: p.page,
            w: big[1], h: big[2],
            thumb: p.n[0],
            mid: (p.z ?? p.n)[0],
            full: big[0],
          };
        }))
      .catch((e) => { cache = null; throw e; });
  }
  return cache;
}

export async function loadWall(): Promise<string[]> {
  try {
    const r = await fetch(import.meta.env.BASE_URL + "wall.json", { cache: "no-cache" });
    if (!r.ok) throw new Error(String(r.status));
    const d = await r.json();
    return Array.isArray(d.prints) ? d.prints.map(String) : [];
  } catch {
    return [];
  }
}
