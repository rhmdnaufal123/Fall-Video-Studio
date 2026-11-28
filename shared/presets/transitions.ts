// Transition library. Every preset maps to a real GLSL transition shader
// (client/engine/gl/transition-shaders.ts) plus default parameters.
import type { EasingName, TransitionParams } from "../model";

export interface TransitionPreset {
  id: string;
  name: string;
  category: string;
  /** Shader program id. */
  shader: string;
  duration: number;
  params: Partial<TransitionParams>;
  /** Which parameters are meaningful for this preset (shown in the inspector). */
  controls: (keyof TransitionParams)[];
}

export const TRANSITION_CATEGORIES = [
  "Basic", "Slide", "Zoom", "Cinematic", "Glitch", "Creative", "Mask", "Social Media", "3D", "Light",
];

const ALL: (keyof TransitionParams)[] = ["direction", "intensity", "speed", "blur", "motion", "color", "easing"];
const BASIC: (keyof TransitionParams)[] = ["intensity", "speed", "easing"];
const DIR: (keyof TransitionParams)[] = ["direction", "intensity", "speed", "blur", "motion", "easing"];

function p(
  id: string, name: string, category: string, shader: string,
  params: Partial<TransitionParams> = {}, duration = 0.8, controls = ALL,
): TransitionPreset {
  return { id, name, category, shader, duration, params, controls };
}

const dirs: [string, number][] = [["Left", 180], ["Right", 0], ["Up", 270], ["Down", 90]];
const ease = (e: EasingName) => ({ easing: e });

export const TRANSITIONS: TransitionPreset[] = [
  // --- Basic -----------------------------------------------------------
  p("fade", "Fade", "Basic", "crossfade", ease("linear"), 0.8, BASIC),
  p("cross-dissolve", "Cross Dissolve", "Basic", "crossfade", ease("easeInOut"), 1, BASIC),
  p("dip-black", "Dip to Black", "Basic", "dipcolor", { color: "#000000" }, 1, ["color", "intensity", "easing"]),
  p("dip-white", "Dip to White", "Basic", "dipcolor", { color: "#ffffff" }, 1, ["color", "intensity", "easing"]),
  p("fade-color", "Fade Through Color", "Basic", "dipcolor", { color: "#ff5a1f" }, 1.2, ["color", "intensity", "easing"]),
  p("film-dissolve", "Film Dissolve", "Basic", "filmdissolve", ease("easeInOut"), 1, BASIC),
  p("blur-dissolve", "Blur Dissolve", "Basic", "blurdissolve", { blur: 0.6 }, 1, ["blur", "intensity", "easing"]),
  p("additive-dissolve", "Additive Dissolve", "Basic", "additive", {}, 0.9, BASIC),
  p("noise-dissolve", "Noise Dissolve", "Basic", "noisedissolve", { variant: 0 }, 1, ["intensity", "blur", "easing"]),
  p("pixel-dissolve", "Pixel Dissolve", "Basic", "noisedissolve", { variant: 1 }, 0.8, ["intensity", "easing"]),
  p("luma-fade", "Luma Fade", "Basic", "lumawipe", { blur: 0.5 }, 1, ["blur", "intensity", "easing"]),

  // --- Slide / Push ----------------------------------------------------
  ...dirs.map(([n, a]) => p(`slide-${n.toLowerCase()}`, `Slide ${n}`, "Slide", "slide", { direction: a, easing: "easeInOutCubic" }, 0.7, DIR)),
  ...dirs.map(([n, a]) => p(`push-${n.toLowerCase()}`, `Push ${n}`, "Slide", "push", { direction: a, easing: "easeInOutCubic" }, 0.7, DIR)),
  p("slide-diagonal", "Slide Diagonal", "Slide", "slide", { direction: 45 }, 0.7, DIR),
  p("push-bounce", "Push Bounce", "Slide", "push", { direction: 180, easing: "easeOutBack" }, 0.8, DIR),
  p("cover-left", "Cover Left", "Slide", "cover", { direction: 180 }, 0.7, DIR),
  p("cover-up", "Cover Up", "Slide", "cover", { direction: 270 }, 0.7, DIR),
  p("uncover-right", "Uncover Right", "Slide", "uncover", { direction: 0 }, 0.7, DIR),
  p("uncover-down", "Uncover Down", "Slide", "uncover", { direction: 90 }, 0.7, DIR),

  // --- Zoom -------------------------------------------------------------
  p("zoom-in", "Zoom In", "Zoom", "zoom", { variant: 0, intensity: 1 }, 0.8),
  p("zoom-out", "Zoom Out", "Zoom", "zoom", { variant: 1, intensity: 1 }, 0.8),
  p("zoom-through", "Zoom Through", "Zoom", "zoom", { variant: 2, intensity: 1.2 }, 0.9),
  p("zoom-blur", "Zoom Blur", "Zoom", "zoomblur", { blur: 0.8 }, 0.7),
  p("camera-zoom", "Camera Zoom", "Zoom", "zoom", { variant: 3, intensity: 0.6, motion: 0.4 }, 1),
  p("snap-zoom", "Snap Zoom", "Zoom", "zoomblur", { blur: 1, easing: "easeInCubic", speed: 2 }, 0.4),
  p("punch-zoom", "Punch Zoom", "Zoom", "zoom", { variant: 4, intensity: 1.5, easing: "easeOutBack" }, 0.5),
  p("whip-zoom", "Whip Zoom", "Zoom", "zoomblur", { blur: 1, motion: 1, variant: 1 }, 0.5),
  p("zoom-rotate", "Zoom Rotate", "Zoom", "spin", { variant: 1, intensity: 0.5 }, 0.8),
  p("dolly-zoom", "Dolly Zoom", "Zoom", "zoom", { variant: 5, intensity: 0.8 }, 1.1),

  // --- Cinematic ----------------------------------------------------------
  p("cinematic-blur", "Cinematic Blur", "Cinematic", "blurdissolve", { blur: 1, easing: "easeInOutCubic" }, 1.4, ["blur", "intensity", "easing"]),
  p("film-burn", "Film Burn", "Cinematic", "filmburn", { color: "#ff6a00", variant: 0 }, 1.2),
  p("film-burn-blue", "Film Burn Cool", "Cinematic", "filmburn", { color: "#3fa9ff", variant: 1 }, 1.2),
  p("light-leak", "Light Leak", "Cinematic", "lightleak", { color: "#ff9a3d" }, 1.2),
  p("light-leak-pink", "Light Leak Rose", "Cinematic", "lightleak", { color: "#ff4fa3", variant: 1 }, 1.2),
  p("lens-flare", "Lens Flare", "Cinematic", "lensflare", { color: "#fff1c4" }, 1),
  p("film-flash", "Film Flash", "Cinematic", "flash", { color: "#fff7e8", variant: 1 }, 0.6),
  p("shutter", "Shutter Transition", "Cinematic", "shutter", { variant: 6 }, 0.7),
  p("camera-shake", "Camera Shake", "Cinematic", "shake", { intensity: 0.8 }, 0.7),
  p("motion-blur", "Motion Blur", "Cinematic", "whip", { direction: 180, blur: 1 }, 0.6, DIR),
  p("glitch-cinematic", "Glitch Cinematic", "Cinematic", "glitch", { intensity: 0.6, variant: 2 }, 0.8),
  p("rgb-split", "RGB Split", "Cinematic", "rgbsplit", { intensity: 1 }, 0.7),
  p("letterbox-reveal", "Letterbox Reveal", "Cinematic", "barndoor", { variant: 1, direction: 90 }, 1),
  p("anamorphic-flare", "Anamorphic Streak", "Cinematic", "lensflare", { color: "#5ab8ff", variant: 1 }, 1),

  // --- Glitch ---------------------------------------------------------------
  p("digital-glitch", "Digital Glitch", "Glitch", "glitch", { intensity: 1, variant: 0 }, 0.6),
  p("rgb-glitch", "RGB Glitch", "Glitch", "glitch", { intensity: 1, variant: 1 }, 0.6),
  p("vhs-glitch", "VHS Glitch", "Glitch", "vhs", { intensity: 1 }, 0.8),
  p("signal-error", "Signal Error", "Glitch", "glitch", { intensity: 1.4, variant: 3 }, 0.7),
  p("pixel-displacement", "Pixel Displacement", "Glitch", "displace", { intensity: 1, variant: 1 }, 0.7),
  p("datamosh", "Datamosh Style", "Glitch", "datamosh", { intensity: 1 }, 1),
  p("digital-distortion", "Digital Distortion", "Glitch", "displace", { intensity: 1.3, variant: 2 }, 0.7),
  p("scanline-glitch", "Scanline Glitch", "Glitch", "vhs", { intensity: 1.6, variant: 1 }, 0.6),
  p("block-glitch", "Block Glitch", "Glitch", "glitch", { intensity: 1.2, variant: 4 }, 0.5),

  // --- Creative --------------------------------------------------------------
  p("spin", "Spin", "Creative", "spin", { variant: 0, intensity: 1 }, 0.8),
  p("rotate", "Rotate", "Creative", "spin", { variant: 2, intensity: 0.5 }, 0.8),
  p("warp", "Warp", "Creative", "warp", { intensity: 1 }, 1),
  p("liquid", "Liquid", "Creative", "liquid", { intensity: 1 }, 1.1),
  p("ripple", "Ripple", "Creative", "ripple", { intensity: 1 }, 1),
  p("wave", "Wave", "Creative", "wave", { intensity: 1, direction: 0 }, 1),
  p("swirl", "Swirl", "Creative", "swirl", { intensity: 1 }, 1),
  p("kaleidoscope", "Kaleidoscope", "Creative", "kaleido", { variant: 6 }, 1),
  p("geometric", "Geometric", "Creative", "geometric", { variant: 0 }, 1),
  p("hexagons", "Hexagons", "Creative", "geometric", { variant: 1 }, 1),
  p("mosaic", "Mosaic", "Creative", "mosaic", { variant: 12 }, 1),
  p("pixelate", "Pixelate", "Creative", "pixelate", { intensity: 1 }, 0.8),
  p("morph", "Morph", "Creative", "warp", { intensity: 0.6, variant: 1 }, 1),
  p("ink-bleed", "Ink Bleed", "Creative", "noisedissolve", { variant: 2, blur: 0.8 }, 1.2),
  p("crosshatch", "Crosshatch", "Creative", "crosshatch", {}, 1),
  p("stretch", "Stretch", "Creative", "stretch", { direction: 0 }, 0.7, DIR),
  p("polka-dots", "Polka Dots", "Creative", "dots", {}, 1),

  // --- Mask -------------------------------------------------------------------
  p("circle-reveal", "Circle Reveal", "Mask", "iris", { variant: 0, blur: 0.05 }, 0.9),
  p("circle-close", "Circle Close", "Mask", "iris", { variant: 1, blur: 0.05 }, 0.9),
  p("rectangle-reveal", "Rectangle Reveal", "Mask", "rectreveal", { blur: 0.03 }, 0.9),
  p("diagonal-wipe", "Diagonal Wipe", "Mask", "wipe", { direction: 45, blur: 0.08 }, 0.8, DIR),
  ...dirs.map(([n, a]) => p(`wipe-${n.toLowerCase()}`, `Wipe ${n}`, "Mask", "wipe", { direction: a, blur: 0.02 }, 0.8, DIR)),
  p("radial-wipe", "Radial Wipe", "Mask", "radialwipe", { blur: 0.02 }, 1),
  p("split-screen-wipe", "Split Screen Wipe", "Mask", "barndoor", { variant: 0, direction: 0 }, 0.8),
  p("split-vertical", "Split Vertical", "Mask", "barndoor", { variant: 0, direction: 90 }, 0.8),
  p("gradient-wipe", "Gradient Wipe", "Mask", "wipe", { direction: 0, blur: 0.4 }, 1, DIR),
  p("shape-diamond", "Diamond Reveal", "Mask", "shapereveal", { variant: 0 }, 0.9),
  p("heart-reveal", "Heart Reveal", "Mask", "shapereveal", { variant: 1 }, 1),
  p("star-reveal", "Star Reveal", "Mask", "shapereveal", { variant: 2 }, 1),
  p("triangle-reveal", "Triangle Reveal", "Mask", "shapereveal", { variant: 3 }, 0.9),
  p("clock-wipe", "Clock Wipe", "Mask", "radialwipe", { blur: 0, variant: 1 }, 1),
  p("blinds", "Blinds", "Mask", "shutter", { variant: 10, direction: 0 }, 0.9),
  p("venetian", "Venetian Blinds", "Mask", "shutter", { variant: 14, direction: 90 }, 0.9),
  p("checkerboard", "Checkerboard", "Mask", "checker", { variant: 8 }, 0.9),

  // --- Social media -------------------------------------------------------------
  p("social-zoom", "Social Style Zoom", "Social Media", "zoomblur", { blur: 0.9, speed: 1.5, easing: "easeInOutCubic" }, 0.45),
  p("beat-flash", "Beat Flash", "Social Media", "flash", { color: "#ffffff", variant: 0 }, 0.3),
  p("fast-swipe", "Fast Swipe", "Social Media", "whip", { direction: 180, blur: 1, speed: 2 }, 0.35, DIR),
  p("fast-swipe-up", "Fast Swipe Up", "Social Media", "whip", { direction: 270, blur: 1, speed: 2 }, 0.35, DIR),
  p("speed-ramp", "Speed Ramp", "Social Media", "speedramp", { intensity: 1 }, 0.6),
  p("shake", "Shake", "Social Media", "shake", { intensity: 1.4 }, 0.45),
  p("dynamic-blur", "Dynamic Blur", "Social Media", "whip", { direction: 0, blur: 0.8, motion: 1 }, 0.5, DIR),
  p("flash-cut", "Flash Cut", "Social Media", "flash", { color: "#ffffff", variant: 2 }, 0.2),
  p("velocity", "Velocity Transition", "Social Media", "speedramp", { intensity: 1.5, variant: 1 }, 0.6),
  p("zoom-punch-flash", "Punch Flash", "Social Media", "zoom", { variant: 4, intensity: 2, easing: "easeOutCubic" }, 0.35),
  p("spin-blur", "Spin Blur", "Social Media", "spin", { variant: 3, intensity: 1.5, blur: 1 }, 0.5),
  p("glitch-pop", "Glitch Pop", "Social Media", "glitch", { intensity: 1.5, variant: 1 }, 0.3),

  // --- 3D ----------------------------------------------------------------------
  p("flip-horizontal", "Flip Horizontal", "3D", "flip", { direction: 0 }, 0.9),
  p("flip-vertical", "Flip Vertical", "3D", "flip", { direction: 90 }, 0.9),
  p("cube-left", "Cube Left", "3D", "cube", { direction: 180 }, 1),
  p("cube-up", "Cube Up", "3D", "cube", { direction: 270 }, 1),
  p("page-turn", "Page Turn", "3D", "pageturn", {}, 1),
  p("door-open", "Door Open", "3D", "door", {}, 1),
  p("fold", "Fold", "3D", "fold", { direction: 0 }, 0.9),

  // --- Light ----------------------------------------------------------------------
  p("god-rays", "God Rays", "Light", "lightleak", { color: "#ffe9b0", variant: 2 }, 1.2),
  p("prism", "Prism", "Light", "rgbsplit", { intensity: 2, variant: 1 }, 0.9),
  p("bokeh-fade", "Bokeh Fade", "Light", "bokeh", { color: "#ffd38a" }, 1.2),
  p("overexpose", "Overexpose", "Light", "flash", { color: "#ffffff", variant: 3 }, 0.9),
  p("neon-sweep", "Neon Sweep", "Light", "neonsweep", { color: "#00e5ff", direction: 0 }, 0.9),
  p("sunburst", "Sunburst", "Light", "radialwipe", { variant: 2, color: "#ffcf6b" }, 1),
];

export const TRANSITION_MAP: Record<string, TransitionPreset> = Object.fromEntries(TRANSITIONS.map((t) => [t.id, t]));

export function getTransition(id: string): TransitionPreset {
  return TRANSITION_MAP[id] ?? TRANSITION_MAP["fade"];
}
