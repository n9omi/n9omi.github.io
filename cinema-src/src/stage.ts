import * as THREE from 'three';
import type { RoomDef } from './worlds';

export interface Hotspot { at: [number, number, number]; label: string; action: string; note?: { title: string; body: string; link: string } }  // a note's link runs `action`
export type View =
  | { mode: 'look'; eye: [number, number, number]; yaw: number; pitch: number; fov?: number }
  | { mode: 'orbit'; target: [number, number, number]; az: number; pol: number; dist: number; azRange: [number, number]; polRange: [number, number]; distRange: [number, number]; fov?: number };
export interface RoomCtx { THREE: typeof THREE; scene: THREE.Scene; camera: THREE.PerspectiveCamera; renderer: THREE.WebGLRenderer; def: RoomDef; phone: boolean }
export interface RoomHandle {
  view: View; hotspots: Hotspot[]; door: [number, number, number];
  update?: (t: number, dt: number, motion: boolean) => void;
  dispose?: () => void; hint?: string;
  whenVisible?: Promise<unknown>;   // e.g. the first streamed splats
}
interface Hooks { hotspotEl: (h: Hotspot) => HTMLElement; doorway: (d: RoomDef) => HTMLElement; status: (t: string) => void }

declare const __ALL_ROOMS__: boolean;
type Loader = () => Promise<{ build: (c: RoomCtx) => Promise<RoomHandle> }>;
// __ALL_ROOMS__ is a build-time constant, so rooms left out of a release are dropped from the bundle entirely.
const LOADERS: Record<string, Loader | undefined> = {
  'blue-pill': () => import('./rooms/gaussian'), 'case-files': () => import('./rooms/gaussian'), 'red-pill': () => import('./rooms/red'),
  'contact-sheets': __ALL_ROOMS__ ? () => import('./rooms/gaussian') : undefined,
  'night-harbor': __ALL_ROOMS__ ? () => import('./rooms/harbor') : undefined,
  'harbor-hours': __ALL_ROOMS__ ? () => import('./rooms/hours') : undefined,
  'war-room': __ALL_ROOMS__ ? () => import('./rooms/warroom') : undefined,
  'departures': __ALL_ROOMS__ ? () => import('./rooms/departures') : undefined,
  'long-orbit': __ALL_ROOMS__ ? () => import('./rooms/orbit') : undefined,
};

export class Stage {
  el: HTMLElement; hooks: Hooks;
  renderer: THREE.WebGLRenderer | null = null;
  scene = new THREE.Scene(); camera = new THREE.PerspectiveCamera(60, 1, 0.05, 2000);
  handle: RoomHandle | null = null; def: RoomDef | null = null;
  anchors: { el: HTMLElement; p: THREE.Vector3; center: boolean }[] = [];
  motion = !matchMedia('(prefers-reduced-motion: reduce)').matches;
  phone = matchMedia('(pointer: coarse)').matches || innerWidth < 760;
  token = 0; t = 0; last = 0; ready = false;
  // controls state
  yaw = 0; pitch = 0; az = 0; pol = 1.4; dist = 2.6; target = new THREE.Vector3(); vyaw = 0; vpitch = 0;
  dragging = false; px = 0; py = 0; tilt: { a0: number; b0: number; y0: number; p0: number } | null = null;
  slow = 0; pr = 1;
  v = new THREE.Vector3();

  constructor(el: HTMLElement, hooks: Hooks) {
    this.el = el; this.hooks = hooks;
    el.tabIndex = 0; el.setAttribute('aria-label', 'Room view. Drag or use the arrow keys to look around.');
    this.makeGrain();
    try {
      const canvas = el.querySelector('#gl') as HTMLCanvasElement;
      this.renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' });
      this.renderer.outputColorSpace = THREE.SRGBColorSpace;
      this.pr = Math.min(devicePixelRatio || 1, this.phone ? 1.5 : 2);
      this.renderer.setPixelRatio(this.pr);
    } catch { this.renderer = null; }
    new ResizeObserver(() => this.resize()).observe(el);
    this.bindInput();
    const motionBtn = document.getElementById('motion')!;
    motionBtn.setAttribute('aria-pressed', String(!this.motion));
    motionBtn.addEventListener('click', () => {
      this.motion = !this.motion; motionBtn.setAttribute('aria-pressed', String(!this.motion));
      el.classList.toggle('still', !this.motion);
      (document.getElementById('grain') as HTMLElement).style.animationPlayState = this.motion ? 'running' : 'paused';
    });
    document.getElementById('reset')!.addEventListener('click', () => this.applyView());
    document.getElementById('retry')!.addEventListener('click', () => { if (this.def) { const d = this.def; this.def = null; this.load(d); } });
    document.addEventListener('visibilitychange', () => this.renderer?.setAnimationLoop(document.hidden ? null : (t) => this.frame(t)));
  }

  makeGrain() {
    const c = document.createElement('canvas'); c.width = c.height = 256;
    const g = c.getContext('2d')!; const im = g.createImageData(256, 256);
    for (let i = 0; i < im.data.length; i += 4) { const v = Math.random() * 255; im.data[i] = im.data[i + 1] = im.data[i + 2] = v; im.data[i + 3] = 255; }
    g.putImageData(im, 0, 0);
    (document.getElementById('grain') as HTMLElement).style.backgroundImage = `url(${c.toDataURL()})`;
  }

  async load(def: RoomDef) {
    const token = ++this.token;
    this.def = def; this.ready = false;
    const poster = document.getElementById('poster') as HTMLImageElement;
    poster.onerror = () => { poster.removeAttribute('src'); };
    poster.src = `posters/${def.id}.jpg`; poster.classList.remove('gone');
    document.getElementById('fail')!.hidden = true;
    this.el.classList.remove('opened');
    this.el.classList.toggle('gaussian', def.kind === 'gaussian');
    this.resize();
    this.teardown();
    if (!this.renderer) return this.failed('WebGL is not available.');
    this.hooks.status(def.kind === 'gaussian' ? `Loading the walk-in room` : `Building the 360° set · ${def.stock}`);
    try {
      const mod = await LOADERS[def.id]!();
      if (token !== this.token) return;
      this.scene = new THREE.Scene();
      this.camera = new THREE.PerspectiveCamera(60, 1, 0.03, 3000);
      const handle = await mod.build({ THREE, scene: this.scene, camera: this.camera, renderer: this.renderer, def, phone: this.phone });
      if (token !== this.token) { handle.dispose?.(); return; }
      this.handle = handle;
      this.applyView(); this.resize(); this.mountAnchors();
      (document.getElementById('hint') as HTMLElement).textContent = handle.hint || (def.kind === 'gaussian' ? 'Drag to orbit · arrow keys' : 'Drag to look · arrow keys');
      (document.getElementById('tilt') as HTMLElement).hidden = !(def.kind === 'immersive' && this.phone && 'DeviceOrientationEvent' in window);
      this.last = 0;
      this.renderer.setAnimationLoop((t) => this.frame(t));
    } catch (err) {
      console.error(err);
      if (token === this.token) this.failed('Couldn’t start this room.');
    }
  }

  failed(msg: string) { this.hooks.status(msg); document.getElementById('fail')!.hidden = false; }

  teardown() {
    this.renderer?.setAnimationLoop(null);
    this.handle?.dispose?.(); this.handle = null;
    this.scene.traverse((o: any) => {
      o.geometry?.dispose?.();
      const m = o.material; (Array.isArray(m) ? m : m ? [m] : []).forEach((mm: any) => { Object.values(mm).forEach((v: any) => v?.isTexture && v.dispose()); mm.dispose(); });
    });
    this.renderer?.renderLists.dispose();
    const box = document.getElementById('anchors')!; box.innerHTML = ''; this.anchors = [];
  }

  mountAnchors() {
    const box = document.getElementById('anchors')!; box.innerHTML = ''; this.anchors = [];
    for (const h of this.handle!.hotspots) {
      const el = this.hooks.hotspotEl(h); box.appendChild(el);
      this.anchors.push({ el, p: new THREE.Vector3(...h.at), center: false });
    }
    const door = this.hooks.doorway(this.def!); box.appendChild(door);
    this.anchors.push({ el: door, p: new THREE.Vector3(...this.handle!.door), center: true });
  }

  applyView() {
    const v = this.handle?.view; if (!v) return;
    this.camera.fov = v.fov || (this.phone ? 70 : 62);
    if (v.mode === 'look') { this.camera.position.set(...v.eye); this.yaw = v.yaw; this.pitch = v.pitch; }
    else { this.target.set(...v.target); this.az = v.az; this.pol = v.pol; this.dist = v.dist; }
    this.vyaw = this.vpitch = 0; this.placeCamera(); this.camera.updateProjectionMatrix();
  }

  placeCamera() {
    const v = this.handle?.view; if (!v) return;
    if (v.mode === 'look') {
      this.pitch = Math.max(-1.0, Math.min(1.0, this.pitch));
      this.camera.rotation.order = 'YXZ'; this.camera.rotation.set(this.pitch, this.yaw, 0);
    } else {
      this.az = Math.max(v.azRange[0], Math.min(v.azRange[1], this.az));
      this.pol = Math.max(v.polRange[0], Math.min(v.polRange[1], this.pol));
      this.dist = Math.max(v.distRange[0], Math.min(v.distRange[1], this.dist));
      const s = Math.sin(this.pol);
      this.camera.position.set(this.target.x + this.dist * s * Math.sin(this.az), this.target.y + this.dist * Math.cos(this.pol), this.target.z + this.dist * s * Math.cos(this.az));
      this.camera.lookAt(this.target);
    }
  }

  turn(dx: number, dy: number) {
    const v = this.handle?.view; if (!v) return;
    this.el.classList.add('opened');
    if (v.mode === 'look') { this.yaw += dx; this.pitch += dy; } else { this.az += dx; this.pol -= dy; }
    this.placeCamera();
  }

  bindInput() {
    const el = this.el;
    el.addEventListener('pointerdown', (e) => {
      if ((e.target as HTMLElement).closest('.anchors > *, .hud, .fail')) return;
      this.dragging = true; this.px = e.clientX; this.py = e.clientY; this.vyaw = this.vpitch = 0; el.setPointerCapture(e.pointerId);
    });
    el.addEventListener('pointermove', (e) => {
      if (!this.dragging) return;
      const k = 0.0042 * (this.camera.fov / 62);
      const dx = (e.clientX - this.px) * k, dy = (e.clientY - this.py) * k;
      this.px = e.clientX; this.py = e.clientY;
      this.vyaw = dx; this.vpitch = dy; this.turn(dx, dy);
    });
    const up = () => { this.dragging = false; };
    el.addEventListener('pointerup', up); el.addEventListener('pointercancel', up);
    el.addEventListener('wheel', (e) => {
      e.preventDefault();
      const v = this.handle?.view; if (!v) return;
      if (v.mode === 'orbit') { this.dist *= 1 + Math.sign(e.deltaY) * 0.06; this.placeCamera(); }
      else { this.camera.fov = Math.max(38, Math.min(80, this.camera.fov + Math.sign(e.deltaY) * 3)); this.camera.updateProjectionMatrix(); }
      this.el.classList.add('opened');
    }, { passive: false });
    el.addEventListener('keydown', (e) => {
      if (e.target !== el) return;
      const m: Record<string, [number, number]> = { ArrowLeft: [0.06, 0], ArrowRight: [-0.06, 0], ArrowUp: [0, 0.05], ArrowDown: [0, -0.05] };
      if (m[e.key]) { e.preventDefault(); this.turn(...m[e.key]); }
    });
    const tilt = document.getElementById('tilt')!;
    tilt.addEventListener('click', async () => {
      const D: any = (window as any).DeviceOrientationEvent;
      try { if (typeof D?.requestPermission === 'function' && (await D.requestPermission()) !== 'granted') return; } catch { return; }
      this.tilt = null; tilt.setAttribute('aria-pressed', 'true');
      addEventListener('deviceorientation', (ev) => {
        if (ev.alpha == null || ev.beta == null || this.handle?.view.mode !== 'look') return;
        if (!this.tilt) this.tilt = { a0: ev.alpha, b0: ev.beta, y0: this.yaw, p0: this.pitch };
        this.yaw = this.tilt.y0 + THREE.MathUtils.degToRad(ev.alpha - this.tilt.a0);
        this.pitch = this.tilt.p0 + THREE.MathUtils.degToRad(ev.beta - this.tilt.b0) * 0.8;
        this.el.classList.add('opened'); this.placeCamera();
      });
    });
  }

  resize() {
    const w = this.el.clientWidth, h = this.el.clientHeight; if (!w || !h) return;
    this.renderer?.setSize(w, h, false);
    this.camera.aspect = w / h; this.camera.updateProjectionMatrix();
    (this.el.querySelector('#gl') as HTMLElement).style.filter = this.def?.grade || '';
    // opening mattes at the film's frame ratio (immersive rooms only)
    const a = document.getElementById('matte-a')!, b = document.getElementById('matte-b')!;
    const r = this.def?.ratio || w / h; const show = this.def?.kind === 'immersive' && w / h >= 1; // no mattes on portrait phones
    for (const m of [a, b]) m.style.cssText = 'display:' + (show ? 'block' : 'none');
    if (!show) return;
    if (w / h > r) {
      const mw = (w - h * r) / 2;
      a.style.cssText += `;left:0;top:0;bottom:0;width:${mw}px`; b.style.cssText += `;right:0;top:0;bottom:0;width:${mw}px`;
      this.el.style.setProperty('--mx', `-${mw + 2}px`); this.el.style.setProperty('--my', '0px');
    } else {
      const mh = (h - w / r) / 2;
      a.style.cssText += `;left:0;right:0;top:0;height:${mh}px`; b.style.cssText += `;left:0;right:0;bottom:0;height:${mh}px`;
      this.el.style.setProperty('--my', `-${mh + 2}px`); this.el.style.setProperty('--mx', '0px');
    }
  }

  frame(now: number) {
    if (!this.handle || !this.renderer) return;
    const dt = this.last ? Math.min(0.1, (now - this.last) / 1000) : 0.016; this.last = now;
    if (this.motion) this.t += dt;
    if (!this.dragging && (Math.abs(this.vyaw) > 1e-4 || Math.abs(this.vpitch) > 1e-4)) {
      this.vyaw *= 0.9; this.vpitch *= 0.9; this.turn(this.vyaw, this.vpitch);
    }
    this.handle.update?.(this.t, dt, this.motion);
    this.renderer.render(this.scene, this.camera);
    // anchors follow their objects
    const w = this.el.clientWidth, h = this.el.clientHeight;
    for (const a of this.anchors) {
      this.v.copy(a.p).project(this.camera);
      const off = this.v.z > 1 || Math.abs(this.v.x) > 1.15 || Math.abs(this.v.y) > 1.15;
      if (off) { a.el.setAttribute('data-off', ''); continue; }
      a.el.removeAttribute('data-off');
      const x = (this.v.x * 0.5 + 0.5) * w, y = (-this.v.y * 0.5 + 0.5) * h;
      a.el.style.transform = a.center ? `translate(${x}px, ${y}px) translate(-50%, -50%)` : `translate(${x}px, ${y}px) translate(-12px, -50%)`;
    }
    if (!this.ready) {
      this.ready = true;
      const vis = this.handle.whenVisible || Promise.resolve();
      const tok = this.token;
      vis.then(() => new Promise((r) => setTimeout(r, 120))).then(() => {
        if (tok !== this.token) return;
        document.getElementById('poster')!.classList.add('gone');
        this.hooks.status(`${this.def!.kind === 'gaussian' ? 'Walk-in Gaussian room' : '360° set'} · ${this.def!.stock} · original set`);
      });
    }
    // keep frames under 33 ms: lower resolution step by step
    if (dt > 0.034) this.slow += dt; else this.slow = Math.max(0, this.slow - dt * 0.5);
    if (this.slow > 3 && this.pr > 0.75) {
      this.pr = Math.max(0.75, this.pr - 0.25); this.renderer.setPixelRatio(this.pr); this.resize(); this.slow = 0;
      this.hooks.status('Lowered detail to keep the room smooth');
    }
  }
}
