// Text layout + animation renderer (Canvas 2D). Produces a canvas that the GL
// compositor uploads as a layer texture. The same code runs for preview and export.
import { ease } from "../../shared/animation";
import type { Clip, TextAnimationRef, TextData } from "../../shared/model";
import { IDENTITY_STATE, TEXT_ANIM_MAP, type TextAnimPreset, type UnitState } from "../../shared/presets/text-animations";

interface Glyph {
  ch: string;
  x: number; // left edge, layout px
  y: number; // baseline
  w: number;
  line: number;
  word: number;
  index: number;
}

interface Layout {
  glyphs: Glyph[];
  lines: { x: number; y: number; w: number; text: string }[];
  width: number;
  height: number;
  ascent: number;
  fontSize: number;
  wordCount: number;
}

let measureCtx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D | null = null;
function mctx() {
  if (!measureCtx) {
    const c = typeof OffscreenCanvas !== "undefined" ? new OffscreenCanvas(8, 8) : document.createElement("canvas");
    measureCtx = c.getContext("2d") as CanvasRenderingContext2D;
  }
  return measureCtx!;
}

function fontString(t: TextData, size: number): string {
  const s = t.style;
  return `${s.italic ? "italic " : ""}${s.fontWeight} ${size}px "${s.fontFamily}", "Inter", system-ui, sans-serif`;
}

const layoutCache = new Map<string, Layout>();

function layoutText(t: TextData, scale: number): Layout {
  const key = `${t.content}|${t.style.fontFamily}|${t.style.fontWeight}|${t.style.italic}|${t.style.fontSize}|${t.style.letterSpacing}|${t.style.lineHeight}|${t.style.align}|${t.boxWidth}|${t.style.uppercase}|${scale}|${fontsVersion}`;
  const hit = layoutCache.get(key);
  if (hit) return hit;
  const ctx = mctx();
  const size = t.style.fontSize * scale;
  ctx.font = fontString(t, size);
  const ls = t.style.letterSpacing * scale;
  const content = t.style.uppercase ? t.content.toUpperCase() : t.content;
  const maxW = t.boxWidth > 0 ? t.boxWidth * scale : Infinity;
  const charW = (ch: string) => ctx.measureText(ch).width + ls;
  const measure = (s: string) => [...s].reduce((a, ch) => a + charW(ch), 0) - (s.length ? ls : 0);
  // Wrap paragraphs into lines.
  const rawLines: string[] = [];
  for (const para of content.split("\n")) {
    if (maxW === Infinity) { rawLines.push(para); continue; }
    const words = para.split(/(\s+)/);
    let cur = "";
    for (const w of words) {
      const test = cur + w;
      if (cur.trim() && measure(test.trimEnd()) > maxW) { rawLines.push(cur.trimEnd()); cur = w.trimStart(); }
      else cur = test;
    }
    rawLines.push(cur.trimEnd());
  }
  const m = ctx.measureText("Hg");
  const ascent = m.actualBoundingBoxAscent || size * 0.8;
  const lineH = size * t.style.lineHeight;
  const widths = rawLines.map(measure);
  const width = Math.max(1, ...widths, maxW === Infinity ? 0 : maxW);
  const glyphs: Glyph[] = [];
  const lines: Layout["lines"] = [];
  let word = 0;
  let index = 0;
  rawLines.forEach((line, li) => {
    const lw = widths[li];
    const x0 = t.style.align === "left" ? 0 : t.style.align === "right" ? width - lw : (width - lw) / 2;
    const y = ascent + li * lineH;
    lines.push({ x: x0, y, w: lw, text: line });
    let x = x0;
    let prevSpace = true;
    for (const ch of [...line]) {
      const isSpace = /\s/.test(ch);
      if (!isSpace && prevSpace && glyphs.length > 0) word++;
      prevSpace = isSpace;
      const w = charW(ch);
      glyphs.push({ ch, x, y, w: w - ls, line: li, word, index: index++ });
      x += w;
    }
    word++;
    prevSpace = true;
  });
  const out: Layout = { glyphs, lines, width, height: ascent + (rawLines.length - 1) * lineH + size * 0.3, ascent, fontSize: size, wordCount: word };
  if (layoutCache.size > 300) layoutCache.clear();
  layoutCache.set(key, out);
  return out;
}

/** Bumped when web fonts finish loading so cached layouts are re-measured. */
export let fontsVersion = 0;
export function bumpFontsVersion() {
  fontsVersion++;
  layoutCache.clear();
}

function unitIndex(g: Glyph, preset: TextAnimPreset): number {
  switch (preset.unit) {
    case "char": return g.index;
    case "word": return g.word;
    case "line": return g.line;
    default: return 0;
  }
}

function unitCount(l: Layout, preset: TextAnimPreset): number {
  switch (preset.unit) {
    case "char": return Math.max(1, l.glyphs.length);
    case "word": return Math.max(1, l.wordCount);
    case "line": return Math.max(1, l.lines.length);
    default: return 1;
  }
}

function orderOf(i: number, n: number, preset: TextAnimPreset, seed: number): number {
  switch (preset.order) {
    case "reverse": return n - 1 - i;
    case "center": return Math.abs(i - (n - 1) / 2);
    case "edges": return (n - 1) / 2 - Math.abs(i - (n - 1) / 2);
    case "random": {
      const h = Math.sin((i + 1) * 12.9898 + seed * 78.233) * 43758.5453;
      return (h - Math.floor(h)) * (n - 1);
    }
    default: return i;
  }
}

function hash1(n: number): number {
  const s = Math.sin(n * 127.1) * 43758.5453;
  return s - Math.floor(s);
}

interface PhaseResult {
  state: UnitState;
  progress: number; // unit progress 0..1 (1 = settled)
}

function lerpState(from: Partial<UnitState>, k: number, intensity: number): UnitState {
  // k = 0 → "from", k = 1 → identity
  const s = { ...IDENTITY_STATE };
  for (const key of Object.keys(from) as (keyof UnitState)[]) {
    const fv = from[key]!;
    const iv = IDENTITY_STATE[key];
    const target = iv + (fv - iv) * intensity;
    s[key] = target + (iv - target) * k;
  }
  return s;
}

/** Duration of the whole in/out phase including stagger spread. */
export function phaseLength(ref: TextAnimationRef, layout: Layout | null, preset: TextAnimPreset | undefined): number {
  if (!preset) return 0;
  const n = layout ? unitCount(layout, preset) : 1;
  const unitDur = preset.unit === "all" ? ref.duration : Math.max(0.02, ref.duration * preset.unitSpan);
  return ref.delay + unitDur + ref.stagger * Math.max(0, n - 1) * (preset.order === "center" || preset.order === "edges" ? 0.5 : 1);
}

function evalPhase(ref: TextAnimationRef, preset: TextAnimPreset, layout: Layout, g: Glyph, t: number, outgoing: boolean): PhaseResult {
  const n = unitCount(layout, preset);
  const i = unitIndex(g, preset);
  const ord = orderOf(i, n, preset, 1);
  const unitDur = preset.unit === "all" ? ref.duration : Math.max(0.02, ref.duration * preset.unitSpan);
  const start = ref.delay + ord * ref.stagger;
  const u = Math.max(0, Math.min(1, (t - start) / unitDur));
  const easeName = preset.ease === "hold" ? "hold" : ref.easing || preset.ease;
  const e = preset.ease === "hold" ? (u > 0 ? 1 : 0) : ease(easeName, u);
  const k = outgoing ? 1 - e : e;
  return { state: lerpState(preset.from, k, ref.intensity), progress: outgoing ? 1 - u : u };
}

function combine(a: UnitState, b: UnitState): UnitState {
  return {
    opacity: a.opacity * b.opacity, dx: a.dx + b.dx, dy: a.dy + b.dy, scale: a.scale * b.scale,
    scaleX: a.scaleX * b.scaleX, scaleY: a.scaleY * b.scaleY, rotate: a.rotate + b.rotate, blur: a.blur + b.blur,
    skewX: a.skewX + b.skewX, tracking: a.tracking + b.tracking, reveal: Math.min(a.reveal, b.reveal), hue: a.hue + b.hue,
  };
}

function loopState(ref: TextAnimationRef, preset: TextAnimPreset, layout: Layout, g: Glyph, t: number): UnitState {
  const s = { ...IDENTITY_STATE };
  const i = unitIndex(g, preset);
  for (const spec of preset.loop ?? []) {
    const ph = t * spec.freq * Math.PI * 2 + i * spec.phase;
    let w: number;
    if (spec.shape === "sin") w = Math.sin(ph);
    else if (spec.shape === "square") w = Math.sin(ph) > 0.6 ? 1 : 0;
    else {
      const tt = t * spec.freq + i * spec.phase;
      const a = hash1(Math.floor(tt));
      const b = hash1(Math.floor(tt) + 1);
      const f = tt - Math.floor(tt);
      w = (a + (b - a) * f) * 2 - 1;
    }
    const amp = spec.amp * ref.intensity;
    if (spec.prop === "opacity") s.opacity *= 1 - Math.abs(w) * amp;
    else if (spec.prop === "scale") s.scale *= 1 + w * amp;
    else (s[spec.prop] as number) += w * amp;
  }
  void layout;
  return s;
}

const SCRAMBLE = "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789#$%&*@!?";

export interface TextRenderResult {
  canvas: HTMLCanvasElement | OffscreenCanvas;
  width: number;
  height: number;
  /** Anchor offset: layout origin inside the canvas (px). */
  padX: number;
  padY: number;
}

const canvasPool = new Map<string, HTMLCanvasElement | OffscreenCanvas>();

function getCanvas(key: string, w: number, h: number) {
  let c = canvasPool.get(key);
  if (!c) {
    c = typeof OffscreenCanvas !== "undefined" ? new OffscreenCanvas(w, h) : Object.assign(document.createElement("canvas"), { width: w, height: h });
    canvasPool.set(key, c);
    if (canvasPool.size > 64) {
      const first = canvasPool.keys().next().value as string;
      canvasPool.delete(first);
    }
  }
  if (c.width !== w || c.height !== h) { c.width = w; c.height = h; }
  return c;
}

/** Renders a text clip at local time `lt` and output scale `scale` (output px per project px). */
export function renderTextClip(clip: Clip, lt: number, scale: number): TextRenderResult | null {
  const t = clip.text;
  if (!t || !t.content) return null;
  const st = t.style;
  const layout = layoutText(t, scale);
  const pad = Math.ceil((Math.max(st.glowSize, st.shadowBlur + Math.max(Math.abs(st.shadowX), Math.abs(st.shadowY)), st.strokeWidth, st.blur * 2) + (st.backgroundBox ? st.boxPadding : 0) + st.depth3d * 1.5) * scale + layout.fontSize * 0.6);
  const W = Math.min(8192, Math.ceil(layout.width + pad * 2));
  const H = Math.min(8192, Math.ceil(layout.height + pad * 2));
  const canvas = getCanvas(clip.id, W, H);
  const ctx = canvas.getContext("2d") as CanvasRenderingContext2D;
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, W, H);
  ctx.translate(pad, pad);
  ctx.font = fontString(t, layout.fontSize);
  ctx.textBaseline = "alphabetic";
  ctx.textAlign = "left";

  const pIn = t.animIn.preset ? TEXT_ANIM_MAP[t.animIn.preset] : undefined;
  const pOut = t.animOut.preset ? TEXT_ANIM_MAP[t.animOut.preset] : undefined;
  const pLoop = t.animLoop.preset ? TEXT_ANIM_MAP[t.animLoop.preset] : undefined;
  const outLen = pOut ? phaseLength(t.animOut, layout, pOut) : 0;
  const outStart = clip.duration - outLen;

  // Fill style (solid or gradient over the text box).
  let fill: string | CanvasGradient = st.color;
  if (st.gradient) {
    const a = (st.gradientAngle * Math.PI) / 180;
    const cx = layout.width / 2;
    const cy = layout.height / 2;
    const r = Math.max(layout.width, layout.height) / 2;
    const g = ctx.createLinearGradient(cx - Math.cos(a) * r, cy - Math.sin(a) * r, cx + Math.cos(a) * r, cy + Math.sin(a) * r);
    g.addColorStop(0, st.color);
    g.addColorStop(1, st.gradientColor2);
    fill = g;
  }

  // Background box (behind each line).
  if (st.backgroundBox) {
    const inOp = pIn ? Math.min(1, lt / Math.max(0.05, t.animIn.duration)) : 1;
    const outOp = pOut && lt > outStart ? Math.max(0, 1 - (lt - outStart) / Math.max(0.05, outLen)) : 1;
    ctx.save();
    ctx.globalAlpha = Math.min(inOp, outOp);
    ctx.fillStyle = st.boxColor;
    const bp = st.boxPadding * scale;
    for (const line of layout.lines) {
      if (!line.text.trim()) continue;
      roundRect(ctx, line.x - bp, line.y - layout.ascent - bp * 0.6, line.w + bp * 2, layout.fontSize * 1.15 + bp * 1.2, st.boxRadius * scale);
      ctx.fill();
    }
    ctx.restore();
  }

  const caption = t.caption && t.caption.words.length ? t.caption : undefined;
  let activeWord = -1;
  let karaokeFrac = 0;
  if (caption) {
    // Map caption words onto layout words by order.
    for (let i = 0; i < caption.words.length; i++) {
      const w = caption.words[i];
      if (lt >= w.start && lt < w.end) { activeWord = i; karaokeFrac = (lt - w.start) / Math.max(0.01, w.end - w.start); break; }
      if (lt >= w.end) { activeWord = i; karaokeFrac = 1; }
    }
  }

  // Highlight sweep special (draw box behind current word).
  if (pIn?.special === "highlight") {
    const n = layout.wordCount;
    const per = t.animIn.stagger > 0 ? t.animIn.stagger : t.animIn.duration / Math.max(1, n);
    const cur = Math.min(n - 1, Math.floor(Math.max(0, lt - t.animIn.delay) / Math.max(0.01, per)));
    const gs = layout.glyphs.filter((g) => g.word === cur && g.ch.trim());
    if (gs.length) {
      const x0 = gs[0].x;
      const x1 = gs[gs.length - 1].x + gs[gs.length - 1].w;
      ctx.save();
      ctx.fillStyle = st.gradient ? st.gradientColor2 : "#ffd400";
      ctx.globalAlpha = 0.9;
      roundRect(ctx, x0 - layout.fontSize * 0.12, gs[0].y - layout.ascent * 1.02, x1 - x0 + layout.fontSize * 0.24, layout.fontSize * 1.15, layout.fontSize * 0.12);
      ctx.fill();
      ctx.restore();
    }
  }

  let lastVisible = -1;
  for (const g of layout.glyphs) {
    if (!g.ch.trim()) continue;
    let state = { ...IDENTITY_STATE };
    let inProgress = 1;
    let outProgress = 1;
    if (pIn && pIn.kind !== "loop") {
      const r = evalPhase(t.animIn, pIn, layout, g, lt, false);
      state = combine(state, r.state);
      inProgress = r.progress;
    }
    if (pOut && pOut.kind !== "loop" && lt > outStart) {
      const r = evalPhase(t.animOut, pOut, layout, g, lt - outStart, true);
      state = combine(state, r.state);
      outProgress = r.progress;
    }
    if (pLoop && pLoop.kind === "loop") state = combine(state, loopState(t.animLoop, pLoop, layout, g, lt));
    if (state.opacity <= 0.001) continue;
    lastVisible = Math.max(lastVisible, g.index);

    let ch = g.ch;
    const special = (inProgress < 1 ? pIn?.special : undefined) ?? (outProgress < 1 ? pOut?.special : undefined);
    if (special === "scramble" && inProgress < 1) ch = SCRAMBLE[Math.floor(hash1(g.index * 7.1 + Math.floor(lt * 20)) * SCRAMBLE.length)];
    if (special === "flicker") state.opacity *= hash1(g.index + Math.floor(lt * 24) * 3.3) > 0.45 ? 1 : 0.15;
    let glitchDx = 0;
    if (special === "glitch") glitchDx = (hash1(Math.floor(lt * 30) + g.index * 0.3) - 0.5) * layout.fontSize * 0.25;

    const fs = layout.fontSize;
    const cx = g.x + g.w / 2 + (state.dx * fs) + glitchDx + state.tracking * fs * (g.index - layout.glyphs.length / 2) * 0.5;
    const cy = g.y - layout.ascent / 2 + state.dy * fs;

    ctx.save();
    ctx.globalAlpha = Math.max(0, Math.min(1, state.opacity));
    ctx.translate(cx, cy);
    if (state.rotate) ctx.rotate((state.rotate * Math.PI) / 180);
    if (state.skewX) ctx.transform(1, 0, Math.tan((state.skewX * Math.PI) / 180), 1, 0, 0);
    ctx.scale(state.scale * state.scaleX, state.scale * state.scaleY);
    const blurPx = st.blur * scale + state.blur * fs;
    if (blurPx > 0.3) ctx.filter = `blur(${blurPx.toFixed(1)}px)`;
    if (state.reveal < 1) {
      ctx.beginPath();
      ctx.rect(-g.w / 2 - fs, -fs * 2, (g.w + fs * 2) * state.reveal, fs * 4);
      ctx.clip();
    }
    const x = -g.w / 2;
    const y = layout.ascent / 2;

    let color: string | CanvasGradient = fill;
    if (state.hue) color = `hsl(${(state.hue % 360 + 360) % 360}, 90%, 60%)`;
    if (caption && activeWord >= 0) {
      const wi = g.word;
      if (caption.mode === "word-highlight" && wi === activeWord) color = caption.highlightColor;
      if (caption.mode === "karaoke" && (wi < activeWord || (wi === activeWord && karaokeFrac >= 0.999))) color = caption.highlightColor;
      if (caption.mode === "word-pop" && wi === activeWord) { ctx.scale(1.18, 1.18); color = caption.highlightColor; }
    }

    // 3D extrusion.
    if (st.depth3d > 0) {
      ctx.fillStyle = st.depthColor;
      const steps = Math.ceil(st.depth3d);
      for (let d = steps; d > 0; d--) ctx.fillText(ch, x + d * scale * 0.7, y + d * scale * 0.7);
    }
    // Glow.
    if (st.glowSize > 0) {
      ctx.save();
      ctx.shadowColor = st.glowColor;
      ctx.shadowBlur = st.glowSize * scale;
      ctx.fillStyle = color;
      ctx.fillText(ch, x, y);
      ctx.fillText(ch, x, y);
      ctx.restore();
    }
    // Shadow.
    if (st.shadowBlur > 0 || st.shadowX || st.shadowY) {
      ctx.shadowColor = st.shadowColor;
      ctx.shadowBlur = st.shadowBlur * scale;
      ctx.shadowOffsetX = st.shadowX * scale;
      ctx.shadowOffsetY = st.shadowY * scale;
    }
    if (st.strokeWidth > 0) {
      ctx.lineJoin = "round";
      ctx.miterLimit = 2;
      ctx.lineWidth = st.strokeWidth * scale * 2;
      ctx.strokeStyle = st.strokeColor;
      ctx.strokeText(ch, x, y);
      ctx.shadowColor = "transparent";
    }
    ctx.fillStyle = color;
    ctx.fillText(ch, x, y);
    if (caption?.mode === "karaoke" && g.word === activeWord && karaokeFrac > 0 && karaokeFrac < 1) {
      ctx.save();
      ctx.beginPath();
      ctx.rect(x, -fs * 2, g.w * karaokeFrac, fs * 4);
      ctx.clip();
      ctx.fillStyle = caption.highlightColor;
      ctx.fillText(ch, x, y);
      ctx.restore();
    }
    if (special === "glitch" && inProgress < 1) {
      ctx.globalCompositeOperation = "lighter";
      ctx.globalAlpha *= 0.6;
      ctx.fillStyle = "#ff0040";
      ctx.fillText(ch, x - fs * 0.05, y);
      ctx.fillStyle = "#00e5ff";
      ctx.fillText(ch, x + fs * 0.05, y);
    }
    if (special === "drip" && inProgress < 1) {
      ctx.fillStyle = color;
      const len = (1 - inProgress) * fs * 0.8 * hash1(g.index);
      ctx.fillRect(x + g.w * hash1(g.index * 3.1), y - fs * 0.1, Math.max(1, fs * 0.05), len);
    }
    ctx.restore();
  }

  // Blinking cursor for typewriter presets.
  if (pIn?.special === "cursor") {
    const typingDone = lt > phaseLength(t.animIn, layout, pIn);
    const blinkOn = Math.floor(lt * 2) % 2 === 0 || !typingDone;
    const g = layout.glyphs[Math.max(0, lastVisible)];
    if (blinkOn && g) {
      ctx.fillStyle = typeof fill === "string" ? fill : st.color;
      ctx.fillRect(g.x + g.w + layout.fontSize * 0.08, g.y - layout.ascent, Math.max(2, layout.fontSize * 0.07), layout.ascent * 1.1);
    }
  }
  return { canvas, width: W, height: H, padX: pad, padY: pad };
}

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  const rr = Math.max(0, Math.min(r, w / 2, h / 2));
  ctx.beginPath();
  ctx.moveTo(x + rr, y);
  ctx.arcTo(x + w, y, x + w, y + h, rr);
  ctx.arcTo(x + w, y + h, x, y + h, rr);
  ctx.arcTo(x, y + h, x, y, rr);
  ctx.arcTo(x, y, x + w, y, rr);
  ctx.closePath();
}

/** Bounding box of a text clip in project pixels (for selection handles). */
export function measureTextBox(clip: Clip): { w: number; h: number } {
  if (!clip.text) return { w: 0, h: 0 };
  const l = layoutText(clip.text, 1);
  return { w: l.width, h: l.height };
}
