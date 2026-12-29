// War Room: a black-and-white command hall. One red object: the hotline phone.
import type { RoomCtx, RoomHandle } from '../stage';
import { tex, lam, glow, add, box, plane, cyl, rng, light } from './kit';

export async function build({ THREE, scene }: RoomCtx): Promise<RoomHandle> {
  const r = rng(5);
  scene.background = new THREE.Color(0x050505);
  scene.fog = new THREE.Fog(0x050505, 14, 40);
  scene.add(new THREE.HemisphereLight(0x9a9a9a, 0x050505, 0.5));
  // floor: polished black with a faint grid; walls: dark slats
  const floorT = tex(512, 512, (g) => { g.fillStyle = '#0d0d0d'; g.fillRect(0, 0, 512, 512); g.strokeStyle = 'rgba(255,255,255,.05)'; for (let i = 0; i <= 512; i += 64) { g.beginPath(); g.moveTo(i, 0); g.lineTo(i, 512); g.moveTo(0, i); g.lineTo(512, i); g.stroke(); } }, [8, 8]);
  plane(scene, [60, 60], [0, 0, 0], lam(0xffffff, { map: floorT }), [-Math.PI / 2, 0, 0]);
  const slats = tex(256, 64, (g) => { g.fillStyle = '#161616'; g.fillRect(0, 0, 256, 64); for (let x = 0; x < 256; x += 16) { g.fillStyle = '#0a0a0a'; g.fillRect(x, 0, 3, 64); } }, [24, 4]);
  add(scene, new THREE.Mesh(new THREE.CylinderGeometry(16, 16, 9, 64, 1, true), lam(0xffffff, { map: slats, side: THREE.BackSide })), [0, 4.5, -2]);
  add(scene, new THREE.Mesh(new THREE.CircleGeometry(16, 64), lam(0x090909)), [0, 9, -2], [Math.PI / 2, 0, 0]);
  // plotting board: tracks converging on a target over invented landmasses
  const board = tex(2048, 720, (g, w, h) => {
    g.fillStyle = '#111'; g.fillRect(0, 0, w, h);
    g.strokeStyle = 'rgba(255,255,255,.12)'; g.lineWidth = 2; for (let x = 0; x <= w; x += 64) { g.beginPath(); g.moveTo(x, 0); g.lineTo(x, h); g.stroke(); } for (let y = 0; y <= h; y += 64) { g.beginPath(); g.moveTo(0, y); g.lineTo(w, y); g.stroke(); }
    for (let i = 0; i < 14; i++) { g.fillStyle = 'rgba(200,200,200,.16)'; g.beginPath(); g.ellipse(100 + r() * (w - 200), 80 + r() * (h - 160), 60 + r() * 220, 30 + r() * 90, r() * 3, 0, 7); g.fill(); }
    const tx = w * 0.7, ty = h * 0.4;
    g.setLineDash([18, 12]); g.lineWidth = 4; g.strokeStyle = 'rgba(255,255,255,.75)';
    for (let i = 0; i < 9; i++) { const sx = 40 + r() * 600, sy = 60 + r() * (h - 120); g.beginPath(); g.moveTo(sx, sy); g.bezierCurveTo(sx + 400, sy - 120, tx - 400, ty + (r() - 0.5) * 300, tx, ty); g.stroke(); g.fillStyle = '#fff'; g.beginPath(); g.moveTo(sx, sy - 12); g.lineTo(sx + 22, sy); g.lineTo(sx, sy + 12); g.fill(); }
    g.setLineDash([]); g.lineWidth = 6; g.beginPath(); g.arc(tx, ty, 34, 0, 7); g.stroke();
    for (let i = 0; i < 40; i++) { g.fillStyle = '#fff'; g.beginPath(); g.arc(r() * w, r() * h, 5, 0, 7); g.fill(); }
  });
  const boardM = new THREE.MeshBasicMaterial({ map: board, color: 0xffffff, fog: false });
  add(scene, new THREE.Mesh(new THREE.CylinderGeometry(15.6, 15.6, 5.2, 48, 1, true, -0.62, 1.24), boardM), [0, 5.2, -2], [0, Math.PI, 0]).material.side = THREE.BackSide;
  // the round table under a ring of light
  cyl(scene, 5.2, 5.2, 0.12, [0, 0.95, -3.5], lam(0x9a9a9a), 64);
  cyl(scene, 3.2, 3.2, 0.14, [0, 0.96, -3.5], lam(0x1a1a1a), 48);
  cyl(scene, 5.0, 5.0, 0.9, [0, 0.45, -3.5], lam(0x111111), 64);
  const ring = add(scene, new THREE.Mesh(new THREE.TorusGeometry(5.6, 0.18, 12, 96), glow(0xf2f2f2)), [0, 4.6, -3.5], [Math.PI / 2, 0, 0]);
  for (let k = 0; k < 6; k++) { const a = k / 6 * Math.PI * 2; light(scene, 0xffffff, 9, [Math.cos(a) * 4.6, 4.2, -3.5 + Math.sin(a) * 4.6], 14); }
  // chairs round the table
  for (let k = 0; k < 18; k++) {
    const a = k / 18 * Math.PI * 2; const x = Math.cos(a) * 5.9, z = -3.5 + Math.sin(a) * 5.9;
    if (z > 1.2 && Math.abs(x) < 2.2) continue; // leave room in front of the visitor
    const c = box(scene, [0.6, 1.1, 0.6], [x, 0.55, z], lam(0x161616)); c.rotation.y = -a;
  }
  // papers on the table
  for (let i = 0; i < 26; i++) { const a = r() * Math.PI * 2, d = 3.4 + r() * 1.5; box(scene, [0.3, 0.005, 0.22], [Math.cos(a) * d, 1.02, -3.5 + Math.sin(a) * d], lam(0xdcdcdc), [0, r() * 3, 0]); }
  // the hotline phone: the only colour in the room
  const red = lam(0xc21a12);
  const phone = new THREE.Group(); add(scene, phone, [1.25, 1.02, 1.55], [0, -0.4, 0]);
  box(phone, [0.32, 0.1, 0.24], [0, 0.05, 0], red); box(phone, [0.36, 0.06, 0.09], [0, 0.15, 0], red);
  cyl(phone, 0.05, 0.05, 0.04, [0, 0.11, 0.06], lam(0xeeeeee), 16);
  light(scene, 0xff3020, 0.5, [1.25, 1.3, 1.65], 2);
  // doors behind the visitor
  box(scene, [2.4, 4, 0.2], [0, 2, 13.8], lam(0x1c1c1c)); plane(scene, [2.2, 0.05], [0, 0.03, 13.68], glow(0xd8d8d8), [0, Math.PI, 0]);
  return {
    view: { mode: 'look', eye: [0, 1.75, 3.6], yaw: 0, pitch: 0.06, fov: 64 },
    door: [0.35, 1.2, 1.7],
    hotspots: [
      { at: [-3.5, 5.6, -14.8], label: 'Plotting board → Maps', action: 'Maps' },
      { at: [1.3, 1.25, 1.55], label: 'Hotline → Workers Hotline Bling', action: 'Workers Hotline Bling' },
      { at: [3.9, 1.15, -1.5], label: 'Briefing papers → Publications', action: 'Publications' },
      { at: [0, 2.6, 13.7], label: 'Doors → Law', action: 'Law' },
    ],
    update(t, _dt, motion) { if (motion) (ring.material as any).color.setScalar(0.9 + 0.05 * Math.sin(t * 50) * (Math.sin(t * 0.7) > 0.95 ? 1 : 0)); },
  };
}
