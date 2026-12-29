// Night Harbor: standing on a quay at night, a tanker at the berth, a refinery and a city in smoke.
import type { RoomCtx, RoomHandle } from '../stage';
import { tex, lam, glow, add, box, cyl, rain, points, sprite, sky, rng, flick } from './kit';

export async function build({ THREE, scene, phone }: RoomCtx): Promise<RoomHandle> {
  const r = rng(7);
  scene.fog = new THREE.FogExp2(0x1c1510, 0.0032);
  sky(scene, '#020608', '#5a2d14', '#05090a');
  scene.add(new THREE.HemisphereLight(0x8a5a32, 0x05080a, 1.1));
  const sodium = (p: [number, number, number], i = 900) => { const l = new THREE.PointLight(0xffa24a, i, 120, 2); l.position.set(...p); scene.add(l); return l; };
  sodium([-12, 16, -6]); sodium([18, 16, -8]); sodium([0, 30, -40], 2400);

  // water with drifting glints
  const wu = { time: { value: 0 } };
  const water = new THREE.ShaderMaterial({ uniforms: wu, fog: false, vertexShader: 'varying vec3 vP; void main(){ vec4 w = modelMatrix * vec4(position,1.0); vP = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }',
    fragmentShader: `uniform float time; varying vec3 vP; float h(vec2 p){ return fract(sin(dot(p, vec2(12.9898,78.233))) * 43758.5453); }
      void main(){ float d = length(vP.xz); vec2 c = floor(vec2(vP.x * 0.35, vP.z * 1.6 + time * 0.6));
        float g = step(0.985, h(c)) * (0.5 + 0.5 * sin(time * 3.0 + h(c + 3.1) * 40.0));
        vec3 base = mix(vec3(0.02,0.05,0.06), vec3(0.18,0.09,0.04), smoothstep(80.0, 700.0, d));
        vec3 glint = mix(vec3(1.0,0.6,0.25), vec3(0.3,0.9,0.85), h(c + 7.0)) * g * (1.0 - smoothstep(30.0, 500.0, d));
        gl_FragColor = vec4(base + glint, 1.0); }` });
  add(scene, new THREE.Mesh(new THREE.PlaneGeometry(4000, 4000), water), [0, 0, 0], [-Math.PI / 2, 0, 0]);

  // quay under the visitor, with bollards and a crane
  const concrete = tex(256, 256, (g) => { g.fillStyle = '#3b3a36'; g.fillRect(0, 0, 256, 256); for (let i = 0; i < 1500; i++) { g.fillStyle = `rgba(0,0,0,${r() * 0.25})`; g.fillRect(r() * 256, r() * 256, 2, 2); } g.strokeStyle = 'rgba(0,0,0,.4)'; g.strokeRect(0, 0, 256, 256); }, [12, 6]);
  box(scene, [90, 4, 40], [0, 2, 14], lam(0xffffff, { map: concrete }));
  box(scene, [90, 0.3, 0.4], [0, 4.15, -5.8], lam(0xc9a227));
  for (let x = -40; x <= 40; x += 10) cyl(scene, 0.35, 0.45, 0.9, [x, 4.45, -5.3], lam(0x2a2a2a), 12);
  const steel = lam(0x6b2a1c);
  for (const x of [-30, 34]) {
    box(scene, [1.2, 34, 1.2], [x - 5, 21, -2], steel); box(scene, [1.2, 34, 1.2], [x + 5, 21, -2], steel);
    box(scene, [1.2, 34, 1.2], [x - 5, 21, 10], steel); box(scene, [1.2, 34, 1.2], [x + 5, 21, 10], steel);
    box(scene, [12, 2, 70], [x, 38, -20], steel);
    sprite(scene, 0xff3020, [2, 2], [x, 39.5, -54], 0.9);
  }
  // containers stacked on the quay (doorways hang in front of them)
  const corr = (c: string) => tex(128, 64, (g) => { g.fillStyle = c; g.fillRect(0, 0, 128, 64); for (let x = 0; x < 128; x += 6) { g.fillStyle = 'rgba(0,0,0,.25)'; g.fillRect(x, 0, 2, 64); } });
  const cols = ['#24453A', '#6B1E24', '#4A4F55', '#8A3B22', '#3B3934', '#9C3A22', '#5C1512', '#1F3F5E'];
  for (let i = 0; i < 14; i++) {
    const col = i % 4, row = Math.floor(i / 4);
    box(scene, [6, 2.6, 2.5], [-30 + col * 6.2, 5.3 + row * 2.65, -3.5 + (i % 2) * 2.6], lam(0xffffff, { map: corr(cols[i % cols.length]) }));
  }

  // the tanker at the berth
  const hull = tex(512, 128, (g) => { g.fillStyle = '#141414'; g.fillRect(0, 0, 512, 128); g.fillStyle = '#4a1610'; g.fillRect(0, 100, 512, 28); for (let i = 0; i < 160; i++) { g.fillStyle = `rgba(110,50,25,${r() * 0.18})`; g.fillRect(r() * 512, r() * 100, 2, 4 + r() * 40); } });
  box(scene, [170, 11, 26], [10, 3.5, -44], lam(0xffffff, { map: hull }));
  box(scene, [150, 0.6, 22], [5, 9.3, -44], lam(0x4a3428));
  for (let x = -60; x < 60; x += 8) { box(scene, [0.6, 3, 0.6], [x, 11, -44], lam(0x8a3a2a)); cyl(scene, 0.4, 0.4, 7, [x, 10, -40], lam(0x6a3a2a), 8).rotation.x = Math.PI / 2; }
  for (let x = -66; x < 70; x += 2.2) box(scene, [0.15, 0.15, 22], [x, 9.8, -44], lam(0x6a5a4a));
  const win = tex(256, 256, (g) => { g.fillStyle = '#d8d0c0'; g.fillRect(0, 0, 256, 256); for (let y = 10; y < 250; y += 28) for (let x = 10; x < 250; x += 22) { g.fillStyle = r() < 0.6 ? '#ffd890' : '#2a2520'; g.fillRect(x, y, 14, 12); } });
  box(scene, [22, 20, 20], [78, 19, -44], new THREE.MeshBasicMaterial({ map: win, color: 0x9a8a78 }));
  cyl(scene, 2.5, 2.5, 10, [84, 33, -44], lam(0x6b1e14));
  const deckLights: number[] = []; for (let x = -70; x < 85; x += 3) deckLights.push(x, 10.2, -31.5);
  points(scene, deckLights, 0xffc47a, 1.4, 0.9);
  // a bulk carrier further along (copper)
  box(scene, [110, 12, 20], [150, 4, -120], lam(0x1d2226)); box(scene, [16, 14, 16], [195, 16, -120], new THREE.MeshBasicMaterial({ map: win, color: 0x6a6a6a }));

  // refinery: towers, lights, flare stacks, smoke
  const towers = new THREE.Group(); scene.add(towers);
  const tl: number[] = [];
  for (let i = 0; i < 70; i++) {
    const x = -260 + r() * 420, z = -170 - r() * 140, h = 15 + r() * 70, rad = 1.5 + r() * 6;
    cyl(towers, rad, rad * 1.05, h, [x, h / 2, z], lam(r() < 0.5 ? 0x34302c : 0x4a443c), 12);
    for (let y = 4; y < h; y += 6 + r() * 6) tl.push(x + (r() - 0.5) * rad * 2, y, z + rad + 0.5);
  }
  points(scene, tl, 0xffd27a, 2.4, 0.95);
  const flames: { s: THREE.Sprite; seed: number; y: number }[] = [];
  for (const [x, z, h] of [[-120, -230, 95], [-40, -260, 110], [60, -240, 85]]) {
    cyl(scene, 1.2, 1.6, h, [x, h / 2, z], lam(0x2a2622), 8);
    const s = sprite(scene, 0xff7a2a, [16, 26], [x, h + 10, z], 1); flames.push({ s, seed: x, y: h + 10 });
    sprite(scene, 0xffb050, [80, 60], [x, h + 8, z], 0.35);
    const l = new THREE.PointLight(0xff7a2a, 9000, 400, 2); l.position.set(x, h + 10, z); scene.add(l);
  }
  const smokeTex = tex(128, 128, (g) => { const gr = g.createRadialGradient(64, 64, 0, 64, 64, 64); gr.addColorStop(0, 'rgba(90,70,60,.55)'); gr.addColorStop(1, 'rgba(90,70,60,0)'); g.fillStyle = gr; g.fillRect(0, 0, 128, 128); });
  const smoke: THREE.Sprite[] = [];
  for (let i = 0; i < 26; i++) {
    const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: smokeTex, transparent: true, depthWrite: false, opacity: 0.6 }));
    s.scale.set(90, 60, 1); s.position.set(-140 + r() * 260, 110 + r() * 80, -240 - r() * 80); scene.add(s); smoke.push(s);
  }
  // the city: a ring of towers all the way round, windows lit
  const cityWin = tex(64, 256, (g) => { g.fillStyle = '#0b0d10'; g.fillRect(0, 0, 64, 256); for (let y = 4; y < 256; y += 8) for (let x = 4; x < 64; x += 8) if (r() < 0.35) { g.fillStyle = r() < 0.7 ? '#ffcf86' : '#9fe8ff'; g.fillRect(x, y, 4, 4); } });
  const cityMat = new THREE.MeshBasicMaterial({ map: cityWin, fog: true, color: 0xbbbbbb });
  const geo = new THREE.BoxGeometry(1, 1, 1); const city = new THREE.InstancedMesh(geo, cityMat, phone ? 160 : 320); const M = new THREE.Matrix4();
  for (let i = 0; i < city.count; i++) {
    const a = (i / city.count) * Math.PI * 2 + r() * 0.02, d = 520 + r() * 260, h = 30 + Math.pow(r(), 2) * 220, w = 14 + r() * 24;
    M.compose(new THREE.Vector3(Math.sin(a) * d, h / 2, -Math.cos(a) * d), new THREE.Quaternion().setFromEuler(new THREE.Euler(0, -a, 0)), new THREE.Vector3(w, h, w)); city.setMatrixAt(i, M);
  }
  scene.add(city);
  // grain terminal to the right
  for (let i = 0; i < 6; i++) cyl(scene, 6, 6, 42, [70 + (i % 3) * 13, 21, 40 + Math.floor(i / 3) * 13], lam(0x8a8378), 20);
  box(scene, [44, 6, 30], [83, 45, 46], lam(0x6a645a));
  sodium([75, 30, 30], 1500);

  const drops = rain(scene, phone ? 900 : 2200, [2, 6, 6], [60, 40, 60], 26, 0xb8c8c8, 0.35, 0.9);
  return {
    view: { mode: 'look', eye: [2, 30, 10], yaw: 0.16, pitch: -0.24, fov: 60 },
    door: [-21, 15, -4.5],
    hotspots: [
      { at: [0, 12, -36], label: 'Berth 1 · Crude oil', action: 'Commodities', note: { title: 'Berth 1 · Crude oil', body: 'Oil, copper and soybeans: when does a shock change how these markets behave? The research lives on the Commodities page.', link: 'Open Commodities' } },
      { at: [150, 12, -112], label: 'Berth 2 · Copper', action: 'Commodities', note: { title: 'Berth 2 · Copper', body: 'Copper’s supply chain and its price regimes, from the same research.', link: 'Open Commodities' } },
      { at: [-40, 70, -230], label: 'Refinery → Econometrics', action: 'Econometrics' },
      { at: [83, 52, 46], label: 'Grain terminal · Soybeans', action: 'Commodities', note: { title: 'Grain terminal · Soybeans', body: 'Soybeans and the tail risk in agricultural prices.', link: 'Open Commodities' } },
      { at: [-30, 40, -18], label: 'Crane → Maps', action: 'Maps' },
    ],
    update(t, _dt, motion) {
      wu.time.value = t;
      if (!motion) return;
      drops.update(t);
      for (const f of flames) { const k = flick(t, f.seed); f.s.scale.set(16 * k, 26 * k, 1); f.s.position.y = f.y + (k - 0.9) * 6; }
      smoke.forEach((s, i) => { s.position.x += Math.sin(t * 0.1 + i) * 0.02 + 0.03; if (s.position.x > 140) s.position.x = -140; });
    },
  };
}
