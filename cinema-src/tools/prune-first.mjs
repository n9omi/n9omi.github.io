// After a CINEMA_SET=first build, drop posters and room files for rooms that are not released yet.
import { readdirSync, rmSync } from 'node:fs';
const keep = ['blue-pill', 'red-pill', 'case-files'];
for (const f of readdirSync('dist/posters')) if (!keep.includes(f.replace(/\.jpg$/, ''))) rmSync(`dist/posters/${f}`);
for (const d of readdirSync('dist/rooms')) if (!keep.includes(d)) rmSync(`dist/rooms/${d}`, { recursive: true });
console.log('kept', keep.join(', '));
