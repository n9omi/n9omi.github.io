# The Matrix theme: a research desk after midnight

Source for `/themes/matrix/`, an unlinked preview (marked `noindex`). The plain
site at `/` is unchanged.

This is the **first slice** from the build spec (v2.0, M2): the desk is a
still render with real HTML controls laid over it. It doesn't need WebGL or
WebGPU, and every section is reachable as a normal link.

## Build

```
cd matrix-src
npm ci
npm run dev      # local preview; serve the repo root if you want the framed pages
npm run build    # type-checks, then writes ../themes/matrix/
```

Commit both `matrix-src/` and the built `themes/matrix/`. GitHub Pages serves the build.

## What works

| Object / entry | Does |
|---|---|
| CRT directory | CV, Publications, GitHub, Labor, Law, Maps, Commodities, Energy, Econometrics, ML, Workers Hotline Bling, Math Notes, 35mm, Contact, :) in homepage order. Sections open in the reader: the original page, same-origin, with the desk's type and palette laid over it. |
| Terminal line | `help`, `ls`, `cd <section>`, `wall`, `radio`, `red`, `blue` |
| Red capsule | Toggles code rain in the window only (own glyph set: numerals, Greek, maths). A second press turns it off. |
| Blue capsule | Ordinary link to https://n9omi.github.io/ |
| Far-left wall | Pans left and pushes in to the taped prints. Pick a print to inspect it in place; ← → step through them, Escape steps out. |
| 35mm | Folder of the Shuffle album snapshot (`/film/shuffle.json`), with a file view. Wall and folder use the same Flickr IDs. |
| Speaker / headphones | One Spotify player. Nothing loads or plays until pressed; the buttons show what the player reports. |
| Book | Moves down to the book, the cover swings open about the spine, and it opens to the notebook: notes on *The Ecstasy of Communication* (Baudrillard, 1988). Pages turn with Previous/Next or ← →, and the text stays selectable. |
| Phone | `/workersHLB/` |
| :) | `/img/smile.jpg` drawn in cyan and near-black with scan dropout (the file is untouched) |

Routes: `#/desk`, `#/app/<section>`, `#/app/35mm/<id>`, `#/wall`, `#/wall/<id>`, `#/book`, `#/book/<page>`, `#/portrait`.
Deep links work on a cold load. An unknown ID falls back to its parent and says so.

Layout: at 1150 × 600 and up, the directory sits on the CRT. Below that, the room becomes a strip, with
the directory and a row of room controls under it. This also covers 200% zoom.
Phones see a crop around the window, the capsules and the phone.

## Files

- `src/scene.ts`: rects measured off the renders (screen, window, hotspots, print slots). When the
  Blender master exists, these come from its `CAM_*`, `SCREEN_*`, `HIT_*` and `PRINT_*` empties.
- `src/assets/`: `desk` is the concept render with the CRT glass repainted, so live text can sit on it.
  `wall` is the wall render with the prints removed, because the prints are live HTML holding the real
  photos. `window-base` and `window-mask` are for the red state. The mask came from diffing the
  rain-off and rain-on renders, with the handset cut out.
- `public/wall.json`: which photos are taped to the wall (Flickr IDs, slots 3 and 6 are portrait). Edit this to re-curate.
  It doesn't need a rebuild.
- `public/book.md`: the notebook, with no rebuild needed. Pages are separated by lines of `---`. The first page is the
  citation. Each later page is a chapter: `## Heading`, then notes in plain Markdown (paragraphs, `- lists`,
  `> short quotes`, `*italic*`, `**bold**`, `[links](https://…)`). A chapter with only its heading shows in the
  contents as "notes to come" and is skipped when turning pages. Keep quotations from the book short: this is
  notes on the book, not the book.
- `src/assets/book-cover.webp`: the cover lifted out of the desk render, for the opening animation.
- `public/frame-theme.css`: the overlay for framed section pages.
- `public/fonts/`: DejaVu Sans Mono 400/700, subset to Latin, Greek, maths, arrows and box drawing.
  Bitstream Vera licence included.

## Not in this slice

- Notes for the book's chapters: only the citation and the contents page exist so far. The cover still
  reads "Simulations / Jean Baudrillard", as chosen. The spec lists cover art among the things to clear before release.
- The Blender master, GLB, WebGL2/WebGPU renderers, splats, Render Lab (M1, M3, M4).
- Alt text for the photos: the album only has roll labels ("ph 24 2", "Siargao 25").
- Restoring each tab's scroll and filters on Back, and canvas charts inside framed pages, which draw before the
  overlay font arrives.
- Plates are 1440 px wide, so large displays upscale them. A higher-resolution render is part of M1.
