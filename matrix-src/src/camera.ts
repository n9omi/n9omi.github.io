import type { Pose } from "./scene";

// A 2.5D camera: the layer is a fixed-size plate in source pixels, and a pose
// is the rect of the plate that should fill its viewport. Moving the camera
// animates one CSS transform. One camera per layer; a new move cancels the
// old one and starts from wherever the layer is right now.

export type Xform = { s: number; tx: number; ty: number };

export function fit(p: Pose, vw: number, vh: number): Xform {
  const sx = vw / p.w, sy = vh / p.h;
  const s = p.fit === "cover" ? Math.max(sx, sy) : Math.min(sx, sy);
  return { s, tx: vw / 2 - (p.x + p.w / 2) * s, ty: vh / 2 - (p.y + p.h / 2) * s };
}

const css = (x: Xform) => `translate(${x.tx.toFixed(2)}px, ${x.ty.toFixed(2)}px) scale(${x.s.toFixed(5)})`;

export class Camera {
  pose: Pose | null = null;
  private anim: Animation | null = null;
  private el: HTMLElement;
  private viewport: HTMLElement;
  private reduced: () => boolean;
  onScale?: (s: number) => void;

  constructor(el: HTMLElement, viewport: HTMLElement, reduced: () => boolean) {
    this.el = el;
    this.viewport = viewport;
    this.reduced = reduced;
  }

  private xf(p: Pose): Xform {
    const r = this.viewport.getBoundingClientRect();
    return fit(p, r.width || innerWidth, r.height || innerHeight);
  }

  /** Cut straight to a pose. */
  set(p: Pose) {
    this.stop();
    this.pose = p;
    const x = this.xf(p);
    this.el.style.transform = css(x);
    this.onScale?.(x.s);
  }

  /** Recompute framing after a resize. */
  refresh() { if (this.pose && !this.anim) this.set(this.pose); }

  /** Animate through one or more poses. Resolves when done or cancelled. */
  async move(path: Pose[], ms: number, easing = "cubic-bezier(.25,.7,.2,1)", offsets?: number[]): Promise<boolean> {
    const end = path[path.length - 1];
    if (this.reduced() || ms <= 0) { this.set(end); return true; }
    const start = getComputedStyle(this.el).transform;
    this.stop();
    this.pose = end;
    const frames: Keyframe[] = [{ transform: start === "none" ? "none" : start }];
    path.forEach((p, i) => {
      const f: Keyframe = { transform: css(this.xf(p)) };
      if (offsets && offsets[i] !== undefined) f.offset = offsets[i];
      frames.push(f);
    });
    const endX = this.xf(end);
    this.el.style.transform = css(endX);
    this.el.style.willChange = "transform";
    const a = this.el.animate(frames, { duration: ms, easing });
    this.anim = a;
    try {
      await a.finished;
    } catch {
      return false;
    } finally {
      if (this.anim === a) { this.anim = null; this.el.style.willChange = ""; }
    }
    this.onScale?.(endX.s);
    return true;
  }

  /** Freeze wherever the layer is mid-move. */
  stop() {
    if (!this.anim) return;
    const now = getComputedStyle(this.el).transform;
    this.anim.cancel();
    this.anim = null;
    this.el.style.transform = now;
    this.el.style.willChange = "";
  }
}
