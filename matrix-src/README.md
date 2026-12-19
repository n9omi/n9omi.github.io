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

## Two rooms

- **Window room** (three.js, the default where WebGL2 is available). Naomi's retro desk sits in front of
  her big rainy window. It is built from her two pictures (`tech-art/window/sources/`):
  - the desk and the room are textured meshes shaped by depth from Depth Anything V2 (base, ONNX), so the
    room moves with real parallax as the camera moves;
  - the city outside is a Gaussian splat, `src/assets/window/window.spz` (151,633 splats, about 1 MB), rendered
    with Spark. It comes from **one picture with estimated depth**, not a trained multi-view reconstruction. The model
    read the rainy glass as flat, so the city's depth is layered by hand: the HOTEL tower is nearest, then its
    neighbour and the left towers, with haze and contrast setting the far skyline. Swap in a trained `.spz`
    later without touching the code;
  - rain runs down the glass and the red capsule's code rain is a shader on the glass, masked to the panes;
  - the capsules are real 3D objects on the desk;
  - the CRT directory, the capsules and every object stay HTML controls, placed from the 3D scene each frame.
  Until three.js arrives (about 1.1 MB gzipped, loaded only for this room), a matching poster shows with the
  directory already on the CRT. If WebGL2 is missing, data saving is on, or the room fails, you get the desk room.
- **Desk room** (2.5D, no GPU): the green desk render with HTML laid over it.

"Switch room" (bottom right, and in the room row on small screens) swaps rooms and remembers the choice.
`?room=desk` or `?room=window` picks one directly.

### Rebuilding the window room

```
python3 tech-art/window/build.py   # layers, depth grids, poster, bake/city.bin
npm run dev                        # then open /themes/matrix/tech-art/window/bake.html
                                   # and save window.__spz to src/assets/window/window.spz
```

The depth maps are stored in `sources/` (16-bit, half size), so rebuilding doesn't need the model.

## What works

| Object / entry | Does |
|---|---|
| CRT directory | CV, Publications, Labor, Means of Prediction, Econometrics, Law, Maps, Energy, Commodities, ML, Workers Hotline Bling, Math Notes, 35mm, Contact, :) in homepage order. Sections open in the reader: the original page, same-origin, with the desk's type and palette laid over it. |
| Terminal line | `help`, `ls`, `cd <section>`, `wall`, `radio`, `red`, `blue` |
| Red capsule | Toggles code rain in the window only (own glyph set: numerals, Greek, maths). A second press turns it off. |
| Blue capsule | Ordinary link to https://n9omi.github.io/ |
| Far-left wall | Pans left and pushes in to the taped prints. Pick a print to inspect it in place; ← → step through them, Escape steps out. |
| 35mm | Folder of the Shuffle album snapshot (`/film/shuffle.json`), with a file view. Wall and folder use the same Flickr IDs. |
| Speaker / headphones (window room: the modem's level meter) | One Spotify player. Nothing loads or plays until pressed; the buttons show what the player reports. |
| Book | Moves down to the book, the cover swings open about the spine, and it opens to the notebook: notes on *The Ecstasy of Communication* (Baudrillard, 1988). Pages turn with Previous/Next or ← →, and the text stays selectable. |
| Phone | `/workersHLB/` |
| Notebook (window room) | Opens the same notebook as the book. |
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
- The Blender master and GLB, a trained multi-view splat, WebGPU, and the Render Lab (M1, M3, M4).
- Alt text for the photos: the album only has roll labels ("ph 24 2", "Siargao 25").
- Restoring each tab's scroll and filters on Back, and canvas charts inside framed pages, which draw before the
  overlay font arrives.
- Plates are 1440 px wide, so large displays upscale them. A higher-resolution render is part of M1.
