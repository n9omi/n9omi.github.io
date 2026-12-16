// Sound, made in the browser: the hum of the sea, bubbles, a ping at each sounding, and the organ.
// Nothing is downloaded and nothing plays until the reader turns sound on.
export class Sound {
  constructor() { this.ctx = null; this.on = false; this.depth = 0; this.timer = null; }

  build() {
    const ctx = (this.ctx = new (window.AudioContext || window.webkitAudioContext)());
    this.master = ctx.createGain();
    this.master.gain.value = 0;
    this.master.connect(ctx.destination);
    // the sea: brown noise through a low-pass filter that closes as the ship goes deeper
    const len = ctx.sampleRate * 3, buf = ctx.createBuffer(1, len, ctx.sampleRate), d = buf.getChannelData(0);
    let last = 0;
    for (let i = 0; i < len; i++) { last = (last + 0.02 * (Math.random() * 2 - 1)) / 1.02; d[i] = last * 3.2; }
    const src = ctx.createBufferSource(); src.buffer = buf; src.loop = true;
    this.lp = ctx.createBiquadFilter(); this.lp.type = 'lowpass'; this.lp.frequency.value = 520; this.lp.Q.value = 0.6;
    const g = ctx.createGain(); g.gain.value = 0.55;
    const lfo = ctx.createOscillator(), lfoG = ctx.createGain(); lfo.frequency.value = 0.07; lfoG.gain.value = 90;
    lfo.connect(lfoG); lfoG.connect(this.lp.frequency); lfo.start();
    src.connect(this.lp); this.lp.connect(g); g.connect(this.master); src.start();
    // a low drone under it
    this.drone = ctx.createOscillator(); this.drone.type = 'sine'; this.drone.frequency.value = 55;
    const dg = ctx.createGain(); dg.gain.value = 0.05; this.drone.connect(dg); dg.connect(this.master); this.drone.start();
    // a short echo for pings
    this.echo = ctx.createDelay(1.0); this.echo.delayTime.value = 0.42;
    const fb = ctx.createGain(); fb.gain.value = 0.38; const elp = ctx.createBiquadFilter(); elp.frequency.value = 1800;
    this.echo.connect(elp); elp.connect(fb); fb.connect(this.echo); elp.connect(this.master);
  }

  async enable() {
    if (!this.ctx) this.build();
    await this.ctx.resume();
    this.on = true;
    this.master.gain.setTargetAtTime(0.7, this.ctx.currentTime, 0.6);
    this.scheduleBubbles();
  }

  disable() {
    this.on = false;
    clearTimeout(this.timer);
    if (this.ctx) this.master.gain.setTargetAtTime(0, this.ctx.currentTime, 0.25);
  }

  setDepth(m) {
    this.depth = m;
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    this.lp.frequency.setTargetAtTime(520 - Math.min(m, 6000) / 6000 * 380, t, 0.5);
    this.drone.frequency.setTargetAtTime(55 - Math.min(m, 6000) / 6000 * 14, t, 1.0);
  }

  scheduleBubbles() {
    clearTimeout(this.timer);
    if (!this.on) return;
    const rate = 1 + this.depth / 900; // fewer bubbles as the pressure rises
    this.timer = setTimeout(() => { this.bubble(); this.scheduleBubbles(); }, (600 + Math.random() * 2600) * rate);
  }

  bubble() {
    if (!this.on) return;
    const ctx = this.ctx, t = ctx.currentTime, n = 1 + Math.floor(Math.random() * 4);
    for (let k = 0; k < n; k++) {
      const o = ctx.createOscillator(), g = ctx.createGain(), s = t + k * (0.05 + Math.random() * 0.08), f = 260 + Math.random() * 500;
      o.frequency.setValueAtTime(f, s); o.frequency.exponentialRampToValueAtTime(f * 2.6, s + 0.07);
      g.gain.setValueAtTime(0.0001, s); g.gain.exponentialRampToValueAtTime(0.06, s + 0.01); g.gain.exponentialRampToValueAtTime(0.0001, s + 0.09);
      o.connect(g); g.connect(this.master); o.start(s); o.stop(s + 0.12);
    }
  }

  ping() {
    if (!this.on) return;
    const ctx = this.ctx, t = ctx.currentTime, o = ctx.createOscillator(), g = ctx.createGain();
    o.frequency.value = 1180;
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.09, t + 0.01); g.gain.exponentialRampToValueAtTime(0.0001, t + 1.1);
    o.connect(g); g.connect(this.master); g.connect(this.echo); o.start(t); o.stop(t + 1.2);
  }

  organ() {
    if (!this.on) return;
    const ctx = this.ctx, t = ctx.currentTime;
    // D minor, then B-flat: two slow chords, sine and triangle voices a few cents apart
    [[146.83, 174.61, 220.0, 293.66], [116.54, 174.61, 233.08, 293.66]].forEach((ch, c) => ch.forEach((f) => {
      ['sine', 'triangle'].forEach((type, v) => {
        const o = ctx.createOscillator(), g = ctx.createGain(), s = t + c * 2.4;
        o.type = type; o.frequency.value = f * (v ? 2.003 : 1);
        g.gain.setValueAtTime(0.0001, s); g.gain.exponentialRampToValueAtTime(v ? 0.012 : 0.03, s + 0.5); g.gain.setTargetAtTime(0.0001, s + 2.2, 0.5);
        o.connect(g); g.connect(this.master); o.start(s); o.stop(s + 4.5);
      });
    }));
  }
}
