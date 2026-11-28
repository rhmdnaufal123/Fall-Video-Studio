// FALL VIDEO STUDIO — project data model.
// Pure TypeScript shared by the browser editor and the Spacefast server.
// The project is a non-destructive edit decision list: source media is never
// modified; every edit is an instruction stored here.

export const PROJECT_FORMAT = "fall-video-studio/project";
export const PROJECT_FORMAT_VERSION = 1;

/**
 * Track type is only a label (name, colour, default routing for new media).
 * Tracks are generic layers: any clip kind can live on any track.
 */
export type TrackType =
  | "layer"
  | "video"
  | "overlay"
  | "image"
  | "text"
  | "animation"
  | "music"
  | "sfx"
  | "voice"
  | "adjustment";

export const TRACK_TYPES: TrackType[] = ["layer", "video", "overlay", "image", "text", "animation", "adjustment", "music", "sfx", "voice"];
export const VISUAL_TRACK_TYPES: TrackType[] = ["layer", "video", "overlay", "image", "text", "animation", "adjustment"];
export const AUDIO_TRACK_TYPES: TrackType[] = ["music", "sfx", "voice"];

/** Whether a track type is meant for visuals by default (layout hint only, not a restriction). */
export function isVisualTrack(type: TrackType): boolean {
  return VISUAL_TRACK_TYPES.includes(type);
}

export type ClipKind = "video" | "image" | "audio" | "text" | "shape" | "background" | "adjustment";

export type AssetType = "video" | "image" | "audio" | "font" | "lut";

export type BlendMode =
  | "normal"
  | "multiply"
  | "screen"
  | "overlay"
  | "darken"
  | "lighten"
  | "color-dodge"
  | "color-burn"
  | "hard-light"
  | "soft-light"
  | "difference"
  | "exclusion"
  | "add";

export const BLEND_MODES: BlendMode[] = [
  "normal", "multiply", "screen", "overlay", "darken", "lighten", "color-dodge",
  "color-burn", "hard-light", "soft-light", "difference", "exclusion", "add",
];

export type EasingName =
  | "linear"
  | "easeIn"
  | "easeOut"
  | "easeInOut"
  | "easeInCubic"
  | "easeOutCubic"
  | "easeInOutCubic"
  | "easeOutBack"
  | "easeInBack"
  | "easeOutElastic"
  | "easeOutBounce"
  | "hold"
  | "bezier";

export interface Keyframe {
  /** Seconds relative to the clip start. */
  t: number;
  v: number;
  /** Easing used from this keyframe to the next one. */
  ease: EasingName;
  /** Cubic-bezier control points (x1, y1, x2, y2) when ease === "bezier". */
  bez?: [number, number, number, number];
}

/** Properties that can be animated with keyframes. */
export type AnimatableProp =
  | "x"
  | "y"
  | "scale"
  | "scaleX"
  | "scaleY"
  | "rotation"
  | "opacity"
  | "anchorX"
  | "anchorY"
  | "skewX"
  | "skewY"
  | "volume"
  | "blur";

export const ANIMATABLE_PROPS: AnimatableProp[] = [
  "x", "y", "scale", "scaleX", "scaleY", "rotation", "opacity", "anchorX", "anchorY", "skewX", "skewY", "volume", "blur",
];

export interface Transform {
  /** Offset of the anchor from frame centre, in project pixels. */
  x: number;
  y: number;
  scale: number;
  scaleX: number;
  scaleY: number;
  /** Degrees. */
  rotation: number;
  opacity: number;
  /** Anchor within the layer, 0..1 (0.5 = centre). */
  anchorX: number;
  anchorY: number;
  skewX: number;
  skewY: number;
  flipH: boolean;
  flipV: boolean;
  /** Crop, as fractions of the source (0..0.49). */
  cropL: number;
  cropT: number;
  cropR: number;
  cropB: number;
}

export interface EffectInstance {
  id: string;
  /** Preset id from the effects library. */
  type: string;
  enabled: boolean;
  /** Overall mix 0..1. */
  mix: number;
  params: Record<string, number>;
}

export interface ColorGrade {
  exposure: number; // -3..3 stops
  contrast: number; // -1..1
  highlights: number; // -1..1
  shadows: number; // -1..1
  whites: number; // -1..1
  blacks: number; // -1..1
  saturation: number; // -1..1
  vibrance: number; // -1..1
  temperature: number; // -1..1
  tint: number; // -1..1
  gamma: number; // 0.2..3
  hue: number; // degrees -180..180
  sharpness: number; // 0..1
  vignette: number; // 0..1
  /** Lift/gamma/gain colour wheels, each [r,g,b] offset -1..1. */
  lift: [number, number, number];
  gammaWheel: [number, number, number];
  gain: [number, number, number];
  /** RGB curves as 5 control values at x = 0, .25, .5, .75, 1. */
  curveMaster: number[];
  curveR: number[];
  curveG: number[];
  curveB: number[];
  /** Asset id of an imported .cube LUT. */
  lutAssetId?: string;
  lutMix: number;
}

export interface ChromaKey {
  enabled: boolean;
  color: string; // hex
  similarity: number; // 0..1
  smoothness: number; // 0..1
  spill: number; // 0..1
}

export type MaskShape = "none" | "rectangle" | "ellipse" | "linear" | "heart" | "star";

export interface Mask {
  shape: MaskShape;
  /** Centre in layer UV (0..1). */
  cx: number;
  cy: number;
  w: number;
  h: number;
  rotation: number;
  feather: number;
  invert: boolean;
}

export interface AudioEffectInstance {
  id: string;
  type: string;
  enabled: boolean;
  params: Record<string, number>;
}

export interface AudioSettings {
  volume: number; // linear gain 0..4
  muted: boolean;
  fadeIn: number; // seconds
  fadeOut: number;
  pan: number; // -1..1
  /** Semitones, independent of playback speed. */
  pitch: number;
  normalize: boolean;
  /** Linear gain computed by Normalise; applied on top of volume. */
  normalizeGain: number;
  effects: AudioEffectInstance[];
  /** Duck this clip when a voice track is speaking. */
  duckUnderVoice: boolean;
  duckAmount: number; // 0..1
}

export type TextAlign = "left" | "center" | "right";

export interface TextAnimationRef {
  preset: string; // id from text animation library, "" = none
  duration: number;
  delay: number;
  stagger: number;
  intensity: number;
  easing: EasingName;
}

export interface TextStyle {
  fontFamily: string;
  fontSize: number;
  fontWeight: number;
  italic: boolean;
  letterSpacing: number; // px
  lineHeight: number; // multiplier
  align: TextAlign;
  color: string;
  gradient: boolean;
  gradientColor2: string;
  gradientAngle: number;
  strokeColor: string;
  strokeWidth: number;
  shadowColor: string;
  shadowBlur: number;
  shadowX: number;
  shadowY: number;
  glowColor: string;
  glowSize: number;
  blur: number;
  backgroundBox: boolean;
  boxColor: string;
  boxPadding: number;
  boxRadius: number;
  /** Extrusion depth for the 3D text effect (0 = off). */
  depth3d: number;
  depthColor: string;
  uppercase: boolean;
}

export interface TextData {
  content: string;
  style: TextStyle;
  animIn: TextAnimationRef;
  animOut: TextAnimationRef;
  animLoop: TextAnimationRef;
  /** Karaoke / word-highlight caption mode. */
  caption?: CaptionData;
  /** Box width in project pixels (wrap width). 0 = auto. */
  boxWidth: number;
}

export interface CaptionWord {
  text: string;
  start: number; // seconds relative to clip start
  end: number;
}

export interface CaptionData {
  mode: "plain" | "word-highlight" | "karaoke" | "word-pop";
  highlightColor: string;
  words: CaptionWord[];
}

export type ShapeKind = "rectangle" | "ellipse" | "triangle" | "star" | "heart" | "line" | "arrow" | "polygon" | "emoji" | "svg";

export interface ShapeData {
  kind: ShapeKind;
  width: number;
  height: number;
  fill: string;
  stroke: string;
  strokeWidth: number;
  radius: number;
  sides: number;
  /** Emoji character or sanitised SVG path data, for sticker shapes. */
  glyph: string;
}

export interface BackgroundData {
  /** Preset id from the background library. */
  preset: string;
  color1: string;
  color2: string;
  color3: string;
  speed: number;
  angle: number;
}

export interface Clip {
  id: string;
  trackId: string;
  kind: ClipKind;
  name: string;
  assetId?: string;
  /** Timeline start, seconds. */
  start: number;
  /** Timeline duration, seconds (after speed). */
  duration: number;
  /** Source in-point, seconds. */
  sourceIn: number;
  speed: number;
  reverse: boolean;
  /** When set, the clip shows a single frame at this source time. */
  freezeAt?: number;
  transform: Transform;
  blend: BlendMode;
  fadeIn: number;
  fadeOut: number;
  effects: EffectInstance[];
  color: ColorGrade;
  chroma: ChromaKey;
  mask: Mask;
  keyframes: Partial<Record<AnimatableProp, Keyframe[]>>;
  audio: AudioSettings;
  text?: TextData;
  shape?: ShapeData;
  background?: BackgroundData;
  /** Motion preset applied procedurally on top of keyframes. */
  motion?: { preset: string; intensity: number; speed: number };
  groupId?: string;
  /** Clip is the result of combining several clips (compound clip). */
  compound?: { clips: Clip[]; duration: number };
  /** Attached tracking data id (motion tracking). */
  trackingId?: string;
  label?: string;
}

export interface Track {
  id: string;
  name: string;
  type: TrackType;
  locked: boolean;
  hidden: boolean;
  muted: boolean;
  solo: boolean;
  volume: number;
  height: number;
}

export interface TransitionInstance {
  id: string;
  /** Preset id from the transition library. */
  type: string;
  fromClipId: string;
  toClipId: string;
  duration: number;
  params: TransitionParams;
}

export interface TransitionParams {
  direction: number; // degrees 0 = left→right
  intensity: number; // 0..1
  speed: number; // 0.25..4 (curve shaping)
  blur: number; // 0..1
  motion: number; // 0..1
  color: string; // hex
  easing: EasingName;
  /** Preset-specific variation value. */
  variant: number;
}

export interface AssetRef {
  id: string;
  name: string;
  type: AssetType;
  mime: string;
  size: number;
  /** Duration in seconds for time-based media. */
  duration: number;
  width: number;
  height: number;
  hasAudio: boolean;
  /** Where the media came from. */
  source: "upload" | "generated" | "online";
  /** Provider for online assets (pexels, pixabay, freesound, ...). */
  provider?: string;
  sourceUrl?: string;
  license?: LicenseInfo;
  /** Spacefast storage reference(s) once uploaded to the cloud. */
  cloud?: { parts: string[]; partSize: number; complete: boolean };
  /** Data URL thumbnail (small JPEG). */
  thumb?: string;
  /** Generation recipe for generated media (SFX, music, LUT). */
  recipe?: Record<string, unknown>;
}

export interface LicenseInfo {
  provider: string;
  creator: string;
  licenseType: string;
  sourceUrl: string;
  attribution: string;
  downloadedAt: string;
  commercialUse: "allowed" | "restricted" | "unknown";
}

export interface Marker {
  id: string;
  t: number;
  label: string;
  color: string;
}

export interface TrackingData {
  id: string;
  /** Per-sample [t, x, y] in project pixels relative to frame centre. */
  samples: [number, number, number][];
}

export interface ProjectSettings {
  width: number;
  height: number;
  fps: number;
  aspect: string; // "16:9", "9:16", "1:1", "4:5", "3:4", "custom"
  background: string;
  sampleRate: number;
}

export interface Project {
  format: typeof PROJECT_FORMAT;
  formatVersion: number;
  id: string;
  name: string;
  description: string;
  settings: ProjectSettings;
  tracks: Track[];
  clips: Record<string, Clip>;
  transitions: TransitionInstance[];
  assets: Record<string, AssetRef>;
  markers: Marker[];
  tracking: Record<string, TrackingData>;
  createdAt: string;
  updatedAt: string;
  /** Template id the project started from, if any. */
  templateId?: string;
}

// ---------------------------------------------------------------------------
// Factories
// ---------------------------------------------------------------------------

let idCounter = 0;
export function uid(prefix = "id"): string {
  idCounter = (idCounter + 1) % 1_000_000;
  const rand = Math.random().toString(36).slice(2, 8);
  return `${prefix}_${Date.now().toString(36)}${idCounter.toString(36)}${rand}`;
}

export function defaultTransform(): Transform {
  return {
    x: 0, y: 0, scale: 1, scaleX: 1, scaleY: 1, rotation: 0, opacity: 1,
    anchorX: 0.5, anchorY: 0.5, skewX: 0, skewY: 0, flipH: false, flipV: false,
    cropL: 0, cropT: 0, cropR: 0, cropB: 0,
  };
}

export function defaultColorGrade(): ColorGrade {
  return {
    exposure: 0, contrast: 0, highlights: 0, shadows: 0, whites: 0, blacks: 0,
    saturation: 0, vibrance: 0, temperature: 0, tint: 0, gamma: 1, hue: 0,
    sharpness: 0, vignette: 0, lift: [0, 0, 0], gammaWheel: [0, 0, 0], gain: [0, 0, 0],
    curveMaster: [0, 0.25, 0.5, 0.75, 1], curveR: [0, 0.25, 0.5, 0.75, 1],
    curveG: [0, 0.25, 0.5, 0.75, 1], curveB: [0, 0.25, 0.5, 0.75, 1], lutMix: 1,
  };
}

export function isNeutralGrade(g: ColorGrade): boolean {
  const d = defaultColorGrade();
  const keys: (keyof ColorGrade)[] = [
    "exposure", "contrast", "highlights", "shadows", "whites", "blacks", "saturation",
    "vibrance", "temperature", "tint", "gamma", "hue", "sharpness", "vignette",
  ];
  for (const k of keys) if (Math.abs((g[k] as number) - (d[k] as number)) > 1e-4) return false;
  const arrs: (keyof ColorGrade)[] = ["lift", "gammaWheel", "gain", "curveMaster", "curveR", "curveG", "curveB"];
  for (const k of arrs) {
    const a = g[k] as number[];
    const b = d[k] as number[];
    for (let i = 0; i < b.length; i++) if (Math.abs(a[i] - b[i]) > 1e-4) return false;
  }
  return !g.lutAssetId;
}

export function defaultChroma(): ChromaKey {
  return { enabled: false, color: "#00ff00", similarity: 0.35, smoothness: 0.08, spill: 0.5 };
}

export function defaultMask(): Mask {
  return { shape: "none", cx: 0.5, cy: 0.5, w: 0.6, h: 0.6, rotation: 0, feather: 0.02, invert: false };
}

export function defaultAudio(): AudioSettings {
  return {
    volume: 1, muted: false, fadeIn: 0, fadeOut: 0, pan: 0, pitch: 0, normalize: false,
    normalizeGain: 1, effects: [], duckUnderVoice: false, duckAmount: 0.6,
  };
}

export function defaultTextAnim(preset = ""): TextAnimationRef {
  return { preset, duration: 0.6, delay: 0, stagger: 0.04, intensity: 1, easing: "easeOutCubic" };
}

export function defaultTextStyle(): TextStyle {
  return {
    fontFamily: "Inter", fontSize: 96, fontWeight: 700, italic: false, letterSpacing: 0,
    lineHeight: 1.15, align: "center", color: "#ffffff", gradient: false, gradientColor2: "#ff7a3d",
    gradientAngle: 90, strokeColor: "#000000", strokeWidth: 0, shadowColor: "rgba(0,0,0,0.6)",
    shadowBlur: 0, shadowX: 0, shadowY: 0, glowColor: "#ff9a3d", glowSize: 0, blur: 0,
    backgroundBox: false, boxColor: "rgba(0,0,0,0.6)", boxPadding: 24, boxRadius: 12,
    depth3d: 0, depthColor: "#7a2d00", uppercase: false,
  };
}

export function defaultTransitionParams(): TransitionParams {
  return { direction: 0, intensity: 1, speed: 1, blur: 0.3, motion: 0.5, color: "#000000", easing: "easeInOut", variant: 0 };
}

export function createTrack(type: TrackType, name?: string): Track {
  const labels: Record<TrackType, string> = {
    layer: "Layer", video: "Video", overlay: "Overlay", image: "Image", text: "Text", animation: "Animation",
    music: "Music", sfx: "Sound FX", voice: "Voice Over", adjustment: "Adjustment",
  };
  return {
    id: uid("trk"), name: name ?? labels[type], type, locked: false, hidden: false, muted: false,
    solo: false, volume: 1, height: isVisualTrack(type) ? 56 : 44,
  };
}

export function createClip(partial: Partial<Clip> & Pick<Clip, "trackId" | "kind" | "start" | "duration">): Clip {
  return {
    id: uid("clip"),
    name: partial.name ?? partial.kind,
    sourceIn: 0,
    speed: 1,
    reverse: false,
    transform: defaultTransform(),
    blend: "normal",
    fadeIn: 0,
    fadeOut: 0,
    effects: [],
    color: defaultColorGrade(),
    chroma: defaultChroma(),
    mask: defaultMask(),
    keyframes: {},
    audio: defaultAudio(),
    ...partial,
  } as Clip;
}

export function createTextData(content: string, style?: Partial<TextStyle>): TextData {
  return {
    content,
    style: { ...defaultTextStyle(), ...style },
    animIn: defaultTextAnim(""),
    animOut: defaultTextAnim(""),
    animLoop: { ...defaultTextAnim(""), duration: 2 },
    boxWidth: 0,
  };
}

export const RESOLUTIONS: Record<string, number> = { "480p": 480, "720p": 720, "1080p": 1080, "1440p": 1440, "4K": 2160 };
export const FRAME_RATES = [24, 25, 30, 50, 60];
export const ASPECT_RATIOS: Record<string, [number, number]> = {
  "16:9": [16, 9], "9:16": [9, 16], "1:1": [1, 1], "4:5": [4, 5], "3:4": [3, 4],
};

/** Computes frame size for a resolution label (short side) and aspect ratio. */
export function frameSize(resolution: string, aspect: string): { width: number; height: number } {
  const short = RESOLUTIONS[resolution] ?? 1080;
  const ar = ASPECT_RATIOS[aspect] ?? [16, 9];
  const even = (n: number) => Math.max(2, Math.round(n / 2) * 2);
  if (ar[0] >= ar[1]) return { width: even((short * ar[0]) / ar[1]), height: even(short) };
  return { width: even(short), height: even((short * ar[1]) / ar[0]) };
}

export function resolutionLabel(width: number, height: number): string {
  const short = Math.min(width, height);
  let best = "1080p";
  let bestD = Infinity;
  for (const [k, v] of Object.entries(RESOLUTIONS)) {
    const d = Math.abs(v - short);
    if (d < bestD) { bestD = d; best = k; }
  }
  return best;
}

export function createProject(opts: { name?: string; resolution?: string; aspect?: string; fps?: number } = {}): Project {
  const aspect = opts.aspect ?? "16:9";
  const { width, height } = frameSize(opts.resolution ?? "1080p", aspect);
  const now = new Date().toISOString();
  return {
    format: PROJECT_FORMAT,
    formatVersion: PROJECT_FORMAT_VERSION,
    id: uid("prj"),
    name: opts.name ?? "Untitled Project",
    description: "",
    settings: { width, height, fps: opts.fps ?? 30, aspect, background: "#000000", sampleRate: 48000 },
    tracks: [
      createTrack("text"),
      createTrack("overlay"),
      createTrack("video"),
      createTrack("music"),
      createTrack("sfx"),
      createTrack("voice"),
    ],
    clips: {},
    transitions: [],
    assets: {},
    markers: [],
    tracking: {},
    createdAt: now,
    updatedAt: now,
  };
}

// ---------------------------------------------------------------------------
// Queries
// ---------------------------------------------------------------------------

export function clipEnd(c: Clip): number {
  return c.start + c.duration;
}

export function projectDuration(p: Project): number {
  let end = 0;
  for (const c of Object.values(p.clips)) end = Math.max(end, clipEnd(c));
  return end;
}

export function clipsOnTrack(p: Project, trackId: string): Clip[] {
  return Object.values(p.clips).filter((c) => c.trackId === trackId).sort((a, b) => a.start - b.start);
}

export function trackOf(p: Project, clip: Clip): Track | undefined {
  return p.tracks.find((t) => t.id === clip.trackId);
}

/** Source time (seconds into the media) shown at timeline time t. */
export function sourceTimeAt(c: Clip, t: number, assetDuration: number): number {
  if (c.freezeAt !== undefined) return c.freezeAt;
  const local = Math.max(0, Math.min(c.duration, t - c.start));
  const span = c.duration * c.speed;
  let st = c.reverse ? c.sourceIn + span - local * c.speed : c.sourceIn + local * c.speed;
  if (assetDuration > 0) st = Math.max(0, Math.min(assetDuration - 1 / 120, st));
  return st;
}

export function snapToFrame(t: number, fps: number): number {
  return Math.round(t * fps) / fps;
}

export function formatTimecode(t: number, fps: number): string {
  const total = Math.max(0, Math.round(t * fps));
  const f = total % fps;
  const s = Math.floor(total / fps);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${pad(Math.floor(s / 3600))}:${pad(Math.floor(s / 60) % 60)}:${pad(s % 60)}:${pad(f)}`;
}

export function deepClone<T>(v: T): T {
  return JSON.parse(JSON.stringify(v)) as T;
}
