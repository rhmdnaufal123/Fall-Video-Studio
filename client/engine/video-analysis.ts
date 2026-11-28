// Video analysis that runs entirely in the browser on downsampled frames:
// scene detection, auto colour correction, smart crop / auto reframe,
// point motion tracking and stabilisation.
import type { AssetRef, ColorGrade } from "../../shared/model";
import { MediaManager } from "./media";

interface Sampler {
  video: HTMLVideoElement;
  canvas: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D;
  w: number;
  h: number;
}

async function openSampler(media: MediaManager, asset: AssetRef, width = 96): Promise<Sampler> {
  const url = await media.url(asset);
  if (!url) throw new Error(`"${asset.name}" is not available on this device.`);
  const video = document.createElement("video");
  video.muted = true;
  video.playsInline = true;
  video.preload = "auto";
  video.src = url;
  await new Promise<void>((resolve, reject) => {
    video.onloadeddata = () => resolve();
    video.onerror = () => reject(new Error("Could not decode video for analysis."));
  });
  const h = Math.max(8, Math.round((video.videoHeight / Math.max(1, video.videoWidth)) * width));
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = h;
  const ctx = canvas.getContext("2d", { willReadFrequently: true })!;
  return { video, canvas, ctx, w: width, h };
}

async function grab(s: Sampler, t: number): Promise<Uint8ClampedArray> {
  await new Promise<void>((resolve) => {
    const done = () => { s.video.removeEventListener("seeked", done); resolve(); };
    s.video.addEventListener("seeked", done);
    s.video.currentTime = Math.min(t, Math.max(0, s.video.duration - 0.05));
    setTimeout(done, 1500);
  });
  s.ctx.drawImage(s.video, 0, 0, s.w, s.h);
  return s.ctx.getImageData(0, 0, s.w, s.h).data;
}

function close(s: Sampler) {
  s.video.removeAttribute("src");
  s.video.load();
}

function histogram(d: Uint8ClampedArray): Float32Array {
  const h = new Float32Array(48);
  for (let i = 0; i < d.length; i += 4) {
    h[d[i] >> 4]++;
    h[16 + (d[i + 1] >> 4)]++;
    h[32 + (d[i + 2] >> 4)]++;
  }
  const n = d.length / 4;
  for (let i = 0; i < 48; i++) h[i] /= n;
  return h;
}

/** Detects hard cuts. Returns cut times (source seconds). */
export async function detectScenes(media: MediaManager, asset: AssetRef, opts: { sampleRate?: number; threshold?: number; onProgress?: (f: number) => void; signal?: AbortSignal } = {}): Promise<number[]> {
  const s = await openSampler(media, asset, 64);
  try {
    const rate = opts.sampleRate ?? 4;
    const th = opts.threshold ?? 0.35;
    const cuts: number[] = [];
    let prev: Float32Array | null = null;
    const n = Math.floor(asset.duration * rate);
    for (let i = 0; i <= n; i++) {
      if (opts.signal?.aborted) break;
      const t = i / rate;
      const hist = histogram(await grab(s, t));
      if (prev) {
        let diff = 0;
        for (let k = 0; k < 48; k++) diff += Math.abs(hist[k] - prev[k]);
        diff /= 3;
        if (diff > th && (cuts.length === 0 || t - cuts[cuts.length - 1] > 0.8)) cuts.push(t - 0.5 / rate);
      }
      prev = hist;
      opts.onProgress?.(i / Math.max(1, n));
    }
    return cuts;
  } finally {
    close(s);
  }
}

/** Gray-world white balance + levels stretch, sampled across the clip. */
export async function autoColor(media: MediaManager, asset: AssetRef, from: number, to: number): Promise<Partial<ColorGrade>> {
  let pixels: Uint8ClampedArray[] = [];
  if (asset.type === "image") {
    const url = await media.url(asset);
    if (!url) throw new Error("Image not available.");
    const img = new Image();
    img.src = url;
    await img.decode();
    const c = document.createElement("canvas");
    c.width = 96; c.height = Math.max(8, Math.round((img.naturalHeight / img.naturalWidth) * 96));
    const ctx = c.getContext("2d")!;
    ctx.drawImage(img, 0, 0, c.width, c.height);
    pixels = [ctx.getImageData(0, 0, c.width, c.height).data];
  } else {
    const s = await openSampler(media, asset, 96);
    try {
      for (let i = 0; i < 6; i++) pixels.push(await grab(s, from + ((to - from) * (i + 0.5)) / 6));
    } finally { close(s); }
  }
  let r = 0, g = 0, b = 0, n = 0;
  const lum: number[] = [];
  for (const d of pixels) {
    for (let i = 0; i < d.length; i += 4) {
      r += d[i]; g += d[i + 1]; b += d[i + 2]; n++;
      lum.push(0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2]);
    }
  }
  r /= n; g /= n; b /= n;
  lum.sort((x, y) => x - y);
  const lo = lum[Math.floor(lum.length * 0.01)] / 255;
  const hi = lum[Math.floor(lum.length * 0.99)] / 255;
  const mid = lum[Math.floor(lum.length * 0.5)] / 255;
  const temperature = Math.max(-0.6, Math.min(0.6, (b - r) / 255 * 2.2));
  const tint = Math.max(-0.6, Math.min(0.6, ((r + b) / 2 - g) / 255 * 2.2));
  const range = Math.max(0.2, hi - lo);
  const contrast = Math.max(-0.3, Math.min(0.5, 1 / range - 1));
  const exposure = Math.max(-1.5, Math.min(1.5, Math.log2(0.45 / Math.max(0.05, mid)) * 0.6));
  return { temperature, tint, contrast, exposure, blacks: Math.max(-0.3, Math.min(0.3, -lo * 1.5)), saturation: 0.05 };
}

/** Saliency-weighted horizontal centre (0..1) over time, for auto reframe / smart crop. */
export async function smartCropPath(media: MediaManager, asset: AssetRef, from: number, to: number, samples = 12): Promise<{ t: number; cx: number; cy: number }[]> {
  const s = await openSampler(media, asset, 96);
  const out: { t: number; cx: number; cy: number }[] = [];
  try {
    for (let i = 0; i < samples; i++) {
      const t = from + ((to - from) * i) / Math.max(1, samples - 1);
      const d = await grab(s, t);
      let sx = 0, sy = 0, sw = 0;
      for (let y = 1; y < s.h - 1; y++) {
        for (let x = 1; x < s.w - 1; x++) {
          const i0 = (y * s.w + x) * 4;
          const l = d[i0] + d[i0 + 1] + d[i0 + 2];
          const gx = Math.abs(l - (d[i0 + 4] + d[i0 + 5] + d[i0 + 6]));
          const gy = Math.abs(l - (d[i0 + s.w * 4] + d[i0 + s.w * 4 + 1] + d[i0 + s.w * 4 + 2]));
          const sat = Math.max(d[i0], d[i0 + 1], d[i0 + 2]) - Math.min(d[i0], d[i0 + 1], d[i0 + 2]);
          const centerBias = 1 - Math.abs(x / s.w - 0.5) * 0.6;
          const wgt = (gx + gy + sat * 0.5) * centerBias;
          sx += x * wgt; sy += y * wgt; sw += wgt;
        }
      }
      out.push({ t, cx: sw > 0 ? sx / sw / s.w : 0.5, cy: sw > 0 ? sy / sw / s.h : 0.5 });
    }
  } finally { close(s); }
  // Smooth the path.
  for (let k = 0; k < 2; k++) for (let i = 1; i < out.length - 1; i++) out[i].cx = (out[i - 1].cx + out[i].cx * 2 + out[i + 1].cx) / 4;
  return out;
}

/**
 * Tracks a point (normalised 0..1) through the clip with block matching (SAD)
 * on downsampled luminance frames. Returns per-sample normalised positions.
 */
export async function trackPoint(media: MediaManager, asset: AssetRef, from: number, to: number, start: { x: number; y: number }, opts: { rate?: number; onProgress?: (f: number) => void; signal?: AbortSignal } = {}): Promise<{ t: number; x: number; y: number }[]> {
  const W = 192;
  const s = await openSampler(media, asset, W);
  const rate = opts.rate ?? 10;
  const B = 8; // half block size
  const R = 10; // search radius
  const lumOf = (d: Uint8ClampedArray) => { const l = new Float32Array(s.w * s.h); for (let i = 0; i < l.length; i++) l[i] = d[i * 4] * 0.299 + d[i * 4 + 1] * 0.587 + d[i * 4 + 2] * 0.114; return l; };
  const out: { t: number; x: number; y: number }[] = [];
  try {
    let px = start.x * s.w;
    let py = start.y * s.h;
    let tmpl: Float32Array | null = null;
    const n = Math.max(1, Math.floor((to - from) * rate));
    for (let i = 0; i <= n; i++) {
      if (opts.signal?.aborted) break;
      const t = from + i / rate;
      const l = lumOf(await grab(s, t));
      const block = (cx: number, cy: number) => { const b = new Float32Array((2 * B + 1) ** 2); let k = 0; for (let y = -B; y <= B; y++) for (let x = -B; x <= B; x++) { const xx = Math.max(0, Math.min(s.w - 1, Math.round(cx + x))); const yy = Math.max(0, Math.min(s.h - 1, Math.round(cy + y))); b[k++] = l[yy * s.w + xx]; } return b; };
      if (tmpl) {
        let best = Infinity, bx = px, by = py;
        for (let dy = -R; dy <= R; dy++) {
          for (let dx = -R; dx <= R; dx++) {
            const cx = px + dx, cy = py + dy;
            let sad = 0, k = 0;
            for (let y = -B; y <= B; y++) for (let x = -B; x <= B; x++) {
              const xx = Math.max(0, Math.min(s.w - 1, Math.round(cx + x)));
              const yy = Math.max(0, Math.min(s.h - 1, Math.round(cy + y)));
              sad += Math.abs(l[yy * s.w + xx] - tmpl[k++]);
              if (sad > best) break;
            }
            if (sad < best) { best = sad; bx = cx; by = cy; }
          }
        }
        px = bx; py = by;
        // Slowly update the template to follow appearance changes.
        const nb = block(px, py);
        for (let k = 0; k < tmpl.length; k++) tmpl[k] = tmpl[k] * 0.7 + nb[k] * 0.3;
      } else tmpl = block(px, py);
      out.push({ t, x: px / s.w, y: py / s.h });
      opts.onProgress?.(i / n);
    }
  } finally { close(s); }
  return out;
}

/** Global camera-shake estimate: per-sample translation of the frame centre region. */
export async function estimateShake(media: MediaManager, asset: AssetRef, from: number, to: number, onProgress?: (f: number) => void): Promise<{ t: number; dx: number; dy: number }[]> {
  const path = await trackPoint(media, asset, from, to, { x: 0.5, y: 0.5 }, { rate: 12, onProgress });
  if (path.length === 0) return [];
  // Separate intended motion (low-pass) from shake (residual).
  const smooth = path.map((p, i) => {
    let sx = 0, sy = 0, n = 0;
    for (let k = Math.max(0, i - 6); k <= Math.min(path.length - 1, i + 6); k++) { sx += path[k].x; sy += path[k].y; n++; }
    return { x: sx / n, y: sy / n };
  });
  return path.map((p, i) => ({ t: p.t, dx: p.x - smooth[i].x, dy: p.y - smooth[i].y }));
}
