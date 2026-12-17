// The :) portrait in cyan and near-black with horizontal dropout. The source
// photo (/img/smile.jpg) is never changed; this only draws a treated copy.

const DARK = [2, 14, 16];
const CYAN = [118, 236, 246];

let drawn = false;

export async function drawPortrait(canvas: HTMLCanvasElement) {
  if (drawn) return;
  const img = new Image();
  img.decoding = "async";
  img.src = "/img/smile.jpg";
  await img.decode();
  const w = img.naturalWidth, h = img.naturalHeight;
  canvas.width = w; canvas.height = h;
  const ctx = canvas.getContext("2d", { willReadFrequently: true })!;
  ctx.drawImage(img, 0, 0);
  const src = ctx.getImageData(0, 0, w, h);
  const out = ctx.createImageData(w, h);
  let seed = 23;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const band = 3;
  const bands = Array.from({ length: Math.ceil(h / band) }, () => {
    const r = rnd();
    return { gain: r < 0.035 ? 0.2 : r < 0.09 ? 0.6 : 1, shift: rnd() < 0.1 ? Math.round((rnd() - 0.5) * 10) : 0 };
  });
  for (let y = 0; y < h; y++) {
    const b = bands[Math.floor(y / band)];
    const line = y % 3 === 2 ? 0.8 : 1;
    for (let x = 0; x < w; x++) {
      const sx = Math.min(w - 1, Math.max(0, x - b.shift));
      const i = (y * w + sx) * 4, o = (y * w + x) * 4;
      const lum = (0.2126 * src.data[i] + 0.7152 * src.data[i + 1] + 0.0722 * src.data[i + 2]) / 255;
      const v = Math.pow(Math.min(1, Math.max(0, (lum - 0.06) * 1.18)), 1.15) * b.gain * line;
      for (let c = 0; c < 3; c++) out.data[o + c] = DARK[c] + (CYAN[c] - DARK[c]) * v;
      out.data[o + 3] = 255;
    }
  }
  ctx.putImageData(out, 0, 0);
  drawn = true;
}
