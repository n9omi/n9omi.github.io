// Departures: an empty café after hours, in black and white. Arches onto a night street, lanterns, a slow fan.
import type { RoomCtx, RoomHandle } from '../stage';
import { tex, lam, glow, add, box, plane, cyl, rng, light, room } from './kit';

export async function build({ THREE, scene }: RoomCtx): Promise<RoomHandle> {
  const r = rng(3);
  scene.background = new THREE.Color(0x030303);
  scene.fog = new THREE.Fog(0x060606, 8, 22);
  scene.add(new THREE.HemisphereLight(0x9a9a9a, 0x181818, 0.8));
  const W = 12, H = 4.6, D = 11, CZ = -1.5, BZ = CZ - D / 2;
  const plaster = tex(256, 256, (g) => { g.fillStyle = '#6a6864'; g.fillRect(0, 0, 256, 256); for (let i = 0; i < 2500; i++) { g.fillStyle = `rgba(0,0,0,${r() * 0.12})`; g.fillRect(r() * 256, r() * 256, 3, 3); } }, [4, 2]);
  const tile = tex(256, 256, (g) => { for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) { g.fillStyle = (x + y) % 2 ? '#2b2a28' : '#55534f'; g.fillRect(x * 32, y * 32, 32, 32); } }, [10, 9]);
  const wall = lam(0xffffff, { map: plaster });
  const rm = room(scene, W, H, D, CZ, { floor: lam(0xffffff, { map: tile }), ceil: lam(0x1a1a1a), walls: [wall, wall, wall, wall] });
  rm.back.removeFromParent();
  // back wall with two pointed arches cut out
  const shape = new THREE.Shape(); shape.moveTo(-W / 2, 0); shape.lineTo(W / 2, 0); shape.lineTo(W / 2, H); shape.lineTo(-W / 2, H); shape.closePath();
  const arch = (cx: number) => { const p = new THREE.Path(); const w = 1.9, top = 3.7, spring = 2.4; p.moveTo(cx - w / 2, 0); p.lineTo(cx - w / 2, spring); p.quadraticCurveTo(cx - w / 2, top - 0.3, cx, top); p.quadraticCurveTo(cx + w / 2, top - 0.3, cx + w / 2, spring); p.lineTo(cx + w / 2, 0); p.closePath(); return p; };
  shape.holes.push(arch(-1.1), arch(1.6));
  add(scene, new THREE.Mesh(new THREE.ShapeGeometry(shape, 24), wall), [0, 0, BZ]);
  for (const cx of [-1.1, 1.6]) {
    const pts: THREE.Vector2[] = []; const w = 1.9, top = 3.7, spring = 2.4; const c = new THREE.QuadraticBezierCurve(new THREE.Vector2(cx - w / 2, spring), new THREE.Vector2(cx - w / 2, top - 0.3), new THREE.Vector2(cx, top));
    const c2 = new THREE.QuadraticBezierCurve(new THREE.Vector2(cx, top), new THREE.Vector2(cx + w / 2, top - 0.3), new THREE.Vector2(cx + w / 2, spring));
    pts.push(new THREE.Vector2(cx - w / 2, 0), ...c.getPoints(12), ...c2.getPoints(12).slice(1), new THREE.Vector2(cx + w / 2, 0));
    const tube = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts.map((p) => new THREE.Vector3(p.x, p.y, BZ + 0.02))), 60, 0.07, 6);
    scene.add(new THREE.Mesh(tube, lam(0xb0aca4)));
  }
  // the street outside: sky, roofs, palms, a searchlight
  const street = tex(1024, 512, (g, w, h) => {
    const gr = g.createLinearGradient(0, 0, 0, h); gr.addColorStop(0, '#050505'); gr.addColorStop(0.7, '#262626'); gr.addColorStop(1, '#101010'); g.fillStyle = gr; g.fillRect(0, 0, w, h);
    for (let i = 0; i < 200; i++) { g.fillStyle = `rgba(255,255,255,${r() * 0.6})`; g.fillRect(r() * w, r() * h * 0.5, 1.5, 1.5); }
    g.fillStyle = '#0c0c0c'; g.beginPath(); g.moveTo(0, h); for (let x = 0; x <= w; x += 60) g.lineTo(x, h * 0.72 - (r() < 0.3 ? 40 : 0) - r() * 30); g.lineTo(w, h); g.fill();
    for (let i = 0; i < 40; i++) { g.fillStyle = `rgba(240,236,220,${0.3 + r() * 0.6})`; g.fillRect(r() * w, h * 0.76 + r() * h * 0.15, 6, 9); }
    const palm = (x: number, y: number, s: number) => { g.strokeStyle = '#070707'; g.lineWidth = 8 * s; g.beginPath(); g.moveTo(x, h); g.quadraticCurveTo(x - 20 * s, y + 160 * s, x + 10 * s, y); g.stroke(); g.fillStyle = '#070707';
      for (let k = 0; k < 9; k++) { const a = -Math.PI + k * Math.PI / 8; g.beginPath(); g.ellipse(x + 10 * s + Math.cos(a) * 55 * s, y + Math.sin(a) * 20 * s + 22 * s, 60 * s, 9 * s, a, 0, 7); g.fill(); } };
    palm(w * 0.3, h * 0.25, 1.2); palm(w * 0.72, h * 0.32, 1);
  });
  plane(scene, [14, 7], [0.2, 3.3, BZ - 3.5], new THREE.MeshBasicMaterial({ map: street, fog: false }));
  const beam = add(scene, new THREE.Mesh(new THREE.PlaneGeometry(1.2, 14), new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.12, blending: THREE.AdditiveBlending, depthWrite: false, fog: false, side: THREE.DoubleSide })), [2, 1.5, BZ - 3.3]);
  beam.geometry.translate(0, 7, 0);
  // venetian-blind light across the right wall
  const blinds = tex(256, 256, (g) => { g.clearRect(0, 0, 256, 256); for (let y = 0; y < 256; y += 24) { g.fillStyle = 'rgba(255,255,255,.55)'; g.fillRect(0, y, 256, 12); } });
  plane(scene, [6, 3], [W / 2 - 0.02, 2.2, -1.2], new THREE.MeshBasicMaterial({ map: blinds, transparent: true, opacity: 0.12, depthWrite: false, blending: THREE.AdditiveBlending }), [0, -Math.PI / 2, -0.35]);
  // bar on the left: counter, mirror shelves, bottles, the exchange slate and the radio
  const bar = tex(512, 256, (g, w, h) => {
    g.fillStyle = '#1a1a1a'; g.fillRect(0, 0, w, h); g.fillStyle = 'rgba(255,255,255,.06)'; g.fillRect(10, 10, w - 20, h - 20);
    for (const sy of [80, 160, 240]) { g.fillStyle = '#6e6c66'; g.fillRect(0, sy, w, 5); let x = 14; while (x < w - 20) { const bw = 12 + r() * 10, bh = 36 + r() * 30, s = Math.floor(40 + r() * 120); g.fillStyle = `rgb(${s},${s},${s})`; g.fillRect(x, sy - bh, bw, bh - 10); g.fillRect(x + bw / 2 - 3, sy - bh - 12, 6, 14); g.fillStyle = 'rgba(255,255,255,.4)'; g.fillRect(x + 3, sy - bh + 4, 2, bh - 20); x += bw + 5 + r() * 6; } }
  });
  plane(scene, [5, 2.5], [-W / 2 + 0.03, 2.3, -2.2], lam(0xffffff, { map: bar }), [0, Math.PI / 2, 0]);
  box(scene, [0.7, 1.1, 5.4], [-W / 2 + 1.3, 0.55, -2.2], lam(0x2a2a2a)); box(scene, [0.9, 0.06, 5.6], [-W / 2 + 1.3, 1.13, -2.2], lam(0x9a968e));
  const slate = tex(512, 256, (g, w, h) => { g.fillStyle = '#121212'; g.fillRect(0, 0, w, h); g.strokeStyle = '#4a3e30'; g.lineWidth = 18; g.strokeRect(0, 0, w, h); g.fillStyle = '#ddd'; g.font = '34px serif'; ['CAMBIO', '£ ....... 3.95', 'FRANC ..... 0.43', 'PESETA ... 0.09'].forEach((t, i) => g.fillText(t, 40, 60 + i * 50)); });
  plane(scene, [1.6, 0.8], [-W / 2 + 0.04, 3.95, -2.2], lam(0xffffff, { map: slate }), [0, Math.PI / 2, 0]);
  const radio = new THREE.Group(); add(scene, radio, [-W / 2 + 1.3, 1.16, -0.4]);
  box(radio, [0.36, 0.42, 0.22], [0, 0.21, 0], lam(0x3a3630)); box(radio, [0.26, 0.26, 0.02], [0.0, 0.22, 0.12], lam(0x141414)); cyl(radio, 0.03, 0.03, 0.02, [0, 0.06, 0.12], glow(0xeeeeee), 12).rotation.x = Math.PI / 2;
  // lanterns, a ceiling fan, tables and chairs
  const lanterns: THREE.PointLight[] = [];
  for (const [x, z] of [[-2.5, -3.5], [1.8, -2.4], [3.6, -5]] as const) {
    cyl(scene, 0.005, 0.005, 1.2, [x, H - 0.6, z], lam(0x222222), 4);
    const l = add(scene, new THREE.Mesh(new THREE.OctahedronGeometry(0.22, 0), glow(0xf6f2e6)), [x, H - 1.35, z]); l.scale.y = 1.5;
    lanterns.push(light(scene, 0xfff4e0, 8, [x, H - 1.5, z], 10));
  }
  const fan = new THREE.Group(); add(scene, fan, [0, H - 0.35, -1.5]); cyl(scene, 0.02, 0.02, 0.35, [0, H - 0.17, -1.5], lam(0x333333), 6);
  for (let k = 0; k < 4; k++) box(fan, [1.4, 0.015, 0.16], [0.7 * Math.cos(k * Math.PI / 2), 0, 0.7 * Math.sin(k * Math.PI / 2)], lam(0x2a2a2a), [0, -k * Math.PI / 2, 0]);
  const cloth = lam(0xcfcac0), dark = lam(0x0d0d0d);
  const chair = (x: number, z: number, a: number) => { const g = new THREE.Group(); add(scene, g, [x, 0, z], [0, a, 0]); add(g, new THREE.Mesh(new THREE.TorusGeometry(0.22, 0.02, 6, 24), dark), [0, 0.95, -0.2]); cyl(g, 0.22, 0.22, 0.04, [0, 0.46, 0], dark, 16); for (const [dx, dz] of [[-0.15, -0.15], [0.15, -0.15], [-0.15, 0.15], [0.15, 0.15]]) cyl(g, 0.015, 0.015, 0.46, [dx, 0.23, dz], dark, 6); };
  const tables: [number, number][] = [[-2.2, -0.2], [2.4, 0.2], [0.2, -3.6], [-1.6, -5.2], [3.4, -3.4]];
  for (const [x, z] of tables) { cyl(scene, 0.55, 0.62, 0.74, [x, 0.37, z], cloth, 28); chair(x - 0.8, z, Math.PI / 2); chair(x + 0.8, z, -Math.PI / 2); }
  // transit papers and a coupe; a telegram pad and pen
  box(scene, [0.3, 0.005, 0.2], [-2.3, 0.745, -0.25], lam(0xf4f2ec), [0, 0.3, 0]); box(scene, [0.3, 0.005, 0.2], [-2.05, 0.748, -0.1], lam(0xe8e4da), [0, -0.2, 0]);
  cyl(scene, 0.06, 0.005, 0.04, [-1.9, 0.86, -0.35], lam(0xeeeeee), 16); cyl(scene, 0.005, 0.005, 0.1, [-1.9, 0.79, -0.35], lam(0xeeeeee), 6);
  box(scene, [0.34, 0.005, 0.24], [2.35, 0.745, 0.2], lam(0xf0eee6), [0, 0.1, 0]); box(scene, [0.2, 0.012, 0.012], [2.62, 0.75, 0.28], dark, [0, 0.5, 0]);
  // entrance behind the visitor
  box(scene, [2.4, 3, 0.1], [0, 1.5, CZ + D / 2 - 0.06], lam(0x1c1a18)); plane(scene, [1.0, 1.4], [0, 2.0, CZ + D / 2 - 0.12], glow(0x8a8a8a, 0.6), [0, Math.PI, 0]);
  const fanSpeed = 1.2;
  return {
    view: { mode: 'look', eye: [0, 1.6, 2.4], yaw: 0, pitch: 0.04, fov: 64 },
    door: [W / 2 - 0.05, 2.5, -1.4],
    hotspots: [
      { at: [-2.2, 0.85, -0.2], label: 'Transit papers → Labor', action: 'Labor' },
      { at: [2.4, 0.85, 0.2], label: 'Telegram → Contact', action: 'Contact' },
      { at: [-W / 2 + 0.1, 3.95, -1.6], label: 'Exchange slate → Commodities', action: 'Commodities' },
      { at: [-W / 2 + 1.3, 1.7, -0.4], label: 'Radio', action: 'Radio' },
      { at: [0.3, 2.2, BZ - 1], label: 'The street → Maps', action: 'Maps' },
    ],
    update(t, _dt, motion) {
      if (!motion) return;
      fan.rotation.y = t * fanSpeed;
      beam.rotation.z = Math.sin(t * 0.35) * 0.9;
      lanterns.forEach((l, i) => { l.intensity = 8 * (0.94 + 0.06 * Math.sin(t * 9 + i * 2)); });
    },
  };
}
