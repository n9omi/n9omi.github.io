import { Router, announce, type Route } from "./router";
import { SECTIONS, ORIGINAL_SITE } from "./scene";
import { DeskRoom, type PoseName, type RoomView } from "./room";
import { SCREEN, VIEW } from "./window/data";
import { Wall } from "./wall";
import { Reader } from "./reader";
import { Radio } from "./radio";
import { drawPortrait } from "./portrait";
import { Book } from "./book";
import { getPref, setPref } from "./prefs";

// Shell: owns history, the directory, focus and status. The room behind it is
// either the green desk (a still plate with real controls laid over it, no
// GPU needed) or the window room (three.js, loaded on demand). The directory
// and every view work the same in both, and without either.

const root = document.documentElement;
const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;

const reducedMQ = matchMedia("(prefers-reduced-motion: reduce)");
const deskMQ = matchMedia("(min-width: 1150px) and (min-height: 600px)");
const phoneMQ = matchMedia("(max-width: 599px)");
const reduced = () => reducedMQ.matches;

const stage = $("stage");
const deskLayer = $("desk-layer");
const dir = $("directory");
const portraitEl = $("portrait");
const winStage = $("win-stage");
const winOverlay = $("win-overlay");

let mode: "desk" | "strip" = "desk";
let navId = 0;
let deskFocusId: string | null = null;
let pendingNote: string | null = null;

let rainOn = getPref("rain", false);
let still = getPref("still", false);

// ---- rooms -----------------------------------------------------------------

const deskRoom = (() => {
  let r: DeskRoom | null = null;
  return () => (r ??= new DeskRoom({
    stage, layer: deskLayer, hotspots: $("hotspots"), rain: $<HTMLCanvasElement>("rain"), reduced,
    phone: () => mode === "strip" && phoneMQ.matches,
  }));
})();

/** Stands in for the window room while three.js loads: poster and directory only. */
class PosterRoom implements RoomView {
  kind = "window" as const;
  bookCover = false;
  pose: PoseName = "rest";
  async go(to: PoseName) { this.pose = to; }
  relayout() { placePoster(); }
  setRain() {}
  setMoving() {}
  setActive() {}
  hotspots() { return []; }
}

let room: RoomView = root.dataset.room === "window" ? new PosterRoom() : deskRoom();
let pose: PoseName = "rest";

/** Rest view of the window room without three.js: fit VIEW.rest into the stage. */
function restFit() {
  const r = stage.getBoundingClientRect();
  const A = (r.width || 1) / (r.height || 1);
  const v = mode === "strip" && phoneMQ.matches ? VIEW.restPhone : VIEW.rest;
  let w = v.w, h = v.h;
  if (w / h > A) h = w / A; else w = h * A;
  const k = r.width / w;
  const x0 = v.x + v.w / 2 - w / 2, y0 = v.y + v.h / 2 - h / 2;
  return { k, x0, y0 };
}

function placePoster() {
  const { k, x0, y0 } = restFit();
  const img = $("win-poster");
  img.style.width = 1552 * k + "px";
  img.style.transform = `translate(${(60 - x0) * k}px, ${(8 - y0) * k}px)`;
  if (mode === "desk" && dir.classList.contains("win")) {
    // The directory sits on the CRT glass as a flat quad until the 3D room takes over.
    const q = SCREEN.map(([x, y]) => [(x - x0) * k, (y - y0) * k]);
    const w = dir.offsetWidth, h = dir.offsetHeight;
    const sx = (q[1][0] - q[0][0]) / w, sy = (q[3][1] - q[0][1]) / h;
    dir.style.transform = `translate(${q[0][0]}px, ${q[0][1]}px) scale(${sx}, ${sy})`;
  }
}

async function startWindowRoom() {
  winStage.hidden = false;
  try {
    const { WindowRoom } = await import("./window/room");
    const canvas = $<HTMLCanvasElement>("win-canvas");
    const win = new WindowRoom({
      stage, host: winOverlay, canvas, dir, reduced,
      narrow: () => mode === "strip" && phoneMQ.matches,
      deskMode: () => mode === "desk",
      onLost: () => { root.classList.remove("win-ready"); announce("The 3D room stopped drawing. Switch rooms, or reload to try again."); },
    });
    await win.load();
    room = win;
    root.classList.add("win-ready");
    applyMode();
    await win.go(pose, false);
    win.setRain(rainOn);
    win.setMoving(!still && !reduced());
    win.setActive(router.current?.name === "desk" || router.current?.name === "portrait");
  } catch (err) {
    console.warn("window room unavailable", err);
    root.dataset.room = "desk";
    root.classList.replace("room-window", "room-desk");
    winStage.hidden = true;
    room = deskRoom();
    applyMode();
    await room.go(pose, false);
    room.setRain(rainOn);
    announce("This browser can’t draw the window room, so here’s the desk.");
  }
}

const radioButtons = () => [...document.querySelectorAll<HTMLElement>('[data-hot="speaker"], [data-hot="headphones"], [data-hot="radio"], [data-act="radio"]')];
const radio = new Radio(radioButtons);

function act(name: string) {
  if (name === "wall") router.go({ name: "wall" });
  else if (name === "red") setRain(!rainOn);
  else if (name === "book") router.go({ name: "book" });
  else if (name === "speaker" || name === "headphones" || name === "radio") radio.press();
  else if (name === "motion") setStill(!still);
  else if (name === "room") switchRoom();
}

function switchRoom() {
  const next = room.kind === "window" ? "desk" : "window";
  try { localStorage.setItem("n9omi.matrix.room", next); } catch { /* not kept */ }
  const u = new URL(location.href);
  u.searchParams.set("room", next);
  location.replace(u.toString());
}

document.addEventListener("click", (e) => {
  const el = (e.target as HTMLElement).closest<HTMLElement>(".hot");
  if (!el || el.tagName === "A") return;
  act(el.dataset.hot!);
});
document.addEventListener("click", (e) => {
  const b = (e.target as HTMLElement).closest<HTMLElement>("[data-act]");
  if (b) act(b.dataset.act!);
});

// ---- rain and motion -------------------------------------------------------

function setRain(on: boolean, quiet = false) {
  rainOn = on;
  setPref("rain", on);
  root.classList.toggle("rain-on", on);
  room.setRain(on);
  document.getElementById("hot-red")?.setAttribute("aria-pressed", String(on));
  document.querySelectorAll('[data-act="red"]').forEach((b) => b.setAttribute("aria-pressed", String(on)));
  if (!quiet) announce(on ? "Code rain outside the window." : "The window is back to rain.");
}

function setStill(on: boolean) {
  still = on;
  setPref("still", on);
  root.classList.toggle("still", on);
  room.setMoving(!on && !reduced());
  document.querySelectorAll<HTMLElement>('[data-act="motion"]').forEach((b) => {
    b.setAttribute("aria-pressed", String(on));
    b.textContent = on ? "Resume motion" : "Pause motion";
  });
}
reducedMQ.addEventListener("change", () => setStill(still));

// ---- layout modes ----------------------------------------------------------

function applyMode() {
  mode = deskMQ.matches ? "desk" : "strip";
  root.classList.toggle("mode-desk", mode === "desk");
  root.classList.toggle("mode-strip", mode === "strip");
  const win = room.kind === "window";
  if (mode === "desk") {
    dir.classList.add("crt"); dir.classList.remove("dir");
    dir.classList.toggle("win", win);
    const home = win ? winOverlay : deskLayer;
    if (dir.parentElement !== home) home.prepend(dir);
  } else {
    dir.classList.remove("crt", "win"); dir.classList.add("dir");
    dir.style.transform = "";
    if (dir.previousElementSibling !== stage) stage.after(dir);
  }
  // In the strip the controls row is the keyboard path; the room is pointer-only.
  for (const h of room.hotspots()) {
    if (mode === "desk") { h.removeAttribute("tabindex"); h.removeAttribute("aria-hidden"); }
    else { h.tabIndex = -1; h.setAttribute("aria-hidden", "true"); }
  }
  document.querySelectorAll<HTMLElement>('[data-act="room"]').forEach((b) => {
    b.textContent = win ? "Switch to the desk room" : "Switch to the window room";
  });
  relayout();
}

function relayout() {
  room.relayout();
  wall.camera.refresh();
}

let resizeRaf = 0;
addEventListener("resize", () => {
  cancelAnimationFrame(resizeRaf);
  resizeRaf = requestAnimationFrame(relayout);
});
deskMQ.addEventListener("change", applyMode);
phoneMQ.addEventListener("change", applyMode);

// ---- directory and terminal --------------------------------------------------

dir.querySelectorAll<HTMLAnchorElement>("a[data-section]").forEach((a) => {
  const s = SECTIONS.find((x) => x.id === a.dataset.section);
  if (!s) return;
  a.id = "dir-" + s.id;
  if (s.kind !== "app") return;
  const target: Route = s.id === "smile" ? { name: "portrait" } : { name: "app", section: s.id };
  a.href = s.id === "smile" ? "#/portrait" : "#/app/" + s.id;
  a.addEventListener("click", (e) => {
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return;
    e.preventDefault();
    router.go(target);
  });
});

const miniInput = $<HTMLInputElement>("mini-input");
const echo = $("mini-echo");
$("mini").addEventListener("submit", (e) => {
  e.preventDefault();
  const raw = miniInput.value.trim();
  miniInput.value = "";
  run(raw);
});
miniInput.addEventListener("keydown", (e) => {
  if (e.key === "Escape" && miniInput.value) { e.stopPropagation(); miniInput.value = ""; }
});

function run(raw: string) {
  const say = (t: string) => { echo.textContent = t; };
  if (!raw) return;
  const [cmd0, ...rest] = raw.toLowerCase().split(/\s+/);
  let cmd = cmd0, arg = rest.join(" ");
  if (["cd", "open", "cat", "less", "go"].includes(cmd)) { cmd = arg; arg = ""; }
  cmd = cmd.replace(/^~?\/?/, "").replace(/\/$/, "");
  if (cmd === "help" || cmd === "?") return say("cd <section> · ls · wall · book · radio · red · blue · clear");
  if (cmd === "ls" || cmd === "dir") return say(SECTIONS.map((s) => s.id).join("  "));
  if (cmd === "clear") return say("");
  if (cmd === "wall") { say(""); return router.go({ name: "wall" }); }
  if (cmd === "radio" || cmd === "play") { say(""); return radio.press(); }
  if (cmd === "book" || cmd === "notes") { say(""); return router.go({ name: "book" }); }
  if (cmd === "red") { setRain(!rainOn); return say(rainOn ? "code rain on" : "code rain off"); }
  if (["blue", "exit", "logout", "quit"].includes(cmd)) { location.href = ORIGINAL_SITE; return; }
  if (cmd === ":)" || cmd === "smile") { say(""); return router.go({ name: "portrait" }); }
  const s = SECTIONS.find((x) => x.id === cmd) ?? SECTIONS.find((x) => x.label.toLowerCase().startsWith(cmd));
  if (!s) return say(`${cmd0}: not found. Try help.`);
  say("");
  if (s.kind === "link") { location.href = s.href; return; }
  if (s.id === "smile") return router.go({ name: "portrait" });
  router.go({ name: "app", section: s.id });
}

// ---- views -----------------------------------------------------------------

const wait = (ms: number) => new Promise((r) => setTimeout(r, reduced() ? 0 : ms));

const reader = new Reader({
  go: (r, replace) => router.go(r, { replace }),
  up: () => router.up(),
});

const wall = new Wall(
  {
    open: (id, replace) => router.go({ name: "wall", id }, { replace }),
    rest: () => router.up(),
    desk: () => router.go({ name: "desk" }, { replace: true }),
  },
  reduced,
  () => innerWidth < 700 && innerHeight > innerWidth,
);

const book = new Book(
  {
    turn: (page) => router.go({ name: "book", page }, { replace: true }),
    close: () => router.go({ name: "desk" }, { replace: true }),
  },
  reduced,
);

function lock(on: boolean) { root.classList.toggle("locked", on); }

function rememberDeskFocus() {
  const a = document.activeElement as HTMLElement | null;
  if (a && a.id && $("room").contains(a)) deskFocusId = a.id;
}
document.addEventListener("focusin", () => { if (router.current?.name === "desk") rememberDeskFocus(); });

function focus(el: HTMLElement | null) { el?.focus({ preventScroll: true }); }

async function render(to: Route, from: Route | null, how: string) {
  const id = ++navId;
  const cold = how === "cold" || !from;
  const animate = !cold && !reduced();
  room.setActive(to.name === "desk" || to.name === "portrait");
  if (from?.name === "desk") rememberDeskFocus();

  if (to.name !== "portrait" && !portraitEl.hidden) portraitEl.hidden = true;
  if (to.name !== "book" && from?.name === "book" && to.name !== "desk") book.hide();

  if (to.name === "desk") {
    lock(false);
    if (from?.name === "app") {
      reader.el.classList.remove("open");
      await wait(100);
      if (id !== navId) return;
      reader.hide();
      await goRoom("rest", animate);
    } else if (from?.name === "book") {
      book.view.classList.remove("open");
      await wait(160);
      if (id !== navId) return;
      book.hide();
      await goRoom("rest", animate);
    } else if (from?.name === "wall") {
      wall.view.classList.remove("open");
      await wait(180);
      if (id !== navId) return;
      wall.hide();
      await goRoom("rest", animate);
    } else {
      reader.hide(); wall.hide();
      await goRoom("rest", false);
    }
    if (id !== navId) return;
    const back = deskFocusId ? document.getElementById(deskFocusId) : null;
    if (!cold) focus(back && back.offsetParent !== null ? back : dir);
    return;
  }

  if (to.name === "app") {
    lock(true);
    const prevFile = from?.name === "app" && from.section === "35mm" ? from.id ?? null : null;
    const ok = await reader.open(to.section, to.id, to.query);
    if (id !== navId) return;
    if (!ok) {
      const parentRoute: Route = to.id ? { name: "app", section: to.section } : { name: "desk" };
      router.go(parentRoute, { replace: true });
      announce(to.id ? "That file isn’t in the folder, so here’s the folder." : "There’s no section by that name, so here’s the desk.");
      return;
    }
    if (from?.name === "app") { focus(reader.focusTarget(prevFile)); return; }
    wall.hide();
    if (from?.name === "desk" && animate) {
      const mv = goRoom("crt", true);
      await wait(320);
      if (id !== navId) return;
      reader.show();
      await mv;
    } else {
      goRoom("crt", false);
      reader.show();
    }
    if (id !== navId) return;
    focus(reader.focusTarget());
    return;
  }

  if (to.name === "wall") {
    lock(true);
    reader.hide();
    const building = wall.ensure().catch(() => undefined);
    if (from?.name === "wall") {
      await building;
      if (id !== navId) return;
      if (to.id && !wall.has(to.id)) return unknownPrint();
      await wall.select(to.id ?? null, !reduced());
      if (id !== navId) return;
      focus(to.id ? $("print-heading") : null);
      if (!to.id) wall.focusPrint(from.id ?? null);
      return;
    }
    if (from?.name === "desk" && animate) {
      // Pan left, then push in toward the plaster; the wall fades up at the end.
      const mv = goRoom("wall", true);
      await building;
      await wait(Math.max(0, 500 - 0));
      if (id !== navId) return;
      if (to.id && !wall.has(to.id)) return unknownPrint();
      wall.camera.set({ ...wall.restPose(), x: 0, w: wall.restPose().w * 0.86, h: wall.restPose().h * 0.86 });
      wall.show();
      await wall.select(to.id ?? null, true);
      await mv;
    } else {
      await building;
      if (id !== navId) return;
      if (to.id && !wall.has(to.id)) return unknownPrint();
      goRoom("wall", false);
      wall.show();
      await wall.select(to.id ?? null, false);
    }
    if (id !== navId) return;
    focus(to.id ? $("print-heading") : $("wall-title"));
    return;
  }

  if (to.name === "book") {
    lock(true);
    reader.hide(); wall.hide();
    await book.ensure();
    if (id !== navId) return;
    const page = to.page ?? 1;
    if (!book.has(page)) {
      pendingNote = "That page isn’t in the notebook, so here’s the first page.";
      router.go({ name: "book" }, { replace: true });
      return;
    }
    if (from?.name === "book") {
      book.go(page, !reduced());
      announce(pendingNote ?? $("book-pos").textContent ?? "");
      pendingNote = null;
      return;
    }
    book.page = page;
    if (from?.name === "desk" && animate) {
      const mv = goRoom("book", true);
      await wait(380);
      if (id !== navId) return;
      const opening = book.open(room.bookCover);
      focus($("book-title"));
      await Promise.all([mv, opening]);
    } else {
      goRoom("book", false);
      book.open(false);
      focus($("book-title"));
    }
    return;
  }

  if (to.name === "portrait") {
    lock(true);
    reader.hide(); wall.hide();
    goRoom("rest", false);
    portraitEl.hidden = false;
    focus($("portrait-title"));
    drawPortrait($<HTMLCanvasElement>("portrait-canvas")).catch(() => {
      $("portrait-canvas").setAttribute("aria-label", "The portrait couldn’t load just now.");
    });
  }
}

function goRoom(p: PoseName, animate: boolean) {
  pose = p;
  return room.go(p, animate);
}

function unknownPrint() {
  router.go({ name: "wall" }, { replace: true });
  announce("That photo isn’t on the wall, so here’s the wall.");
}

$("portrait-close").addEventListener("click", () => router.up());

// Skip link: jump to the directory without touching the route.
document.querySelector<HTMLAnchorElement>(".skip")!.addEventListener("click", (e) => {
  e.preventDefault();
  if (router.current?.name !== "desk") router.go({ name: "desk" });
  dir.focus();
});

document.addEventListener("keydown", (e) => {
  if (e.key !== "Escape" || e.defaultPrevented) return;
  if (radio.open && $("radio").contains(document.activeElement)) return;
  if (router.current && router.current.name !== "desk") { e.preventDefault(); router.up(); }
});

const router = new Router((to, from, how) => { render(to, from, how); });

// ---- start -----------------------------------------------------------------

if (room.kind === "window") winStage.hidden = false;
setRain(rainOn, true);
setStill(still);
applyMode();
router.start();
if (root.dataset.room === "window") startWindowRoom();
// Keyboard focus in the room settles any pointer parallax.
$("room").addEventListener("focusin", () => (room as RoomView & { settle?: () => void }).settle?.());
