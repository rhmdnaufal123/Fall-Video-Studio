// Text animation presets. Evaluated per unit (character / word / line / whole)
// by the text renderer (client/engine/text.ts) — identical in preview and export.
import type { EasingName } from "../model";

export type TextUnit = "char" | "word" | "line" | "all";
export type StaggerOrder = "forward" | "reverse" | "center" | "edges" | "random";

/** Per-unit visual state. dx/dy/tracking are in em (relative to font size). */
export interface UnitState {
  opacity: number;
  dx: number;
  dy: number;
  scale: number;
  scaleX: number;
  scaleY: number;
  rotate: number;
  blur: number;
  skewX: number;
  tracking: number;
  /** 0..1 horizontal reveal clip (1 = fully visible). */
  reveal: number;
  /** Hue rotation in degrees applied to the fill colour. */
  hue: number;
}

export const IDENTITY_STATE: UnitState = {
  opacity: 1, dx: 0, dy: 0, scale: 1, scaleX: 1, scaleY: 1, rotate: 0, blur: 0, skewX: 0, tracking: 0, reveal: 1, hue: 0,
};

export type Special = "typewriter" | "flicker" | "glitch" | "scramble" | "drip" | "cursor" | "highlight";

export interface LoopSpec {
  prop: keyof UnitState;
  amp: number;
  /** Cycles per second. */
  freq: number;
  /** Phase offset per unit (radians), creates travelling waves. */
  phase: number;
  /** "sin" smooth oscillation, "noise" random jitter, "square" on/off. */
  shape: "sin" | "noise" | "square";
}

export interface TextAnimPreset {
  id: string;
  name: string;
  category: string;
  kind: "in" | "out" | "loop" | "inout";
  unit: TextUnit;
  order: StaggerOrder;
  from: Partial<UnitState>;
  ease: EasingName;
  /** Fraction of the animation duration each unit takes (rest is stagger spread). */
  unitSpan: number;
  special?: Special;
  loop?: LoopSpec[];
}

export const TEXT_ANIM_CATEGORIES = ["Fade", "Slide", "Scale", "Rotate", "Blur", "Kinetic", "Typewriter", "Glitch", "Horror", "Loop", "Out"];

function a(
  id: string, name: string, category: string, unit: TextUnit, from: Partial<UnitState>,
  opts: Partial<Pick<TextAnimPreset, "order" | "ease" | "unitSpan" | "special" | "kind" | "loop">> = {},
): TextAnimPreset {
  return {
    id, name, category, unit, from, kind: opts.kind ?? "in", order: opts.order ?? "forward",
    ease: opts.ease ?? "easeOutCubic", unitSpan: opts.unitSpan ?? (unit === "all" ? 1 : 0.5),
    special: opts.special, loop: opts.loop,
  };
}

const loop = (id: string, name: string, unit: TextUnit, specs: LoopSpec[]) => a(id, name, "Loop", unit, {}, { kind: "loop", loop: specs });
const L = (prop: keyof UnitState, amp: number, freq: number, phase = 0, shape: LoopSpec["shape"] = "sin"): LoopSpec => ({ prop, amp, freq, phase, shape });

export const TEXT_ANIMATIONS: TextAnimPreset[] = [
  // Fade
  a("fade", "Fade In", "Fade", "all", { opacity: 0 }, { ease: "easeOut" }),
  a("fade-chars", "Fade Letters", "Fade", "char", { opacity: 0 }),
  a("fade-words", "Fade Words", "Fade", "word", { opacity: 0 }),
  a("fade-lines", "Fade Lines", "Fade", "line", { opacity: 0 }),
  a("fade-random", "Fade Random", "Fade", "char", { opacity: 0 }, { order: "random", unitSpan: 0.3 }),
  a("fade-center", "Fade From Center", "Fade", "char", { opacity: 0 }, { order: "center" }),
  a("fade-up", "Fade Up", "Fade", "all", { opacity: 0, dy: 0.4 }),
  a("fade-down", "Fade Down", "Fade", "all", { opacity: 0, dy: -0.4 }),
  // Slide
  a("slide-in", "Slide In", "Slide", "all", { opacity: 0, dx: -1.2 }),
  a("slide-in-right", "Slide In Right", "Slide", "all", { opacity: 0, dx: 1.2 }),
  a("slide-up-words", "Slide Up Words", "Slide", "word", { opacity: 0, dy: 0.8 }),
  a("slide-down-words", "Slide Down Words", "Slide", "word", { opacity: 0, dy: -0.8 }),
  a("slide-up-chars", "Rise Letters", "Slide", "char", { opacity: 0, dy: 0.7 }, { unitSpan: 0.35 }),
  a("drop-chars", "Drop Letters", "Slide", "char", { opacity: 0, dy: -1.2 }, { ease: "easeOutBounce", unitSpan: 0.5 }),
  a("slide-lines", "Slide Lines", "Slide", "line", { opacity: 0, dx: -0.8 }),
  a("mask-rise", "Mask Rise", "Slide", "line", { dy: 1, reveal: 0 }, { ease: "easeOutCubic" }),
  a("wipe-reveal", "Wipe Reveal", "Slide", "all", { reveal: 0 }, { ease: "easeInOutCubic" }),
  a("wipe-words", "Wipe Words", "Slide", "word", { reveal: 0 }, { ease: "easeOut" }),
  // Scale
  a("pop-up", "Pop Up", "Scale", "all", { opacity: 0, scale: 0.3 }, { ease: "easeOutBack" }),
  a("pop-words", "Pop Words", "Scale", "word", { opacity: 0, scale: 0.2 }, { ease: "easeOutBack", unitSpan: 0.4 }),
  a("pop-chars", "Pop Letters", "Scale", "char", { opacity: 0, scale: 0 }, { ease: "easeOutBack", unitSpan: 0.35 }),
  a("scale-reveal", "Scale Reveal", "Scale", "all", { opacity: 0, scale: 1.6 }, { ease: "easeOutCubic" }),
  a("zoom-in-chars", "Zoom In Letters", "Scale", "char", { opacity: 0, scale: 3 }, { unitSpan: 0.4 }),
  a("bounce-text", "Bounce Text", "Scale", "char", { opacity: 0, dy: -1, scale: 0.6 }, { ease: "easeOutBounce", unitSpan: 0.6 }),
  a("elastic-text", "Elastic Text", "Scale", "char", { opacity: 0, scaleX: 0.1, scaleY: 1.8 }, { ease: "easeOutElastic", unitSpan: 0.7 }),
  a("stretch-in", "Stretch In", "Scale", "all", { opacity: 0, scaleX: 2.2, scaleY: 0.4 }, { ease: "easeOutCubic" }),
  a("squash-in", "Squash In", "Scale", "word", { opacity: 0, scaleY: 0, }, { ease: "easeOutBack" }),
  a("punch-in", "Punch In", "Scale", "all", { opacity: 0, scale: 2.4, blur: 0.3 }, { ease: "easeOutCubic" }),
  // Rotate
  a("rotate-reveal", "Rotate Reveal", "Rotate", "char", { opacity: 0, rotate: -90 }, { ease: "easeOutBack", unitSpan: 0.4 }),
  a("spin-in", "Spin In", "Rotate", "all", { opacity: 0, rotate: 360, scale: 0.2 }, { ease: "easeOutCubic" }),
  a("tumble", "Tumble Letters", "Rotate", "char", { opacity: 0, rotate: 180, dy: -1 }, { ease: "easeOutCubic", unitSpan: 0.5 }),
  a("swing-in", "Swing In", "Rotate", "word", { opacity: 0, rotate: -35, dy: -0.4 }, { ease: "easeOutElastic", unitSpan: 0.7 }),
  a("flip-chars", "Flip Letters", "Rotate", "char", { opacity: 0, scaleY: -1 }, { ease: "easeOutCubic", unitSpan: 0.4 }),
  a("tilt-in", "Tilt In", "Rotate", "all", { opacity: 0, rotate: -12, dx: -0.4 }, { ease: "easeOutBack" }),
  // Blur
  a("blur-in", "Blur In", "Blur", "all", { opacity: 0, blur: 0.5 }),
  a("blur-chars", "Blur Letters", "Blur", "char", { opacity: 0, blur: 0.4, dx: 0.2 }, { unitSpan: 0.4 }),
  a("focus-pull", "Focus Pull", "Blur", "all", { blur: 0.8, scale: 1.15, opacity: 0.2 }, { ease: "easeInOutCubic" }),
  a("dreamy", "Dreamy", "Blur", "word", { opacity: 0, blur: 0.6, dy: 0.2 }, { unitSpan: 0.7 }),
  a("tracking-in", "Tracking In", "Blur", "all", { opacity: 0, tracking: 0.6, blur: 0.2 }, { ease: "easeOutCubic" }),
  a("tracking-out-in", "Tracking Expand", "Blur", "all", { opacity: 0, tracking: -0.2 }, { ease: "easeOut" }),
  // Kinetic typography
  a("word-by-word", "Word by Word", "Kinetic", "word", { opacity: 0 }, { ease: "hold", unitSpan: 0.02 }),
  a("letter-by-letter", "Letter by Letter", "Kinetic", "char", { opacity: 0 }, { ease: "hold", unitSpan: 0.02 }),
  a("staggered-text", "Staggered Text", "Kinetic", "char", { opacity: 0, dy: 0.5, rotate: 8 }, { unitSpan: 0.3 }),
  a("wave-in", "Wave In", "Kinetic", "char", { opacity: 0, dy: 0.8 }, { ease: "easeOutBack", unitSpan: 0.45 }),
  a("cascade", "Cascade", "Kinetic", "char", { opacity: 0, dy: -0.6, dx: 0.3 }, { unitSpan: 0.5 }),
  a("skew-in", "Skew In", "Kinetic", "word", { opacity: 0, skewX: 40, dx: 0.6 }, { ease: "easeOutCubic" }),
  a("impact", "Impact Words", "Kinetic", "word", { opacity: 0, scale: 2.5 }, { ease: "easeOutCubic", unitSpan: 0.25 }),
  a("highlight-words", "Highlight Sweep", "Kinetic", "word", {}, { special: "highlight", unitSpan: 0.2 }),
  a("center-burst", "Center Burst", "Kinetic", "char", { opacity: 0, scale: 0.2 }, { order: "center", ease: "easeOutBack" }),
  a("edges-in", "Edges In", "Kinetic", "char", { opacity: 0, dy: 0.6 }, { order: "edges" }),
  a("reverse-rise", "Reverse Rise", "Kinetic", "char", { opacity: 0, dy: 0.6 }, { order: "reverse" }),
  a("random-pop", "Random Pop", "Kinetic", "char", { opacity: 0, scale: 0 }, { order: "random", ease: "easeOutBack", unitSpan: 0.3 }),
  // Typewriter
  a("typewriter", "Typewriter", "Typewriter", "char", { opacity: 0 }, { ease: "hold", unitSpan: 0.01, special: "typewriter" }),
  a("typewriter-cursor", "Typewriter + Cursor", "Typewriter", "char", { opacity: 0 }, { ease: "hold", unitSpan: 0.01, special: "cursor" }),
  a("terminal", "Terminal", "Typewriter", "char", { opacity: 0 }, { ease: "hold", unitSpan: 0.005, special: "cursor", order: "forward" }),
  a("scramble", "Decode Scramble", "Typewriter", "char", { opacity: 0.4 }, { special: "scramble", unitSpan: 0.3 }),
  a("hacker", "Hacker Decode", "Typewriter", "char", { opacity: 0.2 }, { special: "scramble", unitSpan: 0.6, order: "random" }),
  // Glitch
  a("glitch-in", "Glitch In", "Glitch", "all", { opacity: 0 }, { special: "glitch", ease: "linear" }),
  a("glitch-chars", "Glitch Letters", "Glitch", "char", { opacity: 0, dx: 0.3 }, { special: "glitch", order: "random", unitSpan: 0.3 }),
  a("rgb-glitch-text", "RGB Glitch Text", "Glitch", "all", { opacity: 0, dx: 0.1 }, { special: "glitch", ease: "easeOut" }),
  a("cyber-boot", "Cyber Boot", "Glitch", "line", { opacity: 0, scaleY: 0.05 }, { special: "glitch", ease: "easeOutCubic" }),
  // Horror
  a("flicker-in", "Flicker In", "Horror", "all", { opacity: 0 }, { special: "flicker", ease: "linear" }),
  a("haunted", "Haunted", "Horror", "char", { opacity: 0, blur: 0.3, dy: 0.15 }, { special: "flicker", order: "random", unitSpan: 0.6 }),
  a("blood-drip", "Blood Drip", "Horror", "char", { opacity: 0, scaleY: 0.2, dy: -0.4 }, { special: "drip", unitSpan: 0.6, order: "random" }),
  a("suspense-reveal", "Suspense Reveal", "Horror", "all", { opacity: 0, scale: 1.08, blur: 0.25 }, { ease: "easeInCubic" }),
  a("distorted", "Distorted Typography", "Horror", "char", { opacity: 0, skewX: 30, scaleY: 1.6 }, { special: "glitch", order: "random", unitSpan: 0.4 }),
  // Out animations
  a("fade-out", "Fade Out", "Out", "all", { opacity: 0 }, { kind: "out", ease: "easeIn" }),
  a("slide-out-left", "Slide Out Left", "Out", "all", { opacity: 0, dx: -1.2 }, { kind: "out", ease: "easeInCubic" }),
  a("slide-out-up", "Slide Out Up", "Out", "word", { opacity: 0, dy: -0.8 }, { kind: "out", ease: "easeInCubic" }),
  a("pop-out", "Pop Out", "Out", "all", { opacity: 0, scale: 0.2 }, { kind: "out", ease: "easeInBack" }),
  a("blur-out", "Blur Out", "Out", "all", { opacity: 0, blur: 0.6 }, { kind: "out", ease: "easeIn" }),
  a("scatter-out", "Scatter Out", "Out", "char", { opacity: 0, dy: 1.2, rotate: 90 }, { kind: "out", order: "random", ease: "easeInCubic" }),
  a("tracking-out", "Tracking Out", "Out", "all", { opacity: 0, tracking: 0.8 }, { kind: "out", ease: "easeIn" }),
  a("glitch-out", "Glitch Out", "Out", "all", { opacity: 0 }, { kind: "out", special: "glitch", ease: "linear" }),
  a("wipe-out", "Wipe Out", "Out", "all", { reveal: 0 }, { kind: "out", ease: "easeInOutCubic" }),
  a("drop-out", "Drop Out", "Out", "char", { opacity: 0, dy: 1.5 }, { kind: "out", ease: "easeInCubic", unitSpan: 0.4 }),
  a("zoom-out-text", "Zoom Out", "Out", "all", { opacity: 0, scale: 2.5 }, { kind: "out", ease: "easeInCubic" }),
  a("flicker-out", "Flicker Out", "Out", "all", { opacity: 0 }, { kind: "out", special: "flicker", ease: "linear" }),
  // Loops
  loop("wave-text", "Wave Text", "char", [L("dy", 0.15, 1.2, 0.5)]),
  loop("float", "Floating", "all", [L("dy", 0.08, 0.4), L("rotate", 1.5, 0.3)]),
  loop("pulse", "Pulse", "all", [L("scale", 0.05, 1.2)]),
  loop("heartbeat", "Heartbeat", "all", [L("scale", 0.08, 1.4, 0, "square")]),
  loop("shake-text", "Shake", "all", [L("dx", 0.03, 12, 0, "noise"), L("dy", 0.03, 12, 1, "noise")]),
  loop("jitter-chars", "Jitter Letters", "char", [L("dx", 0.04, 10, 1.3, "noise"), L("dy", 0.04, 10, 2.1, "noise")]),
  loop("flicker-loop", "Flickering Text", "all", [L("opacity", 0.6, 9, 0, "noise")]),
  loop("neon-flicker", "Neon Flicker", "char", [L("opacity", 0.5, 3, 2.7, "square")]),
  loop("rainbow", "Rainbow", "char", [L("hue", 180, 0.3, 0.4)]),
  loop("swing", "Swing", "all", [L("rotate", 6, 0.6)]),
  loop("breathe", "Breathe Tracking", "all", [L("tracking", 0.06, 0.4)]),
  loop("bounce-loop", "Bouncing Letters", "char", [L("dy", 0.2, 1.6, 0.6, "sin")]),
  loop("glitch-loop", "Glitch Loop", "all", [L("dx", 0.05, 6, 0, "noise"), L("skewX", 8, 4, 0, "noise")]),
];

export const TEXT_ANIM_MAP: Record<string, TextAnimPreset> = Object.fromEntries(TEXT_ANIMATIONS.map((x) => [x.id, x]));
