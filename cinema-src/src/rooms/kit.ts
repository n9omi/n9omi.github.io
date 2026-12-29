// Small toolkit for the immersive sets: canvas textures, boxes, rain, particles.
import * as THREE from 'three';

export function rng(seed: number) {
  return () => { seed |= 0; seed = (seed + 0x6D2B79F5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

export function tex(w: number, h: number, draw: (g: CanvasRenderingContext2D, w: number, h: number) => void, repeat?: [number, number]) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  draw(c.getContext('2d')!, w, h);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  if (repeat) { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(...repeat); }
  return t;
}

export const lam = (color: number | string, o: THREE.MeshLambertMaterialParameters = {}) => new THREE.MeshLambertMaterial({ color, ...o });
export const basic = (o: THREE.MeshBasicMaterialParameters) => new THREE.MeshBasicMaterial(o);
export const glow = (color: number | string, opacity = 1) => new THREE.MeshBasicMaterial({ color, transparent: opacity < 1, opacity, toneMapped: false, fog: false });

export function add<T extends THREE.Object3D>(parent: THREE.Object3D, o: T, pos?: [number, number, number], rot?: [number, number, number]): T {
  if (pos) o.position.set(...pos);
  if (rot) o.rotation.set(...rot);
  parent.add(o); return o;
}
export const box = (p: THREE.Object3D, size: [number, number, number], pos: [number, number, number], m: THREE.Material, rot?: [number, number, number]) =>
  add(p, new THREE.Mesh(new THREE.BoxGeometry(...size), m), pos, rot);
export const plane = (p: THREE.Object3D, size: [number, number], pos: [number, number, number], m: THREE.Material, rot?: [number, number, number]) =>
  add(p, new THREE.Mesh(new THREE.PlaneGeometry(...size), m), pos, rot);
export const cyl = (p: THREE.Object3D, rt: number, rb: number, h: number, pos: [number, number, number], m: THREE.Material, seg = 24) =>
  add(p, new THREE.Mesh(new THREE.CylinderGeometry(rt, rb, h, seg), m), pos);
export function light(p: THREE.Object3D, color: number, intensity: number, pos: [number, number, number], distance = 0) {
  const l = new THREE.PointLight(color, intensity, distance, 2); l.position.set(...pos); p.add(l); return l;
}

/** a box room seen from inside: floor, ceiling, four walls; returns the meshes so callers can swap materials */
export function room(p: THREE.Object3D, w: number, h: number, d: number, cz: number, m: { floor: THREE.Material; ceil: THREE.Material; walls: THREE.Material[] }) {
  const out = {
    floor: plane(p, [w, d], [0, 0, cz], m.floor, [-Math.PI / 2, 0, 0]),
    ceil: plane(p, [w, d], [0, h, cz], m.ceil, [Math.PI / 2, 0, 0]),
    back: plane(p, [w, h], [0, h / 2, cz - d / 2], m.walls[0]),
    left: plane(p, [d, h], [-w / 2, h / 2, cz], m.walls[1], [0, Math.PI / 2, 0]),
    right: plane(p, [d, h], [w / 2, h / 2, cz], m.walls[2], [0, -Math.PI / 2, 0]),
    front: plane(p, [w, h], [0, h / 2, cz + d / 2], m.walls[3], [0, Math.PI, 0]),
  };
  return out;
}

/** falling rain as short streaks in a box around `center` */
export function rain(p: THREE.Object3D, n: number, center: [number, number, number], size: [number, number, number], speed: number, color: number, opacity: number, len = 0.35) {
  const r = rng(n);
  const pos = new Float32Array(n * 6);
  const seeds = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) { seeds[i * 3] = (r() - 0.5) * size[0]; seeds[i * 3 + 1] = r() * size[1]; seeds[i * 3 + 2] = (r() - 0.5) * size[2]; }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  const lines = new THREE.LineSegments(g, new THREE.LineBasicMaterial({ color, transparent: true, opacity, depthWrite: false }));
  lines.frustumCulled = false; p.add(lines);
  const update = (t: number) => {
    for (let i = 0; i < n; i++) {
      const x = center[0] + seeds[i * 3], z = center[2] + seeds[i * 3 + 2];
      const y = center[1] + size[1] - ((seeds[i * 3 + 1] + t * speed) % size[1]);
      pos.set([x, y, z, x + 0.02, y - len, z], i * 6);
    }
    g.attributes.position.needsUpdate = true;
  };
  update(0);
  return { update, obj: lines };
}

/** soft round sprite texture */
export function softDot(color = 'rgba(255,255,255,1)') {
  return tex(64, 64, (g) => { const r = g.createRadialGradient(32, 32, 0, 32, 32, 32); r.addColorStop(0, color); r.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = r; g.fillRect(0, 0, 64, 64); });
}
export function points(p: THREE.Object3D, coords: number[], color: number, size: number, opacity = 1, sizeAttenuation = true) {
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(coords, 3));
  const m = new THREE.PointsMaterial({ color, size, map: softDot(), transparent: true, opacity, depthWrite: false, blending: THREE.AdditiveBlending, sizeAttenuation, toneMapped: false });
  const pts = new THREE.Points(g, m); p.add(pts); return pts;
}
export function sprite(p: THREE.Object3D, color: number, scale: [number, number], pos: [number, number, number], opacity = 1) {
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: softDot(), color, transparent: true, opacity, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false }));
  s.scale.set(scale[0], scale[1], 1); s.position.set(...pos); p.add(s); return s;
}
export function sky(p: THREE.Object3D, top: string, horizon: string, below = '#000') {
  const t = tex(16, 256, (g, w, h) => { const gr = g.createLinearGradient(0, 0, 0, h); gr.addColorStop(0, top); gr.addColorStop(0.5, horizon); gr.addColorStop(0.52, below); gr.addColorStop(1, below); g.fillStyle = gr; g.fillRect(0, 0, w, h); });
  return add(p, new THREE.Mesh(new THREE.SphereGeometry(1800, 32, 16), new THREE.MeshBasicMaterial({ map: t, side: THREE.BackSide, fog: false, depthWrite: false })));
}
export const flick = (t: number, s: number) => 0.82 + 0.1 * Math.sin(t * 13 + s) + 0.08 * Math.sin(t * 29.7 + s * 3.1);
