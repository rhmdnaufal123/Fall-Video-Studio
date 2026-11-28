// Validation and sanitisation for project JSON (import, cloud load, server checks).
// Unknown fields are dropped, missing fields are filled with defaults, and
// anything that could carry executable content is rejected or neutralised.
import {
  type AssetRef, type Clip, type EasingName, type Project, type Track, type TransitionInstance,
  BLEND_MODES, PROJECT_FORMAT, PROJECT_FORMAT_VERSION, createClip, createTextData,
  defaultAudio, defaultChroma, defaultColorGrade, defaultMask, defaultTextAnim, defaultTextStyle,
  defaultTransform, defaultTransitionParams, isVisualTrack,
} from "./model";

export const LIMITS = {
  maxClips: 5000,
  maxTracks: 64,
  maxAssets: 2000,
  maxTransitions: 4000,
  maxNameLength: 200,
  maxTextLength: 5000,
  maxProjectBytes: 8 * 1024 * 1024,
  maxDuration: 6 * 3600,
};

const ID_RE = /^[A-Za-z0-9_-]{1,80}$/;
const TRACK_TYPES = ["layer", "video", "overlay", "image", "text", "animation", "music", "sfx", "voice", "adjustment"];
const CLIP_KINDS = ["video", "image", "audio", "text", "shape", "background", "adjustment"];
const ASSET_TYPES = ["video", "image", "audio", "font", "lut"];

export class ValidationError extends Error {}

function num(v: unknown, def: number, min = -1e9, max = 1e9): number {
  const n = typeof v === "number" ? v : typeof v === "string" ? Number(v) : NaN;
  if (!Number.isFinite(n)) return def;
  return Math.max(min, Math.min(max, n));
}

function str(v: unknown, def: string, maxLen = LIMITS.maxNameLength): string {
  if (typeof v !== "string") return def;
  return v.slice(0, maxLen);
}

function bool(v: unknown, def: boolean): boolean {
  return typeof v === "boolean" ? v : def;
}

function id(v: unknown): string {
  if (typeof v !== "string" || !ID_RE.test(v)) throw new ValidationError(`Invalid id: ${String(v).slice(0, 40)}`);
  return v;
}

/** Colours: hex, rgb(a) or hsl(a) only — no url(), expressions or other CSS. */
export function safeColor(v: unknown, def: string): string {
  if (typeof v !== "string") return def;
  const s = v.trim();
  if (/^#[0-9a-fA-F]{3,8}$/.test(s)) return s;
  if (/^(rgb|rgba|hsl|hsla)\(\s*[-\d.%\s,/]+\)$/.test(s)) return s;
  if (s === "transparent") return s;
  return def;
}

/** Only allow SVG path data characters (no markup, no script). */
export function safePathData(v: unknown): string {
  if (typeof v !== "string") return "";
  const s = v.slice(0, 20000);
  return /^[MmLlHhVvCcSsQqTtAaZz0-9eE.,\-\s]*$/.test(s) ? s : "";
}

function safeGlyph(v: unknown): string {
  if (typeof v !== "string") return "";
  if (v.startsWith("path:")) return "path:" + safePathData(v.slice(5));
  // An emoji / short text glyph.
  return [...v].slice(0, 8).join("").replace(/[<>]/g, "");
}

function numArray(v: unknown, def: number[], min: number, max: number): number[] {
  if (!Array.isArray(v) || v.length !== def.length) return [...def];
  return v.map((x, i) => num(x, def[i], min, max));
}

function cleanParams(v: unknown): Record<string, number> {
  const out: Record<string, number> = {};
  if (v && typeof v === "object") {
    for (const [k, val] of Object.entries(v as Record<string, unknown>).slice(0, 40)) {
      if (/^[A-Za-z][A-Za-z0-9_]{0,40}$/.test(k) && typeof val === "number" && Number.isFinite(val)) out[k] = val;
    }
  }
  return out;
}

function cleanKeyframes(v: unknown): Clip["keyframes"] {
  const out: Clip["keyframes"] = {};
  if (!v || typeof v !== "object") return out;
  const props = ["x", "y", "scale", "scaleX", "scaleY", "rotation", "opacity", "anchorX", "anchorY", "skewX", "skewY", "volume", "blur"];
  const eases = ["linear", "easeIn", "easeOut", "easeInOut", "easeInCubic", "easeOutCubic", "easeInOutCubic", "easeOutBack", "easeInBack", "easeOutElastic", "easeOutBounce", "hold", "bezier"];
  for (const [prop, list] of Object.entries(v as Record<string, unknown>)) {
    if (!props.includes(prop) || !Array.isArray(list)) continue;
    const kfs = list.slice(0, 500).map((k: Record<string, unknown>) => ({
      t: num(k?.t, 0, 0, LIMITS.maxDuration),
      v: num(k?.v, 0),
      ease: (eases.includes(k?.ease as string) ? k.ease : "linear") as EasingName,
      bez: Array.isArray(k?.bez) && k.bez.length === 4 ? (k.bez as unknown[]).map((b) => num(b, 0, -2, 3)) as [number, number, number, number] : undefined,
    }));
    kfs.sort((a, b) => a.t - b.t);
    (out as Record<string, unknown>)[prop] = kfs;
  }
  return out;
}

function cleanClip(raw: Record<string, unknown>, trackIds: Set<string>): Clip {
  const trackId = id(raw.trackId);
  if (!trackIds.has(trackId)) throw new ValidationError(`Clip references unknown track ${trackId}`);
  const kind = CLIP_KINDS.includes(raw.kind as string) ? (raw.kind as Clip["kind"]) : "video";
  const base = createClip({ trackId, kind, start: 0, duration: 1 });
  const t = (raw.transform ?? {}) as Record<string, unknown>;
  const dt = defaultTransform();
  const transform = {
    x: num(t.x, dt.x, -1e5, 1e5), y: num(t.y, dt.y, -1e5, 1e5), scale: num(t.scale, 1, 0, 100),
    scaleX: num(t.scaleX, 1, -100, 100), scaleY: num(t.scaleY, 1, -100, 100), rotation: num(t.rotation, 0, -36000, 36000),
    opacity: num(t.opacity, 1, 0, 1), anchorX: num(t.anchorX, 0.5, -5, 5), anchorY: num(t.anchorY, 0.5, -5, 5),
    skewX: num(t.skewX, 0, -89, 89), skewY: num(t.skewY, 0, -89, 89), flipH: bool(t.flipH, false), flipV: bool(t.flipV, false),
    cropL: num(t.cropL, 0, 0, 0.49), cropT: num(t.cropT, 0, 0, 0.49), cropR: num(t.cropR, 0, 0, 0.49), cropB: num(t.cropB, 0, 0, 0.49),
  };
  const cg = (raw.color ?? {}) as Record<string, unknown>;
  const dc = defaultColorGrade();
  const color = {
    ...dc,
    exposure: num(cg.exposure, 0, -5, 5), contrast: num(cg.contrast, 0, -1, 1), highlights: num(cg.highlights, 0, -1, 1),
    shadows: num(cg.shadows, 0, -1, 1), whites: num(cg.whites, 0, -1, 1), blacks: num(cg.blacks, 0, -1, 1),
    saturation: num(cg.saturation, 0, -1, 1), vibrance: num(cg.vibrance, 0, -1, 1), temperature: num(cg.temperature, 0, -1, 1),
    tint: num(cg.tint, 0, -1, 1), gamma: num(cg.gamma, 1, 0.1, 4), hue: num(cg.hue, 0, -180, 180),
    sharpness: num(cg.sharpness, 0, 0, 2), vignette: num(cg.vignette, 0, 0, 1),
    lift: numArray(cg.lift, dc.lift, -1, 1) as [number, number, number],
    gammaWheel: numArray(cg.gammaWheel, dc.gammaWheel, -1, 1) as [number, number, number],
    gain: numArray(cg.gain, dc.gain, -1, 1) as [number, number, number],
    curveMaster: numArray(cg.curveMaster, dc.curveMaster, 0, 1), curveR: numArray(cg.curveR, dc.curveR, 0, 1),
    curveG: numArray(cg.curveG, dc.curveG, 0, 1), curveB: numArray(cg.curveB, dc.curveB, 0, 1),
    lutAssetId: typeof cg.lutAssetId === "string" && ID_RE.test(cg.lutAssetId) ? cg.lutAssetId : undefined,
    lutMix: num(cg.lutMix, 1, 0, 1),
  };
  const ch = (raw.chroma ?? {}) as Record<string, unknown>;
  const chroma = { ...defaultChroma(), enabled: bool(ch.enabled, false), color: safeColor(ch.color, "#00ff00"), similarity: num(ch.similarity, 0.35, 0, 1), smoothness: num(ch.smoothness, 0.08, 0, 1), spill: num(ch.spill, 0.5, 0, 1) };
  const mk = (raw.mask ?? {}) as Record<string, unknown>;
  const mask = {
    ...defaultMask(), shape: (["none", "rectangle", "ellipse", "linear", "heart", "star"].includes(mk.shape as string) ? mk.shape : "none") as Clip["mask"]["shape"],
    cx: num(mk.cx, 0.5, -2, 3), cy: num(mk.cy, 0.5, -2, 3), w: num(mk.w, 0.6, 0, 3), h: num(mk.h, 0.6, 0, 3),
    rotation: num(mk.rotation, 0, -360, 360), feather: num(mk.feather, 0.02, 0, 1), invert: bool(mk.invert, false),
  };
  const au = (raw.audio ?? {}) as Record<string, unknown>;
  const audio = {
    ...defaultAudio(), volume: num(au.volume, 1, 0, 8), muted: bool(au.muted, false), fadeIn: num(au.fadeIn, 0, 0, 600),
    fadeOut: num(au.fadeOut, 0, 0, 600), pan: num(au.pan, 0, -1, 1), pitch: num(au.pitch, 0, -24, 24),
    normalize: bool(au.normalize, false), normalizeGain: num(au.normalizeGain, 1, 0, 64),
    duckUnderVoice: bool(au.duckUnderVoice, false), duckAmount: num(au.duckAmount, 0.6, 0, 1),
    effects: Array.isArray(au.effects) ? au.effects.slice(0, 32).map((e: Record<string, unknown>) => ({ id: id(e.id), type: str(e.type, "", 60), enabled: bool(e.enabled, true), params: cleanParams(e.params) })) : [],
  };
  const clip: Clip = {
    ...base,
    id: id(raw.id),
    name: str(raw.name, kind),
    assetId: raw.assetId === undefined ? undefined : id(raw.assetId),
    start: num(raw.start, 0, 0, LIMITS.maxDuration),
    duration: num(raw.duration, 1, 1 / 240, LIMITS.maxDuration),
    sourceIn: num(raw.sourceIn, 0, 0, LIMITS.maxDuration),
    speed: num(raw.speed, 1, 0.05, 32),
    reverse: bool(raw.reverse, false),
    freezeAt: raw.freezeAt === undefined ? undefined : num(raw.freezeAt, 0, 0, LIMITS.maxDuration),
    transform,
    blend: BLEND_MODES.includes(raw.blend as Clip["blend"]) ? (raw.blend as Clip["blend"]) : "normal",
    fadeIn: num(raw.fadeIn, 0, 0, 600),
    fadeOut: num(raw.fadeOut, 0, 0, 600),
    effects: Array.isArray(raw.effects) ? raw.effects.slice(0, 32).map((e: Record<string, unknown>) => ({ id: id(e.id), type: str(e.type, "", 60), enabled: bool(e.enabled, true), mix: num(e.mix, 1, 0, 1), params: cleanParams(e.params) })) : [],
    color, chroma, mask, audio,
    keyframes: cleanKeyframes(raw.keyframes),
    groupId: raw.groupId === undefined ? undefined : id(raw.groupId),
    trackingId: raw.trackingId === undefined ? undefined : id(raw.trackingId),
    label: raw.label === undefined ? undefined : safeColor(raw.label, "#888888"),
  };
  if (raw.motion && typeof raw.motion === "object") {
    const m = raw.motion as Record<string, unknown>;
    clip.motion = { preset: str(m.preset, "", 60), intensity: num(m.intensity, 1, 0, 5), speed: num(m.speed, 1, 0.05, 10) };
  }
  if (raw.text && typeof raw.text === "object") {
    const tx = raw.text as Record<string, unknown>;
    const st = (tx.style ?? {}) as Record<string, unknown>;
    const ds = defaultTextStyle();
    const anim = (a: unknown) => {
      const o = (a ?? {}) as Record<string, unknown>;
      const d = defaultTextAnim("");
      return { preset: str(o.preset, "", 60), duration: num(o.duration, d.duration, 0, 60), delay: num(o.delay, 0, 0, 60), stagger: num(o.stagger, d.stagger, 0, 5), intensity: num(o.intensity, 1, 0, 5), easing: (typeof o.easing === "string" ? o.easing : d.easing) as typeof d.easing };
    };
    const td = createTextData(str(tx.content, "", LIMITS.maxTextLength));
    clip.text = {
      ...td,
      boxWidth: num(tx.boxWidth, 0, 0, 20000),
      style: {
        fontFamily: str(st.fontFamily, ds.fontFamily, 80).replace(/[^A-Za-z0-9 _-]/g, ""),
        fontSize: num(st.fontSize, ds.fontSize, 4, 2000), fontWeight: num(st.fontWeight, ds.fontWeight, 100, 900),
        italic: bool(st.italic, false), letterSpacing: num(st.letterSpacing, 0, -200, 500), lineHeight: num(st.lineHeight, ds.lineHeight, 0.5, 4),
        align: (["left", "center", "right"].includes(st.align as string) ? st.align : "center") as "left" | "center" | "right",
        color: safeColor(st.color, ds.color), gradient: bool(st.gradient, false), gradientColor2: safeColor(st.gradientColor2, ds.gradientColor2),
        gradientAngle: num(st.gradientAngle, 90, -360, 360), strokeColor: safeColor(st.strokeColor, ds.strokeColor), strokeWidth: num(st.strokeWidth, 0, 0, 200),
        shadowColor: safeColor(st.shadowColor, ds.shadowColor), shadowBlur: num(st.shadowBlur, 0, 0, 400), shadowX: num(st.shadowX, 0, -500, 500), shadowY: num(st.shadowY, 0, -500, 500),
        glowColor: safeColor(st.glowColor, ds.glowColor), glowSize: num(st.glowSize, 0, 0, 400), blur: num(st.blur, 0, 0, 200),
        backgroundBox: bool(st.backgroundBox, false), boxColor: safeColor(st.boxColor, ds.boxColor), boxPadding: num(st.boxPadding, ds.boxPadding, 0, 400),
        boxRadius: num(st.boxRadius, ds.boxRadius, 0, 400), depth3d: num(st.depth3d, 0, 0, 100), depthColor: safeColor(st.depthColor, ds.depthColor), uppercase: bool(st.uppercase, false),
      },
      animIn: anim(tx.animIn), animOut: anim(tx.animOut), animLoop: anim(tx.animLoop),
    };
    if (tx.caption && typeof tx.caption === "object") {
      const cp = tx.caption as Record<string, unknown>;
      clip.text.caption = {
        mode: (["plain", "word-highlight", "karaoke", "word-pop"].includes(cp.mode as string) ? cp.mode : "plain") as "plain",
        highlightColor: safeColor(cp.highlightColor, "#ffd400"),
        words: Array.isArray(cp.words) ? cp.words.slice(0, 2000).map((w: Record<string, unknown>) => ({ text: str(w.text, "", 100), start: num(w.start, 0, 0, LIMITS.maxDuration), end: num(w.end, 0, 0, LIMITS.maxDuration) })) : [],
      };
    }
  }
  if (raw.shape && typeof raw.shape === "object") {
    const s = raw.shape as Record<string, unknown>;
    const kinds = ["rectangle", "ellipse", "triangle", "star", "heart", "line", "arrow", "polygon", "emoji", "svg"];
    clip.shape = {
      kind: (kinds.includes(s.kind as string) ? s.kind : "rectangle") as "rectangle",
      width: num(s.width, 400, 1, 20000), height: num(s.height, 400, 1, 20000), fill: safeColor(s.fill, "#ff7a3d"),
      stroke: safeColor(s.stroke, "#ffffff"), strokeWidth: num(s.strokeWidth, 0, 0, 500), radius: num(s.radius, 0, 0, 5000),
      sides: Math.round(num(s.sides, 6, 3, 24)), glyph: safeGlyph(s.glyph),
    };
  }
  if (raw.background && typeof raw.background === "object") {
    const b = raw.background as Record<string, unknown>;
    clip.background = { preset: str(b.preset, "solid", 60), color1: safeColor(b.color1, "#101018"), color2: safeColor(b.color2, "#ff7a3d"), color3: safeColor(b.color3, "#3d7aff"), speed: num(b.speed, 1, 0, 20), angle: num(b.angle, 0, -360, 360) };
  }
  if (raw.compound && typeof raw.compound === "object") {
    const cp = raw.compound as Record<string, unknown>;
    if (Array.isArray(cp.clips)) {
      clip.compound = { duration: num(cp.duration, clip.duration, 0, LIMITS.maxDuration), clips: cp.clips.slice(0, 200).map((c) => cleanClip(c as Record<string, unknown>, trackIds)) };
    }
  }
  return clip;
}

function cleanAsset(raw: Record<string, unknown>): AssetRef {
  const type = ASSET_TYPES.includes(raw.type as string) ? (raw.type as AssetRef["type"]) : "video";
  const asset: AssetRef = {
    id: id(raw.id), name: str(raw.name, "asset"), type, mime: str(raw.mime, "", 100).replace(/[^a-z0-9/+.;=\- ]/gi, ""),
    size: num(raw.size, 0, 0, 1e13), duration: num(raw.duration, 0, 0, LIMITS.maxDuration), width: num(raw.width, 0, 0, 20000),
    height: num(raw.height, 0, 0, 20000), hasAudio: bool(raw.hasAudio, false),
    source: (["upload", "generated", "online"].includes(raw.source as string) ? raw.source : "upload") as AssetRef["source"],
    provider: raw.provider === undefined ? undefined : str(raw.provider, "", 60),
    sourceUrl: typeof raw.sourceUrl === "string" && /^https:\/\//.test(raw.sourceUrl) ? raw.sourceUrl.slice(0, 2000) : undefined,
    thumb: typeof raw.thumb === "string" && /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(raw.thumb) && raw.thumb.length < 200000 ? raw.thumb : undefined,
  };
  if (raw.license && typeof raw.license === "object") {
    const l = raw.license as Record<string, unknown>;
    asset.license = {
      provider: str(l.provider, "", 60), creator: str(l.creator, ""), licenseType: str(l.licenseType, "", 120),
      sourceUrl: typeof l.sourceUrl === "string" && /^https:\/\//.test(l.sourceUrl) ? l.sourceUrl.slice(0, 2000) : "",
      attribution: str(l.attribution, "", 1000), downloadedAt: str(l.downloadedAt, "", 40),
      commercialUse: (["allowed", "restricted", "unknown"].includes(l.commercialUse as string) ? l.commercialUse : "unknown") as "unknown",
    };
  }
  if (raw.cloud && typeof raw.cloud === "object") {
    const c = raw.cloud as Record<string, unknown>;
    if (Array.isArray(c.parts)) asset.cloud = { parts: c.parts.filter((x) => typeof x === "string" && /^[A-Za-z0-9_-]{1,80}$/.test(x)).slice(0, 10000) as string[], partSize: num(c.partSize, 0, 0, 1e9), complete: bool(c.complete, false) };
  }
  if (raw.recipe && typeof raw.recipe === "object") {
    const r: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(raw.recipe as Record<string, unknown>).slice(0, 20)) if (typeof v === "number" || typeof v === "string" || typeof v === "boolean") r[k.slice(0, 40)] = typeof v === "string" ? v.slice(0, 200) : v;
    asset.recipe = r;
  }
  return asset;
}

/** Validates and normalises a project. Throws ValidationError for structurally invalid input. */
export function validateProject(input: unknown): Project {
  if (!input || typeof input !== "object") throw new ValidationError("Project must be a JSON object.");
  const raw = input as Record<string, unknown>;
  if (raw.format !== PROJECT_FORMAT) throw new ValidationError("This file is not a FALL VIDEO STUDIO project.");
  if (typeof raw.formatVersion !== "number" || raw.formatVersion > PROJECT_FORMAT_VERSION) throw new ValidationError("Project was created by a newer version of FALL VIDEO STUDIO.");
  const s = (raw.settings ?? {}) as Record<string, unknown>;
  const settings = {
    width: Math.round(num(s.width, 1920, 16, 7680) / 2) * 2,
    height: Math.round(num(s.height, 1080, 16, 7680) / 2) * 2,
    fps: [24, 25, 30, 50, 60].includes(s.fps as number) ? (s.fps as number) : 30,
    aspect: str(s.aspect, "16:9", 12),
    background: safeColor(s.background, "#000000"),
    sampleRate: [44100, 48000].includes(s.sampleRate as number) ? (s.sampleRate as number) : 48000,
  };
  const tracksRaw = Array.isArray(raw.tracks) ? raw.tracks : [];
  if (tracksRaw.length > LIMITS.maxTracks) throw new ValidationError("Too many tracks.");
  const tracks: Track[] = tracksRaw.map((t: Record<string, unknown>) => {
    const type = TRACK_TYPES.includes(t.type as string) ? (t.type as Track["type"]) : "video";
    return {
      id: id(t.id), name: str(t.name, type), type, locked: bool(t.locked, false), hidden: bool(t.hidden, false),
      muted: bool(t.muted, false), solo: bool(t.solo, false), volume: num(t.volume, 1, 0, 4), height: num(t.height, isVisualTrack(type) ? 56 : 44, 24, 200),
    };
  });
  const trackIds = new Set(tracks.map((t) => t.id));
  const clipsRaw = raw.clips && typeof raw.clips === "object" ? Object.values(raw.clips as Record<string, unknown>) : [];
  if (clipsRaw.length > LIMITS.maxClips) throw new ValidationError("Too many clips.");
  const clips: Record<string, Clip> = {};
  for (const c of clipsRaw) {
    const clip = cleanClip(c as Record<string, unknown>, trackIds);
    clips[clip.id] = clip;
  }
  const assetsRaw = raw.assets && typeof raw.assets === "object" ? Object.values(raw.assets as Record<string, unknown>) : [];
  if (assetsRaw.length > LIMITS.maxAssets) throw new ValidationError("Too many assets.");
  const assets: Record<string, AssetRef> = {};
  for (const a of assetsRaw) {
    const asset = cleanAsset(a as Record<string, unknown>);
    assets[asset.id] = asset;
  }
  const trRaw = Array.isArray(raw.transitions) ? raw.transitions.slice(0, LIMITS.maxTransitions) : [];
  const transitions: TransitionInstance[] = [];
  for (const t of trRaw as Record<string, unknown>[]) {
    const from = id(t.fromClipId);
    const to = id(t.toClipId);
    if (!clips[from] || !clips[to]) continue;
    const p = (t.params ?? {}) as Record<string, unknown>;
    const d = defaultTransitionParams();
    transitions.push({
      id: id(t.id), type: str(t.type, "fade", 60), fromClipId: from, toClipId: to, duration: num(t.duration, 0.8, 0.01, 30),
      params: {
        direction: num(p.direction, d.direction, -360, 360), intensity: num(p.intensity, 1, 0, 2), speed: num(p.speed, 1, 0.1, 8),
        blur: num(p.blur, d.blur, 0, 1), motion: num(p.motion, d.motion, 0, 1), color: safeColor(p.color, d.color),
        easing: (typeof p.easing === "string" ? p.easing : d.easing) as typeof d.easing, variant: num(p.variant, 0, 0, 100),
      },
    });
  }
  const markers = (Array.isArray(raw.markers) ? raw.markers.slice(0, 1000) : []).map((m: Record<string, unknown>) => ({
    id: id(m.id), t: num(m.t, 0, 0, LIMITS.maxDuration), label: str(m.label, ""), color: safeColor(m.color, "#ffb000"),
  }));
  const tracking: Project["tracking"] = {};
  if (raw.tracking && typeof raw.tracking === "object") {
    for (const tr of Object.values(raw.tracking as Record<string, unknown>).slice(0, 200)) {
      const t = tr as Record<string, unknown>;
      if (!Array.isArray(t.samples)) continue;
      const tid = id(t.id);
      tracking[tid] = { id: tid, samples: t.samples.slice(0, 50000).map((s: unknown[]) => [num(s?.[0], 0), num(s?.[1], 0), num(s?.[2], 0)] as [number, number, number]) };
    }
  }
  return {
    format: PROJECT_FORMAT,
    formatVersion: PROJECT_FORMAT_VERSION,
    id: id(raw.id),
    name: str(raw.name, "Untitled Project"),
    description: str(raw.description, "", 2000),
    settings, tracks, clips, transitions, assets, markers, tracking,
    createdAt: str(raw.createdAt, new Date().toISOString(), 40),
    updatedAt: str(raw.updatedAt, new Date().toISOString(), 40),
    templateId: raw.templateId === undefined ? undefined : str(raw.templateId, "", 60),
  };
}
