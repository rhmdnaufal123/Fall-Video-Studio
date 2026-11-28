// Shape & sticker rasteriser (Canvas 2D) for shape clips.
import type { Clip } from "../../shared/model";

const cache = new Map<string, { canvas: HTMLCanvasElement | OffscreenCanvas; w: number; h: number }>();

function newCanvas(w: number, h: number) {
  return typeof OffscreenCanvas !== "undefined" ? new OffscreenCanvas(w, h) : Object.assign(document.createElement("canvas"), { width: w, height: h });
}

function starPath(ctx: CanvasRenderingContext2D, cx: number, cy: number, r: number, inner: number, n: number) {
  ctx.beginPath();
  for (let i = 0; i < n * 2; i++) {
    const rr = i % 2 === 0 ? r : inner;
    const a = (i / (n * 2)) * Math.PI * 2 - Math.PI / 2;
    const x = cx + Math.cos(a) * rr;
    const y = cy + Math.sin(a) * rr;
    if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
  }
  ctx.closePath();
}

export function renderShapeClip(clip: Clip, scale: number) {
  const s = clip.shape;
  if (!s) return null;
  const key = `${clip.id}|${JSON.stringify(s)}|${scale}`;
  const hit = cache.get(key);
  if (hit) return hit;
  const sw = s.strokeWidth * scale;
  const pad = Math.ceil(sw + 2);
  const w = Math.max(1, Math.min(8192, Math.ceil(s.width * scale + pad * 2)));
  const h = Math.max(1, Math.min(8192, Math.ceil(s.height * scale + pad * 2)));
  const canvas = newCanvas(w, h);
  const ctx = canvas.getContext("2d") as CanvasRenderingContext2D;
  const x = pad, y = pad, W = s.width * scale, H = s.height * scale;
  const cx = x + W / 2, cy = y + H / 2;
  ctx.fillStyle = s.fill;
  ctx.strokeStyle = s.stroke;
  ctx.lineWidth = sw;
  ctx.lineJoin = "round";
  const finish = () => { if (s.fill !== "transparent" && s.fill !== "rgba(0,0,0,0)") ctx.fill(); if (sw > 0) ctx.stroke(); };
  switch (s.kind) {
    case "rectangle": {
      const r = Math.min(s.radius * scale, W / 2, H / 2);
      ctx.beginPath();
      ctx.roundRect ? ctx.roundRect(x, y, W, H, r) : ctx.rect(x, y, W, H);
      finish();
      break;
    }
    case "ellipse": ctx.beginPath(); ctx.ellipse(cx, cy, W / 2, H / 2, 0, 0, Math.PI * 2); finish(); break;
    case "triangle": ctx.beginPath(); ctx.moveTo(cx, y); ctx.lineTo(x + W, y + H); ctx.lineTo(x, y + H); ctx.closePath(); finish(); break;
    case "star": starPath(ctx, cx, cy, Math.min(W, H) / 2, Math.min(W, H) / 4.5, Math.max(3, s.sides || 5)); finish(); break;
    case "polygon": {
      const n = Math.max(3, s.sides);
      ctx.beginPath();
      for (let i = 0; i < n; i++) { const a = (i / n) * Math.PI * 2 - Math.PI / 2; const px = cx + Math.cos(a) * W / 2; const py = cy + Math.sin(a) * H / 2; if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py); }
      ctx.closePath(); finish(); break;
    }
    case "heart": {
      ctx.beginPath();
      ctx.moveTo(cx, y + H * 0.3);
      ctx.bezierCurveTo(cx, y, x, y, x, y + H * 0.35);
      ctx.bezierCurveTo(x, y + H * 0.65, cx, y + H * 0.8, cx, y + H);
      ctx.bezierCurveTo(cx, y + H * 0.8, x + W, y + H * 0.65, x + W, y + H * 0.35);
      ctx.bezierCurveTo(x + W, y, cx, y, cx, y + H * 0.3);
      finish(); break;
    }
    case "line": ctx.beginPath(); ctx.moveTo(x, cy); ctx.lineTo(x + W, cy); ctx.lineWidth = Math.max(sw, H); ctx.strokeStyle = s.fill; ctx.stroke(); break;
    case "arrow": {
      ctx.beginPath();
      ctx.moveTo(x, cy - H * 0.15); ctx.lineTo(x + W * 0.65, cy - H * 0.15); ctx.lineTo(x + W * 0.65, y); ctx.lineTo(x + W, cy);
      ctx.lineTo(x + W * 0.65, y + H); ctx.lineTo(x + W * 0.65, cy + H * 0.15); ctx.lineTo(x, cy + H * 0.15); ctx.closePath();
      finish(); break;
    }
    case "emoji": {
      const size = Math.min(W, H);
      ctx.font = `${size * 0.9}px "Apple Color Emoji","Segoe UI Emoji","Noto Color Emoji",sans-serif`;
      ctx.textAlign = "center"; ctx.textBaseline = "middle";
      ctx.fillText(s.glyph || "⭐", cx, cy + size * 0.05);
      break;
    }
    case "svg": {
      // Only sanitised path data (validated in shared/validate.ts) is rendered; no markup or scripts.
      const d = s.glyph.startsWith("path:") ? s.glyph.slice(5) : "";
      if (d && typeof Path2D !== "undefined") {
        const path = new Path2D(d);
        ctx.save();
        ctx.translate(x, y);
        ctx.scale(W / 24, H / 24);
        ctx.fill(path);
        if (sw > 0) { ctx.lineWidth = sw / (W / 24); ctx.stroke(path); }
        ctx.restore();
      }
      break;
    }
  }
  const out = { canvas, w, h };
  if (cache.size > 200) cache.clear();
  cache.set(key, out);
  return out;
}
