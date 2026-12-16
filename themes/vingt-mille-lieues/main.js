// Twenty thousand leagues: the site as a voyage after Jules Verne (1870).
// three.js r174: WebGPU where the browser has it, WebGL 2 otherwise (?renderer=webgl forces WebGL).
// Models are built in Blender by blender/build_models.py. Everything on screen is also in the HTML list.
import * as THREE from 'three';
import { pass, uniform, color, mix, positionWorld, mx_noise_float, float, vec3, uv, normalView, positionViewDirection, dot } from 'three/tsl';
import { bloom } from 'three/addons/tsl/display/BloomNode.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { EXHIBITS, STOPS } from './exhibits.js';
import { Ocean } from './ocean.js';
import { Sound } from './sound.js';

const $ = (id) => document.getElementById(id);
const body = document.body;
const params = new URLSearchParams(location.search);
const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
const coarse = window.matchMedia('(pointer: coarse)').matches;
const low = coarse || Math.min(innerWidth, innerHeight) < 600;
const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
const ease = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
const fmt = (m) => Math.round(m).toLocaleString('en-US');
const byId = Object.fromEntries(EXHIBITS.map((e) => [e.id, e]));
const sound = new Sound();

// ------------------------------------------------------------------ the HTML list, built first
function buildList(no3d) {
  $('log-list').innerHTML = EXHIBITS.map((e) => no3d
    ? `<li><a href="${e.href}"${e.href.startsWith('http') ? ' rel="noopener"' : ''}><span class="nm">${e.name}</span><span class="lb">${e.label}</span></a></li>`
    : `<li><button type="button" data-ex="${e.id}"><span class="nm">${e.name}</span><span class="lb">${e.label}</span></button></li>`).join('');
  if (no3d) {
    const extra = document.createElement('li');
    extra.innerHTML = '<p class="lb" style="padding:10px 0;margin:0">ngtinga at gmail dot com</p>';
    $('log-list').appendChild(extra);
  }
}
function fallback(reason) {
  console.warn('3D unavailable:', reason);
  buildList(true);
  body.className = 'no3d';
  $('fallback').hidden = false;
}

// ------------------------------------------------------------------ renderer
let renderer;
try {
  const probe = document.createElement('canvas');
  if (!navigator.gpu && !probe.getContext('webgl2')) throw new Error('neither WebGPU nor WebGL 2');
  renderer = new THREE.WebGPURenderer({ antialias: !low, forceWebGL: params.get('renderer') === 'webgl', powerPreference: 'high-performance' });
  await renderer.init();
} catch (e) {
  fallback(e.message);
  await new Promise(() => {}); // stop here: the catalogue is the page
}
const isGPU = !!renderer.backend.isWebGPUBackend;
$('engine-note').textContent = isGPU ? 'Rendered with WebGPU.' : 'Rendered with WebGL 2: WebGPU isn’t available in this browser.';
renderer.setPixelRatio(Math.min(devicePixelRatio, low ? 1.5 : 2));
renderer.setSize(innerWidth, innerHeight);
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.05;
$('stage').appendChild(renderer.domElement);
buildList(false);

const scene = new THREE.Scene();
const ROOM_FOV = coarse ? 70 : 62;
const camera = new THREE.PerspectiveCamera(ROOM_FOV, innerWidth / innerHeight, 0.05, 900);
const diveFov = () => (camera.aspect < 1 ? 52 : 40);
scene.fog = new THREE.FogExp2(0x0b4058, 0.018);
scene.background = new THREE.Color(0x0b4058);

// a gradient for reflections: the sea outside, and the warm room inside
function gradientTex(stops) {
  const c = document.createElement('canvas'); c.width = 64; c.height = 32;
  const g = c.getContext('2d'), gr = g.createLinearGradient(0, 0, 0, 32);
  stops.forEach(([o, col]) => gr.addColorStop(o, col));
  g.fillStyle = gr; g.fillRect(0, 0, 64, 32);
  const t = new THREE.CanvasTexture(c); t.mapping = THREE.EquirectangularReflectionMapping; t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
const ENV_SEA = gradientTex([[0, '#7fd0e6'], [0.45, '#1c5f78'], [1, '#02121c']]);
const ENV_ROOM = gradientTex([[0, '#fff1d0'], [0.4, '#8a6a42'], [1, '#1a0f08']]);
scene.environment = ENV_ROOM;

// post-processing: the scene, plus bloom for lamps, windows and the deep's own light
const post = new THREE.PostProcessing(renderer);
const scenePass = pass(scene, camera);
const sceneColor = scenePass.getTextureNode('output');
const bloomNode = bloom(sceneColor, low ? 0.45 : 0.6, 0.35, 0.75);
post.outputNode = sceneColor.add(bloomNode);

// ------------------------------------------------------------------ lights
const hemi = new THREE.HemisphereLight(0xffe2b8, 0x2a1408, 0.7);
scene.add(hemi);
const sun = new THREE.DirectionalLight(0xbfefff, 1.6);
sun.position.set(-20, 60, 10);
scene.add(sun);
const roomLights = [[-4.45, 1.6, -2.75], [4.45, 1.6, -2.75], [-4.45, 1.6, 2.75], [4.45, 1.6, 2.75], [0, 2.6, 0]].map(([x, y, z], i) => {
  const l = new THREE.PointLight(0xffc98a, i === 4 ? 9 : 4.5, i === 4 ? 12 : 7, 1.4);
  l.position.set(x, y, z);
  scene.add(l);
  return l;
});
const lantern = new THREE.SpotLight(0xfff0cf, 0, 140, 0.32, 0.5, 1.1);
scene.add(lantern, lantern.target);
const floatLight = new THREE.PointLight(0xffe0b0, 0, 30, 1.5);
const deepFill = new THREE.DirectionalLight(0x6aa6c4, 0);
deepFill.position.set(-30, 40, -60);
scene.add(floatLight, deepFill);

// ------------------------------------------------------------------ materials, by the names Blender gave them
const SALON = new Set();
const ROOM_MATS = ['wall', 'wood', 'wood_dark', 'carpet', 'brass', 'iron_band', 'glass', 'window_glass', 'ceiling_light', 'lamp', 'plate', 'gold', 'leather', 'paper', 'carbon',
  'copper', 'zinc', 'coral', 'urchin', 'shell', 'starfish', 'clam', 'pearl', 'chart', 'book_a', 'book_b', 'book_c'];
const grain = (a, b, s) => mix(color(a), color(b), mx_noise_float(positionWorld.mul(s)).mul(0.5).add(0.5));
// in the dark, a faint cold edge on the hull so its outline still reads against black water
const rim = uniform(0);
const rimNode = () => color(0x3f7c9a).mul(float(1).sub(dot(normalView, positionViewDirection).abs()).pow(2.5)).mul(rim);
function makeMat(name, inSalon) {
  const S = (o) => new THREE.MeshStandardNodeMaterial(o);
  let m;
  switch (name) {
    case 'iron': m = S({ color: 0x27343b, metalness: 0.65, roughness: 0.48 }); m.colorNode = grain(0x1b252b, 0x33434b, float(0.9)); break;
    case 'iron_band': m = S({ color: 0x1a2328, metalness: 0.75, roughness: 0.4 }); break;
    case 'brass': m = S({ color: 0xb7893f, metalness: 1, roughness: 0.3 }); break;
    case 'copper': m = S({ color: 0xb06a42, metalness: 1, roughness: 0.32 }); break;
    case 'plate': m = S({ color: 0xc29b55, metalness: 1, roughness: 0.28 }); break;
    case 'gold': m = S({ color: 0xffc35a, metalness: 1, roughness: 0.18 }); break;
    case 'zinc': m = S({ color: 0x9aa1a8, metalness: 0.9, roughness: 0.35 }); break;
    case 'wood': m = S({ roughness: 0.55 }); m.colorNode = grain(0x3a1a0a, 0x6b3517, vec3(0.6, 7, 0.6)); break;
    case 'wood_dark': m = S({ roughness: 0.5 }); m.colorNode = grain(0x1a0c05, 0x3a1b0b, vec3(0.6, 6, 0.6)); break;
    case 'wall': m = S({ roughness: 0.85 }); m.colorNode = grain(0x0f1f1c, 0x1d3430, float(1.3)); break;
    case 'carpet': m = S({ roughness: 1 }); m.colorNode = grain(0x3b0a0a, 0x6d1712, float(2.2)); break;
    case 'ceiling_light': m = S({ color: 0xfff1d8, roughness: 0.9 }); m.emissive = new THREE.Color(0xffd9a0); m.emissiveIntensity = 0.9; break;
    case 'lamp': m = S({ color: 0xfff1d8 }); m.emissive = new THREE.Color(0xffc879); m.emissiveIntensity = inSalon ? 7 : 4.5; break;
    case 'window_glow': m = S({ color: 0xffe0b0 }); m.emissive = new THREE.Color(0xffbe6a); m.emissiveIntensity = 3.2; break;
    case 'glass': m = S({ color: 0xd8ecf2, metalness: 0, roughness: 0.04, transparent: true, opacity: 0.1, depthWrite: false }); m.envMapIntensity = 2.5; break;
    case 'window_glass': m = S({ color: 0x9fd0e0, metalness: 0, roughness: 0.02, transparent: true, opacity: 0.05, depthWrite: false }); break;
    case 'pearl': m = new THREE.MeshPhysicalNodeMaterial({ color: 0xf4efe6, roughness: 0.12, iridescence: 1, iridescenceIOR: 1.6, sheen: 0.6 }); m.emissive = new THREE.Color(0xdfe9ff); m.emissiveIntensity = 0.35; break;
    case 'chart': m = S({ color: 0xe0d2b0, roughness: 0.9 }); break;
    case 'paper': m = S({ color: 0xe8dcc0, roughness: 0.9 }); break;
    case 'carbon': m = S({ color: 0x0a0a0a, roughness: 0.7 }); break;
    case 'leather': m = S({ color: 0x4a2410, roughness: 0.7 }); break;
    case 'coral': m = S({ color: 0xd0442e, roughness: 0.7 }); break;
    case 'urchin': m = S({ color: 0x4a1a3c, roughness: 0.55 }); break;
    case 'shell': m = S({ roughness: 0.4 }); m.colorNode = grain(0xd8b48a, 0x8a4a22, float(18)); break;
    case 'starfish': m = S({ color: 0xe0702a, roughness: 0.75 }); break;
    case 'clam': m = S({ roughness: 0.5 }); m.colorNode = grain(0xc9c0ae, 0xe9e2d2, float(6)); break;
    case 'stone': m = S({ roughness: 0.95 }); m.colorNode = grain(0x5d5a52, 0x8b867a, float(0.7)); break;
    case 'stone_dark': m = S({ roughness: 0.95 }); m.colorNode = grain(0x3c3a34, 0x5a564d, float(0.7)); break;
    case 'book_a': m = S({ color: 0x5a1410, roughness: 0.7 }); break;
    case 'book_b': m = S({ color: 0x163a26, roughness: 0.7 }); break;
    case 'book_c': m = S({ color: 0x1a2048, roughness: 0.7 }); break;
    default: m = S({ color: 0x888888 });
  }
  m.name = name;
  if (inSalon) { m.fog = false; SALON.add(m); }
  else if (name === 'iron' || name === 'iron_band') m.emissiveNode = rimNode();
  return m;
}
function applyMats(root, inSalon) {
  const cache = {};
  root.traverse((o) => {
    if (!o.isMesh) return;
    const n = (o.material && o.material.name) || 'x';
    o.material = cache[n] || (cache[n] = makeMat(n, inSalon));
    if (n === 'glass' || n === 'window_glass') o.renderOrder = 2;
  });
}

// ------------------------------------------------------------------ labels and the chart, drawn on canvas
function plateTexture(text, sub) {
  const c = document.createElement('canvas'); c.width = 512; c.height = 144;
  const g = c.getContext('2d');
  const gr = g.createLinearGradient(0, 0, 0, 144); gr.addColorStop(0, '#d9b46c'); gr.addColorStop(0.5, '#a97f39'); gr.addColorStop(1, '#7c5a25');
  g.fillStyle = gr; g.fillRect(0, 0, 512, 144);
  g.strokeStyle = 'rgba(60,40,10,.8)'; g.lineWidth = 6; g.strokeRect(10, 10, 492, 124);
  g.fillStyle = '#2b1c07'; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.font = `600 ${text.length > 14 ? 34 : 46}px "Didot","Bodoni 72","Times New Roman",serif`;
  g.fillText(text.toUpperCase(), 256, sub ? 62 : 74);
  if (sub) { g.font = 'italic 22px Georgia,serif'; g.fillText(sub, 256, 108); }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  return t;
}
function chartTexture() {
  const c = document.createElement('canvas'); c.width = 1024; c.height = 672;
  const g = c.getContext('2d');
  g.fillStyle = '#e3d3ad'; g.fillRect(0, 0, 1024, 672);
  const r = (() => { let s = 77; return () => ((s = (s * 16807) % 2147483647) / 2147483647); })();
  g.strokeStyle = 'rgba(90,60,20,.25)'; g.lineWidth = 1;
  for (let x = 0; x <= 1024; x += 64) { g.beginPath(); g.moveTo(x, 0); g.lineTo(x, 672); g.stroke(); }
  for (let y = 0; y <= 672; y += 64) { g.beginPath(); g.moveTo(0, y); g.lineTo(1024, y); g.stroke(); }
  // coastlines: random walks, filled
  g.fillStyle = '#cbb68a'; g.strokeStyle = '#5a3e17'; g.lineWidth = 2;
  for (const [cx, cy, R] of [[180, 160, 120], [820, 470, 150], [620, 120, 70]]) {
    g.beginPath();
    for (let k = 0; k <= 40; k++) { const a = (k / 40) * Math.PI * 2, rr = R * (0.7 + 0.5 * r()); g[k ? 'lineTo' : 'moveTo'](cx + rr * Math.cos(a), cy + rr * Math.sin(a) * 0.7); }
    g.closePath(); g.fill(); g.stroke();
  }
  // a compass rose and its rhumb lines
  const ox = 520, oy = 360;
  g.strokeStyle = 'rgba(120,30,20,.35)';
  for (let k = 0; k < 32; k++) { const a = (k / 32) * Math.PI * 2; g.beginPath(); g.moveTo(ox, oy); g.lineTo(ox + 1400 * Math.cos(a), oy + 1400 * Math.sin(a)); g.stroke(); }
  g.fillStyle = '#7a2116';
  for (let k = 0; k < 8; k++) { const a = (k / 8) * Math.PI * 2, L = k % 2 ? 40 : 80; g.beginPath(); g.moveTo(ox + L * Math.cos(a), oy + L * Math.sin(a)); g.lineTo(ox + 9 * Math.cos(a + 1.57), oy + 9 * Math.sin(a + 1.57)); g.lineTo(ox + 9 * Math.cos(a - 1.57), oy + 9 * Math.sin(a - 1.57)); g.fill(); }
  // the voyage, dotted
  g.setLineDash([6, 8]); g.strokeStyle = '#2b1c07'; g.lineWidth = 3; g.beginPath(); g.moveTo(60, 600);
  for (let k = 1; k <= 12; k++) g.lineTo(60 + k * 78, 600 - 380 * Math.sin(k / 12 * Math.PI) + 40 * (r() - 0.5));
  g.stroke(); g.setLineDash([]);
  g.fillStyle = '#2b1c07'; g.font = 'italic 34px Georgia,serif'; g.fillText('Maps', 40, 56);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
  return t;
}

// ------------------------------------------------------------------ load the ship
const loader = new GLTFLoader();
const load = (f) => new Promise((res, rej) => loader.load(`models/${f}`, (g) => res(g.scene), undefined, rej));
const ocean = new Ocean(scene, { low, reduce });
let salon, ship, atlantis;
const pick = [];            // meshes the pointer can select, each tagged with its exhibit
const nodes = {};           // exhibit id -> { root, anchor, target, label }
const panels = [];
let screw = null, beamNode = null, beam = null;

try {
  const begin = $('begin');
  [salon, ship, atlantis] = await Promise.all(['salon.glb', 'nautilus.glb', 'atlantis.glb'].map(load));
  begin.disabled = false; begin.textContent = 'Come aboard';
} catch (e) {
  fallback('models did not load: ' + e.message);
  await new Promise(() => {}); // stop here: the catalogue is the page
}
applyMats(salon, true);
applyMats(ship, false);
applyMats(atlantis, false);
scene.add(salon, ship);
ocean.setAtlantis(atlantis);

for (const e of EXHIBITS) {
  const root = salon.getObjectByName(e.node);
  if (!root) { console.warn('missing node', e.node); continue; }
  const anchor = salon.getObjectByName('anchor_' + e.id);
  root.traverse((o) => { if (o.isMesh) { o.userData.ex = e.id; pick.push(o); } });
  const box = new THREE.Box3().setFromObject(root);
  const target = box.getCenter(new THREE.Vector3());
  if (e.node.startsWith('case_')) target.y = box.min.y + 1.25;
  nodes[e.id] = { root, anchor, target };
  if (e.node.startsWith('case_')) {
    const mat = new THREE.MeshStandardNodeMaterial({ map: plateTexture(e.name), metalness: 0.5, roughness: 0.42 });
    mat.fog = false;
    mat.emissive = new THREE.Color(0xffd08a); mat.emissiveIntensity = 0.12;
    const lab = new THREE.Mesh(new THREE.PlaneGeometry(0.47, 0.13), mat);
    lab.position.set(0, 0.68, 0.3125);
    root.add(lab);
    lab.userData.ex = e.id; pick.push(lab);
    nodes[e.id].label = mat;
  }
}
{ // the chart on the table
  const maps = salon.getObjectByName('obj_maps');
  const m = new THREE.MeshStandardNodeMaterial({ map: chartTexture(), roughness: 0.85 }); m.fog = false;
  const sheet = new THREE.Mesh(new THREE.PlaneGeometry(1.1, 0.72), m);
  sheet.rotation.set(-Math.PI / 2, 0, 0.06); sheet.position.set(0, 0.866, 0);
  maps.add(sheet); sheet.userData.ex = 'maps'; pick.push(sheet);
}
for (const side of ['front', 'back']) for (const k of ['L', 'R']) {
  const p = salon.getObjectByName(`panel_${side}_${k}`);
  if (p) { p.userData.x0 = p.position.x; p.userData.dir = k === 'L' ? -1 : 1; panels.push(p); }
}
screw = ship.getObjectByName('screw');
beamNode = ship.getObjectByName('lantern_beam');
{ // a visible beam from the lantern
  const geo = new THREE.ConeGeometry(9, 64, 40, 1, true);
  geo.translate(0, -32, 0); geo.rotateZ(Math.PI / 2); // tip at the origin, opening along +x
  const m = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, fog: false });
  const u = (beam = { strength: uniform(0) });
  m.colorNode = color(0xfff0cf);
  // thickest, so brightest, through the middle of the cone; fading towards its edges and its far end
  const thick = dot(normalView, positionViewDirection).abs().pow(1.5);
  m.opacityNode = uv().y.pow(1.8).mul(thick).mul(u.strength).mul(0.11);
  beam.mesh = new THREE.Mesh(geo, m);
  beam.mesh.frustumCulled = false;
  scene.add(beam.mesh);
}

// specimens that float past the windows on the dive: copies of what is in the cases
const floats = {};
for (const e of EXHIBITS) {
  const spec = salon.getObjectByName('spec_' + e.id) || (e.id === 'contact' ? salon.getObjectByName('pearl') : null);
  if (!spec) continue;
  // g sets where it is and how big; inner grows it in and out; c keeps the transform the model gave it
  const g = new THREE.Group(), inner = new THREE.Group();
  const c = spec.clone(true);
  c.position.set(0, 0, 0); c.rotation.set(0, 0, 0);
  const b = new THREE.Box3().setFromObject(c), size = b.getSize(new THREE.Vector3()).length() || 0.3;
  c.position.sub(b.getCenter(new THREE.Vector3()));
  inner.add(c); g.add(inner);
  g.scale.setScalar((e.id === 'contact' ? 3.2 : 6.5) / size);
  g.visible = false;
  scene.add(g);
  floats[e.id] = g;
}

// ------------------------------------------------------------------ state
const S = {
  mode: 'title',            // title | salon | exhibit | transit | dive
  yaw: 0, pitch: -0.04,
  eye: new THREE.Vector3(0, -0.3, 2.0),
  look: new THREE.Vector3(),
  tween: null,
  panels: 0, panelsTarget: 0,
  progress: 0, target: 0, lastStop: -1, depth: 0,
  hover: null, current: null,
};
camera.position.copy(S.eye);

function lookDir(yaw, pitch) { return new THREE.Vector3(-Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), -Math.cos(yaw) * Math.cos(pitch)); }
function setFromDir(dir) { S.yaw = Math.atan2(-dir.x, -dir.z); S.pitch = Math.asin(clamp(dir.y, -1, 1)); }

// a camera move: position along a curve, gaze from one target to another
function moveCamera(points, looks, dur, done, fov) {
  const curve = new THREE.CatmullRomCurve3(points.map((p) => p.clone()));
  const t0 = performance.now(), d = reduce ? Math.min(dur, 300) : dur;
  S.tween = { curve, looks: looks.map((p) => p.clone()), t0, d, done, fov: fov || [camera.fov, camera.fov] };
}
function stepTween(now) {
  const tw = S.tween;
  const k = clamp((now - tw.t0) / tw.d, 0, 1), e = ease(k);
  camera.position.copy(tw.curve.getPoint(e));
  const L = tw.looks, seg = e * (L.length - 1), i = Math.min(L.length - 2, Math.floor(seg));
  S.look.lerpVectors(L[i], L[i + 1], seg - i);
  camera.lookAt(S.look);
  const fov = tw.fov[0] + (tw.fov[1] - tw.fov[0]) * e;
  if (Math.abs(fov - camera.fov) > 1e-3) { camera.fov = fov; camera.updateProjectionMatrix(); }
  if (k >= 1) { S.tween = null; tw.done && tw.done(); }
}

// ------------------------------------------------------------------ salon: looking, hovering, choosing
const ray = new THREE.Raycaster();
const ptr = new THREE.Vector2();
let drag = null;
const tip = document.createElement('div'); tip.className = 'tip'; tip.hidden = true; document.body.appendChild(tip);

function hit(x, y) {
  ptr.set((x / innerWidth) * 2 - 1, -(y / innerHeight) * 2 + 1);
  ray.setFromCamera(ptr, camera);
  const h = ray.intersectObjects(pick, false)[0];
  return h ? h.object.userData.ex : null;
}
function setHover(id, x, y) {
  if (S.hover === id) { if (id) Object.assign(tip.style, { left: x + 'px', top: y + 'px' }); return; }
  if (S.hover && nodes[S.hover].label) nodes[S.hover].label.emissiveIntensity = 0.12;
  S.hover = id;
  renderer.domElement.style.cursor = id ? 'pointer' : drag ? 'grabbing' : 'grab';
  if (id) {
    if (nodes[id].label) nodes[id].label.emissiveIntensity = 0.35;
    tip.textContent = byId[id].name; tip.hidden = false; Object.assign(tip.style, { left: x + 'px', top: y + 'px' });
  } else tip.hidden = true;
}

const cvs = renderer.domElement;
cvs.style.cursor = 'grab';
cvs.addEventListener('pointerdown', (e) => {
  drag = { x: e.clientX, y: e.clientY, yaw: S.yaw, pitch: S.pitch, moved: 0, startT: S.target };
  cvs.setPointerCapture(e.pointerId);
});
cvs.addEventListener('pointermove', (e) => {
  if (S.mode === 'salon' && !drag && !coarse) setHover(hit(e.clientX, e.clientY), e.clientX, e.clientY);
  if (!drag) return;
  const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
  drag.moved = Math.max(drag.moved, Math.hypot(dx, dy));
  if (S.mode === 'salon') {
    S.yaw = drag.yaw + dx * 0.004;
    S.pitch = clamp(drag.pitch + dy * 0.003, -0.55, 0.5);
  } else if (S.mode === 'dive') {
    S.target = clamp(drag.startT - dy / 140, 0, STOPS.length - 1);
  }
});
cvs.addEventListener('pointerup', (e) => {
  if (drag && drag.moved < 6 && S.mode === 'salon') { const id = hit(e.clientX, e.clientY); if (id) openExhibit(id); }
  if (drag && S.mode === 'dive') snapSoon();
  drag = null;
});
cvs.addEventListener('pointerleave', () => { if (S.mode === 'salon') setHover(null); });

// ------------------------------------------------------------------ an exhibit
function openExhibit(id) {
  const e = byId[id], n = nodes[id];
  if (!e || !n || !['salon', 'exhibit'].includes(S.mode)) return;
  setHover(null);
  body.classList.remove('list-open'); $('list-toggle').setAttribute('aria-expanded', 'false');
  S.mode = 'transit';
  const from = camera.position.clone(), fromLook = camera.position.clone().add(lookDir(S.yaw, S.pitch));
  const to = n.anchor ? n.anchor.getWorldPosition(new THREE.Vector3()) : n.target.clone().add(new THREE.Vector3(0, 0.4, 1.6));
  to.y = clamp(to.y, -1.2, 0.2);
  const mid = from.clone().lerp(to, 0.5); mid.y += 0.15;
  // aim a little to one side, so the exhibit stands clear of the card (to its right, or below on a phone)
  const dist = to.distanceTo(n.target), fwd = n.target.clone().sub(to).normalize();
  const side = new THREE.Vector3().crossVectors(fwd, camera.up).normalize();
  S.exLook = innerWidth > 760 ? n.target.clone().addScaledVector(side, dist * 0.24) : n.target.clone().addScaledVector(camera.up, -dist * 0.2);
  moveCamera([from, mid, to], [fromLook, S.exLook], 1300, () => { S.mode = 'exhibit'; });
  S.current = id;
  $('ex-kicker').textContent = e.kicker;
  $('ex-title').textContent = e.name;
  $('ex-label').textContent = e.label;
  $('ex-line').textContent = e.line;
  const media = $('ex-media'); media.innerHTML = '';
  if (e.contact) media.innerHTML = '<p class="plain">ngtinga at gmail dot com</p>';
  if (e.smile) media.innerHTML = '<img src="/img/smile.jpg" alt="Naomi Luna-Tinga, smiling" width="600" height="514" loading="lazy">';
  if (e.photo) showPhoto(media);
  if (e.id === 'radio') sound.organ();
  const go = $('ex-go');
  go.href = e.href; go.textContent = e.go || `Open ${e.name}`;
  if (e.href.startsWith('http')) go.rel = 'noopener'; else go.removeAttribute('rel');
  $('exhibit').hidden = false;
  $('salon-hud').hidden = true;
  $('exhibit').focus({ preventScroll: true });
}
let photos = null;
function showPhoto(media) {
  const put = () => {
    if (!photos || !photos.length) return;
    const p = photos[Math.floor(Math.random() * photos.length)], im = p.z || p.c || p.n;
    media.innerHTML = `<img src="${im[0]}" width="${im[1]}" height="${im[2]}" alt="${(p.alt || 'A photograph from the 35mm album').replace(/"/g, '&quot;')}" loading="lazy"><p class="cap"><a href="${p.page}" rel="noopener">This photo on Flickr</a></p>`;
  };
  if (photos) put();
  else fetch('/film/shuffle.json').then((r) => r.json()).then((d) => { photos = d.photos || []; put(); }).catch(() => {});
}
function closeExhibit() {
  if (S.mode !== 'exhibit' && S.mode !== 'transit') return;
  const id = S.current;
  $('exhibit').hidden = true;
  S.mode = 'transit';
  const from = camera.position.clone();
  const dir = nodes[id].target.clone().sub(S.eye).normalize();
  setFromDir(dir); S.pitch = clamp(S.pitch, -0.4, 0.3);
  moveCamera([from, S.eye], [S.exLook || nodes[id].target, S.eye.clone().add(lookDir(S.yaw, S.pitch))], 1000, () => {
    S.mode = 'salon'; $('salon-hud').hidden = false;
    const b = document.querySelector(`#log-list [data-ex="${id}"]`);
    (body.classList.contains('list-open') && b ? b : $('panels')).focus({ preventScroll: true });
  });
}
$('ex-close').addEventListener('click', closeExhibit);

// ------------------------------------------------------------------ the panels, and the dive
function setPanels(open) {
  S.panelsTarget = open ? 1 : 0;
  $('panels').textContent = open ? 'Descend' : 'Open the panels';
  $('salon-hint').textContent = open ? 'The sea is outside. Descend when you’re ready.' : 'Drag to look around. Select a case, or use the list.';
}
$('panels').addEventListener('click', () => {
  if (S.panelsTarget < 1) { setPanels(true); sound.bubble(); return; }
  startDive();
});

// the camera on the dive: off the port beam, the bow to the left and its lantern lighting the way.
// On a tall screen it moves ahead of the bow so the ship is seen end-on and fits. Over the last
// sounding it comes down towards the floor.
const P_WIDE = { pos: [18, 7, -66], look: [16, -1, 0] };
const P_TALL = { pos: [84, 7, -38], look: [32, -1, 0] };
const DOWN = [-9, -6];
const F_WIDE = { pos: [28, -5, -70], look: [35, -21, 0] };
const F_TALL = { pos: [88, -3, -42], look: [36, -20, 2] };
const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _c = new THREE.Vector3(), _d = new THREE.Vector3();
const lerp3 = (A, B, k, out) => out.set(A[0] + (B[0] - A[0]) * k, A[1] + (B[1] - A[1]) * k, A[2] + (B[2] - A[2]) * k);
const tallness = () => clamp((1.3 - camera.aspect) / 0.75, 0, 1);
function divePose(progress, pos, look) {
  const n = STOPS.length - 1, f = progress / n, tall = tallness();
  const floor = ease(clamp(progress - (n - 1), 0, 1));
  lerp3(P_WIDE.pos, P_TALL.pos, tall, _c); _c.y += DOWN[0] * f;
  lerp3(P_WIDE.look, P_TALL.look, tall, _d); _d.y += DOWN[1] * f;
  lerp3(F_WIDE.pos, F_TALL.pos, tall, _a); lerp3(F_WIDE.look, F_TALL.look, tall, _b);
  pos.copy(_c).lerp(_a, floor);
  if (!reduce) { const w = performance.now() / 1000; pos.x += 1.6 * Math.sin(w / 7); pos.y += 0.8 * Math.sin(w / 5); }
  if (look) look.copy(_d).lerp(_b, floor);
  return pos;
}

function startDive(atStop = 0) {
  if (S.mode !== 'salon') return;
  S.mode = 'transit';
  $('salon-hud').hidden = true; setHover(null);
  body.classList.remove('list-open');
  const from = camera.position.clone();
  const inWin = new THREE.Vector3(0, 0.6, -2.2), outWin = new THREE.Vector3(0, 0.9, -8);
  S.progress = S.target = atStop;
  const end = new THREE.Vector3(), endLook = new THREE.Vector3();
  divePose(atStop, end, endLook);
  // out through the window, then turn round to see the ship
  const back = new THREE.Vector3(-4, 3, -30);
  moveCamera([from, inWin, outWin, back, end],
    [from.clone().add(lookDir(S.yaw, S.pitch)), new THREE.Vector3(0, 0.6, -20), new THREE.Vector3(-2, 0, -45), new THREE.Vector3(0, 0, 0), endLook],
    5600, () => { S.mode = 'dive'; body.className = 'state-dive'; $('dive-hud').hidden = false; S.lastStop = -1; $('dive-hud').focus({ preventScroll: true }); },
    [camera.fov, diveFov()]);
}
function surface() {
  if (S.mode !== 'dive') return;
  S.mode = 'transit';
  $('dive-hud').hidden = true;
  $('log-line').classList.remove('on');
  const from = camera.position.clone(), fromLook = new THREE.Vector3();
  divePose(S.progress, new THREE.Vector3(), fromLook);
  S.target = S.progress = 0;
  moveCamera([from, new THREE.Vector3(-4, 3, -30), new THREE.Vector3(0, 0.9, -8), new THREE.Vector3(0, 0.6, -2.2), S.eye],
    [fromLook, new THREE.Vector3(0, 0, 0), new THREE.Vector3(0, 0.6, 0), new THREE.Vector3(0, -0.2, 3), S.eye.clone().add(lookDir(0, -0.04))],
    4400, () => { S.yaw = 0; S.pitch = -0.04; S.mode = 'salon'; body.className = 'state-salon'; $('salon-hud').hidden = false; $('panels').focus({ preventScroll: true }); },
    [camera.fov, ROOM_FOV]);
}
$('surface').addEventListener('click', surface);

// the depth gauge: one button per sounding
$('stops').innerHTML = STOPS.map((s, i) => `<li><button type="button" data-stop="${i}"><span>${s.exhibit ? s.exhibit.name : 'Surface'}</span><span class="m">${fmt(s.depth)} m</span></button></li>`).join('');
$('stops').addEventListener('click', (e) => { const b = e.target.closest('[data-stop]'); if (b) { S.target = +b.dataset.stop; } });
$('step-up').addEventListener('click', () => { S.target = clamp(Math.ceil(S.target - 0.01) - 1, 0, STOPS.length - 1); });
$('step-down').addEventListener('click', () => { S.target = clamp(Math.floor(S.target + 0.01) + 1, 0, STOPS.length - 1); });

let snapT = null;
function snapSoon() { clearTimeout(snapT); snapT = setTimeout(() => { S.target = Math.round(S.target); }, 500); }
window.addEventListener('wheel', (e) => {
  if (S.mode !== 'dive') return;
  e.preventDefault();
  S.target = clamp(S.target + (e.deltaMode === 1 ? e.deltaY * 16 : e.deltaY) / 380, 0, STOPS.length - 1);
  snapSoon();
}, { passive: false });

function depthAt(p) {
  const i = Math.floor(p), f = p - i;
  if (i >= STOPS.length - 1) return STOPS[STOPS.length - 1].depth;
  return STOPS[i].depth + (STOPS[i + 1].depth - STOPS[i].depth) * f;
}
function showStop(i) {
  const s = STOPS[i], e = s.exhibit;
  $('ll-depth').textContent = i === 0 ? 'Surface · 0 m' : `${fmt(s.depth)} m · ${e.name}`;
  $('ll-text').textContent = s.line;
  const go = $('ll-go');
  if (e) { go.hidden = false; go.href = e.href; go.textContent = e.go || `Open ${e.name}`; if (e.href.startsWith('http')) go.rel = 'noopener'; else go.removeAttribute('rel'); }
  else go.hidden = true;
  $('ll-plain').hidden = !(e && e.contact);
  $('ll-plain').textContent = e && e.contact ? 'ngtinga at gmail dot com' : '';
  $('dive-hint').textContent = coarse
    ? (i === 0 ? 'Swipe up to descend' : i === STOPS.length - 1 ? 'The sea floor' : 'Swipe to move between soundings')
    : (i === 0 ? 'Scroll, or press ↓, to descend' : i === STOPS.length - 1 ? 'The sea floor. Press ↑ to rise, or go back to the salon.' : '↑ ↓ to move between soundings');
  $('step-up').disabled = i === 0; $('step-down').disabled = i === STOPS.length - 1;
  document.querySelectorAll('#stops button').forEach((b, k) => { if (k === i) b.setAttribute('aria-current', 'step'); else b.removeAttribute('aria-current'); });
  sound.ping();
}

// ------------------------------------------------------------------ keyboard
window.addEventListener('keydown', (e) => {
  const inField = e.target.closest && e.target.closest('input, select, textarea');
  if (inField) return;
  if (e.key === 'Escape') {
    if (body.classList.contains('list-open')) { toggleList(false); return; }
    if (S.mode === 'exhibit') { closeExhibit(); return; }
  }
  if (S.mode === 'salon' && !e.target.closest('button, a')) {
    const k = { ArrowLeft: [0.12, 0], ArrowRight: [-0.12, 0], ArrowUp: [0, 0.08], ArrowDown: [0, -0.08] }[e.key];
    if (k) { e.preventDefault(); S.yaw += k[0]; S.pitch = clamp(S.pitch + k[1], -0.55, 0.5); }
  }
  if (S.mode === 'dive') {
    const n = STOPS.length - 1;
    if (['ArrowDown', 'PageDown', ' '].includes(e.key) && !(e.key === ' ' && e.target.closest('button, a'))) { e.preventDefault(); S.target = clamp(Math.floor(S.target + 0.01) + 1, 0, n); }
    if (['ArrowUp', 'PageUp'].includes(e.key)) { e.preventDefault(); S.target = clamp(Math.ceil(S.target - 0.01) - 1, 0, n); }
    if (e.key === 'Home') { e.preventDefault(); S.target = 0; }
    if (e.key === 'End') { e.preventDefault(); S.target = n; }
  }
});

// ------------------------------------------------------------------ the list of exhibits
function toggleList(open) {
  body.classList.toggle('list-open', open);
  $('list-toggle').setAttribute('aria-expanded', String(open));
  if (open) $('log').focus({ preventScroll: true }); else $('list-toggle').focus({ preventScroll: true });
}
$('list-toggle').addEventListener('click', () => toggleList(!body.classList.contains('list-open')));
$('log-close').addEventListener('click', () => toggleList(false));
$('log-list').addEventListener('click', (e) => {
  const b = e.target.closest('[data-ex]'); if (!b) return;
  if (S.mode === 'dive') { S.target = STOPS.findIndex((s) => s.id === b.dataset.ex); body.classList.remove('list-open'); return; }
  openExhibit(b.dataset.ex);
});
document.querySelector('.skip').addEventListener('click', (e) => { e.preventDefault(); if (S.mode !== 'title') toggleList(true); });

// ------------------------------------------------------------------ title, sound
$('begin').addEventListener('click', () => {
  body.className = 'state-salon';
  S.mode = 'salon';
  $('salon-hud').hidden = false;
  setTimeout(() => $('panels').focus({ preventScroll: true }), 50);
});
$('sound').addEventListener('click', async () => {
  const on = !sound.on;
  if (on) await sound.enable(); else sound.disable();
  $('sound').setAttribute('aria-pressed', String(on));
  $('sound').textContent = on ? 'Sound on' : 'Sound off';
});
// deep links for testing and sharing: ?at=salon | ?at=dive&stop=N
if (params.get('at')) {
  body.className = 'state-salon'; S.mode = 'salon'; $('salon-hud').hidden = false;
  if (params.get('at') === 'dive') { setPanels(true); S.panels = 1; const st = clamp(+params.get('stop') || 0, 0, STOPS.length - 1); startDive(st); if (params.get('instant')) { S.tween.d = 1; } }
}

// ------------------------------------------------------------------ the frame
const clock = new THREE.Clock();
const seaTop = new THREE.Color(0x0e5a74), seaMid = new THREE.Color(0x05283a), seaDeep = new THREE.Color(0x010a12), seaAbyss = new THREE.Color(0x000306);
const tmpC = new THREE.Color(), tmpV = new THREE.Vector3(), tmpV2 = new THREE.Vector3();
let prevDepth = 0, frames = 0, slowFrames = 0, lowered = false;

function seaColor(d, out) {
  if (d < 300) return out.copy(seaTop).lerp(seaMid, d / 300);
  if (d < 1500) return out.copy(seaMid).lerp(seaDeep, (d - 300) / 1200);
  return out.copy(seaDeep).lerp(seaAbyss, clamp((d - 1500) / 3000, 0, 1));
}

renderer.setAnimationLoop(() => {
  const dt = Math.min(clock.getDelta(), 0.1), t = clock.elapsedTime, now = performance.now();
  // keep frame time in check on slow machines
  frames++; if (dt > 0.034) slowFrames++;
  if (!lowered && frames === 180 && slowFrames > 90) { lowered = true; renderer.setPixelRatio(1); bloomNode.strength.value = 0.35; }

  const inside = ['title', 'salon', 'exhibit'].includes(S.mode) || (S.mode === 'transit' && camera.position.z > -3.9 && Math.abs(camera.position.x) < 5);
  // panels
  S.panels += (S.panelsTarget - S.panels) * (1 - Math.exp(-dt * (reduce ? 12 : 1.4)));
  panels.forEach((p) => { p.position.x = p.userData.x0 + p.userData.dir * 1.95 * S.panels; });

  // the dive
  if (S.mode === 'dive') {
    S.progress += (S.target - S.progress) * (1 - Math.exp(-dt * (reduce ? 10 : 2.6)));
    if (Math.abs(S.target - S.progress) < 0.002) S.progress = S.target;
    divePose(S.progress, camera.position, tmpV);
    camera.lookAt(tmpV);
    const near = Math.round(S.progress);
    const on = Math.abs(S.progress - near) < 0.3;
    if (on && near !== S.lastStop) { S.lastStop = near; showStop(near); }
    $('log-line').classList.toggle('on', on);
  } else if (S.tween) {
    stepTween(now);
  } else if (S.mode === 'salon' || S.mode === 'title') {
    const sway = reduce ? 0 : 0.015 * Math.sin(t * 0.4);
    camera.position.copy(S.eye);
    camera.lookAt(tmpV.copy(S.eye).add(lookDir(S.yaw + sway, S.pitch)));
  }
  S.depth = S.mode === 'dive' || S.mode === 'transit' ? depthAt(S.progress) : 0;
  const depth = S.depth + 18; // the salon sits about 18 m down
  const rise = (depth - prevDepth) * 0.045; prevDepth = depth;
  $('depth-n').textContent = fmt(S.depth);
  if (sound.on) sound.setDepth(S.depth);

  // what is visible
  salon.visible = inside;
  ship.visible = !inside;
  roomLights.forEach((l, i) => { l.intensity = inside ? (i === 4 ? 9 : 4.5) : 0; });
  scene.environment = inside ? ENV_ROOM : ENV_SEA;
  scene.environmentIntensity = inside ? 0.8 : 0.06 + 0.9 * Math.exp(-depth / 400);
  seaColor(depth, tmpC);
  scene.background.copy(tmpC);
  scene.fog.color.copy(tmpC);
  scene.fog.density = inside ? 0.016 : 0.0062 + 0.002 * clamp(depth / 3000, 0, 1);
  hemi.color.set(inside ? 0xffe2b8 : 0x6fc3dc); hemi.groundColor.set(inside ? 0x2a1408 : 0x02080c);
  hemi.intensity = inside ? 0.7 : 0.15 + 1.2 * Math.exp(-depth / 160);
  sun.intensity = inside ? 0.25 : 1.8 * Math.exp(-depth / 120);
  // in the dark, a faint cold light keeps the hull's outline
  deepFill.intensity = inside ? 0 : 2.4 * clamp((depth - 150) / 600, 0, 1);
  rim.value = inside ? 0 : 0.9 * clamp((depth - 150) / 900, 0, 1);

  // the ship: a slow bob and a turning screw; the lantern comes on as the light goes
  if (!inside) {
    ship.position.y = reduce ? 0 : 0.25 * Math.sin(t * 0.5);
    ship.rotation.z = -0.04 - 0.05 * clamp(S.depth / 6000, 0, 1);
    if (screw) screw.rotation.x += dt * 3;
    const lamp = clamp((depth - 60) / 300, 0, 1);
    beamNode.getWorldPosition(tmpV);
    lantern.position.copy(tmpV);
    // ahead and a little down; on the floor, down onto the ruins
    const fl = clamp(S.progress - (STOPS.length - 2), 0, 1);
    lantern.target.position.copy(tmpV2.set(tmpV.x + 60 - 22 * fl, tmpV.y - 8 - 16 * fl, tmpV.z));
    lantern.intensity = 4200 * lamp * (1 - 0.4 * fl);
    beam.mesh.position.copy(tmpV);
    beam.mesh.lookAt(lantern.target.position); beam.mesh.rotateY(-Math.PI / 2);
    beam.strength.value = lamp;
    beam.mesh.visible = lamp > 0.01;
  } else { lantern.intensity = 0; beam.mesh.visible = false; }

  // a specimen floats past at each sounding
  const near = S.mode === 'dive' ? Math.round(S.progress) : -1;
  let anyFloat = false;
  for (const [id, g] of Object.entries(floats)) {
    const i = STOPS.findIndex((s) => s.id === id);
    const k = S.mode === 'dive' ? 1 - clamp(Math.abs(S.progress - i) / 0.6, 0, 1) : 0;
    g.visible = k > 0.01;
    if (!g.visible) continue;
    anyFloat = true;
    // ahead of the bow, in the lantern's light, drifting up past the ship as it descends
    const tall = tallness();
    if (id === 'contact') g.position.set(39, -23.6, -3);  // the pearl, lying in the ruins
    else g.position.set(34 + 15 * tall, 3 + 4 * tall + (S.progress - i) * 12, -22 + 19 * tall);
    g.rotation.y = t * (reduce ? 0.05 : 0.35);
    g.children[0].scale.setScalar(Math.max(0.001, ease(k)));  // the inner group
    floatLight.position.copy(g.position).add(new THREE.Vector3(-4, 5, -6));
    floatLight.intensity = (id === 'contact' ? 40 : 260) * k;
  }
  if (!anyFloat) floatLight.intensity = 0;

  ocean.update(dt, t, depth, camera.position, inside ? 0 : rise, inside);
  post.render();
});

window.addEventListener('resize', () => {
  camera.aspect = innerWidth / innerHeight;
  if (S.mode === 'dive') camera.fov = diveFov();
  camera.updateProjectionMatrix();
  renderer.setSize(innerWidth, innerHeight);
});
window.__voyage = { S, STOPS, renderer, isGPU, scene, camera };
