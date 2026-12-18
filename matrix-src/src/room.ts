import { Camera, fit } from "./camera";
import { Rain } from "./rain";
import { HOTSPOTS, POSES, type Pose } from "./scene";

// A room is whatever draws the desk behind the shell's views: the 2.5D desk
// (still render + DOM) or the window room (three.js). The shell asks it to
// move between the same four poses and to switch the red window on and off.

export type PoseName = "rest" | "crt" | "wall" | "book";

export interface RoomView {
  kind: "desk" | "window";
  /** Whether the book view should play the cover opening (the desk room's book has one). */
  bookCover: boolean;
  go(to: PoseName, animate: boolean): Promise<void>;
  relayout(): void;
  setRain(on: boolean): void;
  setMoving(on: boolean): void;
  /** False while a full-screen view covers the room, so it can stop drawing. */
  setActive(on: boolean): void;
  hotspots(): HTMLElement[];
}

const NAMES: Record<string, string> = {
  wall: "Photo wall",
  speaker: "Radio (speaker)",
  headphones: "Radio (headphones)",
  phone: "Telephone: Workers Hotline Bling",
  book: "Book: notes on The Ecstasy of Communication",
  red: "Red capsule: code rain outside the window",
  blue: "Blue capsule: leave for the original site",
};

/** The first room: the green desk render with HTML laid over it. */
export class DeskRoom implements RoomView {
  kind = "desk" as const;
  bookCover = true;
  private camera: Camera;
  private rain: Rain;
  private els: HTMLElement[];
  private current: PoseName = "rest";
  private stage: HTMLElement;
  private layer: HTMLElement;
  private reduced: () => boolean;
  private phone: () => boolean;

  constructor(o: { stage: HTMLElement; layer: HTMLElement; hotspots: HTMLElement; rain: HTMLCanvasElement; reduced: () => boolean; phone: () => boolean }) {
    this.stage = o.stage;
    this.layer = o.layer;
    this.reduced = o.reduced;
    this.phone = o.phone;
    this.camera = new Camera(o.layer, o.stage, o.reduced);
    this.camera.onScale = (s) => o.layer.style.setProperty("--cam-s", String(s));
    this.rain = new Rain(o.rain);
    this.els = HOTSPOTS.map((h) => {
      const el = h.kind === "link" ? document.createElement("a") : document.createElement("button");
      if (el instanceof HTMLAnchorElement) el.href = h.href!;
      else el.type = "button";
      el.id = "hot-" + h.id;
      el.className = "hot hot-" + h.id;
      el.dataset.hot = h.id;
      el.style.left = h.rect.x + "px";
      el.style.top = h.rect.y + "px";
      el.style.width = h.rect.w + "px";
      el.style.height = h.rect.h + "px";
      el.setAttribute("aria-label", NAMES[h.id] ?? h.label);
      const tag = document.createElement("span");
      tag.className = "tag";
      tag.setAttribute("aria-hidden", "true");
      tag.textContent = h.label;
      el.append(tag);
      o.hotspots.append(el);
      return el;
    });
  }

  private restPose(): Pose { return this.phone() ? POSES.deskPhone : POSES.desk; }
  private poseOf(p: PoseName): Pose {
    return p === "crt" ? POSES.crt : p === "wall" ? POSES.wallPush : p === "book" ? POSES.book : this.restPose();
  }

  async go(to: PoseName, animate: boolean) {
    const from = this.current;
    this.current = to;
    if (!animate || this.reduced()) { this.camera.set(this.poseOf(to)); return; }
    if (to === "crt") await this.camera.move([POSES.crt], 420, "cubic-bezier(.4,0,.2,1)");
    else if (to === "wall") await this.camera.move([POSES.wallPan, POSES.wallPush], 760, "cubic-bezier(.45,0,.25,1)", [0.45, 1]);
    else if (to === "book") await this.camera.move([POSES.bookDown, POSES.book], 520, "cubic-bezier(.45,0,.25,1)", [0.4, 1]);
    else if (from === "crt") await this.camera.move([this.restPose()], 420, "cubic-bezier(.4,0,.2,1)");
    else if (from === "wall") { this.camera.set(POSES.wallPush); await this.camera.move([POSES.wallPan, this.restPose()], 640, "cubic-bezier(.3,0,.2,1)", [0.55, 1]); }
    else if (from === "book") await this.camera.move([POSES.bookDown, this.restPose()], 520, "cubic-bezier(.3,0,.2,1)", [0.5, 1]);
    else this.camera.set(this.restPose());
  }

  relayout() {
    this.camera.set(this.poseOf(this.current));
    const r = this.stage.getBoundingClientRect();
    this.rain.resize(fit(this.restPose(), r.width || innerWidth, r.height || innerHeight).s);
  }

  setRain(on: boolean) { this.rain.on = on; this.rain.update(); }
  setMoving(on: boolean) { this.rain.moving = on; this.rain.update(); }
  setActive(on: boolean) { this.rain.visible = on; this.rain.update(); }
  hotspots() { return this.els; }
  show(on: boolean) { this.layer.hidden = !on; }
}
