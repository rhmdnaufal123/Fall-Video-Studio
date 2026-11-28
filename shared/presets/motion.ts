// Motion presets: procedural transform animation applied on top of a clip's
// transform and keyframes. Pure functions — preview and export evaluate the
// same maths. Presets can also be "baked" into editable keyframes.
import { ease } from "../animation";
import type { Clip, Keyframe } from "../model";

export interface MotionDelta {
  /** Offsets in fractions of frame height. */
  dx: number;
  dy: number;
  scale: number; // multiplier
  rotation: number; // degrees added
  opacity: number; // multiplier
  skewX: number;
  blur: number; // px at 1080p
}

export const NO_MOTION: MotionDelta = { dx: 0, dy: 0, scale: 1, rotation: 0, opacity: 1, skewX: 0, blur: 0 };

export interface MotionPreset {
  id: string;
  name: string;
  category: "In" | "Out" | "Loop" | "Camera" | "Emphasis";
  /** Duration of the in/out phase in seconds (loops ignore it). */
  span: number;
  fn: (u: number, t: number, intensity: number) => Partial<MotionDelta>;
}

const TAU = Math.PI * 2;
const inP = (id: string, name: string, fn: MotionPreset["fn"], span = 0.6): MotionPreset => ({ id, name, category: "In", span, fn });
const outP = (id: string, name: string, fn: MotionPreset["fn"], span = 0.6): MotionPreset => ({ id, name, category: "Out", span, fn });
const loopP = (id: string, name: string, fn: MotionPreset["fn"]): MotionPreset => ({ id, name, category: "Loop", span: 1, fn });
const camP = (id: string, name: string, fn: MotionPreset["fn"]): MotionPreset => ({ id, name, category: "Camera", span: 1, fn });
const empP = (id: string, name: string, fn: MotionPreset["fn"], span = 0.8): MotionPreset => ({ id, name, category: "Emphasis", span, fn });

// u: progress 0..1 inside the phase (in: 0→1 arriving, out: 0→1 leaving); t: seconds.
function hash(n: number): number {
  const s = Math.sin(n * 127.1) * 43758.5453;
  return s - Math.floor(s);
}
function noise1(t: number): number {
  const i = Math.floor(t);
  const f = t - i;
  const a = hash(i);
  const b = hash(i + 1);
  return (a + (b - a) * (f * f * (3 - 2 * f))) * 2 - 1;
}

export const MOTION_PRESETS: MotionPreset[] = [
  // In
  inP("fade-in", "Fade In", (u) => ({ opacity: u })),
  inP("slide-in-left", "Smooth Slide Left", (u, _t, k) => ({ dx: -(1 - ease("easeOutCubic", u)) * 1.2 * k, opacity: Math.min(1, u * 2) })),
  inP("slide-in-right", "Smooth Slide Right", (u, _t, k) => ({ dx: (1 - ease("easeOutCubic", u)) * 1.2 * k, opacity: Math.min(1, u * 2) })),
  inP("slide-in-up", "Smooth Slide Up", (u, _t, k) => ({ dy: (1 - ease("easeOutCubic", u)) * 0.8 * k, opacity: Math.min(1, u * 2) })),
  inP("slide-in-down", "Smooth Slide Down", (u, _t, k) => ({ dy: -(1 - ease("easeOutCubic", u)) * 0.8 * k, opacity: Math.min(1, u * 2) })),
  inP("pop-in", "Pop", (u, _t, k) => ({ scale: Math.max(0, ease("easeOutBack", u) * k + (1 - k)), opacity: Math.min(1, u * 3) }), 0.45),
  inP("bounce-in", "Bounce", (u, _t, k) => ({ dy: -(1 - ease("easeOutBounce", u)) * 0.6 * k, opacity: Math.min(1, u * 4) }), 0.9),
  inP("elastic-in", "Elastic", (u, _t, k) => ({ scale: 1 + (ease("easeOutElastic", u) - 1) * k, opacity: Math.min(1, u * 4) }), 1),
  inP("zoom-in", "Zoom In", (u, _t, k) => ({ scale: 1 + (1 - ease("easeOutCubic", u)) * 1.5 * k, opacity: u })),
  inP("zoom-out-in", "Zoom From Small", (u, _t, k) => ({ scale: 1 - (1 - ease("easeOutCubic", u)) * 0.8 * k, opacity: u })),
  inP("spin-in", "Spin In", (u, _t, k) => ({ rotation: (1 - ease("easeOutCubic", u)) * 360 * k, scale: ease("easeOutCubic", u), opacity: u }), 0.8),
  inP("swing-in", "Swing In", (u, _t, k) => ({ rotation: (1 - ease("easeOutElastic", u)) * -40 * k, opacity: Math.min(1, u * 3) }), 1),
  inP("reveal-x", "Reveal Horizontal", (u) => ({ scale: 1, skewX: 0, opacity: u, dx: 0, ...{ blur: (1 - u) * 20 } })),
  inP("blur-in", "Blur In", (u, _t, k) => ({ blur: (1 - ease("easeOutCubic", u)) * 30 * k, opacity: u })),
  inP("drop-in", "Drop In", (u, _t, k) => ({ dy: -(1 - ease("easeOutBack", u)) * 1.0 * k, opacity: Math.min(1, u * 3) }), 0.7),
  inP("rise-in", "Rise", (u, _t, k) => ({ dy: (1 - ease("easeOutBack", u)) * 0.4 * k, scale: 0.9 + 0.1 * u, opacity: u }), 0.7),
  inP("glitch-in", "Glitch In", (u, t, k) => ({ dx: u < 1 ? noise1(t * 40) * 0.05 * k * (1 - u) : 0, opacity: hash(Math.floor(t * 30)) < u ? 1 : 0.2 }), 0.5),
  inP("flip-in", "Flip In", (u) => ({ skewX: (1 - ease("easeOutCubic", u)) * 60, opacity: u })),
  inP("typewriter-in", "Typewriter Steps", (u) => ({ opacity: Math.floor(u * 6) / 6 })),
  // Out
  outP("fade-out", "Fade Out", (u) => ({ opacity: 1 - u })),
  outP("slide-out-left", "Slide Out Left", (u, _t, k) => ({ dx: -ease("easeInCubic", u) * 1.2 * k, opacity: 1 - Math.max(0, u * 2 - 1) })),
  outP("slide-out-right", "Slide Out Right", (u, _t, k) => ({ dx: ease("easeInCubic", u) * 1.2 * k, opacity: 1 - Math.max(0, u * 2 - 1) })),
  outP("slide-out-up", "Slide Out Up", (u, _t, k) => ({ dy: -ease("easeInCubic", u) * 0.8 * k, opacity: 1 - Math.max(0, u * 2 - 1) })),
  outP("slide-out-down", "Slide Out Down", (u, _t, k) => ({ dy: ease("easeInCubic", u) * 0.8 * k, opacity: 1 - Math.max(0, u * 2 - 1) })),
  outP("pop-out", "Pop Out", (u, _t, k) => ({ scale: 1 - ease("easeInBack", u) * k, opacity: 1 - u }), 0.4),
  outP("zoom-out", "Zoom Out", (u, _t, k) => ({ scale: 1 + ease("easeInCubic", u) * 1.5 * k, opacity: 1 - u })),
  outP("spin-out", "Spin Out", (u, _t, k) => ({ rotation: ease("easeInCubic", u) * 360 * k, scale: 1 - u, opacity: 1 - u }), 0.8),
  outP("blur-out", "Blur Out", (u, _t, k) => ({ blur: ease("easeInCubic", u) * 30 * k, opacity: 1 - u })),
  outP("fall-out", "Fall", (u, _t, k) => ({ dy: ease("easeInCubic", u) * 1.2 * k, rotation: u * 25 * k, opacity: 1 - u }), 0.8),
  // Loop
  loopP("floating", "Floating", (_u, t, k) => ({ dy: Math.sin(t * TAU * 0.35) * 0.02 * k, rotation: Math.sin(t * TAU * 0.25) * 1.5 * k })),
  loopP("shake", "Shake", (_u, t, k) => ({ dx: noise1(t * 25) * 0.012 * k, dy: noise1(t * 25 + 50) * 0.012 * k })),
  loopP("swing", "Swing", (_u, t, k) => ({ rotation: Math.sin(t * TAU * 0.6) * 8 * k })),
  loopP("pulse", "Pulse", (_u, t, k) => ({ scale: 1 + Math.sin(t * TAU * 1.2) * 0.04 * k })),
  loopP("heartbeat", "Heartbeat", (_u, t, k) => { const p = (t * 1.2) % 1; const beat = p < 0.15 ? Math.sin((p / 0.15) * Math.PI) : p > 0.25 && p < 0.4 ? Math.sin(((p - 0.25) / 0.15) * Math.PI) * 0.6 : 0; return { scale: 1 + beat * 0.08 * k }; }),
  loopP("wobble", "Wobble", (_u, t, k) => ({ skewX: Math.sin(t * TAU * 1.5) * 6 * k, rotation: Math.sin(t * TAU * 0.75) * 2 * k })),
  loopP("jello", "Jello", (_u, t, k) => ({ skewX: Math.sin(t * TAU * 2) * 10 * k * Math.abs(Math.sin(t * 0.8)) })),
  loopP("spin", "Spin", (_u, t, k) => ({ rotation: t * 90 * k })),
  loopP("orbit", "Orbit", (_u, t, k) => ({ dx: Math.cos(t * TAU * 0.25) * 0.05 * k, dy: Math.sin(t * TAU * 0.25) * 0.05 * k })),
  loopP("pendulum", "Pendulum", (_u, t, k) => ({ rotation: Math.sin(t * TAU * 0.5) * 20 * k, dy: (1 - Math.cos(t * TAU * 0.5)) * 0.01 * k })),
  loopP("breathe", "Breathe", (_u, t, k) => ({ scale: 1 + Math.sin(t * TAU * 0.25) * 0.03 * k, opacity: 0.9 + Math.sin(t * TAU * 0.25) * 0.1 })),
  loopP("flicker", "Flicker", (_u, t, k) => ({ opacity: 1 - (hash(Math.floor(t * 18)) > 0.8 ? 0.7 * k : 0) })),
  loopP("glitch-loop", "Glitch", (_u, t, k) => { const on = hash(Math.floor(t * 8)) > 0.75; return { dx: on ? noise1(t * 60) * 0.03 * k : 0, skewX: on ? noise1(t * 40) * 10 * k : 0 }; }),
  loopP("drift", "Drift", (_u, t, k) => ({ dx: noise1(t * 0.3) * 0.03 * k, dy: noise1(t * 0.3 + 9) * 0.03 * k })),
  loopP("bob", "Bob", (_u, t, k) => ({ dy: Math.abs(Math.sin(t * TAU * 0.8)) * -0.03 * k })),
  // Camera moves (whole clip)
  camP("ken-burns-in", "Ken Burns Zoom In", (u, _t, k) => ({ scale: 1 + u * 0.18 * k })),
  camP("ken-burns-out", "Ken Burns Zoom Out", (u, _t, k) => ({ scale: 1 + (1 - u) * 0.18 * k })),
  camP("pan-left", "Pan Left", (u, _t, k) => ({ dx: (0.5 - u) * 0.15 * k, scale: 1 + 0.16 * k })),
  camP("pan-right", "Pan Right", (u, _t, k) => ({ dx: (u - 0.5) * 0.15 * k, scale: 1 + 0.16 * k })),
  camP("tilt-up", "Tilt Up", (u, _t, k) => ({ dy: (0.5 - u) * 0.1 * k, scale: 1 + 0.12 * k })),
  camP("tilt-down", "Tilt Down", (u, _t, k) => ({ dy: (u - 0.5) * 0.1 * k, scale: 1 + 0.12 * k })),
  camP("handheld", "Handheld Camera", (_u, t, k) => ({ dx: noise1(t * 1.3) * 0.006 * k, dy: noise1(t * 1.1 + 5) * 0.006 * k, rotation: noise1(t * 0.9 + 3) * 0.6 * k, scale: 1.03 })),
  camP("dolly-zoom", "Slow Push", (u, _t, k) => ({ scale: 1 + ease("easeInOut", u) * 0.3 * k })),
  camP("earthquake", "Earthquake", (_u, t, k) => ({ dx: noise1(t * 30) * 0.02 * k, dy: noise1(t * 33 + 7) * 0.025 * k, rotation: noise1(t * 20) * 1.2 * k, scale: 1.05 })),
  // Emphasis (plays once at clip start)
  empP("punch", "Punch", (u, _t, k) => ({ scale: 1 + Math.sin(Math.min(1, u) * Math.PI) * 0.15 * k }), 0.35),
  empP("tada", "Tada", (u, _t, k) => ({ scale: 1 + Math.sin(u * Math.PI) * 0.1 * k, rotation: u < 1 ? Math.sin(u * TAU * 4) * 4 * k : 0 }), 0.9),
  empP("rubber-band", "Rubber Band", (u, _t, k) => ({ skewX: u < 1 ? Math.sin(u * TAU * 2) * (1 - u) * 15 * k : 0, scale: 1 + Math.sin(u * Math.PI) * 0.05 })),
  empP("head-shake", "Head Shake", (u, _t, k) => ({ dx: u < 1 ? Math.sin(u * TAU * 3) * (1 - u) * 0.04 * k : 0 }), 0.8),
  empP("flash-emph", "Flash", (u) => ({ opacity: u < 1 ? 0.5 + 0.5 * Math.cos(u * TAU * 2) : 1 }), 0.6),
];

export const MOTION_MAP: Record<string, MotionPreset> = Object.fromEntries(MOTION_PRESETS.map((m) => [m.id, m]));

/** Evaluates a clip's motion preset at local time. */
export function motionAt(clip: Pick<Clip, "motion" | "duration">, localT: number): MotionDelta {
  const m = clip.motion;
  if (!m || !m.preset) return NO_MOTION;
  const preset = MOTION_MAP[m.preset];
  if (!preset) return NO_MOTION;
  const k = m.intensity;
  const sp = Math.max(0.05, m.speed);
  let u = 1;
  const t = localT * sp;
  if (preset.category === "In" || preset.category === "Emphasis") u = Math.min(1, localT / (preset.span / sp));
  else if (preset.category === "Out") u = Math.max(0, Math.min(1, (localT - (clip.duration - preset.span / sp)) / (preset.span / sp)));
  else if (preset.category === "Camera") u = clip.duration > 0 ? Math.min(1, localT / clip.duration) : 0;
  const d = preset.fn(u, t, k);
  return { ...NO_MOTION, ...d };
}

/** Converts a motion preset into editable keyframes (position/scale/rotation/opacity). */
export function bakeMotion(clip: Clip, frameHeight: number, fps: number): Clip["keyframes"] {
  const step = Math.max(1 / fps, clip.duration / 60);
  const out: Record<string, Keyframe[]> = { x: [], y: [], scale: [], rotation: [], opacity: [] };
  for (let t = 0; t <= clip.duration + 1e-6; t += step) {
    const d = motionAt(clip, t);
    out.x.push({ t, v: clip.transform.x + d.dx * frameHeight, ease: "linear" });
    out.y.push({ t, v: clip.transform.y + d.dy * frameHeight, ease: "linear" });
    out.scale.push({ t, v: clip.transform.scale * d.scale, ease: "linear" });
    out.rotation.push({ t, v: clip.transform.rotation + d.rotation, ease: "linear" });
    out.opacity.push({ t, v: clip.transform.opacity * d.opacity, ease: "linear" });
  }
  // Drop tracks that never change.
  const result: Clip["keyframes"] = {};
  for (const [k, list] of Object.entries(out)) {
    const first = list[0]?.v;
    if (list.some((kf) => Math.abs(kf.v - first) > 1e-4)) (result as Record<string, Keyframe[]>)[k] = list;
  }
  return result;
}
