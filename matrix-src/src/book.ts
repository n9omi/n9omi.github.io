// The book on the desk opens to Naomi's notebook: notes on a book, never the
// book itself. Pages come from public/book.md, so notes can be added without
// a rebuild. A page is a block between lines of "---". A chapter page with only
// its heading has no notes yet: it is listed in the contents as "notes to come"
// and skipped when turning pages.

type Page = { html: string; title: string; kind: "endpaper" | "title" | "contents" | "note" | "blank" };
type Nav = { turn(page: number): void; close(): void };

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]!));

function inline(s: string): string {
  let out = esc(s);
  out = out.replace(/`([^`]+)`/g, "<code>$1</code>");
  out = out.replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>");
  out = out.replace(/\*([^*]+)\*/g, "<em>$1</em>");
  out = out.replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (_m, text: string, href: string) => {
    const raw = href.replace(/&amp;/g, "&");
    const ok = /^(https?:\/\/|\/)/.test(raw);
    if (!ok) return text;
    const ext = /^https?:\/\//.test(raw);
    return `<a href="${esc(raw)}"${ext ? ' rel="noopener"' : ""}>${text}${ext ? '<span class="ext" aria-label="(external)"> ↗</span>' : ""}</a>`;
  });
  return out;
}

/** A small, safe subset of Markdown: headings, paragraphs, quotes, lists. */
function render(md: string): string {
  const lines = md.replace(/\r/g, "").split("\n");
  const html: string[] = [];
  let para: string[] = [], list: string[] = [], quote: string[] = [];
  const flush = () => {
    if (para.length) { html.push(`<p>${inline(para.join(" "))}</p>`); para = []; }
    if (list.length) { html.push(`<ul>${list.map((l) => `<li>${inline(l)}</li>`).join("")}</ul>`); list = []; }
    if (quote.length) { html.push(`<blockquote>${inline(quote.join(" "))}</blockquote>`); quote = []; }
  };
  for (const line of lines) {
    const t = line.trim();
    if (!t) { flush(); continue; }
    const h = t.match(/^(#{1,3})\s+(.*)$/);
    if (h) { flush(); const lvl = Math.min(3, h[1].length + 1); html.push(`<h${lvl}>${inline(h[2])}</h${lvl}>`); continue; }
    if (t.startsWith("> ")) { if (para.length || list.length) flush(); quote.push(t.slice(2)); continue; }
    if (/^[-*]\s+/.test(t)) { if (para.length || quote.length) flush(); list.push(t.replace(/^[-*]\s+/, "")); continue; }
    if (list.length || quote.length) flush();
    para.push(t);
  }
  flush();
  return html.join("\n");
}

export class Book {
  view = document.getElementById("book-view") as HTMLElement;
  private bookEl = document.getElementById("book") as HTMLElement;
  private left = document.getElementById("page-left") as HTMLElement;
  private right = document.getElementById("page-right") as HTMLElement;
  private cover = document.getElementById("book-cover") as HTMLElement;
  private pos = document.getElementById("book-pos") as HTMLElement;
  private prevBtn = document.querySelector<HTMLButtonElement>('[data-book="prev"]')!;
  private nextBtn = document.querySelector<HTMLButtonElement>('[data-book="next"]')!;
  private pages: Page[] = [];
  private loaded: Promise<void> | null = null;
  private flip: Animation | null = null;
  private single = matchMedia("(max-width: 699px)");
  private nav: Nav;
  private reduced: () => boolean;
  /** Logical page (1 = title page) currently shown first. */
  page = 1;

  constructor(nav: Nav, reduced: () => boolean) {
    this.nav = nav;
    this.reduced = reduced;
    this.view.addEventListener("click", (e) => {
      const t = e.target as HTMLElement;
      const b = t.closest<HTMLElement>("[data-book]");
      if (b?.dataset.book === "prev") this.step(-1);
      else if (b?.dataset.book === "next") this.step(1);
      else if (b?.dataset.book === "close") this.nav.close();
      const go = t.closest<HTMLElement>("[data-goto]");
      if (go) this.nav.turn(Number(go.dataset.goto));
    });
    document.addEventListener("keydown", (e) => {
      if (this.view.hidden || e.altKey || e.ctrlKey || e.metaKey) return;
      if ((e.target as HTMLElement).closest("input, textarea, select")) return;
      if (e.key === "ArrowLeft") { e.preventDefault(); this.step(-1); }
      if (e.key === "ArrowRight") { e.preventDefault(); this.step(1); }
    });
    this.single.addEventListener("change", () => { if (!this.view.hidden) this.draw(); });
  }

  ensure(): Promise<void> {
    if (!this.loaded) {
      this.loaded = fetch(import.meta.env.BASE_URL + "book.md", { cache: "no-cache" })
        .then((r) => { if (!r.ok) throw new Error(String(r.status)); return r.text(); })
        .then((md) => this.build(md))
        .catch(() => {
          this.loaded = null;
          this.pages = [
            { kind: "endpaper", title: "", html: "" },
            { kind: "title", title: "Notes", html: `<h2>Notes</h2><p>Couldn’t load the notes just now.</p><p><button type="button" class="book-retry">Retry</button></p>` },
          ];
          queueMicrotask(() => this.view.querySelector(".book-retry")?.addEventListener("click", () => this.ensure().then(() => this.draw())));
        });
    }
    return this.loaded;
  }

  private build(md: string) {
    const blocks = md.replace(/\r/g, "").split(/^---\s*$/m).map((b) => b.trim()).filter(Boolean);
    const [first, ...rest] = blocks;
    const titleOf = (b: string) => (b.match(/^#{1,3}\s+(.*)$/m)?.[1] ?? "Notes").trim();
    const notes = rest.map((b) => {
      const body = b.replace(/^#{1,3}\s+.*$/m, "").trim();
      return { title: titleOf(b), html: render(b), written: body.length > 0 };
    });
    const written = notes.filter((n) => n.written);
    // Logical page numbers: 1 title, 2 contents, then written notes in order.
    const pageNo = new Map(written.map((n, i) => [n, i + 3]));
    const toc = notes.map((n) => pageNo.has(n)
      ? `<li><button type="button" class="toc-link" data-goto="${pageNo.get(n)}">${inline(n.title)}</button><span class="toc-pg">${pageNo.get(n)}</span></li>`
      : `<li class="toc-todo"><span>${inline(n.title)}</span><span class="toc-pg">notes to come</span></li>`).join("");
    this.pages = [
      { kind: "endpaper", title: "", html: "" },
      { kind: "title", title: titleOf(first ?? "# Notes"), html: render(first ?? "# Notes") },
      { kind: "contents", title: "Contents", html: `<h2>Contents</h2><ol class="toc">${toc}</ol>` },
      ...written.map((n): Page => ({ kind: "note", title: n.title, html: n.html })),
    ];
  }

  /** Logical pages, title page included. */
  get count() { return this.pages.length - 1; }
  has(page: number) { return Number.isInteger(page) && page >= 1 && page <= this.count; }

  private spreadOf(page: number) { return Math.floor(page / 2); }
  private firstOf(spread: number) { return spread === 0 ? 1 : spread * 2; }

  private pageHtml(i: number): string {
    const p = this.pages[i];
    if (!p) return `<div class="page-body blank"></div>`;
    if (p.kind === "endpaper") return `<div class="page-body endpaper"><p class="exlibris">n9omi</p></div>`;
    return `<div class="page-body ${p.kind}">${p.html}</div><p class="page-no" aria-hidden="true">${i}</p>`;
  }

  /** Draw the spread (or single page) for this.page with no animation. */
  draw() {
    this.flip?.finish();
    const single = this.single.matches;
    this.bookEl.classList.toggle("single", single);
    if (single) {
      this.left.innerHTML = "";
      this.right.innerHTML = this.pageHtml(this.page);
    } else {
      const s = this.spreadOf(this.page);
      this.left.innerHTML = this.pageHtml(2 * s);
      this.right.innerHTML = this.pageHtml(2 * s + 1);
    }
    this.updateControls();
  }

  private updateControls() {
    const single = this.single.matches;
    const last = single ? this.page >= this.count : 2 * this.spreadOf(this.page) + 2 > this.count;
    this.prevBtn.disabled = this.page <= 1;
    this.nextBtn.disabled = last;
    const pair = !single && this.page > 1 && this.page + 1 <= this.count;
    const shown = pair ? `Pages ${this.page}–${this.page + 1}` : `Page ${this.page}`;
    this.pos.textContent = `${shown} of ${this.count}`;
  }

  private step(d: number) {
    if (this.view.hidden) return;
    const single = this.single.matches;
    const target = single ? this.page + d : this.firstOf(this.spreadOf(this.page) + d);
    if (target < 1 || target > this.count) return;
    this.nav.turn(target);
  }

  /** Show a logical page, turning leaves if it's on another spread. */
  go(page: number, animate: boolean) {
    const single = this.single.matches;
    const from = this.page;
    const fromKey = single ? from : this.spreadOf(from);
    const toKey = single ? page : this.spreadOf(page);
    this.page = single ? page : this.firstOf(toKey);
    if (fromKey === toKey || !animate || this.reduced()) { this.draw(); return; }
    this.turnLeaf(toKey > fromKey ? 1 : -1, single, fromKey, toKey);
  }

  private turnLeaf(dir: 1 | -1, single: boolean, fromKey: number, toKey: number) {
    this.flip?.finish();
    const leaf = document.createElement("div");
    leaf.className = "leaf " + (dir > 0 ? "fwd" : "back");
    const front = document.createElement("div"); front.className = "face front";
    const back = document.createElement("div"); back.className = "face back";
    if (single) {
      // One page: the old page lifts away over the spine, the new one is underneath.
      front.innerHTML = dir > 0 ? this.pageHtml(fromKey) : this.pageHtml(toKey);
      back.innerHTML = `<div class="page-body blank"></div>`;
      this.right.innerHTML = this.pageHtml(dir > 0 ? toKey : fromKey);
      if (dir < 0) leaf.classList.add("return");
    } else if (dir > 0) {
      front.innerHTML = this.pageHtml(2 * fromKey + 1);
      back.innerHTML = this.pageHtml(2 * toKey);
      this.right.innerHTML = this.pageHtml(2 * toKey + 1);
    } else {
      front.innerHTML = this.pageHtml(2 * fromKey);
      back.innerHTML = this.pageHtml(2 * toKey + 1);
      this.left.innerHTML = this.pageHtml(2 * toKey);
    }
    leaf.append(front, back);
    this.bookEl.append(leaf);
    const turned = dir > 0 ? "rotateY(-180deg)" : "rotateY(180deg)";
    const frames = single && dir < 0
      ? [{ transform: "rotateY(-180deg)" }, { transform: "rotateY(0deg)" }]
      : [{ transform: "rotateY(0deg)" }, { transform: turned }];
    const a = leaf.animate(frames, { duration: 320, easing: "cubic-bezier(.45,.05,.35,1)", fill: "forwards" });
    this.flip = a;
    const done = () => {
      if (this.flip === a) this.flip = null;
      leaf.remove();
      this.draw();
    };
    a.finished.then(done, done);
    this.updateControls();
  }

  /** Open: the cover swings about the spine onto the left side. */
  async open(animate: boolean) {
    this.view.hidden = false;
    this.draw();
    requestAnimationFrame(() => this.view.classList.add("open"));
    const firstSpread = this.single.matches ? this.page === 1 : this.spreadOf(this.page) === 0;
    if (!animate || this.reduced() || !firstSpread) { this.cover.hidden = true; return; }
    this.cover.hidden = false;
    this.cover.classList.toggle("single", this.single.matches);
    const a = this.cover.animate(
      [{ transform: "rotateY(0deg)" }, { transform: "rotateY(-180deg)" }],
      { duration: 460, delay: 120, easing: "cubic-bezier(.5,0,.3,1)", fill: "forwards" },
    );
    try { await a.finished; } catch { /* cancelled */ }
    this.cover.hidden = true;
    a.cancel();
  }

  hide() {
    this.flip?.finish();
    this.view.classList.remove("open");
    this.view.hidden = true;
    this.cover.hidden = true;
  }
}
