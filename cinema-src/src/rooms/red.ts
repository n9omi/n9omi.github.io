// Matrix · Red: an immersive room of falling glyph columns around a terminal.
import type { RoomCtx, RoomHandle } from '../stage';
import { tex, add, plane, points, rng } from './kit';

const GLYPHS = '0123456789ｱｲｳｴｵｶｷｸｹｺｻｼｽｾｿﾀﾁﾂﾃﾄﾅﾆﾇﾈﾉﾊﾋﾌﾍﾎﾏﾐﾑﾒﾓﾔﾕﾖﾗﾘﾙﾚﾛﾜ+=<>*:';

export async function build({ THREE, scene }: RoomCtx): Promise<RoomHandle> {
  scene.background = new THREE.Color(0x010302);
  scene.fog = new THREE.FogExp2(0x010302, 0.06);
  // glyph atlas, 8 x 8 cells, drawn here from system fonts
  const atlas = tex(512, 512, (g) => {
    g.fillStyle = '#000'; g.fillRect(0, 0, 512, 512); g.fillStyle = '#fff';
    g.font = '52px "MS Gothic", "Hiragino Kaku Gothic ProN", "Noto Sans JP", "Noto Sans CJK JP", monospace';
    g.textAlign = 'center'; g.textBaseline = 'middle';
    for (let i = 0; i < 64; i++) {
      const ch = GLYPHS[i % GLYPHS.length];
      g.save(); g.translate((i % 8) * 64 + 32, Math.floor(i / 8) * 64 + 34); g.fillText(ch, 0, 0); g.restore();
    }
  });
  atlas.colorSpace = THREE.NoColorSpace;
  const uni = { time: { value: 0 }, atlas: { value: atlas }, cols: { value: 150 }, rows: { value: 64 }, gain: { value: 1 } };
  const vs = 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }';
  const fs = `uniform sampler2D atlas; uniform float time, cols, rows, gain; varying vec2 vUv;
    float h(float n){ return fract(sin(n) * 43758.5453); }
    void main(){
      vec2 g = vec2((1.0 - vUv.x) * cols, vUv.y * rows);
      vec2 cell = floor(g); vec2 f = fract(g);
      float sp = 0.55 + h(cell.x) * 1.3;
      float row = rows - 1.0 - cell.y;
      float head = mod(time * sp * 9.0 + h(cell.x * 7.1) * rows * 2.0, rows * 1.25);
      float d = head - row;
      float tail = 14.0 + h(cell.x * 3.3) * 30.0;
      float a = (d >= 0.0 && d < tail) ? pow(1.0 - d / tail, 1.7) : 0.0;
      float gi = floor(h(cell.x * 13.0 + cell.y * 7.0 + floor(time * (1.5 + h(cell.y) * 3.0) + h(cell.x) * 9.0)) * 64.0);
      vec2 auv = (vec2(mod(gi, 8.0), 7.0 - floor(gi / 8.0)) + f) / 8.0;
      float glyph = texture2D(atlas, auv).r;
      vec3 col = d < 1.0 ? vec3(0.8, 1.0, 0.88) : vec3(0.12, 0.95, 0.42);
      float v = glyph * (a + 0.05) * gain;
      gl_FragColor = vec4(col * v, v);
    }`;
  const mk = (r: number, h: number, gain: number, cols: number) => {
    const u = { ...uni, gain: { value: gain }, cols: { value: cols }, time: uni.time };
    const m = new THREE.ShaderMaterial({ uniforms: u, vertexShader: vs, fragmentShader: fs, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.BackSide });
    return add(scene, new THREE.Mesh(new THREE.CylinderGeometry(r, r, h, 64, 1, true), m), [0, h / 2 - 2, 0]);
  };
  mk(9, 18, 1.5, 170); mk(5.5, 12, 0.8, 100);
  // wet floor that catches a little green
  const floor = tex(512, 512, (g) => {
    const r = rng(4); g.fillStyle = '#020604'; g.fillRect(0, 0, 512, 512);
    for (let i = 0; i < 900; i++) { g.fillStyle = `rgba(60,255,140,${r() * 0.08})`; g.fillRect(r() * 512, r() * 512, 1 + r() * 2, 6 + r() * 30); }
  }, [6, 6]);
  plane(scene, [40, 40], [0, 0, 0], new THREE.MeshBasicMaterial({ map: floor }), [-Math.PI / 2, 0, 0]);
  const r = rng(9); const dust: number[] = [];
  for (let i = 0; i < 400; i++) dust.push((r() - 0.5) * 12, r() * 5, (r() - 0.5) * 12);
  const motes = points(scene, dust, 0x55ff99, 0.05, 0.6);
  return {
    view: { mode: 'look', eye: [0, 1.6, 0.4], yaw: 0, pitch: 0.02, fov: 64 },
    door: [-0.55, 1.55, -2.4],
    hotspots: [
      { at: [1.35, 1.0, -1.9], label: 'Blue pill → the bedroom', action: 'room:blue-pill' },
      { at: [-2.6, 1.7, -0.6], label: 'Maps', action: 'Maps' },
      { at: [2.6, 1.7, -0.6], label: 'Commodities', action: 'Commodities' },
      { at: [1.8, 1.6, 2.2], label: 'Labor', action: 'Labor' },
      { at: [-1.8, 1.6, 2.2], label: 'Law', action: 'Law' },
    ],
    update(t, _dt, motion) { uni.time.value = t; motes.rotation.y = motion ? t * 0.02 : motes.rotation.y; },
  };
}
