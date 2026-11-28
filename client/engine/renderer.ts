// FALL VIDEO STUDIO compositor. Renders one frame of a project at time t.
// Preview and export call exactly this code, so what you see is what renders.
import { ease, fadeEnvelope, propAt } from "../../shared/animation";
import {
  type AssetRef, type Clip, type ColorGrade, type Project, type Track, type TransitionInstance,
  BLEND_MODES, clipEnd, isNeutralGrade,
} from "../../shared/model";
import { motionAt } from "../../shared/presets/motion";
import { EFFECT_MAP } from "../../shared/presets/effects";
import { BACKGROUND_MAP } from "../../shared/presets/color-backgrounds";
import { getTransition } from "../../shared/presets/transitions";
import { GLSL_LIB } from "./gl/glsl-common";
import { EFFECT_SHADERS } from "./gl/effect-shaders";
import { TRANSITION_HEADER, TRANSITION_SHADERS } from "./gl/transition-shaders";
import { FRAG_BACKGROUND, FRAG_BLEND, FRAG_CHROMA, FRAG_COPY, FRAG_GRADE, FRAG_LAYER, FRAG_MIX, VERT_LAYER } from "./gl/core-shaders";
import { GPU, type Target, hexToRgb } from "./gl/gpu";
import { MediaManager } from "./media";
import { renderShapeClip } from "./shapes";
import { renderTextClip } from "./text";

const MAX_PARAMS = 16;

interface Source {
  tex: WebGLTexture;
  w: number;
  h: number;
  /** Size of the layer in output px before transform scale. */
  dispW: number;
  dispH: number;
  temp?: Target;
}

export interface RenderStats {
  layers: number;
  ms: number;
  missing: number;
}

export function effectFragment(shader: string): string {
  const def = EFFECT_SHADERS[shader];
  if (!def) throw new Error(`Unknown effect shader ${shader}`);
  const defines = def.names.map((n, i) => `#define P_${n} uP[${i}]`).join("\n");
  return `#version 300 es
precision highp float;
in vec2 vUv; out vec4 outColor;
uniform sampler2D uTex; uniform vec2 uRes; uniform float uTime; uniform float uMix; uniform float uP[${MAX_PARAMS}];
${defines}
${GLSL_LIB}
${def.body}
void main() { vec4 base = texture(uTex, vUv); outColor = mix(base, effect(vUv), uMix); }`;
}

export function transitionFragment(shader: string): string {
  const body = TRANSITION_SHADERS[shader];
  if (!body) throw new Error(`Unknown transition shader ${shader}`);
  return `#version 300 es
precision highp float;
in vec2 vUv; out vec4 outColor;
uniform vec2 uRes; uniform float uTime;
${GLSL_LIB}
${TRANSITION_HEADER}
${body}
void main() { outColor = transition(vUv); }`;
}

function monotoneCurve(points: number[], x: number): number {
  // Piecewise cubic Hermite (Fritsch–Carlson) through 5 evenly spaced points.
  const n = points.length;
  const h = 1 / (n - 1);
  const i = Math.min(n - 2, Math.max(0, Math.floor(x / h)));
  const t = (x - i * h) / h;
  const d = (k: number) => {
    const m0 = k > 0 ? (points[k] - points[k - 1]) / h : (points[1] - points[0]) / h;
    const m1 = k < n - 1 ? (points[k + 1] - points[k]) / h : (points[n - 1] - points[n - 2]) / h;
    return m0 * m1 <= 0 ? 0 : (2 * m0 * m1) / (m0 + m1);
  };
  const y0 = points[i];
  const y1 = points[i + 1];
  const t2 = t * t;
  const t3 = t2 * t;
  return (2 * t3 - 3 * t2 + 1) * y0 + (t3 - 2 * t2 + t) * h * d(i) + (-2 * t3 + 3 * t2) * y1 + (t3 - t2) * h * d(i + 1);
}

export function buildCurvesData(g: ColorGrade): Uint8Array {
  const data = new Uint8Array(256 * 4);
  for (let i = 0; i < 256; i++) {
    const x = i / 255;
    const m = Math.max(0, Math.min(1, monotoneCurve(g.curveMaster, x)));
    data[i * 4] = Math.round(Math.max(0, Math.min(1, monotoneCurve(g.curveR, m))) * 255);
    data[i * 4 + 1] = Math.round(Math.max(0, Math.min(1, monotoneCurve(g.curveG, m))) * 255);
    data[i * 4 + 2] = Math.round(Math.max(0, Math.min(1, monotoneCurve(g.curveB, m))) * 255);
    data[i * 4 + 3] = 255;
  }
  return data;
}

/** Source time for a clip at timeline time t, extended past its edges (transition handles). */
export function sourceTimeExtended(c: Clip, t: number, assetDuration: number): number {
  if (c.freezeAt !== undefined) return c.freezeAt;
  const local = t - c.start;
  const span = c.duration * c.speed;
  let st = c.reverse ? c.sourceIn + span - local * c.speed : c.sourceIn + local * c.speed;
  if (assetDuration > 0) st = Math.max(0, Math.min(assetDuration - 1 / 60, st));
  return Math.max(0, st);
}

export interface ActiveTransition {
  tr: TransitionInstance;
  from: Clip;
  to: Clip;
  progress: number;
}

/** Transitions whose window [cut - d/2, cut + d/2] contains t. */
export function activeTransitions(p: Project, t: number): ActiveTransition[] {
  const out: ActiveTransition[] = [];
  for (const tr of p.transitions) {
    const a = p.clips[tr.fromClipId];
    const b = p.clips[tr.toClipId];
    if (!a || !b || a.trackId !== b.trackId) continue;
    const cut = clipEnd(a);
    const t0 = cut - tr.duration / 2;
    const t1 = cut + tr.duration / 2;
    if (t >= t0 && t < t1) {
      const raw = (t - t0) / tr.duration;
      const shaped = Math.pow(raw, 1 / Math.max(0.1, tr.params.speed));
      out.push({ tr, from: a, to: b, progress: ease(tr.params.easing, shaped) });
    }
  }
  return out;
}

/** Visual clips that need a decoded frame at time t (including transition handles). */
export function visualClipsAt(p: Project, t: number): { clip: Clip; sourceT: number }[] {
  const out: { clip: Clip; sourceT: number }[] = [];
  const handled = new Set<string>();
  for (const at of activeTransitions(p, t)) {
    for (const c of [at.from, at.to]) {
      if (handled.has(c.id)) continue;
      handled.add(c.id);
      out.push({ clip: c, sourceT: sourceTimeExtended(c, t, p.assets[c.assetId ?? ""]?.duration ?? 0) });
    }
  }
  for (const c of Object.values(p.clips)) {
    if (handled.has(c.id)) continue;
    if (t >= c.start && t < clipEnd(c)) out.push({ clip: c, sourceT: sourceTimeExtended(c, t, p.assets[c.assetId ?? ""]?.duration ?? 0) });
  }
  return out;
}

export class Renderer {
  readonly gpu: GPU;
  private clipTex = new Map<string, WebGLTexture>();
  private curves = new Map<string, { key: string; tex: WebGLTexture }>();
  private luts = new Map<string, WebGLTexture>();
  private identityCurves: WebGLTexture;
  private dummy3d: WebGLTexture;
  private params = new Float32Array(MAX_PARAMS);
  stats: RenderStats = { layers: 0, ms: 0, missing: 0 };
  /** When set (export), missing frames are reported instead of silently skipped. */
  strict = false;

  constructor(readonly canvas: HTMLCanvasElement | OffscreenCanvas, readonly media: MediaManager) {
    this.gpu = new GPU(canvas);
    const id = new Uint8Array(256 * 4);
    for (let i = 0; i < 256; i++) { id[i * 4] = id[i * 4 + 1] = id[i * 4 + 2] = i; id[i * 4 + 3] = 255; }
    this.identityCurves = this.gpu.curvesTexture(null, id);
    this.dummy3d = this.gpu.lut3d(2, new Uint8Array([0, 0, 0, 255, 255, 0, 0, 255, 0, 255, 0, 255, 255, 255, 0, 255, 0, 0, 255, 255, 255, 0, 255, 255, 0, 255, 255, 255, 255, 255, 255, 255]));
  }

  /** Compiles every effect and transition program (used by the self-test and to warm up). */
  compileAll(): string[] {
    const errors: string[] = [];
    for (const k of Object.keys(EFFECT_SHADERS)) {
      try { this.gpu.program(`fx:${k}`, effectFragment(k)); } catch (e) { errors.push(String(e)); }
    }
    for (const k of Object.keys(TRANSITION_SHADERS)) {
      try { this.gpu.program(`tr:${k}`, transitionFragment(k)); } catch (e) { errors.push(String(e)); }
    }
    for (const [k, f] of Object.entries({ blend: FRAG_BLEND, copy: FRAG_COPY, mix: FRAG_MIX, grade: FRAG_GRADE, chroma: FRAG_CHROMA, bg: FRAG_BACKGROUND })) {
      try { this.gpu.program(k, f); } catch (e) { errors.push(String(e)); }
    }
    try { this.gpu.program("layer", FRAG_LAYER, VERT_LAYER); } catch (e) { errors.push(String(e)); }
    return errors;
  }

  /** Renders project at time t into the canvas, which is resized to (W*scale, H*scale). */
  render(p: Project, t: number, scale: number): void {
    const t0 = performance.now();
    const gpu = this.gpu;
    const W = Math.max(2, Math.round((p.settings.width * scale) / 2) * 2);
    const H = Math.max(2, Math.round((p.settings.height * scale) / 2) * 2);
    if (this.canvas.width !== W || this.canvas.height !== H) {
      this.canvas.width = W;
      this.canvas.height = H;
    }
    this.stats.layers = 0;
    this.stats.missing = 0;
    let acc = gpu.acquire(W, H);
    gpu.bindTarget(acc);
    gpu.clear(0, 0, 0, 0);
    acc = this.compositeTracks(p, p.tracks, Object.values(p.clips), t, scale, W, H, acc);
    // Present: flatten over project background colour.
    const copy = gpu.program("copy", FRAG_COPY);
    gpu.bindTarget(null, W, H);
    gpu.use(copy);
    gpu.bindTex(copy, "uTex", 0, acc.tex);
    gpu.set1f(copy, "uOpacity", 1);
    gpu.set1f(copy, "uFlatten", 1);
    const bg = hexToRgb(p.settings.background);
    gpu.set3f(copy, "uBg", bg[0], bg[1], bg[2]);
    gpu.drawQuad();
    gpu.release(acc);
    this.stats.ms = performance.now() - t0;
  }

  private compositeTracks(p: Project, tracks: Track[], clips: Clip[], t: number, scale: number, W: number, H: number, acc: Target): Target {
    const gpu = this.gpu;
    // Every track is a layer: track type is only a label. Audio clips are skipped per clip.
    const visual = tracks.filter((tr) => !tr.hidden);
    const trActive = activeTransitions(p, t);
    // Bottom of the track list composites first.
    for (let ti = visual.length - 1; ti >= 0; ti--) {
      const track = visual[ti];
      const onTrack = clips.filter((c) => c.trackId === track.id);
      const handled = new Set<string>();
      for (const at of trActive) {
        if (at.from.trackId !== track.id) continue;
        handled.add(at.from.id);
        handled.add(at.to.id);
        const la = this.renderClipLayer(p, at.from, t, scale, W, H);
        const lb = this.renderClipLayer(p, at.to, t, scale, W, H);
        const blank = () => { const b = gpu.acquire(W, H); gpu.bindTarget(b); gpu.clear(0, 0, 0, 0); return b; };
        const A = la ?? blank();
        const B = lb ?? blank();
        const out = this.runTransition(at, A, B, t, W, H);
        gpu.release(A);
        gpu.release(B);
        acc = this.blend(out, acc, "normal", W, H);
        gpu.release(out);
      }
      for (const c of onTrack) {
        if (handled.has(c.id)) continue;
        if (!(t >= c.start && t < clipEnd(c))) continue;
        if (c.kind === "audio") continue;
        if (c.kind === "adjustment" && !c.compound) {
          acc = this.applyAdjustment(p, c, t, acc, W, H);
          continue;
        }
        const layer = this.renderClipLayer(p, c, t, scale, W, H);
        if (!layer) continue;
        acc = this.blend(layer, acc, c.blend, W, H);
        gpu.release(layer);
      }
    }
    return acc;
  }

  private blend(src: Target, dst: Target, mode: string, W: number, H: number): Target {
    const gpu = this.gpu;
    const prog = gpu.program("blend", FRAG_BLEND);
    const out = gpu.acquire(W, H);
    gpu.bindTarget(out);
    gpu.use(prog);
    gpu.bindTex(prog, "uSrc", 0, src.tex);
    gpu.bindTex(prog, "uDst", 1, dst.tex);
    gpu.set1i(prog, "uMode", Math.max(0, BLEND_MODES.indexOf(mode as never)));
    gpu.drawQuad();
    gpu.release(dst);
    return out;
  }

  private runTransition(at: ActiveTransition, A: Target, B: Target, t: number, W: number, H: number): Target {
    const gpu = this.gpu;
    const preset = getTransition(at.tr.type);
    const prog = gpu.program(`tr:${preset.shader}`, transitionFragment(preset.shader));
    const out = gpu.acquire(W, H);
    gpu.bindTarget(out);
    gpu.clear(0, 0, 0, 0);
    gpu.use(prog);
    gpu.bindTex(prog, "uFrom", 0, A.tex);
    gpu.bindTex(prog, "uTo", 1, B.tex);
    const pr = { ...preset.params, ...at.tr.params };
    // Preset defaults win for parameters the user has not changed from the generic default.
    const variant = at.tr.params.variant || preset.params.variant || 0;
    const a = ((pr.direction ?? 0) * Math.PI) / 180;
    gpu.set1f(prog, "uProg", at.progress);
    gpu.set2f(prog, "uDir", Math.cos(a), Math.sin(a));
    gpu.set1f(prog, "uIntensity", pr.intensity ?? 1);
    gpu.set1f(prog, "uBlurAmt", pr.blur ?? 0.3);
    gpu.set1f(prog, "uMotion", pr.motion ?? 0.5);
    const col = hexToRgb(pr.color ?? "#000000");
    gpu.set3f(prog, "uColor", col[0], col[1], col[2]);
    gpu.set1f(prog, "uVariant", variant);
    gpu.set2f(prog, "uRes", W, H);
    gpu.set1f(prog, "uTime", t);
    gpu.drawQuad();
    return out;
  }

  private applyAdjustment(p: Project, c: Clip, t: number, acc: Target, W: number, H: number): Target {
    const gpu = this.gpu;
    const lt = t - c.start;
    const processed = this.processChain(p, c, { tex: acc.tex, w: W, h: H, dispW: W, dispH: H }, t, W, H, true);
    if (!processed) return acc;
    const opacity = Math.max(0, Math.min(1, propAt(c, "opacity", lt) * fadeEnvelope(lt, c.duration, c.fadeIn, c.fadeOut)));
    const mix = gpu.program("mix", FRAG_MIX);
    const out = gpu.acquire(W, H);
    gpu.bindTarget(out);
    gpu.use(mix);
    gpu.bindTex(mix, "uA", 0, acc.tex);
    gpu.bindTex(mix, "uB", 1, processed.tex);
    gpu.set1f(mix, "uT", opacity);
    gpu.drawQuad();
    gpu.release(processed);
    gpu.release(acc);
    return out;
  }

  private sourceFor(p: Project, c: Clip, t: number, scale: number, W: number, H: number): Source | null {
    const gpu = this.gpu;
    const lt = Math.max(0, Math.min(c.duration, t - c.start));
    const fit = (w: number, h: number) => { const f = Math.min(W / w, H / h); return { dispW: w * f, dispH: h * f }; };
    let tex = this.clipTex.get(c.id);
    const ensureTex = () => { if (!tex) { tex = gpu.createTexture(); this.clipTex.set(c.id, tex); } return tex; };
    const asset: AssetRef | undefined = c.assetId ? p.assets[c.assetId] : undefined;
    switch (c.kind) {
      case "video": {
        if (!asset) return null;
        const el = this.media.video(c, asset);
        if (!el || !this.media.hasVideoFrame(el)) { this.stats.missing++; return null; }
        gpu.upload(ensureTex(), el);
        return { tex: tex!, w: el.videoWidth, h: el.videoHeight, ...fit(el.videoWidth, el.videoHeight) };
      }
      case "image": {
        if (!asset) return null;
        const img = this.media.image(asset);
        if (!img) { this.stats.missing++; return null; }
        gpu.upload(ensureTex(), img);
        const w = "naturalWidth" in img ? img.naturalWidth || asset.width : img.width;
        const h = "naturalHeight" in img ? img.naturalHeight || asset.height : img.height;
        return { tex: tex!, w, h, ...fit(w, h) };
      }
      case "text": {
        const r = renderTextClip(c, lt, scale);
        if (!r) return null;
        gpu.upload(ensureTex(), r.canvas);
        return { tex: tex!, w: r.width, h: r.height, dispW: r.width, dispH: r.height };
      }
      case "shape": {
        const r = renderShapeClip(c, scale);
        if (!r) return null;
        gpu.upload(ensureTex(), r.canvas);
        return { tex: tex!, w: r.w, h: r.h, dispW: r.w, dispH: r.h };
      }
      case "background": {
        const b = c.background;
        if (!b) return null;
        const preset = BACKGROUND_MAP[b.preset];
        const prog = gpu.program("bg", FRAG_BACKGROUND);
        const target = gpu.acquire(W, H);
        gpu.bindTarget(target);
        gpu.use(prog);
        gpu.set2f(prog, "uRes", W, H);
        gpu.set1f(prog, "uTime", lt);
        gpu.set1i(prog, "uModeBg", preset?.mode ?? 0);
        const c1 = hexToRgb(b.color1), c2 = hexToRgb(b.color2), c3 = hexToRgb(b.color3);
        gpu.set3f(prog, "uC1", c1[0], c1[1], c1[2]);
        gpu.set3f(prog, "uC2", c2[0], c2[1], c2[2]);
        gpu.set3f(prog, "uC3", c3[0], c3[1], c3[2]);
        gpu.set1f(prog, "uSpeedBg", b.speed);
        gpu.set1f(prog, "uAngle", b.angle);
        gpu.drawQuad();
        return { tex: target.tex, w: W, h: H, dispW: W, dispH: H, temp: target };
      }
      case "adjustment": {
        if (!c.compound) return null;
        // Compound clip: composite the nested clips into a frame-sized texture.
        let inner = gpu.acquire(W, H);
        gpu.bindTarget(inner);
        gpu.clear(0, 0, 0, 0);
        const shifted = c.compound.clips.map((ic) => ({ ...ic, start: ic.start + c.start }));
        inner = this.compositeTracks(p, p.tracks, shifted, t, scale, W, H, inner);
        return { tex: inner.tex, w: W, h: H, dispW: W, dispH: H, temp: inner };
      }
      default:
        return null;
    }
  }

  private setEffectParams(shader: string, values: Record<string, number>) {
    const def = EFFECT_SHADERS[shader];
    this.params.fill(0);
    def.names.forEach((n, i) => {
      if (i >= MAX_PARAMS) return;
      const v = values[n] ?? def.defaults?.[n] ?? 0;
      this.params[i] = v;
    });
  }

  /** Chroma key → effects → keyframed blur → colour grade, at source resolution. Returns null if nothing to do. */
  private processChain(p: Project, c: Clip, src: Source, t: number, W: number, H: number, adjustment = false): Target | null {
    const gpu = this.gpu;
    const lt = t - c.start;
    // Process at display resolution (bounded), so effect sizes are in output pixels.
    const tsx = Math.abs(propAt(c, "scale", lt) * propAt(c, "scaleX", lt));
    const pw = Math.max(1, Math.min(gpu.maxTexture, Math.round(src.dispW * Math.min(2, Math.max(1, tsx)))));
    const ph = Math.max(1, Math.min(gpu.maxTexture, Math.round(src.dispH * Math.min(2, Math.max(1, tsx)))));
    let cur: Target | null = null;
    const curTex = () => (cur ? cur.tex : src.tex);
    const pass = (key: string, frag: string, setup: (prog: ReturnType<GPU["program"]>) => void) => {
      const prog = gpu.program(key, frag);
      const out = gpu.acquire(pw, ph);
      gpu.bindTarget(out);
      gpu.clear(0, 0, 0, 0);
      gpu.use(prog);
      gpu.bindTex(prog, "uTex", 0, curTex());
      gpu.set2f(prog, "uRes", pw, ph);
      gpu.set1f(prog, "uTime", Math.max(0, lt));
      setup(prog);
      gpu.drawQuad();
      gpu.release(cur);
      cur = out;
    };
    if (c.chroma.enabled && !adjustment) {
      const k = hexToRgb(c.chroma.color);
      pass("chroma", FRAG_CHROMA, (prog) => {
        gpu.set3f(prog, "uKey", k[0], k[1], k[2]);
        gpu.set1f(prog, "uSim", c.chroma.similarity);
        gpu.set1f(prog, "uSmooth", c.chroma.smoothness);
        gpu.set1f(prog, "uSpill", c.chroma.spill);
      });
    }
    for (const fx of c.effects) {
      if (!fx.enabled) continue;
      const preset = EFFECT_MAP[fx.type];
      if (!preset || !EFFECT_SHADERS[preset.shader]) continue;
      const values: Record<string, number> = { ...preset.fixed };
      for (const d of preset.params) values[d.key] = d.default;
      Object.assign(values, fx.params);
      this.setEffectParams(preset.shader, values);
      pass(`fx:${preset.shader}`, effectFragment(preset.shader), (prog) => {
        gpu.set1f(prog, "uMix", fx.mix);
        gpu.set1fv(prog, "uP", this.params);
      });
    }
    const kfBlur = propAt(c, "blur", Math.max(0, lt));
    if (kfBlur > 0.2) {
      this.setEffectParams("blur", { radius: kfBlur * (pw / Math.max(1, p.settings.width)) * (p.settings.width / 1920) * 2 });
      pass("fx:blur", effectFragment("blur"), (prog) => { gpu.set1f(prog, "uMix", 1); gpu.set1fv(prog, "uP", this.params); });
    }
    if (!isNeutralGrade(c.color)) {
      const g = c.color;
      const ckey = JSON.stringify([g.curveMaster, g.curveR, g.curveG, g.curveB]);
      let cv = this.curves.get(c.id);
      if (!cv || cv.key !== ckey) {
        const tex = gpu.curvesTexture(cv?.tex ?? null, buildCurvesData(g));
        cv = { key: ckey, tex };
        this.curves.set(c.id, cv);
      }
      let lutTex: WebGLTexture | null = null;
      if (g.lutAssetId && p.assets[g.lutAssetId]) {
        lutTex = this.luts.get(g.lutAssetId) ?? null;
        if (!lutTex) {
          const lut = this.media.lut(p.assets[g.lutAssetId]);
          if (lut) { lutTex = gpu.lut3d(lut.size, lut.data); this.luts.set(g.lutAssetId, lutTex); }
        }
      }
      pass("grade", FRAG_GRADE, (prog) => {
        gpu.bindTex(prog, "uCurves", 1, cv!.tex);
        gpu.bindTex(prog, "uLut", 2, lutTex ?? this.dummy3d, gpu.gl.TEXTURE_3D);
        gpu.set1f(prog, "uUseLut", lutTex ? 1 : 0);
        gpu.set1f(prog, "uLutMix", g.lutMix);
        gpu.set1f(prog, "uExposure", g.exposure); gpu.set1f(prog, "uContrast", g.contrast);
        gpu.set1f(prog, "uHighlights", g.highlights); gpu.set1f(prog, "uShadows", g.shadows);
        gpu.set1f(prog, "uWhites", g.whites); gpu.set1f(prog, "uBlacks", g.blacks);
        gpu.set1f(prog, "uSat", g.saturation); gpu.set1f(prog, "uVibrance", g.vibrance);
        gpu.set1f(prog, "uTemp", g.temperature); gpu.set1f(prog, "uTint", g.tint);
        gpu.set1f(prog, "uGamma", g.gamma); gpu.set1f(prog, "uHue", g.hue);
        gpu.set1f(prog, "uSharp", g.sharpness); gpu.set1f(prog, "uVignette", g.vignette);
        gpu.set3f(prog, "uLift", g.lift[0], g.lift[1], g.lift[2]);
        gpu.set3f(prog, "uGammaW", g.gammaWheel[0], g.gammaWheel[1], g.gammaWheel[2]);
        gpu.set3f(prog, "uGain", g.gain[0], g.gain[1], g.gain[2]);
      });
    }
    void W; void H;
    return cur;
  }

  /** Renders a clip (effects + transform + mask) into a full-frame transparent layer. */
  renderClipLayer(p: Project, c: Clip, t: number, scale: number, W: number, H: number): Target | null {
    const gpu = this.gpu;
    const src = this.sourceFor(p, c, t, scale, W, H);
    if (!src) return null;
    this.stats.layers++;
    const processed = this.processChain(p, c, src, t, W, H);
    const tex = processed ? processed.tex : src.tex;
    const lt = Math.max(0, Math.min(c.duration, t - c.start));
    const m = motionAt(c, lt);
    const px = scale; // output px per project px
    let x = propAt(c, "x", lt) * px + m.dx * p.settings.height * px;
    let y = propAt(c, "y", lt) * px + m.dy * p.settings.height * px;
    if (c.trackingId && p.tracking[c.trackingId]) {
      const off = trackingOffset(p.tracking[c.trackingId].samples, t);
      x += off[0] * px;
      y += off[1] * px;
    }
    const s = propAt(c, "scale", lt) * m.scale;
    const sx = s * propAt(c, "scaleX", lt);
    const sy = s * propAt(c, "scaleY", lt);
    const rot = ((propAt(c, "rotation", lt) + m.rotation) * Math.PI) / 180;
    const skx = ((propAt(c, "skewX", lt) + m.skewX) * Math.PI) / 180;
    const sky = (propAt(c, "skewY", lt) * Math.PI) / 180;
    const fade = fadeEnvelope(lt, c.duration, c.fadeIn, c.fadeOut);
    const opacity = Math.max(0, Math.min(1, propAt(c, "opacity", lt) * m.opacity * fade));
    const tr = c.transform;
    const cropW = 1 - tr.cropL - tr.cropR;
    const cropH = 1 - tr.cropT - tr.cropB;
    const layer = gpu.acquire(W, H);
    gpu.bindTarget(layer);
    gpu.clear(0, 0, 0, 0);
    if (opacity > 0.001) {
      const prog = gpu.program("layer", FRAG_LAYER, VERT_LAYER);
      gpu.use(prog);
      gpu.bindTex(prog, "uTex", 0, tex);
      gpu.set2f(prog, "uFrame", W, H);
      gpu.set2f(prog, "uSize", src.dispW * cropW, src.dispH * cropH);
      gpu.set2f(prog, "uPos", x + (tr.cropL - tr.cropR) * 0.5 * src.dispW * sx, y + (tr.cropT - tr.cropB) * 0.5 * src.dispH * sy);
      gpu.set2f(prog, "uScale", sx, sy);
      gpu.set1f(prog, "uRot", rot);
      gpu.set2f(prog, "uSkew", skx, sky);
      gpu.set2f(prog, "uAnchor", propAt(c, "anchorX", lt), propAt(c, "anchorY", lt));
      gpu.set4f(prog, "uCrop", tr.cropL, tr.cropT, tr.cropR, tr.cropB);
      gpu.set2f(prog, "uFlip", tr.flipH ? 1 : 0, tr.flipV ? 1 : 0);
      gpu.set1f(prog, "uOpacity", opacity);
      const shapes = ["none", "rectangle", "ellipse", "linear", "heart", "star"];
      gpu.set1i(prog, "uMaskShape", Math.max(0, shapes.indexOf(c.mask.shape)));
      gpu.set4f(prog, "uMask", c.mask.cx, c.mask.cy, c.mask.w, c.mask.h);
      gpu.set1f(prog, "uMaskRot", (c.mask.rotation * Math.PI) / 180);
      gpu.set1f(prog, "uMaskFeather", c.mask.feather);
      gpu.set1f(prog, "uMaskInvert", c.mask.invert ? 1 : 0);
      gpu.set1f(prog, "uLayerAspect", (src.dispW * cropW) / Math.max(1, src.dispH * cropH));
      const gl = gpu.gl;
      gpu.drawQuad();
      void gl;
    }
    gpu.release(processed);
    if (src.temp) gpu.release(src.temp);
    return layer;
  }

  /** Releases textures of clips that no longer exist. */
  prune(liveClipIds: Set<string>): void {
    for (const [id, tex] of this.clipTex) if (!liveClipIds.has(id)) { this.gpu.gl.deleteTexture(tex); this.clipTex.delete(id); }
    for (const [id, cv] of this.curves) if (!liveClipIds.has(id)) { this.gpu.gl.deleteTexture(cv.tex); this.curves.delete(id); }
  }

  dispose(): void {
    for (const t of this.clipTex.values()) this.gpu.gl.deleteTexture(t);
    for (const c of this.curves.values()) this.gpu.gl.deleteTexture(c.tex);
    for (const l of this.luts.values()) this.gpu.gl.deleteTexture(l);
    this.clipTex.clear();
    this.curves.clear();
    this.luts.clear();
    this.gpu.dispose();
  }
}

export function trackingOffset(samples: [number, number, number][], t: number): [number, number] {
  if (samples.length === 0) return [0, 0];
  if (t <= samples[0][0]) return [samples[0][1], samples[0][2]];
  const last = samples[samples.length - 1];
  if (t >= last[0]) return [last[1], last[2]];
  let lo = 0;
  let hi = samples.length - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (samples[mid][0] <= t) lo = mid; else hi = mid;
  }
  const a = samples[lo];
  const b = samples[hi];
  const k = (t - a[0]) / Math.max(1e-6, b[0] - a[0]);
  return [a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];
}
