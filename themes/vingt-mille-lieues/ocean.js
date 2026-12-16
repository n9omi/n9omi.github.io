// The sea outside the windows: marine snow, shafts of daylight, a school of fish, jellyfish, sparks
// of light in the deep, a giant squid and the sea floor. Everything is procedural; `update(depth)`
// decides what is visible at each depth.
import * as THREE from 'three';
import { uniform, float, vec3, color, uv, time, sin, mix, positionWorld, mx_noise_float, smoothstep } from 'three/tsl';

const clamp01 = (x) => Math.min(1, Math.max(0, x));
const band = (d, a, b, c, e) => clamp01((d - a) / (b - a)) * clamp01((e - d) / (e - c)); // 0 → 1 → 0 across [a, e]

function rng(seed) { let s = seed >>> 0; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296); }

export class Ocean {
  constructor(scene, opts) {
    this.scene = scene;
    this.low = opts.low;
    this.reduce = opts.reduce;
    this.group = new THREE.Group();
    scene.add(this.group);
    this.r = rng(20000);
    this.u = { shafts: uniform(1), deep: uniform(0), jelly: uniform(0) };
    this.tmp = new THREE.Object3D();
    this.makeSnow();
    this.makeShafts();
    this.makeFish();
    this.makeJellies();
    this.makeSparks();
    this.makeSquid();
    this.makeSeabed();
  }

  // ---------------------------------------------------------- marine snow, drifting up past the ship
  makeSnow() {
    const n = this.low ? 700 : 1600;
    const geo = new THREE.OctahedronGeometry(0.045, 0);
    const mat = new THREE.MeshBasicNodeMaterial({ color: 0xcfe6ee, transparent: true, opacity: 0.55, depthWrite: false });
    this.snow = new THREE.InstancedMesh(geo, mat, n);
    this.snow.frustumCulled = false;
    this.snowPos = new Float32Array(n * 3);
    this.box = 70;
    for (let i = 0; i < n; i++) {
      this.snowPos[i * 3] = (this.r() - 0.5) * this.box;
      this.snowPos[i * 3 + 1] = (this.r() - 0.5) * this.box;
      this.snowPos[i * 3 + 2] = (this.r() - 0.5) * this.box;
    }
    this.group.add(this.snow);
  }

  // ---------------------------------------------------------- daylight shafts near the surface
  makeShafts() {
    this.shafts = new THREE.Group();
    const geo = new THREE.PlaneGeometry(1, 1, 1, 1);
    geo.translate(0, -0.5, 0);
    const mat = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, fog: false });
    mat.colorNode = color(0x9fe3ff);
    // brightest at the top, fading down and at the edges
    const edge = smoothstep(0.0, 0.5, uv().x).mul(smoothstep(1.0, 0.5, uv().x));
    mat.opacityNode = uv().y.pow(1.6).mul(edge).mul(this.u.shafts).mul(0.16);
    for (let i = 0; i < 9; i++) {
      const m = new THREE.Mesh(geo, mat);
      m.scale.set(3 + this.r() * 6, 90, 1);
      m.position.set((this.r() - 0.5) * 70, 40, (this.r() - 0.5) * 50 - 10);
      m.rotation.set(0.05 * (this.r() - 0.5), this.r() * Math.PI, 0.22 + 0.1 * (this.r() - 0.5));
      m.userData.sway = this.r() * 6.28;
      m.frustumCulled = false;
      this.shafts.add(m);
    }
    this.group.add(this.shafts);
  }

  // ---------------------------------------------------------- a school of fish
  makeFish() {
    const n = this.low ? 70 : 120;
    // a small fish: a flattened diamond body and a forked tail, pointing along +x
    const v = [
      0.5, 0, 0, 0, 0.11, 0, 0, -0.11, 0, 0, 0, 0.05, 0, 0, -0.05, -0.32, 0, 0, // body
      -0.3, 0, 0, -0.5, 0.12, 0, -0.5, -0.12, 0, // tail
    ];
    const idx = [0, 1, 3, 0, 3, 2, 0, 2, 4, 0, 4, 1, 5, 3, 1, 5, 2, 3, 5, 4, 2, 5, 1, 4, 6, 7, 8, 6, 8, 7];
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(v, 3));
    geo.setIndex(idx);
    geo.computeVertexNormals();
    const mat = new THREE.MeshStandardNodeMaterial({ color: 0xa9c4d2, metalness: 0.35, roughness: 0.38, side: THREE.DoubleSide });
    this.fish = new THREE.InstancedMesh(geo, mat, n);
    this.fish.frustumCulled = false;
    this.fishData = [];
    for (let i = 0; i < n; i++) this.fishData.push({ ph: this.r() * 6.28, rad: 4 + this.r() * 5, h: (this.r() - 0.5) * 4, sp: 0.25 + this.r() * 0.12, s: 0.7 + this.r() * 0.6, wob: this.r() * 6.28 });
    this.fishCenter = new THREE.Vector3(2, 2, -26);
    this.group.add(this.fish);
  }

  // ---------------------------------------------------------- jellyfish, pulsing
  makeJellies() {
    this.jellies = new THREE.Group();
    const bell = new THREE.SphereGeometry(1, 24, 10, 0, Math.PI * 2, 0, Math.PI / 2);
    const tentGeo = new THREE.BufferGeometry();
    const pts = [];
    for (let k = 0; k < 10; k++) {
      const a = (k / 10) * Math.PI * 2, r = 0.75;
      for (let j = 0; j < 8; j++) {
        pts.push(r * Math.cos(a) + 0.08 * Math.sin(j), -j * 0.55, r * Math.sin(a), r * Math.cos(a) + 0.08 * Math.sin(j + 1), -(j + 1) * 0.55, r * Math.sin(a));
      }
    }
    tentGeo.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
    const hues = [0x5ff0ff, 0xb48cff, 0x6dffc4, 0xff8fd6];
    for (let i = 0; i < 14; i++) {
      const g = new THREE.Group();
      const c = hues[i % hues.length];
      const m = new THREE.MeshStandardNodeMaterial({ color: c, transparent: true, opacity: 0.55, roughness: 0.3, depthWrite: false, side: THREE.DoubleSide });
      const ph = this.r() * 6.28;
      m.emissiveNode = color(c).mul(sin(time.mul(1.7).add(ph)).mul(0.5).add(0.9)).mul(this.u.jelly).mul(1.6);
      const b = new THREE.Mesh(bell, m);
      b.scale.set(1, 0.7, 1);
      const lm = new THREE.LineBasicNodeMaterial({ color: c, transparent: true, opacity: 0.45 });
      const t = new THREE.LineSegments(tentGeo, lm);
      g.add(b, t);
      const s = 0.5 + this.r() * 1.1;
      g.scale.setScalar(s);
      // they drift round the ship, not round the viewer, so none comes right up to the lens
      g.userData = { ph, home: new THREE.Vector3(-40 + this.r() * 100, (this.r() - 0.5) * 30, -38 + this.r() * 62), sp: 0.3 + this.r() * 0.4 };
      this.jellies.add(g);
    }
    this.group.add(this.jellies);
  }

  // ---------------------------------------------------------- sparks of bioluminescence in the deep
  makeSparks() {
    const n = this.low ? 180 : 360;
    const geo = new THREE.IcosahedronGeometry(0.06, 0);
    const mat = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending });
    // each spark twinkles on its own clock, keyed by where it is in the world
    const tw = sin(time.mul(2.3).add(mx_noise_float(positionWorld.mul(0.35)).mul(12.0))).mul(0.5).add(0.5);
    mat.colorNode = mix(color(0x3fd7ff), color(0x7dffb0), mx_noise_float(positionWorld.mul(0.1)).mul(0.5).add(0.5)).mul(tw.pow(3).mul(4.0)).mul(this.u.deep);
    this.sparks = new THREE.InstancedMesh(geo, mat, n);
    this.sparks.frustumCulled = false;
    this.sparkPos = new Float32Array(n * 3);
    for (let i = 0; i < n * 3; i++) this.sparkPos[i] = (this.r() - 0.5) * 80;
    this.group.add(this.sparks);
  }

  // ---------------------------------------------------------- the giant squid
  makeSquid() {
    const sq = (this.squid = new THREE.Group());
    const skin = new THREE.MeshStandardNodeMaterial({ color: 0x6a2018, roughness: 0.7, metalness: 0 });
    skin.colorNode = mix(color(0x3a0d09), color(0x7a2a1c), mx_noise_float(positionWorld.mul(0.8)).mul(0.5).add(0.5));
    // mantle along +x, head at x=0
    const prof = [];
    for (let i = 0; i <= 24; i++) {
      const t = i / 24;
      prof.push(new THREE.Vector2(Math.max(0.05, 2.1 * Math.sin(Math.PI * Math.pow(t, 0.75)) * (1 - 0.35 * t)), t * 13));
    }
    const mantle = new THREE.Mesh(new THREE.LatheGeometry(prof, 28), skin);
    mantle.rotation.z = -Math.PI / 2;
    mantle.position.x = 0.5;
    sq.add(mantle);
    for (const s of [-1, 1]) {
      const fin = new THREE.Mesh(new THREE.SphereGeometry(1, 16, 8), skin);
      fin.scale.set(3.2, 0.25, 2.4);
      fin.position.set(11.5, 0, s * 1.6);
      fin.rotation.y = s * 0.35;
      sq.add(fin);
    }
    const head = new THREE.Mesh(new THREE.SphereGeometry(1.6, 24, 16), skin);
    head.scale.set(1.4, 1, 1);
    head.position.x = -0.6;
    sq.add(head);
    const eyeMat = new THREE.MeshStandardNodeMaterial({ color: 0x080808, roughness: 0.05, metalness: 0.2 });
    const glint = new THREE.MeshBasicNodeMaterial({ color: 0xffe2a0 });
    for (const s of [-1, 1]) {
      const eye = new THREE.Mesh(new THREE.SphereGeometry(0.55, 20, 12), eyeMat);
      eye.position.set(-0.7, 0.35, s * 1.45);
      sq.add(eye);
      const g = new THREE.Mesh(new THREE.SphereGeometry(0.09, 8, 6), glint);
      g.position.set(-0.95, 0.6, s * 1.9);
      sq.add(g);
    }
    // eight arms and two long tentacles, swaying from the head
    this.arms = [];
    for (let k = 0; k < 10; k++) {
      const long = k >= 8;
      const a = (k / 8) * Math.PI * 2 + (long ? 0.4 : 0);
      const len = long ? 26 : 12 + this.r() * 3;
      const pts = [];
      for (let j = 0; j <= 10; j++) {
        const t = j / 10;
        pts.push(new THREE.Vector3(-t * len, Math.cos(a) * (0.9 + t * 3) + Math.sin(t * 5 + k) * 0.9, Math.sin(a) * (0.9 + t * 3)));
      }
      const tube = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 40, long ? 0.22 : 0.42, 8, false);
      // taper: shrink each ring towards the tip
      const pos = tube.attributes.position, center = new THREE.Vector3();
      const curve = new THREE.CatmullRomCurve3(pts);
      for (let i = 0; i < pos.count; i++) {
        const ring = Math.floor(i / 9) / 40;
        curve.getPoint(Math.min(ring, 1), center);
        const f = 1 - 0.85 * ring;
        pos.setXYZ(i, center.x + (pos.getX(i) - center.x) * f, center.y + (pos.getY(i) - center.y) * f, center.z + (pos.getZ(i) - center.z) * f);
      }
      tube.computeVertexNormals();
      const arm = new THREE.Mesh(tube, skin);
      arm.position.x = -1.4;
      arm.userData = { ph: this.r() * 6.28, k };
      sq.add(arm);
      this.arms.push(arm);
    }
    sq.scale.setScalar(0.8);
    sq.visible = false;
    this.group.add(sq);
  }

  // ---------------------------------------------------------- the sea floor
  makeSeabed() {
    const seg = this.low ? 70 : 120;
    const geo = new THREE.PlaneGeometry(420, 420, seg, seg);
    geo.rotateX(-Math.PI / 2);
    const p = geo.attributes.position;
    const h = (x, z) => 2.2 * Math.sin(x * 0.045) * Math.cos(z * 0.05) + 1.1 * Math.sin(x * 0.13 + z * 0.09) + 0.5 * Math.sin(x * 0.37 - z * 0.29);
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i), z = p.getZ(i);
      const flat = Math.min(1, Math.hypot(x - 42, z - 4) / 40); // the ruins stand on level ground
      p.setY(i, h(x, z) * flat);
    }
    geo.computeVertexNormals();
    const mat = new THREE.MeshStandardNodeMaterial({ roughness: 1, metalness: 0 });
    mat.colorNode = mix(color(0x2a2a24), color(0x55524a), mx_noise_float(positionWorld.mul(0.18)).mul(0.5).add(0.5));
    this.seabed = new THREE.Group();
    this.seabed.add(new THREE.Mesh(geo, mat));
    this.seabed.visible = false;
    this.group.add(this.seabed);
  }

  setAtlantis(obj) {
    obj.position.set(42, 0, 4);
    obj.rotation.y = -0.35;
    obj.scale.setScalar(1.6);
    this.seabed.add(obj);
  }

  // ---------------------------------------------------------- per frame
  update(dt, t, depth, cam, rise, salon) {
    const tmp = this.tmp;
    const motion = this.reduce ? 0.25 : 1;
    // light from the surface
    this.u.shafts.value = Math.exp(-depth / 70) * (salon ? 0.8 : 1);
    this.shafts.visible = this.u.shafts.value > 0.01;
    this.shafts.children.forEach((m) => { m.rotation.z = 0.22 + 0.05 * Math.sin(t * 0.2 * motion + m.userData.sway); });
    this.shafts.position.set(cam.x * 0.6, Math.max(cam.y + 10, 20), cam.z * 0.6);
    this.u.deep.value = band(depth, 700, 1500, 5400, 6100);
    this.u.jelly.value = band(depth, 250, 700, 2600, 3300);

    // snow: rises as the ship descends, wraps around the camera
    const n = this.snow.count, B = this.box, P = this.snowPos;
    for (let i = 0; i < n; i++) {
      let y = P[i * 3 + 1] + rise + dt * 0.12 * motion;
      if (y > B / 2) y -= B; if (y < -B / 2) y += B;
      P[i * 3 + 1] = y;
      const wrap = (v, c) => { let r = ((v - c + B / 2) % B + B) % B; return c - B / 2 + r; };
      tmp.position.set(wrap(P[i * 3], cam.x), wrap(y, cam.y), wrap(P[i * 3 + 2], cam.z));
      tmp.rotation.set(0, 0, 0);
      tmp.scale.setScalar(1);
      tmp.updateMatrix();
      this.snow.setMatrixAt(i, tmp.matrix);
    }
    this.snow.instanceMatrix.needsUpdate = true;

    // fish, in the upper water
    const fv = band(depth, -1, 0, 300, 520);
    this.fish.visible = fv > 0.01;
    if (this.fish.visible) {
      const c = this.fishCenter;
      if (!salon) c.set(18 + 6 * Math.sin(t * 0.07), 2 + 3 * Math.sin(t * 0.11) - (depth % 300) * 0.0, -6 + 10 * Math.cos(t * 0.05));
      for (let i = 0; i < this.fish.count; i++) {
        const f = this.fishData[i];
        const a = f.ph + t * f.sp * motion;
        tmp.position.set(c.x + f.rad * Math.cos(a), c.y + f.h + 0.6 * Math.sin(a * 2 + f.wob), c.z + f.rad * Math.sin(a) * 0.7);
        tmp.rotation.set(0, -a - Math.PI / 2, 0.15 * Math.sin(t * 6 + f.wob));
        tmp.scale.setScalar(f.s * fv);
        tmp.updateMatrix();
        this.fish.setMatrixAt(i, tmp.matrix);
      }
      this.fish.instanceMatrix.needsUpdate = true;
    }

    // jellyfish drift and pulse
    this.jellies.visible = this.u.jelly.value > 0.01;
    if (this.jellies.visible) {
      const shown = this.u.jelly.value * this.jellies.children.length * 1.15;
      this.jellies.children.forEach((g, i) => {
        g.visible = i < shown;   // fewer of them towards the ends of their range
        const d = g.userData, home = d.home;
        const pulse = 1 + 0.12 * Math.sin(t * 1.7 + d.ph);
        g.position.set(home.x + 2 * Math.sin(t * 0.1 + d.ph), home.y + ((t * d.sp * motion + d.ph * 5 + depth * 0.02) % 40) - 20, home.z);
        g.children[0].scale.set(pulse, 0.7 / pulse, pulse);
      });
    }

    // sparks around the camera, deep down
    this.sparks.visible = this.u.deep.value > 0.01;
    if (this.sparks.visible) {
      const S = this.sparkPos;
      for (let i = 0; i < this.sparks.count; i++) {
        let y = S[i * 3 + 1] + rise * 0.6;
        if (y > 40) y -= 80; if (y < -40) y += 80;
        S[i * 3 + 1] = y;
        tmp.position.set(cam.x + S[i * 3], cam.y + y, cam.z + S[i * 3 + 2]);
        tmp.scale.setScalar(1); tmp.rotation.set(0, 0, 0); tmp.updateMatrix();
        this.sparks.setMatrixAt(i, tmp.matrix);
      }
      this.sparks.instanceMatrix.needsUpdate = true;
    }

    // the squid, around 3,200 m, in front of the lantern
    const sv = band(depth, 2850, 3150, 3300, 3550);
    this.squid.visible = sv > 0.01;
    if (this.squid.visible) {
      // facing the bow, its arms reaching for the ship, turned a little towards the viewer
      // ahead of the bow and above it, its arms reaching down for the ship
      this.squid.position.set(41 + 10 * (1 - sv) + Math.sin(t * 0.3) * 1.2, 2.5 + (depth - 3200) * 0.03, -2 + Math.sin(t * 0.2) * 1.5);
      this.squid.rotation.set(0.08 * Math.sin(t * 0.4), 0.3 + 0.1 * Math.sin(t * 0.25), 0.85 + 0.06 * Math.sin(t * 0.3));
      this.arms.forEach((a) => { a.rotation.set(0.12 * Math.sin(t * 0.9 * motion + a.userData.ph), 0.15 * Math.sin(t * 0.7 * motion + a.userData.ph * 1.3), 0.1 * Math.sin(t * 0.6 * motion + a.userData.ph)); });
    }

    // the sea floor rises into view over the last soundings
    const sb = clamp01((depth - 5300) / 700);
    this.seabed.visible = sb > 0;
    this.seabed.position.y = -26 - (1 - sb) * 140;
  }
}
