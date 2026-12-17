// Hash routes, so GitHub Pages needs no rewrites and deep links work on a cold
// load. The URL holds the view and selection; preferences live elsewhere.
//   #/desk                 the room
//   #/app/<section>        a section in the reader (cv, labor, commodities, …)
//   #/app/35mm/<photoId>   a file in the 35mm folder
//   #/wall, #/wall/<id>    the photo wall, a print on it
//   #/portrait             the :) portrait
//   #/book, #/book/<page>  the notebook on the desk

export type Route =
  | { name: "desk" }
  | { name: "app"; section: string; id?: string; query?: string }
  | { name: "wall"; id?: string }
  | { name: "portrait" }
  | { name: "book"; page?: number };

export function parse(hash: string): Route | null {
  const raw = hash.replace(/^#/, "");
  if (raw === "" || raw === "/" || raw === "/desk") return { name: "desk" };
  const [path, query] = raw.split("?");
  const parts = path.split("/").filter(Boolean).map(decodeURIComponent);
  if (parts[0] === "app" && parts[1]) {
    return { name: "app", section: parts[1], id: parts[2], query: query || undefined };
  }
  if (parts[0] === "wall") return { name: "wall", id: parts[1] };
  if (parts[0] === "portrait") return { name: "portrait" };
  if (parts[0] === "book") {
    if (!parts[1]) return { name: "book" };
    const n = Number(parts[1]);
    return { name: "book", page: Number.isInteger(n) ? n : -1 };
  }
  return null;
}

export function format(r: Route): string {
  switch (r.name) {
    case "desk": return "#/desk";
    case "app": return "#/app/" + encodeURIComponent(r.section) + (r.id ? "/" + encodeURIComponent(r.id) : "") + (r.query ? "?" + r.query : "");
    case "wall": return "#/wall" + (r.id ? "/" + encodeURIComponent(r.id) : "");
    case "portrait": return "#/portrait";
    case "book": return "#/book" + (r.page && r.page > 1 ? "/" + r.page : "");
  }
}

/** Where Escape and the Back controls go from a route. */
export function parent(r: Route): Route {
  if (r.name === "app" && r.id) return { name: "app", section: r.section };
  if (r.name === "wall" && r.id) return { name: "wall" };
  return { name: "desk" };
}

type Listener = (to: Route, from: Route | null, how: "push" | "replace" | "pop" | "cold") => void;

export class Router {
  current: Route | null = null;
  private listener: Listener;

  constructor(listener: Listener) {
    this.listener = listener;
    window.addEventListener("popstate", () => this.fromLocation("pop"));
    // Someone typing a hash into the address bar.
    window.addEventListener("hashchange", () => {
      if (format(this.current ?? { name: "desk" }) !== location.hash) this.fromLocation("pop");
    });
  }

  start() { this.fromLocation("cold"); }

  private fromLocation(how: "pop" | "cold") {
    const r = parse(location.hash);
    if (!r) {
      history.replaceState(history.state, "", "#/desk");
      this.apply({ name: "desk" }, how, "That address isn’t part of the desk, so here’s the desk.");
      return;
    }
    this.apply(r, how);
  }

  private apply(to: Route, how: "push" | "replace" | "pop" | "cold", note?: string) {
    const from = this.current;
    this.current = to;
    this.listener(to, from, how);
    if (note) announce(note);
  }

  /** Push to enter a view; replace for adjacent items and filters. */
  go(to: Route, opts: { replace?: boolean } = {}) {
    const hash = format(to);
    if (this.current && format(this.current) === hash) return;
    if (opts.replace) {
      history.replaceState({ m: 1, from: history.state?.from ?? null }, "", hash);
      this.apply(to, "replace");
    } else {
      history.pushState({ m: 1, from: this.current ? format(this.current) : null }, "", hash);
      this.apply(to, "push");
    }
  }

  /** Escape and Back: pop our own entry if it leads to the parent, else replace. */
  up() {
    if (!this.current) return;
    const p = parent(this.current);
    if (history.state?.m && history.state.from === format(p)) history.back();
    else this.go(p, { replace: true });
  }
}

let announceTimer = 0;
export function announce(text: string) {
  const el = document.getElementById("status");
  if (!el) return;
  el.textContent = "";
  window.clearTimeout(announceTimer);
  announceTimer = window.setTimeout(() => { el.textContent = text; }, 60);
}
