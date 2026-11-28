// Easing curves and keyframe interpolation used by preview and export alike.
import type { AnimatableProp, Clip, EasingName, Keyframe } from "./model";

const c1 = 1.70158;
const c3 = c1 + 1;
const c4 = (2 * Math.PI) / 3;

function bounceOut(x: number): number {
  const n1 = 7.5625;
  const d1 = 2.75;
  if (x < 1 / d1) return n1 * x * x;
  if (x < 2 / d1) return n1 * (x -= 1.5 / d1) * x + 0.75;
  if (x < 2.5 / d1) return n1 * (x -= 2.25 / d1) * x + 0.9375;
  return n1 * (x -= 2.625 / d1) * x + 0.984375;
}

/** Solves a CSS-style cubic-bezier timing function. */
export function cubicBezier(x1: number, y1: number, x2: number, y2: number, x: number): number {
  if (x <= 0) return 0;
  if (x >= 1) return 1;
  const cx = 3 * x1;
  const bx = 3 * (x2 - x1) - cx;
  const ax = 1 - cx - bx;
  const cy = 3 * y1;
  const by = 3 * (y2 - y1) - cy;
  const ay = 1 - cy - by;
  const sampleX = (t: number) => ((ax * t + bx) * t + cx) * t;
  const sampleY = (t: number) => ((ay * t + by) * t + cy) * t;
  const sampleDX = (t: number) => (3 * ax * t + 2 * bx) * t + cx;
  let t = x;
  for (let i = 0; i < 8; i++) {
    const err = sampleX(t) - x;
    if (Math.abs(err) < 1e-6) return sampleY(t);
    const d = sampleDX(t);
    if (Math.abs(d) < 1e-6) break;
    t -= err / d;
  }
  let lo = 0;
  let hi = 1;
  t = x;
  for (let i = 0; i < 30; i++) {
    const v = sampleX(t);
    if (Math.abs(v - x) < 1e-6) break;
    if (x > v) lo = t;
    else hi = t;
    t = (lo + hi) / 2;
  }
  return sampleY(t);
}

export const EASINGS: EasingName[] = [
  "linear", "easeIn", "easeOut", "easeInOut", "easeInCubic", "easeOutCubic", "easeInOutCubic",
  "easeOutBack", "easeInBack", "easeOutElastic", "easeOutBounce", "hold", "bezier",
];

export function ease(name: EasingName, x: number, bez?: [number, number, number, number]): number {
  x = Math.max(0, Math.min(1, x));
  switch (name) {
    case "linear": return x;
    case "easeIn": return x * x;
    case "easeOut": return 1 - (1 - x) * (1 - x);
    case "easeInOut": return x < 0.5 ? 2 * x * x : 1 - Math.pow(-2 * x + 2, 2) / 2;
    case "easeInCubic": return x * x * x;
    case "easeOutCubic": return 1 - Math.pow(1 - x, 3);
    case "easeInOutCubic": return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2;
    case "easeOutBack": return 1 + c3 * Math.pow(x - 1, 3) + c1 * Math.pow(x - 1, 2);
    case "easeInBack": return c3 * x * x * x - c1 * x * x;
    case "easeOutElastic":
      return x === 0 ? 0 : x === 1 ? 1 : Math.pow(2, -10 * x) * Math.sin((x * 10 - 0.75) * c4) + 1;
    case "easeOutBounce": return bounceOut(x);
    case "hold": return x < 1 ? 0 : 1;
    case "bezier": {
      const b = bez ?? [0.25, 0.1, 0.25, 1];
      return cubicBezier(b[0], b[1], b[2], b[3], x);
    }
    default: return x;
  }
}

/** Evaluates a keyframe track at local clip time t. Returns undefined when empty. */
export function evalKeyframes(kfs: Keyframe[] | undefined, t: number): number | undefined {
  if (!kfs || kfs.length === 0) return undefined;
  if (kfs.length === 1 || t <= kfs[0].t) return kfs[0].v;
  const last = kfs[kfs.length - 1];
  if (t >= last.t) return last.v;
  for (let i = 0; i < kfs.length - 1; i++) {
    const a = kfs[i];
    const b = kfs[i + 1];
    if (t >= a.t && t <= b.t) {
      const span = b.t - a.t;
      const x = span <= 0 ? 1 : (t - a.t) / span;
      return a.v + (b.v - a.v) * ease(a.ease, x, a.bez);
    }
  }
  return last.v;
}

export function sortKeyframes(kfs: Keyframe[]): Keyframe[] {
  return [...kfs].sort((a, b) => a.t - b.t);
}

/** Inserts or replaces a keyframe at time t (within half a frame). */
export function upsertKeyframe(kfs: Keyframe[] | undefined, t: number, v: number, fps: number, easeName: EasingName = "easeInOut"): Keyframe[] {
  const tol = 0.5 / fps;
  const list = (kfs ?? []).filter((k) => Math.abs(k.t - t) > tol);
  const existing = (kfs ?? []).find((k) => Math.abs(k.t - t) <= tol);
  list.push({ t, v, ease: existing?.ease ?? easeName, bez: existing?.bez });
  return sortKeyframes(list);
}

/** Base (static) value of an animatable property on a clip. */
export function baseValue(clip: Clip, prop: AnimatableProp): number {
  switch (prop) {
    case "volume": return clip.audio.volume;
    case "blur": return 0;
    default: return clip.transform[prop] as number;
  }
}

/** Property value at local time, keyframes overriding the base value. */
export function propAt(clip: Clip, prop: AnimatableProp, localT: number): number {
  const v = evalKeyframes(clip.keyframes[prop], localT);
  return v === undefined ? baseValue(clip, prop) : v;
}

export interface ResolvedTransform {
  x: number;
  y: number;
  scaleX: number;
  scaleY: number;
  rotation: number;
  opacity: number;
  anchorX: number;
  anchorY: number;
  skewX: number;
  skewY: number;
  blur: number;
}

/** Fade-in/out envelope (0..1) for a clip at local time. */
export function fadeEnvelope(localT: number, duration: number, fadeIn: number, fadeOut: number): number {
  let f = 1;
  if (fadeIn > 0 && localT < fadeIn) f = Math.min(f, localT / fadeIn);
  if (fadeOut > 0 && localT > duration - fadeOut) f = Math.min(f, (duration - localT) / fadeOut);
  return Math.max(0, Math.min(1, f));
}
