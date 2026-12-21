import { loadPhotos, type Photo } from "./photos";
import { SECTIONS, FLICKR_ALBUM, type Section } from "./scene";
import type { Route } from "./router";

// The CRT's reading view: a crisp, full-viewport window with a title bar,
// section tabs and the content. Research sections are the original pages,
// loaded same-origin with the desk's type and palette laid over them, so the
// originals stay the single source and stay reachable on their own.

type Nav = { go(r: Route, replace?: boolean): void; up(): void };

const TAB_IDS = ["cv", "publications", "econometrics", "maps", "labor", "law", "commodities", "energy", "geoinformatics", "means-of-prediction", "ml", "math-notes", "35mm", "contact"];
const FRAME_CSS = import.meta.env.BASE_URL + "frame-theme.css";

export class Reader {
  el = document.getElementById("app") as HTMLElement;
  private body = document.getElementById("app-body") as HTMLElement;
  private title = document.getElementById("app-title") as HTMLElement;
  private orig = document.getElementById("app-orig") as HTMLAnchorElement;
  private tabs = document.getElementById("app-tabs") as HTMLElement;
  private nav: Nav;
  section: string | null = null;
  private frame: HTMLIFrameElement | null = null;
  private frameTimer = 0;
  private folder: HTMLElement | null = null;
  private preview: HTMLElement | null = null;
  private photos: Photo[] = [];
  private lastFile: string | null = null;

  constructor(nav: Nav) {
    this.nav = nav;
    (document.getElementById("app-desk") as HTMLElement).addEventListener("click", () => this.nav.go({ name: "desk" }, true));
    for (const id of TAB_IDS) {
      const s = SECTIONS.find((x) => x.id === id)!;
      const a = document.createElement("a");
      a.href = "#/app/" + s.id;
      a.textContent = s.label;
      a.dataset.section = s.id;
      a.addEventListener("click", (e) => {
        if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return;
        e.preventDefault();
        this.nav.go({ name: "app", section: s.id });
      });
      this.tabs.append(a);
    }
  }

  show() { this.el.hidden = false; requestAnimationFrame(() => this.el.classList.add("open")); document.documentElement.classList.add("reading"); }
  hide() {
    this.el.classList.remove("open");
    this.el.hidden = true;
    document.documentElement.classList.remove("reading");
  }

  /** Render a section (and, for 35mm, an optional file). Returns false if the id is unknown. */
  async open(section: string, id?: string, query?: string): Promise<boolean> {
    const s = SECTIONS.find((x) => x.id === section && x.kind === "app" && x.id !== "smile");
    if (!s) return false;
    const changed = this.section !== section;
    this.section = section;
    this.title.textContent = "n9omi:~/" + section + (section === "35mm" && id ? "/" : "");
    this.orig.href = s.href;
    this.tabs.querySelectorAll<HTMLAnchorElement>("a").forEach((a) => {
      if (a.dataset.section === section) {
        a.setAttribute("aria-current", "page");
        a.scrollIntoView({ block: "nearest", inline: "nearest" });
      } else a.removeAttribute("aria-current");
    });
    if (changed) this.clear();
    if (s.id === "35mm") return this.openFolder(id);
    if (s.id === "contact") { if (changed) this.openContact(); return true; }
    if (changed) this.openFrame(s, query);
    return true;
  }

  private clear() {
    window.clearTimeout(this.frameTimer);
    this.frame = null;
    for (const c of [...this.body.children]) if (c !== this.folder) c.remove();
    if (this.folder) this.folder.hidden = true;
  }

  private status(text: string, actions: boolean) {
    let st = this.body.querySelector<HTMLElement>(".app-status");
    if (!st) { st = document.createElement("div"); st.className = "app-status"; this.body.append(st); }
    st.innerHTML = "";
    const p = document.createElement("p");
    p.textContent = text;
    st.append(p);
    if (actions) {
      const retry = document.createElement("button");
      retry.type = "button"; retry.textContent = "Retry";
      retry.onclick = () => { const s = SECTIONS.find((x) => x.id === this.section); if (s) { this.clear(); this.openFrame(s); } };
      const a = document.createElement("a");
      a.href = this.orig.href; a.innerHTML = 'Open the original<span class="ext" aria-hidden="true"> ↗</span>';
      st.append(retry, a);
    }
    st.hidden = false;
  }

  private openFrame(s: Section, query?: string) {
    const f = document.createElement("iframe");
    f.title = s.label;
    f.className = "app-frame loading";
    f.src = s.href + (query ? "?" + query : "");
    this.frame = f;
    this.status(`Loading ~/${s.id} …`, false);
    this.frameTimer = window.setTimeout(() => {
      if (this.frame === f && f.classList.contains("loading")) this.status(`~/${s.id} is taking a while.`, true);
    }, 15000);
    f.addEventListener("load", () => this.themeFrame(f, s));
    this.body.append(f);
  }

  private themeFrame(f: HTMLIFrameElement, s: Section) {
    if (this.frame !== f) return;
    let doc: Document | null = null;
    try { doc = f.contentDocument; } catch { doc = null; }
    if (!doc || /\b404\b|not found/i.test(doc.title)) {
      window.clearTimeout(this.frameTimer);
      this.status(`Couldn’t load ~/${s.id} just now.`, true);
      return;
    }
    const path = f.contentWindow?.location.pathname ?? s.href;
    this.title.textContent = "n9omi:~" + path.replace(/\/index\.html$/, "/");
    this.orig.href = path + (f.contentWindow?.location.search ?? "");
    const reveal = () => {
      if (this.frame !== f) return;
      window.clearTimeout(this.frameTimer);
      f.classList.remove("loading");
      const st = this.body.querySelector<HTMLElement>(".app-status");
      if (st) st.hidden = true;
    };
    if (!doc.querySelector('link[data-matrix]')) {
      doc.documentElement.classList.add("in-matrix");
      const link = doc.createElement("link");
      link.rel = "stylesheet"; link.href = FRAME_CSS; link.dataset.matrix = "1";
      link.onload = () => (doc!.fonts?.ready ?? Promise.resolve()).then(reveal);
      link.onerror = reveal;
      doc.head.append(link);
      window.setTimeout(reveal, 2500);
      doc.addEventListener("click", (e) => this.frameClick(e, doc!), true);
      // Escape inside the page still steps back out to the desk.
      doc.addEventListener("keydown", (e) => { if (e.key === "Escape" && !e.defaultPrevented) this.nav.up(); });
    } else reveal();
  }

  /** Keep links inside a framed page behaving like normal links. */
  private frameClick(e: MouseEvent, doc: Document) {
    if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    const a = (e.target as Element).closest?.("a[href]") as HTMLAnchorElement | null;
    if (!a || a.hasAttribute("download") || (a.target && a.target !== "_self")) return;
    let u: URL;
    try { u = new URL(a.getAttribute("href")!, doc.baseURI); } catch { return; }
    if (u.origin !== location.origin) { a.target = "_top"; a.rel = "noopener"; return; }
    if (u.pathname === "/" || u.pathname.startsWith("/workersHLB")) { a.target = "_top"; return; }
    const s = SECTIONS.find((x) => x.kind === "app" && x.href === u.pathname);
    if (s && s.id !== this.section && !u.hash) { e.preventDefault(); this.nav.go({ name: "app", section: s.id }); }
  }

  private openContact() {
    const page = document.createElement("div");
    page.className = "paper-page";
    page.innerHTML = `
      <h2>Contact</h2>
      <p class="contact-email">ngtinga at gmail dot com</p>
      <p><a href="https://www.linkedin.com/in/naomitinga/" rel="noopener">LinkedIn<span class="ext" aria-label="(external)"> ↗</span></a>
      · <a href="https://github.com/n9omi" rel="noopener">GitHub<span class="ext" aria-label="(external)"> ↗</span></a></p>`;
    this.body.append(page);
  }

  // ---- 35mm -------------------------------------------------------------

  private async openFolder(id?: string): Promise<boolean> {
    if (!this.folder) {
      this.folder = document.createElement("div");
      this.folder.className = "folder";
      this.folder.innerHTML = `<p class="folder-head">~/35mm/ • loading…</p><ul class="files"></ul>`;
      this.body.append(this.folder);
      try {
        this.photos = await loadPhotos();
        this.renderFolder();
      } catch {
        const head = this.folder.querySelector(".folder-head")!;
        head.textContent = "~/35mm/ • couldn’t load the photographs.";
        const retry = document.createElement("button");
        retry.type = "button"; retry.textContent = "Retry";
        retry.onclick = () => { this.folder?.remove(); this.folder = null; this.openFolder(); };
        head.append(" ", retry);
      }
    }
    if (!this.folder.isConnected) this.body.append(this.folder);
    this.folder.hidden = false;
    if (this.section !== "35mm") return true;
    if (!id) { this.closePreview(); return true; }
    const p = this.photos.find((x) => x.id === id);
    if (!p) return false;
    this.showPreview(p);
    return true;
  }

  private renderFolder() {
    const f = this.folder!;
    f.querySelector(".folder-head")!.textContent = `~/35mm/ • ${this.photos.length} JPEG files`;
    const ul = f.querySelector(".files")!;
    const frag = document.createDocumentFragment();
    for (const p of this.photos) {
      const li = document.createElement("li");
      const a = document.createElement("a");
      a.className = "file";
      a.href = "#/app/35mm/" + p.id;
      a.dataset.id = p.id;
      a.setAttribute("aria-label", `${p.file}: ${p.caption || "untitled"}`);
      const img = document.createElement("img");
      img.src = p.thumb; img.alt = ""; img.loading = "lazy"; img.decoding = "async";
      img.width = 120; img.height = 80;
      const name = document.createElement("span");
      name.textContent = p.file;
      a.append(img, name);
      a.addEventListener("click", (e) => {
        if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return;
        e.preventDefault();
        this.nav.go({ name: "app", section: "35mm", id: p.id });
      });
      li.append(a);
      frag.append(li);
    }
    ul.append(frag);
    const more = document.createElement("p");
    more.className = "folder-foot";
    more.innerHTML = `Snapshot of the Shuffle album. <a href="${FLICKR_ALBUM}" rel="noopener">See it on Flickr<span class="ext" aria-label="(external)"> ↗</span></a>`;
    f.append(more);
  }

  private showPreview(p: Photo) {
    if (!this.preview) {
      this.preview = document.createElement("div");
      this.preview.className = "file-view";
      this.preview.setAttribute("role", "group");
      this.preview.setAttribute("aria-labelledby", "file-title");
      this.preview.innerHTML = `
        <div class="file-top">
          <h2 id="file-title" tabindex="-1"></h2>
          <div class="file-nav">
            <button type="button" data-f="prev"><span aria-hidden="true">←</span> Previous</button>
            <button type="button" data-f="next">Next <span aria-hidden="true">→</span></button>
            <button type="button" data-f="close">Back to folder</button>
          </div>
        </div>
        <figure><img alt=""><figcaption></figcaption></figure>`;
      this.preview.addEventListener("click", (e) => {
        const b = (e.target as HTMLElement).closest<HTMLElement>("[data-f]");
        if (!b) return;
        const i = this.photos.findIndex((x) => x.id === this.lastFile);
        if (b.dataset.f === "close") this.nav.up();
        else {
          const n = this.photos.length;
          const j = (i + (b.dataset.f === "next" ? 1 : -1) + n) % n;
          this.nav.go({ name: "app", section: "35mm", id: this.photos[j].id }, true);
        }
      });
      this.body.append(this.preview);
    }
    this.lastFile = p.id;
    const img = this.preview.querySelector("img")!;
    img.src = p.full; img.alt = p.alt; img.width = p.w; img.height = p.h;
    this.preview.querySelector("#file-title")!.textContent = p.file;
    const cap = this.preview.querySelector("figcaption")!;
    cap.innerHTML = "";
    cap.append(`${p.caption || "Untitled"} · ${p.credit} · `);
    const a = document.createElement("a");
    a.href = p.page; a.rel = "noopener";
    a.innerHTML = 'View on Flickr<span class="ext" aria-label="(external)"> ↗</span>';
    cap.append(a);
    this.preview.hidden = false;
    this.title.textContent = "n9omi:~/35mm/" + p.file;
  }

  private closePreview() {
    if (this.preview && !this.preview.hidden) this.preview.hidden = true;
    this.title.textContent = "n9omi:~/35mm";
  }

  /** Where focus goes when this view opens or changes. */
  focusTarget(prevId?: string | null): HTMLElement {
    if (this.section === "35mm" && this.preview && !this.preview.hidden) return this.preview.querySelector("#file-title")!;
    if (this.section === "35mm" && prevId) {
      const tile = this.folder?.querySelector<HTMLElement>(`.file[data-id="${prevId}"]`);
      if (tile) return tile;
    }
    return this.title;
  }
}
