import { PLAYLIST_ID } from "./scene";

// One player for the speaker and the headphones. Nothing loads or plays until
// someone asks; the first press asks for playback, the next one pauses. The
// buttons show what the player reports, not what we hoped it would do.

type Controller = {
  play(): void; pause(): void; togglePlay(): void; destroy(): void;
  addListener(ev: string, fn: (e: { data: { isPaused: boolean; isBuffering?: boolean } }) => void): void;
};
type IFrameAPI = { createController(el: HTMLElement, opts: object, cb: (c: Controller) => void): void };

declare global {
  interface Window { onSpotifyIframeApiReady?: (api: IFrameAPI) => void }
}

const API = "https://open.spotify.com/embed/iframe-api/v1";

export class Radio {
  private panel = document.getElementById("radio") as HTMLElement;
  private stateEl = document.getElementById("radio-state") as HTMLElement;
  private toggleBtn = document.getElementById("radio-toggle") as HTMLButtonElement;
  private embed = document.getElementById("radio-embed") as HTMLElement;
  private controller: Controller | null = null;
  private api: Promise<IFrameAPI> | null = null;
  private playing = false;
  private checkTimer = 0;
  private buttons: () => HTMLElement[];

  constructor(buttons: () => HTMLElement[]) {
    this.buttons = buttons;
    this.toggleBtn.addEventListener("click", () => this.press());
    (document.getElementById("radio-close") as HTMLElement).addEventListener("click", () => this.close());
    this.panel.addEventListener("keydown", (e) => { if (e.key === "Escape") { e.stopPropagation(); this.close(); } });
  }

  get open() { return !this.panel.hidden; }

  private loadApi(): Promise<IFrameAPI> {
    if (!this.api) {
      this.api = new Promise((ok, fail) => {
        window.onSpotifyIframeApiReady = (api) => ok(api);
        const s = document.createElement("script");
        s.src = API; s.async = true;
        s.onerror = () => { this.api = null; fail(new Error("blocked")); };
        document.head.append(s);
        window.setTimeout(() => fail(new Error("timeout")), 10000);
      });
    }
    return this.api;
  }

  /** Speaker, headphones and the panel's own button all land here. */
  async press() {
    this.panel.hidden = false;
    if (this.controller) { this.controller.togglePlay(); return; }
    this.setState("Loading the player…");
    try {
      const api = await this.loadApi();
      const host = document.createElement("div");
      this.embed.textContent = "";
      this.embed.append(host);
      await new Promise<void>((ok) => {
        api.createController(host, { uri: `spotify:playlist:${PLAYLIST_ID}`, width: "100%", height: 152 }, (c) => {
          this.controller = c;
          c.addListener("playback_update", (e) => this.reflect(!e.data.isPaused));
          c.addListener("ready", () => { c.play(); ok(); });
        });
      });
      window.clearTimeout(this.checkTimer);
      this.checkTimer = window.setTimeout(() => {
        if (!this.playing) this.setState("Your browser held playback. Press Play in the player, or open it in Spotify.");
      }, 3500);
    } catch {
      this.setState("The player couldn’t load here. Open the playlist in Spotify instead.");
    }
  }

  private reflect(playing: boolean) {
    this.playing = playing;
    this.setState(playing ? "Playing" : "Paused");
    this.toggleBtn.textContent = playing ? "Pause" : "Play";
    for (const b of this.buttons()) b.setAttribute("aria-pressed", String(playing));
  }

  private setState(t: string) { this.stateEl.textContent = t; }

  close() {
    this.controller?.pause();
    this.panel.hidden = true;
  }
}
