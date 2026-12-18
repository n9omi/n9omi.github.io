import * as THREE from "three";
import { RoomEnvironment } from "three/addons/environments/RoomEnvironment.js";
import { SparkRenderer, SplatMesh } from "@sparkjsdev/spark";
import deskUrl from "../assets/window/desk-layer.webp";
import deskDepthUrl from "../assets/window/desk-depth.png";
import roomUrl from "../assets/window/room-layer.webp";
import roomDepthUrl from "../assets/window/room-depth.png";
import glassUrl from "../assets/window/glass-mask.webp";
import spzUrl from "../assets/window/window.spz?url";
import { FRAME, ROOM_IMG, DESK_Z, ROOM_Z, GLASS_Z, SCREEN, PANES, VIEW, WIN_HOTSPOTS, PILLS, LAMP, type Rect } from "./data";
import type { PoseName, RoomView } from "../room";

// The window room: Naomi's desk in front of her big rainy window, drawn with
// three.js. The desk and the room are her two pictures laid on meshes shaped
// by estimated depth; the city outside is a Gaussian splat (window.spz) built
// from the same picture. The CRT directory and every object stay real DOM
// controls, positioned from the 3D scene each frame.

const { W, H, F, CX, CY } = FRAME;
const GLYPHS = "0123456789ΣΔΛΞΠΦΨΩαβγδεζηθλμξπρστφψω∂∫∑∏√∞≈≠±×÷∇∈∀∃¬<>=+:*|ABCDEFHKLMNRTXZ";

type Depth = { data: Uint8Array; w: number; h: number };
type Pose = { pos: THREE.Vector3; rect: Rect };

function loadImage(src: string) {
  return new Promise<HTMLImageElement>((ok, fail) => {
    const i = new Image();
    i.decoding = "async";
    i.onload = () => ok(i);
    i.onerror = () => fail(new Error("image " + src));
    i.src = src;
  });
}

async function loadDepth(src: string): Promise<Depth> {
  const img = await loadImage(src);
  const c = document.createElement("canvas");
  c.width = img.naturalWidth; c.height = img.naturalHeight;
  const g = c.getContext("2d", { willReadFrequently: true })!;
  g.drawImage(img, 0, 0);
  const px = g.getImageData(0, 0, c.width, c.height).data;
  const data = new Uint8Array(c.width * c.height);
  for (let i = 0; i < data.length; i++) data[i] = px[i * 4];
  return { data, w: c.width, h: c.height };
}

function sample(d: Depth, u: number, v: number) {
  const x = Math.min(d.w - 1, Math.max(0, u * (d.w - 1)));
  const y = Math.min(d.h - 1, Math.max(0, v * (d.h - 1)));
  const x0 = Math.floor(x), y0 = Math.floor(y), x1 = Math.min(d.w - 1, x0 + 1), y1 = Math.min(d.h - 1, y0 + 1);
  const fx = x - x0, fy = y - y0;
  const a = d.data[y0 * d.w + x0], b = d.data[y0 * d.w + x1], c = d.data[y1 * d.w + x0], e = d.data[y1 * d.w + x1];
  return ((a * (1 - fx) + b * fx) * (1 - fy) + (c * (1 - fx) + e * fx) * fy) / 255;
}

const toZ = (v: number, [lo, hi]: [number, number]) => 1 / (1 / hi + v * (1 / lo - 1 / hi));
const unproject = (fx: number, fy: number, z: number, out = new THREE.Vector3()) =>
  out.set(((fx - CX) / F) * z, (-(fy - CY) / F) * z, -z);
const roomToFrame = (rx: number, ry: number): [number, number] =>
  [(rx - ROOM_IMG.RX0) * ROOM_IMG.S + ROOM_IMG.FX0, (ry - ROOM_IMG.RY0) * ROOM_IMG.S + ROOM_IMG.FY0];
const frameToRoom = (fx: number, fy: number): [number, number] =>
  [(fx - ROOM_IMG.FX0) / ROOM_IMG.S + ROOM_IMG.RX0, (fy - ROOM_IMG.FY0) / ROOM_IMG.S + ROOM_IMG.RY0];

function gridMesh(tex: THREE.Texture, depth: Depth, imgW: number, imgH: number,
  toFrame: (sx: number, sy: number) => [number, number], zr: [number, number]) {
  const { w: gw, h: gh } = depth;
  const pos = new Float32Array(gw * gh * 3), uv = new Float32Array(gw * gh * 2);
  const v3 = new THREE.Vector3();
  for (let j = 0; j < gh; j++) for (let i = 0; i < gw; i++) {
    const k = j * gw + i;
    const sx = (i / (gw - 1)) * imgW, sy = (j / (gh - 1)) * imgH;
    const z = toZ(depth.data[k] / 255, zr);
    const [fx, fy] = toFrame(sx, sy);
    unproject(fx, fy, z, v3);
    pos.set([v3.x, v3.y, v3.z], k * 3);
    uv.set([i / (gw - 1), 1 - j / (gh - 1)], k * 2);
  }
  const idx: number[] = [];
  for (let j = 0; j < gh - 1; j++) for (let i = 0; i < gw - 1; i++) {
    const a = j * gw + i, b = a + 1, c = a + gw, d = c + 1;
    idx.push(a, c, b, b, c, d);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.BufferAttribute(pos, 3));
  g.setAttribute("uv", new THREE.BufferAttribute(uv, 2));
  g.setIndex(idx);
  const m = new THREE.MeshBasicMaterial({ map: tex, alphaToCoverage: true, alphaTest: 0.04 });
  return new THREE.Mesh(g, m);
}

function glyphAtlas(cell: number) {
  const list = [...GLYPHS];
  const c = document.createElement("canvas");
  c.width = cell * list.length; c.height = cell;
  const g = c.getContext("2d")!;
  g.fillStyle = "#000"; g.fillRect(0, 0, c.width, c.height);
  g.fillStyle = "#fff";
  g.font = `${Math.round(cell * 0.82)}px "DejaVu Sans Mono", monospace`;
  g.textAlign = "center"; g.textBaseline = "middle";
  list.forEach((ch, i) => {
    g.save();
    g.translate(i * cell + cell / 2, cell / 2);
    if ((i * 7919) % 100 < 35) g.scale(-1, 1);
    g.fillText(ch, 0, 0);
    g.restore();
  });
  const t = new THREE.CanvasTexture(c);
  t.minFilter = THREE.LinearFilter;
  t.generateMipmaps = false;
  return { tex: t, count: list.length };
}

/** CSS matrix3d that maps a w×h box onto the quad p0..p3 (TL, TR, BR, BL). */
function quadMatrix(w: number, h: number, p: [number, number][]) {
  const [[x0, y0], [x1, y1], [x2, y2], [x3, y3]] = p;
  const dx1 = x1 - x2, dx2 = x3 - x2, dy1 = y1 - y2, dy2 = y3 - y2;
  const sx = x0 - x1 + x2 - x3, sy = y0 - y1 + y2 - y3;
  const det = dx1 * dy2 - dx2 * dy1;
  const g = (sx * dy2 - dx2 * sy) / det, hh = (dx1 * sy - sx * dy1) / det;
  const a = x1 - x0 + g * x1, b = x3 - x0 + hh * x3, c = x0;
  const d = y1 - y0 + g * y1, e = y3 - y0 + hh * y3, f = y0;
  const m = [a / w, d / w, 0, g / w, b / h, e / h, 0, hh / h, 0, 0, 1, 0, c, f, 0, 1];
  return `matrix3d(${m.map((v) => +v.toFixed(8)).join(",")})`;
}

const ease = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
const lerpRect = (a: Rect, b: Rect, t: number): Rect =>
  ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t, w: a.w + (b.w - a.w) * t, h: a.h + (b.h - a.h) * t });

export type WindowRoomOptions = {
  stage: HTMLElement;
  host: HTMLElement;        // overlay for DOM controls
  canvas: HTMLCanvasElement;
  dir: HTMLElement;         // the directory element (moved onto the CRT in desk mode)
  reduced: () => boolean;
  narrow: () => boolean;    // phone crop
  deskMode: () => boolean;  // directory on the CRT (vs below the strip)
  onLost: () => void;
};

export class WindowRoom implements RoomView {
  kind = "window" as const;
  bookCover = false;
  private o: WindowRoomOptions;
  private renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private camera: THREE.PerspectiveCamera;
  private deskDepth!: Depth;
  private roomDepth!: Depth;
  private fxMat!: THREE.ShaderMaterial;
  private tintMat!: THREE.ShaderMaterial;
  private hot: { el: HTMLElement; corners: THREE.Vector3[]; min: number }[] = [];
  private screen3: THREE.Vector3[] = [];
  private poses = new Map<PoseName, Pose>();
  private current: PoseName = "rest";
  private pose: Pose = { pos: new THREE.Vector3(), rect: { ...VIEW.rest } };
  private anim: { from: Pose; path: Pose[]; t0: number; ms: number; done: () => void } | null = null;
  private parallax = new THREE.Vector2();
  private parallaxTarget = new THREE.Vector2();
  private raf = 0;
  private active = true;
  private moving = true;
  private rain = 0; private rainTarget = 0;
  private clock = new THREE.Timer();
  private time = 0;
  private dirty = true;
  private cw = 1; private ch = 1;
  private tmp = new THREE.Vector3();
  private slow = 0;
  private dprCap = 1.5;

  constructor(o: WindowRoomOptions) {
    this.o = o;
    const gl = o.canvas.getContext("webgl2", { antialias: true, alpha: false, powerPreference: "high-performance" });
    if (!gl) throw new Error("no webgl2");
    this.renderer = new THREE.WebGLRenderer({ canvas: o.canvas, context: gl, antialias: true });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.NoToneMapping;
    this.renderer.setClearColor(0x000000, 1);
    const vfov = (2 * Math.atan(H / 2 / F) * 180) / Math.PI;
    this.camera = new THREE.PerspectiveCamera(vfov, W / H, 0.03, 3000);
    o.canvas.addEventListener("webglcontextlost", (e) => { e.preventDefault(); this.stop(); o.onLost(); });
    addEventListener("pointermove", (e) => this.onPointer(e));
    document.addEventListener("visibilitychange", () => this.loop());
  }

  async load() {
    const tl = new THREE.TextureLoader();
    const tex = (u: string) => tl.loadAsync(u).then((t) => {
      t.colorSpace = THREE.SRGBColorSpace;
      t.anisotropy = Math.min(8, this.renderer.capabilities.getMaxAnisotropy());
      return t;
    });
    const [deskTex, roomTex, glassTex, dd, rd] = await Promise.all([
      tex(deskUrl), tex(roomUrl), tl.loadAsync(glassUrl), loadDepth(deskDepthUrl), loadDepth(roomDepthUrl),
      document.fonts.ready,
    ]);
    this.deskDepth = dd; this.roomDepth = rd;

    // Room behind, desk in front.
    const room = gridMesh(roomTex, rd, ROOM_IMG.W, ROOM_IMG.H, roomToFrame, ROOM_Z);
    const desk = gridMesh(deskTex, dd, W, H, (x, y) => [x, y], DESK_Z);
    desk.renderOrder = 2;
    this.scene.add(room, desk);

    // The city outside: a Gaussian splat.
    const spark = new SparkRenderer({ renderer: this.renderer });
    this.scene.add(spark);
    const city = new SplatMesh({ url: spzUrl });
    this.scene.add(city);

    this.buildGlass(glassTex);
    this.buildHotspots();
    this.buildPills();
    this.screen3 = SCREEN.map(([x, y]) => unproject(x, y, this.deskZ(x, y) - 0.004));
    this.buildPoses();
    await city.initialized;
    this.relayout();
    this.render();
  }

  private deskZ(fx: number, fy: number) { return toZ(sample(this.deskDepth, fx / W, fy / H), DESK_Z); }
  private roomZ(fx: number, fy: number) {
    const [rx, ry] = frameToRoom(fx, fy);
    return toZ(sample(this.roomDepth, rx / ROOM_IMG.W, ry / ROOM_IMG.H), ROOM_Z);
  }

  private buildGlass(maskTex: THREE.Texture) {
    const { x, y, w, h } = PANES;
    const corners = [[x, y], [x + w, y], [x + w, y + h], [x, y + h]].map(([rx, ry]) => {
      const [fx, fy] = roomToFrame(rx, ry);
      return unproject(fx, fy, GLASS_Z - 0.03);
    });
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(new Float32Array(corners.flatMap((v) => [v.x, v.y, v.z])), 3));
    g.setAttribute("uv", new THREE.BufferAttribute(new Float32Array([
      x / ROOM_IMG.W, 1 - y / ROOM_IMG.H, (x + w) / ROOM_IMG.W, 1 - y / ROOM_IMG.H,
      (x + w) / ROOM_IMG.W, 1 - (y + h) / ROOM_IMG.H, x / ROOM_IMG.W, 1 - (y + h) / ROOM_IMG.H]), 2));
    g.setAttribute("aLocal", new THREE.BufferAttribute(new Float32Array([0, 0, 1, 0, 1, 1, 0, 1]), 2));
    g.setIndex([0, 3, 1, 1, 3, 2]);
    const atlas = glyphAtlas(48);
    const vert = `attribute vec2 aLocal; varying vec2 vMask; varying vec2 vLocal;
      void main(){ vMask = uv; vLocal = aLocal; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`;
    this.tintMat = new THREE.ShaderMaterial({
      uniforms: { uMask: { value: maskTex }, uRed: { value: 0 } },
      vertexShader: vert,
      fragmentShader: `uniform sampler2D uMask; uniform float uRed; varying vec2 vMask; varying vec2 vLocal;
        void main(){ float m = texture2D(uMask, vMask).a; gl_FragColor = vec4(0.0, 0.045, 0.02, 0.62 * uRed * m); }`,
      transparent: true, depthWrite: false,
    });
    this.fxMat = new THREE.ShaderMaterial({
      uniforms: {
        uMask: { value: maskTex }, uGlyphs: { value: atlas.tex }, uCount: { value: atlas.count },
        uTime: { value: 0 }, uRed: { value: 0 }, uCells: { value: new THREE.Vector2(68, 46) },
      },
      vertexShader: vert,
      fragmentShader: `
        uniform sampler2D uMask; uniform sampler2D uGlyphs; uniform float uCount, uTime, uRed; uniform vec2 uCells;
        varying vec2 vMask; varying vec2 vLocal;
        float hash(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
        void main(){
          float m = texture2D(uMask, vMask).a;
          if (m < 0.02) discard;
          // Rain running down the glass.
          vec2 p = vLocal * vec2(170.0, 1.0);
          float col = floor(p.x);
          float r = hash(vec2(col, 7.0));
          float y = fract(vLocal.y - uTime * (0.05 + r * 0.16) + r * 17.0);
          float drop = smoothstep(0.0, 0.012, y) * (1.0 - smoothstep(0.012, 0.09 + r * 0.16, y));
          float lane = 1.0 - smoothstep(0.08, 0.28, abs(fract(p.x) - 0.5));
          vec3 c = vec3(0.55, 0.82, 0.88) * drop * lane * step(0.62, r) * 0.32;
          // Code rain, red capsule.
          if (uRed > 0.001) {
            vec2 cell = floor(vLocal * uCells);
            float cr = hash(vec2(cell.x, 3.0));
            float head = fract(uTime * (0.05 + cr * 0.16) + cr * 9.0);
            float d = head - (cell.y + 0.5) / uCells.y;
            if (d < 0.0) d += 1.0;
            float len = 0.12 + hash(vec2(cell.x, 9.0)) * 0.4;
            float trail = d < len ? pow(1.0 - d / len, 1.7) : 0.0;
            float isHead = d < 1.2 / uCells.y ? 1.0 : 0.0;
            float g = floor(hash(cell + floor(uTime * (1.5 + cr * 5.0))) * uCount);
            vec2 inCell = fract(vLocal * uCells);
            float glyph = texture2D(uGlyphs, vec2((g + inCell.x) / uCount, 1.0 - inCell.y)).r;
            vec3 tone = mix(vec3(0.12, 0.85, 0.38), vec3(0.85, 1.0, 0.9), isHead);
            float sparse = step(0.18, hash(vec2(cell.x, 21.0)));
            c += tone * glyph * (trail * 0.85 + isHead) * uRed * sparse * (0.55 + 0.45 * cr);
          }
          gl_FragColor = vec4(c * m, 1.0);
        }`,
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    });
    const tint = new THREE.Mesh(g, this.tintMat); tint.renderOrder = 10;
    const fx = new THREE.Mesh(g, this.fxMat); fx.renderOrder = 11;
    this.scene.add(tint, fx);
  }

  private buildPills() {
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    this.scene.add(new THREE.AmbientLight(0x2c4a4a, 0.5));
    const lamp = new THREE.PointLight(0xffb36b, 2.2, 3, 2);
    lamp.position.copy(unproject(LAMP.at[0], LAMP.at[1] + 20, LAMP.z));
    this.scene.add(lamp);
    const win = new THREE.DirectionalLight(0x6fd6d0, 0.9);
    win.position.set(0.6, 1.2, -4.0);
    this.scene.add(win);

    const shadowTex = (() => {
      const c = document.createElement("canvas"); c.width = c.height = 64;
      const g = c.getContext("2d")!;
      const rg = g.createRadialGradient(32, 32, 2, 32, 32, 32);
      rg.addColorStop(0, "rgba(0,0,0,.75)"); rg.addColorStop(1, "rgba(0,0,0,0)");
      g.fillStyle = rg; g.fillRect(0, 0, 64, 64);
      return new THREE.CanvasTexture(c);
    })();

    const make = (id: "red" | "blue", color: number, emissive: number) => {
      const { at: [fx, fy], yaw } = PILLS[id];
      const p = unproject(fx, fy, this.deskZ(fx, fy));
      const px = unproject(fx + 30, fy, this.deskZ(fx + 30, fy)).sub(p).normalize();
      const pz = unproject(fx, fy + 20, this.deskZ(fx, fy + 20)).sub(p).normalize();
      const n = new THREE.Vector3().crossVectors(pz, px).normalize();
      if (n.y < 0) n.negate();
      const r = 0.0058, len = 0.0135;
      const mesh = new THREE.Mesh(
        new THREE.CapsuleGeometry(r, len, 8, 20),
        new THREE.MeshPhysicalMaterial({ color, emissive, roughness: 0.16, clearcoat: 1, clearcoatRoughness: 0.06, envMapIntensity: 0.45, depthTest: false }),
      );
      // Lie the capsule down on the desk, turned by yaw.
      const axis = px.clone().applyAxisAngle(n, yaw);
      const basis = new THREE.Matrix4().makeBasis(new THREE.Vector3().crossVectors(axis, n).normalize(), axis, n);
      mesh.quaternion.setFromRotationMatrix(basis);
      mesh.position.copy(p).addScaledVector(n, r * 1.05);
      const sh = new THREE.Mesh(new THREE.PlaneGeometry(len * 2.1, r * 4.2),
        new THREE.MeshBasicMaterial({ map: shadowTex, transparent: true, depthWrite: false, depthTest: false }));
      sh.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(axis, n.clone().cross(axis), n));
      sh.position.copy(p).addScaledVector(n, 0.0006);
      sh.renderOrder = 20;
      mesh.renderOrder = 21;
      this.scene.add(sh, mesh);
      const half = len / 2 + r;
      return [
        mesh.position.clone().addScaledVector(axis, half).addScaledVector(n, r),
        mesh.position.clone().addScaledVector(axis, -half).addScaledVector(n, -r),
        mesh.position.clone().addScaledVector(axis, half).addScaledVector(n, -r),
        mesh.position.clone().addScaledVector(axis, -half).addScaledVector(n, r),
      ];
    };
    const red = make("red", 0xa80d16, 0x3a0204);
    const blue = make("blue", 0x0c7f97, 0x02232a);
    this.addHot("red", "button", "Red capsule: code rain outside the window", "Code rain", red, undefined, 44);
    this.addHot("blue", "link", "Blue capsule: leave for the original site", "Original site", blue, "https://n9omi.github.io/", 44);
  }

  private addHot(id: string, kind: "button" | "link", name: string, label: string, corners: THREE.Vector3[], href?: string, min = 0) {
    const el = kind === "link" ? document.createElement("a") : document.createElement("button");
    if (el instanceof HTMLAnchorElement) el.href = href!;
    else el.type = "button";
    el.id = "hot-" + id;
    el.className = "hot hot-" + id;
    el.dataset.hot = id;
    el.setAttribute("aria-label", name);
    const tag = document.createElement("span");
    tag.className = "tag"; tag.setAttribute("aria-hidden", "true"); tag.textContent = label;
    el.append(tag);
    this.o.host.append(el);
    this.hot.push({ el, corners, min });
  }

  private buildHotspots() {
    for (const h of WIN_HOTSPOTS) {
      const { x, y, w, h: hh } = h.rect;
      const cx = x + w / 2, cy = y + hh / 2;
      const z = h.layer === "desk" ? this.deskZ(cx, cy) : this.roomZ(cx, cy);
      const corners = [[x, y], [x + w, y], [x + w, y + hh], [x, y + hh]].map(([fx, fy]) => unproject(fx, fy, z));
      this.addHot(h.id, h.kind, h.name, h.label, corners, h.href);
    }
  }

  /** Frame-px bbox of 3D points seen from a camera at `pos` with no crop. */
  private frameBox(points: THREE.Vector3[], pos: THREE.Vector3, pad: number): Rect {
    const cam = this.camera.clone();
    cam.clearViewOffset();
    cam.position.copy(pos);
    cam.updateMatrixWorld();
    cam.updateProjectionMatrix();
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const p of points) {
      const v = p.clone().project(cam);
      const fx = ((v.x + 1) / 2) * W, fy = ((1 - v.y) / 2) * H;
      x0 = Math.min(x0, fx); x1 = Math.max(x1, fx); y0 = Math.min(y0, fy); y1 = Math.max(y1, fy);
    }
    const w = x1 - x0, h = y1 - y0;
    return { x: x0 - w * pad, y: y0 - h * pad, w: w * (1 + 2 * pad), h: h * (1 + 2 * pad) };
  }

  private buildPoses() {
    const rest = new THREE.Vector3();
    const c = this.screen3.reduce((a, b) => a.add(b), new THREE.Vector3()).multiplyScalar(0.25);
    const crtPos = c.clone().multiplyScalar(0.42);
    const book = WIN_HOTSPOTS.find((h) => h.id === "book")!.rect;
    const bc = unproject(book.x + book.w / 2, book.y + book.h / 2, this.deskZ(book.x + book.w / 2, book.y + book.h / 2));
    const bookPts = [[book.x, book.y], [book.x + book.w, book.y], [book.x + book.w, book.y + book.h], [book.x, book.y + book.h]]
      .map(([x, y]) => unproject(x, y, this.deskZ(x, y)));
    const bookPos = bc.clone().multiplyScalar(0.18);
    this.poses.set("rest", { pos: rest, rect: VIEW.rest });
    this.poses.set("crt", { pos: crtPos, rect: this.frameBox(this.screen3, crtPos, 0.03) });
    // The notebook runs off the bottom of the desk picture: never frame below that edge.
    const nb = this.frameBox(bookPts, bookPos, 0.08);
    const edge = this.frameBox([0, W].map((x) => unproject(x, H - 1, this.deskZ(x, H - 1))), bookPos, 0);
    const bottom = edge.y - 4;
    if (nb.y + nb.h > bottom) nb.y = bottom - nb.h;
    this.poses.set("book", { pos: bookPos, rect: nb });
    this.poses.set("wall", { pos: new THREE.Vector3(-0.04, 0, -0.06), rect: VIEW.wall });
  }

  private poseOf(name: PoseName): Pose {
    if (name === "rest") return { pos: new THREE.Vector3(), rect: this.o.narrow() ? VIEW.restPhone : VIEW.rest };
    return this.poses.get(name)!;
  }

  // ---- RoomView -------------------------------------------------------------

  go(to: PoseName, animate: boolean): Promise<void> {
    const from = this.current;
    this.current = to;
    const end = this.poseOf(to);
    const ms = !animate || this.o.reduced() ? 0
      : to === "crt" ? 420 : to === "book" ? 520 : to === "wall" ? 760
      : from === "wall" ? 640 : from === "book" ? 520 : 420;
    const path: Pose[] = [];
    if (to === "book" || (to === "rest" && from === "book")) {
      // Down first, then in (or back out).
      const a = to === "book" ? this.pose : end, b = to === "book" ? end : this.pose;
      path.push({ pos: a.pos.clone().lerp(b.pos, 0.25), rect: lerpRect(a.rect, { ...a.rect, y: b.rect.y + b.rect.h - a.rect.h }, 0.55) });
    }
    path.push(end);
    this.parallaxTarget.set(0, 0);
    if (ms === 0) {
      this.anim?.done();
      this.anim = null;
      this.pose = { pos: end.pos.clone(), rect: { ...end.rect } };
      this.dirty = true;
      this.loop();
      return Promise.resolve();
    }
    return new Promise((done) => {
      this.anim?.done();
      this.anim = { from: { pos: this.pose.pos.clone(), rect: { ...this.pose.rect } }, path, t0: performance.now(), ms, done };
      this.loop();
    });
  }

  relayout() {
    const r = this.o.stage.getBoundingClientRect();
    this.cw = Math.max(1, r.width); this.ch = Math.max(1, r.height);
    const cap = Math.min(this.dprCap, innerWidth < 768 ? 1 : 1.5);
    this.renderer.setPixelRatio(Math.min(devicePixelRatio || 1, cap));
    this.renderer.setSize(this.cw, this.ch, false);
    if (this.current === "rest" && !this.anim) this.pose = { pos: new THREE.Vector3(), rect: { ...this.poseOf("rest").rect } };
    this.dirty = true;
    this.loop();
  }

  setRain(on: boolean) { this.rainTarget = on ? 1 : 0; this.dirty = true; this.loop(); }
  setMoving(on: boolean) { this.moving = on; this.dirty = true; this.loop(); }
  setActive(on: boolean) { this.active = on; this.dirty = true; this.loop(); }
  hotspots() { return this.hot.map((h) => h.el); }

  // ---- frame ------------------------------------------------------------------

  private onPointer(e: PointerEvent) {
    if (e.pointerType !== "mouse" || this.current !== "rest" || this.o.reduced() || !this.moving) return;
    const r = this.o.stage.getBoundingClientRect();
    this.parallaxTarget.set(((e.clientX - r.left) / r.width) * 2 - 1, ((e.clientY - r.top) / r.height) * 2 - 1);
    this.loop();
  }

  private applyCamera() {
    const { pos, rect } = this.pose;
    this.camera.position.set(pos.x + this.parallax.x * 0.016, pos.y - this.parallax.y * 0.01, pos.z);
    const A = this.cw / this.ch;
    let { w, h } = rect;
    const cx = rect.x + rect.w / 2, cy = rect.y + rect.h / 2;
    if (w / h > A) h = w / A; else w = h * A;
    this.camera.setViewOffset(W, H, cx - w / 2, cy - h / 2, w, h);
    this.camera.updateProjectionMatrix();
    this.camera.updateMatrixWorld();
  }

  private project(p: THREE.Vector3): [number, number] {
    const v = this.tmp.copy(p).project(this.camera);
    return [((v.x + 1) / 2) * this.cw, ((1 - v.y) / 2) * this.ch];
  }

  private placeDom() {
    // Hotspots: projected bounding boxes.
    for (const h of this.hot) {
      let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
      for (const c of h.corners) {
        const [x, y] = this.project(c);
        x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y);
      }
      const w = Math.max(x1 - x0, h.min), hh = Math.max(y1 - y0, h.min);
      const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2;
      h.el.style.transform = `translate(${(cx - w / 2).toFixed(1)}px, ${(cy - hh / 2).toFixed(1)}px)`;
      h.el.style.width = w.toFixed(1) + "px";
      h.el.style.height = hh.toFixed(1) + "px";
    }
    // Directory on the CRT glass.
    if (this.o.deskMode() && this.o.dir.classList.contains("win")) {
      const quad = this.screen3.map((p) => this.project(p));
      this.o.dir.style.transform = quadMatrix(this.o.dir.offsetWidth, this.o.dir.offsetHeight, quad);
    }
  }

  render() {
    this.applyCamera();
    this.fxMat.uniforms.uTime.value = this.time;
    this.fxMat.uniforms.uRed.value = this.rain;
    this.tintMat.uniforms.uRed.value = this.rain;
    this.renderer.render(this.scene, this.camera);
    this.placeDom();
    this.dirty = false;
  }

  private loop() {
    if (document.hidden) {
      // Nothing is drawn while hidden: land any move so its promise settles.
      if (this.anim) { const a = this.anim; this.anim = null; this.pose = { pos: a.path[a.path.length - 1].pos.clone(), rect: { ...a.path[a.path.length - 1].rect } }; a.done(); }
      this.stop();
      return;
    }
    if (!this.active && !this.anim && !this.dirty) { this.stop(); return; }
    if (this.raf) return;
    this.clock.update();
    const tick = () => {
      this.raf = 0;
      this.clock.update();
      const dt = Math.min(0.1, this.clock.getDelta());
      let busy = false;
      if (this.anim) {
        const a = this.anim;
        const t = Math.min(1, (performance.now() - a.t0) / a.ms);
        const n = a.path.length;
        const e = ease(t) * n;
        const seg = Math.min(n - 1, Math.floor(e));
        const local = e - seg;
        const p0 = seg === 0 ? a.from : a.path[seg - 1];
        const p1 = a.path[seg];
        this.pose = { pos: p0.pos.clone().lerp(p1.pos, local), rect: lerpRect(p0.rect, p1.rect, local) };
        if (t >= 1) { this.pose = { pos: p1.pos.clone(), rect: { ...p1.rect } }; this.anim = null; a.done(); }
        busy = true;
      }
      const animated = this.active && this.moving && !this.o.reduced();
      if (Math.abs(this.rain - this.rainTarget) > 0.001) {
        this.rain += Math.sign(this.rainTarget - this.rain) * Math.min(Math.abs(this.rainTarget - this.rain), this.o.reduced() ? 1 : dt / 0.3);
        busy = true;
      }
      if (this.parallax.distanceTo(this.parallaxTarget) > 0.001) {
        this.parallax.lerp(this.parallaxTarget, Math.min(1, dt * 4));
        busy = true;
      }
      if (animated) { this.time += dt; busy = true; }
      // Over budget for two seconds running: draw fewer pixels.
      const budget = innerWidth < 768 ? 1 / 30 : 1 / 50;
      this.slow = dt > budget * 1.25 ? this.slow + dt : Math.max(0, this.slow - dt);
      if (this.slow > 2 && this.dprCap > 0.75) { this.dprCap -= 0.25; this.slow = 0; this.relayout(); }
      if (busy || this.dirty) this.render();
      if (busy && (this.active || this.anim) && !document.hidden) this.raf = requestAnimationFrame(tick);
    };
    this.raf = requestAnimationFrame(tick);
  }

  private stop() { if (this.raf) cancelAnimationFrame(this.raf); this.raf = 0; }

  /** Neutral parallax when keyboard focus moves into the room. */
  settle() { this.parallaxTarget.set(0, 0); this.loop(); }

  dispose() {
    this.stop();
    this.renderer.dispose();
  }
}
