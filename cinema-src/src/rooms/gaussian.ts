// Walk-in Gaussian rooms: one streamed SOG per room, drawn by Gaussian Splat Lite.
import { GaussianSplatRenderer, SogStreamScheduler } from 'gaussian-splat-lite';
import type { RoomCtx, RoomHandle, Hotspot } from '../stage';

type Cfg = { hotspots: Hotspot[]; door: [number, number, number]; target: [number, number, number]; az: number; pol: number; dist: number; bg: number };
const ROOMS: Record<string, Cfg> = {
  'blue-pill': {
    target: [0.25, 1.1, -1.7], az: -0.05, pol: 1.42, dist: 2.7, bg: 0x05080a, door: [1.62, 2.25, -2.2],
    hotspots: [
      { at: [0.9, 0.79, -2.54], label: 'Red pill', action: 'room:red-pill' },
      { at: [0.45, 1.05, -2.73], label: 'GitHub', action: 'GitHub' },
      { at: [1.6, 1.63, -1.4], label: 'Reading notes · Publications', action: 'Publications' },
      { at: [1.6, 0.65, -2.67], label: 'Radio', action: 'Radio' },
      { at: [-1.98, 1.6, -0.65], label: ':)', action: ':)' },
    ],
  },
  'case-files': {
    target: [0.0, 1.15, -1.9], az: 0.05, pol: 1.45, dist: 2.7, bg: 0x0e0d0b, door: [-1.0, 0.72, -3.3],
    hotspots: [
      { at: [1.55, 0.95, -2.6], label: 'Recorder → Radio', action: 'Radio' },
      { at: [1.0, 0.72, -2.3], label: 'Case folder → Publications', action: 'Publications' },
      { at: [-0.4, 1.75, -3.35], label: 'Corkboard → Maps', action: 'Maps' },
    ],
  },
  'contact-sheets': {
    target: [0.0, 1.15, -2.0], az: 0.0, pol: 1.45, dist: 2.7, bg: 0x1a0509, door: [1.46, 1.49, -3.3],
    hotspots: [
      { at: [-0.42, 0.88, -2.33], label: 'Camera → 35mm', action: '35mm' },
      { at: [-2.15, 1.75, -1.6], label: 'Contact sheets → 35mm', action: '35mm' },
      { at: [0.22, 0.86, -2.2], label: 'Pie and coffee → Contact', action: 'Contact' },
      { at: [-0.25, 1.9, -3.35], label: 'Window → Maps', action: 'Maps' },
    ],
  },
};

export async function build({ THREE, scene, camera, renderer, def, phone }: RoomCtx): Promise<RoomHandle> {
  const cfg = ROOMS[def.id];
  scene.background = new THREE.Color(cfg.bg);
  const splats = new GaussianSplatRenderer({ renderer });
  scene.add(splats);
  if (phone) splats.stochastic = false;
  // Streamed SOG: a lod-meta.json plus webp chunks. Plain files, so any static host works (no byte ranges needed).
  const stream = new SogStreamScheduler({ splatBudget: phone ? 500_000 : 1_500_000, fadeDurationMs: 200 });
  scene.add(stream.group);
  stream.setCamera(camera);
  await stream.addSource({ url: `rooms/${def.id}/lod-meta.json` });
  const whenVisible = stream.firstRenderable;
  return {
    view: { mode: 'orbit', target: cfg.target, az: cfg.az, pol: cfg.pol, dist: cfg.dist, azRange: [-0.55, 0.55], polRange: [1.15, 1.75], distRange: [1.6, 3.1] },
    hotspots: cfg.hotspots, door: cfg.door, whenVisible,
    update() { stream.update(); },
    dispose() {
      stream.dispose(); stream.group.removeFromParent();
      (splats as any).dispose?.(); splats.removeFromParent();
    },
  };
}

