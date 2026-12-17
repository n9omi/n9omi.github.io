import { Router, announce, type Route } from "./router";
import { Camera, fit } from "./camera";
import { HOTSPOTS, POSES, SECTIONS, ORIGINAL_SITE, type Pose } from "./scene";
import { Rain } from "./rain";
import { Wall } from "./wall";
import { Reader } from "./reader";
import { Radio } from "./radio";
import { drawPortrait } from "./portrait";
import { Book } from "./book";
import { getPref, setPref } from "./prefs";

// Shell: owns history, the directory, focus and status. The room is a still
// plate with real controls laid over it; nothing here needs a GPU.

const root = document.documentElement;
const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;

const reducedMQ = matchMedia("(prefers-reduced-motion: reduce)");
const deskMQ = matchMedia("(min-width: 1150px) and (min-height: 600px)");
const phoneMQ = matchMedia("(max-width: 599px)");
const reduced = () => reducedMQ.matches;

const stage = $("stage");
const deskLayer = $("desk-layer");
const dir = $("directory");
const hotspotsEl = $("hotspots");
const portraitEl = $("portrait");

let mode: "desk" | "strip" = "desk";
let navId = 0;
let deskFocusId: string | null = null;
let pendingNote: string | null = null;

const camera = new Camera(deskLayer, stage, reduced);
camera.onScale = (s) => deskLayer.style.setProperty("--cam-s", String(s));

const rain = new Rain($<HTMLCanvasElement>("rain"));
let rainOn = getPref("rain", false);
let still = getPref("still", false);

// ---- hotspots ------------------------------------------------------------

const NAMES: Record<string, string> = {
  wall: "Photo wall",
  speaker: "Radio (speaker)",
  headphones: "Radio (headphones)",
  phone: "Telephone: Workers Hotline Bling",
  book: "Book: notes on The Ecstasy of Communication",
  red: "Red capsule: code rain outside the window",
  blue: "Blue capsule: leave for the original site",
};

const hotEls = HOTSPOTS.map((h) => {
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
  hotspotsEl.append(el);
  return el;
});

const radioButtons = () => [$("hot-speaker"), $("hot-headphones"), ...document.querySelectorAll<HTMLElement>('[data-act="radio"]')];
const radio = new Radio(radioButtons);

function act(name: string) {
  if (name === "wall") router.go({ name: "wall" });
  else if (name === "red") setRain(!rainOn);
  else if (name === "book") router.go({ name: "book" });
  else if (name === "speaker" || name === "headphones" || name === "radio") radio.press();
  else if (name === "motion") setStill(!still);
}

hotspotsEl.addEventListener("click", (e) => {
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
  rain.on = on;
  rain.update();
  $("hot-red").setAttribute("aria-pressed", String(on));
  document.querySelectorAll('[data-act="red"]').forEach((b) => b.setAttribute("aria-pressed", String(on)));
  if (!quiet) announce(on ? "Code rain outside the window." : "The window is back to rain.");
}

function setStill(on: boolean) {
  still = on;
  setPref("still", on);
  root.classList.toggle("still", on);
  rain.moving = !on && !reduced();
  rain.update();
  document.querySelectorAll<HTMLElement>('[data-act="motion"]').forEach((b) => {
    b.setAttribute("aria-pressed", String(on));
    b.textContent = on ? "Resume motion" : "Pause motion";
  });
}
reducedMQ.addEventListener("change", () => setStill(still));

// ---- layout modes ----------------------------------------------------------

function deskPose(): Pose {
  if (mode === "strip" && phoneMQ.matches) return POSES.deskPhone;
  return POSES.desk;
}

function poseFor(r: Route | null): Pose {
  if (r?.name === "app") return POSES.crt;
  if (r?.name === "wall") return POSES.wallPush;
  if (r?.name === "book") return POSES.book;
  return deskPose();
}

function applyMode() {
  mode = deskMQ.matches ? "desk" : "strip";
  root.classList.toggle("mode-desk", mode === "desk");
  root.classList.toggle("mode-strip", mode === "strip");
  if (mode === "desk") {
    dir.classList.add("crt"); dir.classList.remove("dir");
    if (dir.parentElement !== deskLayer) deskLayer.prepend(dir);
  } else {
    dir.classList.remove("crt"); dir.classList.add("dir");
    if (dir.previousElementSibling !== stage) stage.after(dir);
  }
  // In the strip the controls row is the keyboard path; the room is pointer-only.
  for (const h of hotEls) {
    if (mode === "desk") { h.removeAttribute("tabindex"); h.removeAttribute("aria-hidden"); }
    else { h.tabIndex = -1; h.setAttribute("aria-hidden", "true"); }
  }
  relayout();
}

function relayout() {
  camera.set(poseFor(router?.current ?? null));
  wall.camera.refresh();
  const r = stage.getBoundingClientRect();
  const s = fit(deskPose(), r.width || innerWidth, r.height || innerHeight).s;
  rain.resize(s);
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
  rain.visible = to.name === "desk" || to.name === "portrait";
  rain.update();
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
      await camera.move([deskPose()], animate ? 420 : 0, "cubic-bezier(.4,0,.2,1)");
    } else if (from?.name === "book") {
      book.view.classList.remove("open");
      await wait(160);
      if (id !== navId) return;
      book.hide();
      await camera.move([POSES.bookDown, deskPose()], animate ? 520 : 0, "cubic-bezier(.3,0,.2,1)", [0.5, 1]);
    } else if (from?.name === "wall") {
      wall.view.classList.remove("open");
      await wait(180);
      if (id !== navId) return;
      wall.hide();
      camera.set(POSES.wallPush);
      await camera.move([POSES.wallPan, deskPose()], animate ? 640 : 0, "cubic-bezier(.3,0,.2,1)", [0.55, 1]);
    } else {
      reader.hide(); wall.hide();
      camera.set(deskPose());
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
      const mv = camera.move([POSES.crt], 420, "cubic-bezier(.4,0,.2,1)");
      await wait(320);
      if (id !== navId) return;
      reader.show();
      await mv;
    } else {
      camera.set(POSES.crt);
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
      const mv = camera.move([POSES.wallPan, POSES.wallPush], 760, "cubic-bezier(.45,0,.25,1)", [0.45, 1]);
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
      camera.set(POSES.wallPush);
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
      const mv = camera.move([POSES.bookDown, POSES.book], 520, "cubic-bezier(.45,0,.25,1)", [0.4, 1]);
      await wait(380);
      if (id !== navId) return;
      const opening = book.open(true);
      focus($("book-title"));
      await Promise.all([mv, opening]);
    } else {
      camera.set(POSES.book);
      book.open(false);
      focus($("book-title"));
    }
    return;
  }

  if (to.name === "portrait") {
    lock(true);
    reader.hide(); wall.hide();
    camera.set(deskPose());
    portraitEl.hidden = false;
    focus($("portrait-title"));
    drawPortrait($<HTMLCanvasElement>("portrait-canvas")).catch(() => {
      $("portrait-canvas").setAttribute("aria-label", "The portrait couldn’t load just now.");
    });
  }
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

setRain(rainOn, true);
setStill(still);
applyMode();
router.start();
