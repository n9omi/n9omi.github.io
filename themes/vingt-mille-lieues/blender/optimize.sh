#!/bin/sh
# Shrink the raw Blender exports into ../models/: weld vertices, drop duplicates and unused data (keeping the
# empty nodes the page looks up: anchor_*, lantern_beam), and quantize vertex data (KHR_mesh_quantization,
# which three.js's GLTFLoader reads with no extra decoder). Needs: npm install @gltf-transform/cli@4
set -e
GT=${GT:-gltf-transform}
cd "$(dirname "$0")"
for f in nautilus salon atlantis; do
  $GT weld raw/$f.glb /tmp/$f.1.glb
  $GT dedup /tmp/$f.1.glb /tmp/$f.2.glb
  $GT prune --keep-leaves true /tmp/$f.2.glb /tmp/$f.3.glb
  $GT quantize /tmp/$f.3.glb ../models/$f.glb
done
ls -l ../models
