# Twenty thousand leagues: a 3D theme

The site as a voyage after Jules Verne's *Vingt mille lieues sous les mers* (1870). It is an unlinked preview at `/themes/vingt-mille-lieues/`, marked `noindex`, like the La Jetée theme.

You come aboard into Nemo's salon. Twelve specimen cases, the organ, the library, the chart table and a giant clam each stand for a section of the site. Open the iron panels and descend: the camera leaves through the great window, and each section is a sounding on the way down, from Maps at 30 m to Contact on the sea floor at 6,000 m.

Everything here comes from the novel, which is in the public domain. The ship, salon and ruins are original models, not copies of any film's designs.

## How it runs

- **three.js r174**, self-hosted in `../vendor/three/` and shared by the cinematic themes. `WebGPURenderer` uses WebGPU where the browser has it and falls back to WebGL 2 by itself. Add `?renderer=webgl` to force WebGL.
- Materials, the lantern beam, the hull's edge light and the post-processing (bloom) are TSL node materials, so one code path serves both back ends.
- If neither WebGPU nor WebGL 2 is available, the page shows the salon's catalogue as plain links.
- Everything on screen is also in the HTML: the list of exhibits, the depth gauge and the captions. Keys: arrows to look around the salon; ↑ ↓, Page Up/Down, Home and End on the dive; Esc closes a card. Reduced motion shortens every camera move and stops the sway.
- Deep links for testing: `?at=salon`, `?at=dive&stop=N` (0–16), and `&instant=1` to skip the descent.

## Files

| File | What it is |
|---|---|
| `index.html`, `theme.css` | the page, its HUDs and the no-3D catalogue |
| `main.js` | renderer, salon, exhibits, camera moves, the dive |
| `ocean.js` | marine snow, light shafts, fish, jellyfish, sparks, the giant squid, the sea floor |
| `exhibits.js` | the sections: names, links, depths and captions. Edit this to change what the voyage shows. |
| `sound.js` | WebAudio sea, sonar and organ, off until you turn it on |
| `models/*.glb` | the salon, the ship and the ruins, built by the script below |
| `blender/build_models.py` | builds the three models in Blender, all from code |
| `blender/optimize.sh` | welds, prunes and quantizes the exports into `models/` |

## Rebuilding the models

```sh
pip install bpy==5.3.1            # Blender as a Python module (Python 3.13)
npm install @gltf-transform/cli@4
cd blender
python3 build_models.py           # writes raw/*.glb; add --preview for Cycles test renders
./optimize.sh                     # writes ../models/*.glb
```

Each part of the models has a name that `main.js` looks up: `case_<id>`, `anchor_<id>` (where the camera stops), `spec_<id>`, `panel_*`, `lantern_beam`, `screw`. Keep those names if you change the models.
