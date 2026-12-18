// Rebuild public/rooms/<room>/ (streamed SOG: lod-meta.json + webp chunks) from splat-src/*.ply
// with Gaussian Splat Lite's own converter. SOG needs no byte-range support and uses only .json and .webp files.
import { execFileSync } from 'node:child_process';
import { readdirSync, rmSync } from 'node:fs';
for (const f of readdirSync('splat-src').filter((f) => f.endsWith('.ply'))) {
  const out = `public/rooms/${f.replace(/\.ply$/, '')}`;
  rmSync(out, { recursive: true, force: true });
  execFileSync('node', ['node_modules/gaussian-splat-lite/bin/build-sog.js', `splat-src/${f}`, '-o', out], { stdio: 'inherit' });
}
