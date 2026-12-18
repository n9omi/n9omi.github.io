// Harbor Hours: a rented room by the harbor, oxblood wallpaper, a red lamp, rain on the window.
import type { RoomCtx, RoomHandle } from '../stage';
import { tex, lam, glow, add, box, plane, cyl, room, rng, light, points } from './kit';

export async function build({ THREE, scene }: RoomCtx): Promise<RoomHandle> {
  const r = rng(11);
  scene.background = new THREE.Color(0x0a0406);
  scene.add(new THREE.AmbientLight(0x6a3a2a, 0.9));
  const W = 4.6, H = 2.9, D = 4.8, CZ = -0.9;
  const paper = tex(512, 512, (g) => {
    g.fillStyle = '#5b0f16'; g.fillRect(0, 0, 512, 512);
    for (let i = 0; i < 26; i++) {
      const x = (i % 5) * 110 + (Math.floor(i / 5) % 2) * 55, y = Math.floor(i / 5) * 105 + 30;
      g.save(); g.translate(x, y);
      g.strokeStyle = 'rgba(176,128,70,.55)'; g.lineWidth = 3; g.beginPath(); g.moveTo(-30, 40); g.quadraticCurveTo(0, 10, 25, -30); g.stroke();
      for (let k = 0; k < 7; k++) { g.rotate(Math.PI * 2 / 7); g.fillStyle = k % 2 ? 'rgba(214,120,120,.55)' : 'rgba(190,80,90,.6)'; g.beginPath(); g.ellipse(0, 14, 9, 16, 0, 0, Math.PI * 2); g.fill(); }
      g.fillStyle = 'rgba(230,190,110,.8)'; g.beginPath(); g.arc(0, 0, 6, 0, Math.PI * 2); g.fill();
      g.fillStyle = 'rgba(60,110,70,.55)'; g.beginPath(); g.ellipse(-28, 30, 7, 16, 0.8, 0, Math.PI * 2); g.fill();
      g.restore();
    }
  }, [3, 2]);
  const wallM = lam(0xffffff, { map: paper });
  const floorT = tex(256, 256, (g) => { for (let y = 0; y < 256; y += 32) for (let x = 0; x < 256; x += 64) { g.fillStyle = `hsl(18,40%,${10 + r() * 7}%)`; g.fillRect(x + ((y / 32) % 2) * 32, y, 64, 32); g.strokeStyle = 'rgba(0,0,0,.5)'; g.strokeRect(x + ((y / 32) % 2) * 32, y, 64, 32); } }, [5, 5]);
  const rm = room(scene, W, H, D, CZ, { floor: lam(0xffffff, { map: floorT }), ceil: lam(0x2a1a14), walls: [wallM, wallM, wallM, wallM] });
  // jade wainscot with a brass rule all round
  const jade = lam(0x183d32);
  for (const [w, pos, ry] of [[W, [0, 0.45, CZ - D / 2 + 0.01], 0], [D, [-W / 2 + 0.01, 0.45, CZ], Math.PI / 2], [D, [W / 2 - 0.01, 0.45, CZ], -Math.PI / 2], [W, [0, 0.45, CZ + D / 2 - 0.01], Math.PI]] as const) {
    plane(scene, [w as number, 0.9], pos as any, jade, [0, ry as number, 0]);
    plane(scene, [w as number, 0.03], [(pos as any)[0], 0.91, (pos as any)[2]], lam(0xc18b39), [0, ry as number, 0]);
  }
  // window onto the rainy harbor (back wall, right), with a green frame
  const harborView = tex(512, 320, (g) => {
    const gr = g.createLinearGradient(0, 0, 0, 320); gr.addColorStop(0, '#05080c'); gr.addColorStop(0.6, '#16202a'); gr.addColorStop(1, '#0a1014'); g.fillStyle = gr; g.fillRect(0, 0, 512, 320);
    for (let i = 0; i < 40; i++) { const x = r() * 512, h = 40 + r() * 130; g.fillStyle = '#0b1016'; g.fillRect(x, 230 - h, 18 + r() * 30, h); }
    for (let i = 0; i < 260; i++) { const x = r() * 512, y = 100 + r() * 130; g.fillStyle = r() < 0.5 ? 'rgba(255,200,120,.9)' : r() < 0.5 ? 'rgba(255,90,80,.8)' : 'rgba(140,220,255,.8)'; g.beginPath(); g.arc(x, y, 1 + r() * 3, 0, 7); g.fill(); }
    for (let i = 0; i < 80; i++) { const x = r() * 512; g.fillStyle = 'rgba(255,190,110,.25)'; g.fillRect(x, 240, 2, 60 + r() * 40); }
  });
  const wz = CZ - D / 2 + 0.02;
  plane(scene, [1.5, 1.2], [1.05, 1.65, wz - 0.01], glow(0xffffff).clone()).material.map = harborView;
  const rainU = { time: { value: 0 } };
  const glass = new THREE.ShaderMaterial({ uniforms: rainU, transparent: true, depthWrite: false,
    vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
    fragmentShader: `uniform float time; varying vec2 vUv; float h(float n){ return fract(sin(n)*43758.5453); }
      void main(){ float c = floor(vUv.x * 60.0); float y = fract(vUv.y + time * (0.05 + h(c) * 0.12) + h(c * 3.0));
        float drop = smoothstep(0.02, 0.0, abs(fract(vUv.x * 60.0) - 0.5) - 0.08) * smoothstep(0.0, 0.25, y) * smoothstep(0.4, 0.25, y) * step(0.55, h(c * 7.0));
        gl_FragColor = vec4(vec3(0.8, 0.85, 0.9), drop * 0.35 + 0.06); }` });
  plane(scene, [1.5, 1.2], [1.05, 1.65, wz], glass);
  const green = lam(0x1e4a3a);
  box(scene, [1.66, 0.08, 0.1], [1.05, 2.29, wz], green); box(scene, [1.66, 0.08, 0.1], [1.05, 1.01, wz], green);
  box(scene, [0.08, 1.36, 0.1], [0.24, 1.65, wz], green); box(scene, [0.08, 1.36, 0.1], [1.86, 1.65, wz], green); box(scene, [0.05, 1.2, 0.06], [1.05, 1.65, wz], green);
  // the doorway on the left of the back wall: dark corridor behind a green frame
  plane(scene, [0.95, 2.1], [-1.2, 1.05, wz + 0.005], new THREE.MeshBasicMaterial({ color: 0x0b0607 }));
  box(scene, [1.1, 0.1, 0.12], [-1.2, 2.13, wz], green); box(scene, [0.08, 2.1, 0.12], [-1.71, 1.05, wz], green); box(scene, [0.08, 2.1, 0.12], [-0.69, 1.05, wz], green);
  // side table with the red lamp, the radio and a vase on the left wall
  const wood = lam(0x2a1208);
  box(scene, [0.5, 0.04, 0.9], [-2.0, 0.72, -1.5], wood); for (const [dx, dz] of [[-0.2, -0.4], [0.2, -0.4], [-0.2, 0.4], [0.2, 0.4]]) box(scene, [0.04, 0.72, 0.04], [-2.0 + dx, 0.36, -1.5 + dz], wood);
  cyl(scene, 0.02, 0.06, 0.5, [-2.0, 0.99, -1.8], lam(0x8a6a2a), 10);
  const shade = add(scene, new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.24, 0.26, 20, 1, true), new THREE.MeshBasicMaterial({ color: 0xff3a20, side: THREE.DoubleSide, toneMapped: false })), [-2.0, 1.34, -1.8]);
  const lampL = light(scene, 0xff5a30, 3.2, [-2.0, 1.3, -1.8]);
  box(scene, [0.34, 0.2, 0.22], [-2.0, 0.84, -1.25], lam(0x4a2a14)); plane(scene, [0.22, 0.07], [-1.87, 0.86, -1.25], glow(0xffc070), [0, Math.PI / 2, 0]);
  cyl(scene, 0.05, 0.07, 0.2, [-2.0, 0.84, -1.0], lam(0xe8e2d2), 12);
  const petals: number[] = []; for (let i = 0; i < 40; i++) petals.push(-2.0 + (r() - 0.5) * 0.2, 1.0 + r() * 0.16, -1.0 + (r() - 0.5) * 0.2);
  points(scene, petals, 0xff2030, 0.06, 0.9);
  // wall clock on the right wall, keeping real time
  const clockC = document.createElement('canvas'); clockC.width = clockC.height = 256; const cg = clockC.getContext('2d')!;
  const clockT = new THREE.CanvasTexture(clockC); clockT.colorSpace = THREE.SRGBColorSpace;
  const drawClock = () => {
    const d = new Date(); cg.fillStyle = '#e8dcc0'; cg.beginPath(); cg.arc(128, 128, 120, 0, 7); cg.fill(); cg.strokeStyle = '#3a2a14'; cg.lineWidth = 8; cg.stroke();
    cg.fillStyle = '#2a1a10'; for (let i = 0; i < 12; i++) { const a = i / 12 * Math.PI * 2; cg.fillRect(128 + Math.sin(a) * 100 - 3, 128 - Math.cos(a) * 100 - 3, 6, 6); }
    const hand = (a: number, l: number, w: number) => { cg.lineWidth = w; cg.beginPath(); cg.moveTo(128, 128); cg.lineTo(128 + Math.sin(a) * l, 128 - Math.cos(a) * l); cg.stroke(); };
    hand(((d.getHours() % 12) + d.getMinutes() / 60) / 12 * Math.PI * 2, 55, 8); hand(d.getMinutes() / 60 * Math.PI * 2, 85, 5);
    cg.strokeStyle = '#8a1a14'; hand(d.getSeconds() / 60 * Math.PI * 2, 92, 2); clockT.needsUpdate = true;
  };
  drawClock();
  add(scene, new THREE.Mesh(new THREE.CircleGeometry(0.26, 40), new THREE.MeshLambertMaterial({ map: clockT })), [W / 2 - 0.02, 1.95, -1.6], [0, -Math.PI / 2, 0]);
  // a chair, a ceiling fan and a wardrobe behind
  box(scene, [0.45, 0.05, 0.45], [0.4, 0.46, -1.9], wood); box(scene, [0.45, 0.6, 0.05], [0.4, 0.78, -2.1], wood);
  const fan = new THREE.Group(); add(scene, fan, [0, H - 0.3, -1.0]);
  for (let k = 0; k < 4; k++) box(fan, [0.9, 0.012, 0.12], [0.45 * Math.cos(k * Math.PI / 2), 0, 0.45 * Math.sin(k * Math.PI / 2)], wood, [0, -k * Math.PI / 2, 0]);
  cyl(scene, 0.02, 0.02, 0.3, [0, H - 0.15, -1.0], lam(0x6a4a2a), 8);
  box(scene, [1.6, 2.2, 0.6], [-1.2, 1.1, CZ + D / 2 - 0.3], lam(0x1e0c08));
  plane(scene, [0.55, 1.6], [0.6, 1.2, CZ + D / 2 - 0.02], lam(0x3a4a48), [0, Math.PI, 0]);
  light(scene, 0xffb070, 1.6, [0, H - 0.4, -0.6]);
  light(scene, 0x6a90b0, 0.9, [1.05, 1.7, wz + 0.4]);
  void rm; void lampL;
  let sec = -1;
  return {
    view: { mode: 'look', eye: [0, 1.55, 0.6], yaw: 0.08, pitch: -0.02, fov: 66 },
    door: [-1.21, 1.35, wz + 0.05],
    hotspots: [
      { at: [1.05, 1.95, wz + 0.05], label: 'Window → Commodities', action: 'Commodities' },
      { at: [-1.95, 0.98, -1.25], label: 'Radio', action: 'Radio' },
      { at: [-1.95, 1.5, -1.8], label: 'Lamp → Contact', action: 'Contact' },
      { at: [W / 2 - 0.05, 2.3, -1.6], label: 'Clock → CV', action: 'CV' },
    ],
    update(t, _dt, motion) {
      rainU.time.value = t;
      if (motion) fan.rotation.y = t * 0.6;
      const s = new Date().getSeconds(); if (s !== sec) { sec = s; drawClock(); }
      (shade.material as any).color.setHSL(0.02, 1, 0.5 + (motion ? 0.02 * Math.sin(t * 7) : 0));
    },
  };
}
