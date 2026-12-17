import { Camera } from "./camera";
import { loadPhotos, loadWall, type Photo, CREDIT } from "./photos";
import { POSES, PRINT_LIGHT, PRINT_SLOTS, WALL, type Pose } from "./scene";

// The far-left wall: taped prints on plaster. The plate is a render with the
// prints removed; each print is a real button holding the real photograph, so
// the wall and the 35mm folder always show the same picture for an ID.

type Nav = { open(id: string, replace: boolean): void; rest(): void; desk(): void };

export class Wall {
  view = document.getElementById("wall-view") as HTMLElement;
  private stageEl = document.getElementById("wall-stage") as HTMLElement;
  private layer = document.getElementById("wall-layer") as HTMLElement;
  private printsEl = document.getElementById("prints") as HTMLElement;
  private caption = document.getElementById("wall-caption") as HTMLElement;
  private bar = document.getElementById("wall-bar") as HTMLElement;
  camera: Camera;
  photos: (Photo | null)[] = [];
  selected: string | null = null;
  private built: Promise<void> | null = null;
  private nav: Nav;
  private narrow: () => boolean;

  constructor(nav: Nav, reduced: () => boolean, narrow: () => boolean) {
    this.nav = nav;
    this.narrow = narrow;
    this.camera = new Camera(this.layer, this.stageEl, reduced);
    this.bar.addEventListener("click", (e) => {
      const b = (e.target as HTMLElement).closest<HTMLElement>("[data-wall]");
      if (!b) return;
      const act = b.dataset.wall;
      if (act === "prev") this.step(-1);
      else if (act === "next") this.step(1);
      else if (act === "back") this.nav.rest();
      else if (act === "desk") this.nav.desk();
    });
    document.addEventListener("keydown", (e) => {
      if (this.view.hidden || e.altKey || e.ctrlKey || e.metaKey) return;
      if ((e.target as HTMLElement).closest("input, textarea, select")) return;
      if (e.key === "ArrowLeft") { e.preventDefault(); this.step(-1); }
      if (e.key === "ArrowRight") { e.preventDefault(); this.step(1); }
    });
  }

  ensure(): Promise<void> {
    if (!this.built) this.built = this.build().catch((err) => { this.built = null; throw err; });
    return this.built;
  }

  private async build() {
    this.printsEl.textContent = "";
    let photos: Photo[] = [];
    let failed = false;
    try { photos = await loadPhotos(); } catch { failed = true; }
    const wanted = await loadWall();
    const byId = new Map(photos.map((p) => [p.id, p]));
    const used = new Set<string>();
    this.photos = PRINT_SLOTS.map((slot, i) => {
      const portrait = slot.h > slot.w;
      let p = byId.get(wanted[i] ?? "") ?? null;
      if (!p) p = photos.find((q) => !used.has(q.id) && (q.h > q.w) === portrait) ?? null;
      if (p) used.add(p.id);
      return p;
    });
    PRINT_SLOTS.forEach((slot, i) => {
      const p = this.photos[i];
      const b = document.createElement("button");
      b.type = "button";
      b.className = "print";
      b.style.left = `${slot.cx - slot.w / 2}px`;
      b.style.top = `${slot.cy - slot.h / 2}px`;
      b.style.width = `${slot.w}px`;
      b.style.height = `${slot.h}px`;
      b.style.setProperty("--rot", `${slot.rot}deg`);
      b.style.setProperty("--light", String(PRINT_LIGHT[i]));
      b.setAttribute("aria-label", p ? `Print ${i + 1} of 6: ${p.caption || "untitled"}` : `Print ${i + 1} of 6: photo unavailable`);
      const frame = document.createElement("span");
      frame.className = "print-photo";
      if (p) {
        const img = document.createElement("img");
        img.alt = "";
        img.decoding = "async";
        img.src = p.mid;
        img.onerror = () => frame.classList.add("missing");
        frame.append(img);
        b.dataset.id = p.id;
        b.addEventListener("click", () => this.nav.open(p.id, this.selected !== null));
      } else {
        frame.classList.add("missing");
        b.disabled = true;
      }
      const t1 = document.createElement("span"); t1.className = "tape tl";
      const t2 = document.createElement("span"); t2.className = "tape tr";
      b.append(frame, t1, t2);
      this.printsEl.append(b);
    });
    if (failed) {
      this.caption.hidden = false;
      this.caption.innerHTML = "";
      const msg = document.createElement("p");
      msg.textContent = "Couldn’t load the photographs just now.";
      const retry = document.createElement("button");
      retry.type = "button";
      retry.textContent = "Retry";
      retry.onclick = () => { this.built = null; this.ensure().then(() => this.select(this.selected)); };
      this.caption.append(msg, retry);
    }
  }

  has(id: string) { return this.photos.some((p) => p?.id === id); }

  restPose(): Pose {
    // Phones get one column of prints with plaster around it.
    if (this.narrow()) return { x: 70, y: 20, w: 460, h: 820, fit: "cover" };
    return POSES.wall;
  }

  private printPose(i: number): Pose {
    const s = PRINT_SLOTS[i];
    if (this.narrow()) {
      // Fill the phone: frame the print near the top, leave room for the dock.
      const r = this.view.getBoundingClientRect();
      const w = Math.max(s.w * 1.1, s.h * 0.75);
      const h = w * (r.height / Math.max(1, r.width));
      const clamp = (v: number, lo: number, hi: number) => (hi < lo ? (lo + hi) / 2 : Math.min(hi, Math.max(lo, v)));
      return { x: clamp(s.cx - w / 2, 0, WALL.w - w), y: clamp(s.cy - h * 0.36, 0, WALL.h - h), w, h, fit: "contain" };
    }
    const w = Math.max(s.w, s.h * 0.9) * 1.5, h = Math.max(s.h, s.w * 0.6) * 1.5;
    return { x: s.cx - w / 2, y: s.cy - h / 2 + h * 0.08, w, h, fit: "contain" };
  }

  show() { this.view.hidden = false; requestAnimationFrame(() => this.view.classList.add("open")); }
  hide() { this.view.classList.remove("open"); this.view.hidden = true; }

  /** Inspect a print (id) or step back to the whole wall (null). */
  async select(id: string | null, animate = true) {
    const i = id ? this.photos.findIndex((p) => p?.id === id) : -1;
    this.selected = i >= 0 ? id : null;
    const ms = animate ? 240 : 0;
    this.printsEl.querySelectorAll<HTMLElement>(".print").forEach((b, j) => {
      b.classList.toggle("on", j === i);
      const img = b.querySelector("img");
      const p = this.photos[j];
      if (img && p) img.src = j === i ? p.full : p.mid;
    });
    this.view.classList.toggle("inspecting", i >= 0);
    (this.bar.querySelector('[data-wall="back"]') as HTMLElement).hidden = i < 0;
    this.renderCaption(i);
    await this.camera.move([i >= 0 ? this.printPose(i) : this.restPose()], ms, "cubic-bezier(.3,.6,.2,1)");
  }

  focusSelected() {
    const b = this.selected ? this.printsEl.querySelector<HTMLElement>(`.print[data-id="${this.selected}"]`) : null;
    (b ?? document.getElementById("wall-title"))?.focus({ preventScroll: true });
  }

  focusPrint(id: string | null) {
    const b = id ? this.printsEl.querySelector<HTMLElement>(`.print[data-id="${id}"]`) : null;
    b?.focus({ preventScroll: true });
  }

  private renderCaption(i: number) {
    const p = i >= 0 ? this.photos[i] : null;
    if (!p) { if (!this.caption.querySelector("button")) this.caption.hidden = true; return; }
    this.caption.hidden = false;
    this.caption.innerHTML = "";
    const h = document.createElement("h2");
    h.id = "print-heading";
    h.tabIndex = -1;
    h.textContent = p.file;
    const cap = document.createElement("p");
    cap.textContent = `${p.caption || "Untitled"} · ${CREDIT} · print ${i + 1} of 6`;
    const a = document.createElement("a");
    a.href = p.page; a.rel = "noopener";
    a.innerHTML = 'View on Flickr<span class="ext" aria-label="(external)"> ↗</span>';
    this.caption.append(h, cap, a);
  }

  private step(d: number) {
    const ids = this.photos.map((p) => p?.id ?? null);
    const n = ids.length;
    let i = this.selected ? ids.indexOf(this.selected) : (d > 0 ? -1 : n);
    for (let k = 0; k < n; k++) {
      i = (i + d + n) % n;
      const id = ids[i];
      if (id) { this.nav.open(id, this.selected !== null); return; }
    }
  }
}
