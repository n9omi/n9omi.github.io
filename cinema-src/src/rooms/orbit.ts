// Long Orbit: a white 1960s-style station lounge with a long window onto a planet at sunrise.
import type { RoomCtx, RoomHandle } from '../stage';
import { tex, lam, glow, add, box, plane, rng, light, points, sprite } from './kit';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';

export async function build({ THREE, scene }: RoomCtx): Promise<RoomHandle> {
  const r = rng(21);
  scene.background = new THREE.Color(0x000004);
  scene.add(new THREE.HemisphereLight(0xffffff, 0x9a9a9a, 1.6));
  const W = 9, H = 3.2, D = 12, CZ = -2, BZ = CZ - D / 2;
  const panels = tex(256, 256, (g) => { g.fillStyle = '#ecebe6'; g.fillRect(0, 0, 256, 256); g.strokeStyle = 'rgba(0,0,0,.09)'; g.lineWidth = 3; g.strokeRect(0, 0, 256, 256); }, [6, 2]);
  const white = lam(0xffffff, { map: panels });
  plane(scene, [W, D], [0, 0, CZ], lam(0xc9c9c4), [-Math.PI / 2, 0, 0]);
  plane(scene, [W, D], [0, H, CZ], lam(0xf2f2ee), [Math.PI / 2, 0, 0]);
  plane(scene, [D, H], [-W / 2, H / 2, CZ], white, [0, Math.PI / 2, 0]);
  plane(scene, [D, H], [W / 2, H / 2, CZ], white, [0, -Math.PI / 2, 0]);
  plane(scene, [W, H], [0, H / 2, CZ + D / 2], white, [0, Math.PI, 0]);
  // front wall with a long rounded window
  const shape = new THREE.Shape(); shape.moveTo(-W / 2, 0); shape.lineTo(W / 2, 0); shape.lineTo(W / 2, H); shape.lineTo(-W / 2, H); shape.closePath();
  const hole = new THREE.Path(); const hw = 3.4, y0 = 0.9, y1 = 2.5, rr = 0.3;
  hole.moveTo(-hw + rr, y0); hole.lineTo(hw - rr, y0); hole.quadraticCurveTo(hw, y0, hw, y0 + rr); hole.lineTo(hw, y1 - rr); hole.quadraticCurveTo(hw, y1, hw - rr, y1); hole.lineTo(-hw + rr, y1); hole.quadraticCurveTo(-hw, y1, -hw, y1 - rr); hole.lineTo(-hw, y0 + rr); hole.quadraticCurveTo(-hw, y0, -hw + rr, y0);
  shape.holes.push(hole);
  add(scene, new THREE.Mesh(new THREE.ShapeGeometry(shape, 12), white), [0, 0, BZ]);
  // the view: stars, an invented planet, a sun rising along its edge
  const stars: number[] = []; for (let i = 0; i < 1500; i++) { const a = r() * Math.PI * 2, b = Math.acos(2 * r() - 1); stars.push(800 * Math.sin(b) * Math.cos(a), 800 * Math.cos(b), 800 * Math.sin(b) * Math.sin(a)); }
  points(scene, stars, 0xffffff, 2.2, 0.9, false);
  const planetT = tex(1024, 512, (g, w, h) => {
    g.fillStyle = '#0c2a5a'; g.fillRect(0, 0, w, h);
    for (let i = 0; i < 70; i++) { g.fillStyle = `rgba(${60 + r() * 60},${90 + r() * 60},${50 + r() * 40},.55)`; g.beginPath(); g.ellipse(r() * w, h * 0.2 + r() * h * 0.6, 20 + r() * 120, 10 + r() * 50, r() * 3, 0, 7); g.fill(); }
    for (let i = 0; i < 160; i++) { g.fillStyle = `rgba(255,255,255,${0.15 + r() * 0.35})`; g.beginPath(); g.ellipse(r() * w, r() * h, 30 + r() * 160, 3 + r() * 10, (r() - 0.5) * 0.3, 0, 7); g.fill(); }
  });
  const planet = add(scene, new THREE.Mesh(new THREE.SphereGeometry(120, 64, 32), new THREE.MeshLambertMaterial({ map: planetT })), [-20, -128, -160]);
  add(scene, new THREE.Mesh(new THREE.SphereGeometry(123, 64, 32), new THREE.MeshBasicMaterial({ color: 0x5ab0ff, transparent: true, opacity: 0.18, side: THREE.BackSide, blending: THREE.AdditiveBlending, depthWrite: false })), [-20, -128, -160]);
  const sunL = new THREE.DirectionalLight(0xfff2dc, 2.4); sunL.position.set(60, 4, -200); scene.add(sunL);
  const sun = sprite(scene, 0xfff0d0, [60, 60], [40, 0, -230], 1);
  const halo = sprite(scene, 0xffc890, [220, 120], [40, 0, -232], 0.35);
  // ceiling light panels
  for (let z = BZ + 1; z < CZ + D / 2 - 0.5; z += 1.6) for (const x of [-2.2, 2.2]) plane(scene, [2.2, 0.9], [x, H - 0.01, z], glow(0xffffff), [Math.PI / 2, 0, 0]);
  light(scene, 0xffffff, 6, [0, H - 0.3, -1], 12); light(scene, 0xffffff, 6, [0, H - 0.3, -6], 12);
  // signal-orange stripe and seats on both sides
  for (const s of [-1, 1]) plane(scene, [D, 0.12], [s * (W / 2 - 0.01), 1.2, CZ], lam(0xd9442a), [0, -s * Math.PI / 2, 0]);
  const seatM = lam(0xd9442a);
  for (const s of [-1, 1]) for (const z of [-5.2, -3.2, 0.2]) {
    add(scene, new THREE.Mesh(new RoundedBoxGeometry(1.1, 0.42, 0.9, 4, 0.12), seatM), [s * (W / 2 - 1.0), 0.32, z]);
    add(scene, new THREE.Mesh(new RoundedBoxGeometry(0.3, 0.8, 0.9, 4, 0.12), seatM), [s * (W / 2 - 0.5), 0.6, z]);
  }
  add(scene, new THREE.Mesh(new THREE.CylinderGeometry(0.5, 0.5, 0.05, 32), lam(0xf4f4f0)), [-2.6, 0.5, -4.2]); add(scene, new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.2, 0.5, 16), lam(0xf4f4f0)), [-2.6, 0.25, -4.2]);
  // wall screens on the left (crew record) and the station rules plaque
  const screenC = document.createElement('canvas'); screenC.width = 512; screenC.height = 256; const sg = screenC.getContext('2d')!;
  const screenT = new THREE.CanvasTexture(screenC); screenT.colorSpace = THREE.SRGBColorSpace;
  const lines = ['CREW RECORD', 'LUNA-TINGA, N.', 'DATA ANALYST & RESEARCHER', 'BORN NYC 1997', 'STATUS  NOMINAL', 'ORBIT   LOW', 'CV  >> OPEN'];
  const drawScreen = (t: number) => { sg.fillStyle = '#04121a'; sg.fillRect(0, 0, 512, 256); sg.font = '22px monospace'; lines.forEach((l, i) => { sg.fillStyle = i === Math.floor(t * 1.5) % lines.length ? '#ffffff' : '#7fd6ff'; sg.fillText(l, 22, 34 + i * 32); }); screenT.needsUpdate = true; };
  drawScreen(0);
  for (const [z, i] of [[-3.2, 0], [-1.6, 1]] as const) plane(scene, [1.3, 0.65], [-W / 2 + 0.02, 1.9, z], new THREE.MeshBasicMaterial({ map: i === 0 ? screenT : screenT }), [0, Math.PI / 2, 0]);
  plane(scene, [0.7, 0.35], [-W / 2 + 0.02, 1.3, -0.4], lam(0x2a2a2e), [0, Math.PI / 2, 0]);
  // the kiosk (doorways) on the right, near the visitor
  box(scene, [0.5, 1.0, 0.4], [1.7, 0.5, 0.6], lam(0xf6f6f2));
  box(scene, [0.85, 0.06, 0.55], [1.7, 1.06, 0.55], lam(0xf6f6f2), [-0.5, 0, 0]);
  box(scene, [0.75, 0.02, 0.45], [1.7, 1.09, 0.56], glow(0x0b0b0d), [-0.5, 0, 0]);
  // corridor door behind
  box(scene, [1.6, 2.4, 0.1], [0, 1.2, CZ + D / 2 - 0.06], lam(0xdedbd2)); plane(scene, [1.2, 0.04], [0, 2.35, CZ + D / 2 - 0.12], glow(0xd9442a), [0, Math.PI, 0]);
  let tick = -1;
  return {
    view: { mode: 'look', eye: [0, 1.6, 2.6], yaw: 0, pitch: 0.03, fov: 62 },
    door: [1.7, 1.45, 0.5],
    hotspots: [
      { at: [0, 2.0, BZ - 0.3], label: 'Window → Maps · Earth observation', action: 'Maps' },
      { at: [-W / 2 + 0.1, 2.3, -2.4], label: 'Crew record → CV', action: 'CV' },
      { at: [-W / 2 + 0.1, 1.3, -0.4], label: 'Station rules → Law', action: 'Law' },
      { at: [W / 2 - 1.0, 0.8, -5.2], label: 'Lounge → Publications', action: 'Publications' },
    ],
    update(t, _dt, motion) {
      if (!motion) return;
      planet.rotation.y = t * 0.004;
      const a = t * 0.01; sun.position.set(40 + Math.sin(a) * 30, -2 + Math.sin(a * 0.7) * 4, -230); halo.position.copy(sun.position);
      const k = Math.floor(t * 1.5); if (k !== tick) { tick = k; drawScreen(t); }
    },
  };
}
