import baseUrl from "./assets/window-base.webp";
import maskUrl from "./assets/window-mask.webp";
import { WINDOW } from "./scene";

// Code rain for the red state. Drawn only inside the window's mask, over a
// green copy of the same skyline so the silhouette stays. The glyph set is our
// own: numerals, Greek and maths from the research, some of them mirrored.
const GLYPHS = "0123456789ΣΔΛΞΠΦΨΩαβγδεζηθλμξπρστφψω∂∫∑∏√∞≈≠±×÷∇∈∀∃¬<>=+:*|ABCDEFHKLMNRTXZ";
const MIRRORED = 0.35; // share of glyph variants drawn mirrored
const FONT_SRC_PX = 14; // glyph size in source pixels of the desk plate

function mulberry32(a: number) {
  return () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

type Col = { head: number; speed: number; len: number; bright: number };

function loadImage(src: string) {
  return new Promise<HTMLImageElement>((ok, fail) => {
    const i = new Image();
    i.decoding = "async";
    i.onload = () => ok(i);
    i.onerror = fail;
    i.src = src;
  });
}

export class Rain {
  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private base?: HTMLImageElement;
  private mask?: HTMLImageElement;
  private atlas = document.createElement("canvas");
  private variants = 0;
  private cw = 0; private ch = 0; private cols: Col[] = []; private rows = 0;
  private grid = new Uint16Array(0);
  private rng = mulberry32(89);
  private raf = 0; private last = 0; private acc = 0;
  private scale = 1;
  private loaded: Promise<void>;
  on = false;
  moving = true;
  visible = true;

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    this.ctx = canvas.getContext("2d")!;
    this.loaded = Promise.all([loadImage(baseUrl), loadImage(maskUrl), document.fonts.ready])
      .then(([b, m]) => { this.base = b; this.mask = m; })
      .catch(() => { /* keep the plain window */ });
    document.addEventListener("visibilitychange", () => this.update());
  }

  /** scale: device pixels per source pixel, already including the camera. */
  async resize(scale: number) {
    const cap = innerWidth < 768 ? 1 : 1.5;
    const dpr = Math.min(devicePixelRatio || 1, cap);
    const s = Math.min(scale * dpr, 2.2);
    if (Math.abs(s - this.scale) < 0.01 && this.cols.length) return;
    this.scale = s;
    await this.loaded;
    const W = Math.max(1, Math.round(WINDOW.w * s)), H = Math.max(1, Math.round(WINDOW.h * s));
    this.canvas.width = W; this.canvas.height = H;
    this.buildAtlas();
    this.rng = mulberry32(89);
    const n = Math.ceil(W / this.cw);
    this.rows = Math.ceil(H / this.ch);
    this.cols = Array.from({ length: n }, () => this.newCol(true));
    this.grid = new Uint16Array(n * this.rows);
    for (let i = 0; i < this.grid.length; i++) this.grid[i] = Math.floor(this.rng() * this.variants);
    this.draw();
    this.update();
  }

  private newCol(initial: boolean): Col {
    const r = this.rng;
    return {
      head: initial ? r() * this.rows * 1.6 - this.rows * 0.4 : -r() * this.rows * 0.8,
      speed: 5 + r() * 13,
      len: 8 + Math.floor(r() * 22),
      bright: r() < 0.25 ? 0.45 + r() * 0.2 : 0.75 + r() * 0.25,
    };
  }

  private buildAtlas() {
    const px = FONT_SRC_PX * this.scale;
    this.cw = Math.ceil(px * 0.64);
    this.ch = Math.ceil(px * 1.08);
    const plain = [...GLYPHS];
    const mirrored = plain.filter((_, i) => (i * 7919) % 100 < MIRRORED * 100);
    const list = [...plain.map((g) => ({ g, m: false })), ...mirrored.map((g) => ({ g, m: true }))];
    this.variants = list.length;
    const a = this.atlas;
    a.width = this.cw * list.length; a.height = this.ch * 2;
    const c = a.getContext("2d")!;
    c.clearRect(0, 0, a.width, a.height);
    c.font = `${px}px "DejaVu Sans Mono", monospace`;
    c.textAlign = "center"; c.textBaseline = "middle";
    list.forEach(({ g, m }, i) => {
      for (let tone = 0; tone < 2; tone++) {
        c.save();
        c.translate(i * this.cw + this.cw / 2, tone * this.ch + this.ch / 2);
        if (m) c.scale(-1, 1);
        if (tone === 0) { c.shadowColor = "rgba(120,255,170,.9)"; c.shadowBlur = px * 0.45; c.fillStyle = "#e6fff0"; }
        else { c.fillStyle = "#2fd36a"; }
        c.fillText(g, 0, 0);
        c.restore();
      }
    });
  }

  private step(dt: number) {
    for (let i = 0; i < this.cols.length; i++) {
      const col = this.cols[i];
      col.head += col.speed * dt;
      if (col.head - col.len > this.rows) this.cols[i] = this.newCol(false);
    }
    const flips = Math.ceil(this.grid.length * 0.02);
    for (let k = 0; k < flips; k++) {
      this.grid[Math.floor(this.rng() * this.grid.length)] = Math.floor(this.rng() * this.variants);
    }
  }

  private draw() {
    const { ctx, canvas } = this;
    const W = canvas.width, H = canvas.height;
    if (!this.base || !this.mask || !this.cols.length) return;
    ctx.globalCompositeOperation = "source-over";
    ctx.globalAlpha = 1;
    ctx.drawImage(this.base, 0, 0, W, H);
    ctx.globalCompositeOperation = "lighter";
    for (let i = 0; i < this.cols.length; i++) {
      const col = this.cols[i];
      const top = Math.floor(col.head);
      for (let k = 0; k < col.len; k++) {
        const r = top - k;
        if (r < 0 || r >= this.rows) continue;
        const tone = k === 0 ? 0 : 1;
        ctx.globalAlpha = k === 0 ? col.bright : col.bright * 0.85 * Math.pow(1 - k / col.len, 1.6);
        const g = this.grid[i * this.rows + r];
        ctx.drawImage(this.atlas, g * this.cw, tone * this.ch, this.cw, this.ch, i * this.cw, r * this.ch, this.cw, this.ch);
      }
    }
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = "destination-in";
    ctx.drawImage(this.mask, 0, 0, W, H);
    ctx.globalCompositeOperation = "source-over";
  }

  /** Start or stop the loop to match on/moving/visible/tab state. */
  update() {
    const run = this.on && this.moving && this.visible && !document.hidden && this.cols.length > 0;
    if (run && !this.raf) {
      this.last = performance.now();
      const tick = (t: number) => {
        const dt = Math.min(0.1, (t - this.last) / 1000);
        this.last = t;
        this.acc += dt;
        if (this.acc >= 1 / 30) { this.step(this.acc); this.draw(); this.acc = 0; }
        this.raf = requestAnimationFrame(tick);
      };
      this.raf = requestAnimationFrame(tick);
    } else if (!run && this.raf) {
      cancelAnimationFrame(this.raf);
      this.raf = 0;
    }
    if (!run && this.on) this.draw(); // a still glyph field
  }

  dispose() { cancelAnimationFrame(this.raf); this.raf = 0; }
}
