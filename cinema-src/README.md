# Cinema rooms for n9omi.github.io

Naomi Luna-Tinga's site as eight film rooms. Every room is an original set made in code for the site, graded to its film's frame ratio and stock. Nothing is copied from the films.

| Room | Film | Kind | Frame |
| --- | --- | --- | --- |
| Matrix · Blue (`#blue-pill`) | The Matrix | Walk-in 3D Gaussian room | 2.39 : 1 colour |
| Matrix · Red (`#red-pill`) | The Matrix | 360° set | 2.39 : 1 colour |
| Night Harbor (`#night-harbor`) | Blade Runner (1982) | 360° set | 2.39 : 1 colour |
| Departures (`#departures`) | Casablanca | 360° set | 1.37 : 1 black and white |
| Harbor Hours (`#harbor-hours`) | In the Mood for Love | 360° set | 1.66 : 1 colour |
| Case Files (`#case-files`) | The X-Files | Walk-in 3D Gaussian room | 1.33 : 1 colour |
| Contact Sheets (`#contact-sheets`) | Twin Peaks | Walk-in 3D Gaussian room | 1.33 : 1 colour |
| Long Orbit (`#long-orbit`) | 2001: A Space Odyssey | 360° set | 2.20 : 1 colour |
| War Room (`#war-room`) | Dr. Strangelove | 360° set | 1.66 : 1 black and white |

Every room keeps the site's full menu (the same 14 links as the homepage), a Worlds menu, and a doorway object styled in the room's own materials that links to the other seven rooms. Objects in each room are labelled links to sections of the site. Radio, 35mm, Contact and :) open the same panels as the homepage.

## Releases

Rooms ship a few at a time. The first release is **Matrix · Blue, Matrix · Red and Case Files**:

```sh
npm run build:first   # dist/ with only the released rooms; unreleased rooms get no links, menu entries, code or files
npm run build         # all nine rooms
```

The released set lives in `RELEASED` in `src/worlds.ts`, `keep` in `tools/prune-first.mjs` and `WORLDS` in `tools/make_splats.py` (run the splat step with `CINEMA_SET=first` so the shelf tapes and case cards name only released rooms).

## It does not touch the live site

The build is a self-contained folder meant for `/themes/cinema/` in the `n9omi.github.io` repo, next to the existing `/themes/la-jetee/` preview. It adds files only, changes none, and is unlinked from the homepage until you add a link.

## Deploy (free)

1. In `cinema-src/`: `npm install`, then `npm run build:first`.
2. Replace `themes/cinema/` in the site repo with the contents of `cinema-src/dist/`.
3. Commit and push. GitHub Pages serves it at `https://n9omi.github.io/themes/cinema/`.

Sizes: about 9 MB in all. Each Gaussian room is a 1–3 MB streamed SOG folder (`lod-meta.json` plus WebP chunks); each 360° set is a few kilobytes of code. These are plain static files, so any free static host works (no byte-range support needed), and everything stays far inside GitHub Pages' free limits.

## Develop

```sh
npm install           # three 0.187.0, gaussian-splat-lite 1.11.1, vite, typescript (exact versions)
npm run dev           # http://localhost:5173/#war-room
npm run build         # writes dist/, which is what goes in themes/cinema/
```

Rebuild the Gaussian rooms (needs Python 3 with numpy and Pillow):

```sh
npm run splats        # tools/make_splats.py → splat-src/*.ply → public/rooms/<room>/ (streamed SOG)
```

`tools/make_splats.py` builds each room from boxes, planes and typeset text, samples the surfaces into flat Gaussians with baked lighting, and writes standard 3DGS `.ply` files. Gaussian Splat Lite's own `gsl-build-sog` converts them to streamed SOG with levels of detail. To replace a room with a real capture later, drop a cleaned `.ply` (Spirula Studio → SuperSplat) into `splat-src/` under the same name and run `node tools/build-rooms.mjs`.

## How it is built

- `src/worlds.ts`: the room registry (names, film, frame ratio, colours, fonts, doorway style). Doorways and the Worlds menu derive from it.
- `src/main.ts`: the shell. Menu, panels (35mm, Radio, Contact, :)), doorways, hash routing (`#room-id`).
- `src/stage.ts`: one WebGL renderer for every room. It owns the camera controls (orbit in Gaussian rooms, look-around in 360° sets), keyboard and tilt control, labels that follow their objects, the film grade (grain, vignette, opening mattes at the film's ratio), poster crossfade, and frame-time protection that lowers resolution if frames run slow.
- `src/rooms/gaussian.ts`: the three Gaussian rooms, streamed with `SogStreamScheduler` and drawn by `GaussianSplatRenderer`. The splat library loads only when you enter one of these rooms.
- `src/rooms/*.ts`: the six 360° sets, built from Three.js geometry, canvas textures and small shaders (glyph rain, water, rain on glass).
- `public/posters/`: stills captured from each room's opening view, shown while it loads and if it cannot start.

## Accessibility and fallbacks

- Every object label and doorway is an ordinary link or button with a text name, reachable by Tab.
- Arrow keys look around once the room has focus; Escape closes panels.
- Reduced-motion settings stop the grain, rain, fans and other ambient motion; **Pause motion** does the same on demand.
- If WebGL is unavailable, the room's poster stays up with **Retry** and a link to the plain site.
- On phones the menu becomes a drawer, doorways move into the Worlds menu, and **Tilt to look** uses the gyroscope after a tap (iOS asks permission).

## Known limits of this first build

- The Gaussian rooms are code-built stand-ins with baked light, not trained captures. They are real 3DGS files, so trained scenes can replace them without code changes.
- The 360° sets are drawn live in Three.js rather than from Blender panoramas. That keeps them to a few kilobytes each; the art can be upgraded later in the same registry.
- It runs on WebGL 2 everywhere (Gaussian Splat Lite supports it). Moving the shaders to Three.js's node system would enable WebGPU.
- Fonts load from Google Fonts. Self-hosting them is a later step.

## Package layout

- In the site repo, `themes/cinema/` is the built site and `cinema-src/` is this source.
- Everything here is the source. `npm install` restores `node_modules`; `npm run splats` regenerates `splat-src/` and the room files.
