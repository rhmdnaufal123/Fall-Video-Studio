// Video effects library. Each preset is a real GLSL effect pass
// (client/engine/gl/effect-shaders.ts) with exposed, keyframe-free parameters.
// Effects stack on clips and on adjustment layers.

export interface EffectParamDef {
  key: string;
  label: string;
  min: number;
  max: number;
  step: number;
  default: number;
}

export interface EffectPreset {
  id: string;
  name: string;
  category: string;
  shader: string;
  params: EffectParamDef[];
  /** Fixed shader constants (not user-editable) that define the look. */
  fixed?: Record<string, number>;
  /** Marks effects that are heavy (multi-tap); used by the hardware check. */
  heavy?: boolean;
}

export const EFFECT_CATEGORIES = ["Color", "Blur", "Distortion", "Light", "Film", "Atmosphere", "Stylize", "Advanced"];

const P = (key: string, label: string, min: number, max: number, def: number, step = 0.01): EffectParamDef => ({ key, label, min, max, step, default: def });
const amount = (d = 1) => P("amount", "Amount", 0, 1, d);
const speed = (d = 1) => P("speed", "Speed", 0, 4, d);

function e(id: string, name: string, category: string, shader: string, params: EffectParamDef[], fixed?: Record<string, number>, heavy = false): EffectPreset {
  return { id, name, category, shader, params, fixed, heavy };
}

// Colour "look" shader: exposure/contrast/saturation/temperature/tint/fade + split toning.
const look = (id: string, name: string, f: Record<string, number>) =>
  e(id, name, "Color", "look", [amount(1)], f);

export const EFFECTS: EffectPreset[] = [
  // --- Color ----------------------------------------------------------------
  look("cinematic-grade", "Cinematic Color Grading", { contrast: 0.18, sat: -0.08, temp: 0.05, shadowHue: 200, highlightHue: 35, split: 0.35, fade: 0.04, vignette: 0.25 }),
  look("vintage", "Vintage", { contrast: -0.08, sat: -0.3, temp: 0.25, tint: 0.05, fade: 0.18, shadowHue: 30, highlightHue: 50, split: 0.2, vignette: 0.35 }),
  look("teal-orange", "Teal and Orange", { contrast: 0.15, sat: 0.1, shadowHue: 190, highlightHue: 28, split: 0.65 }),
  look("moody", "Moody", { exposure: -0.25, contrast: 0.22, sat: -0.35, temp: -0.08, shadowHue: 210, split: 0.3, vignette: 0.4 }),
  look("film-look", "Film Look", { contrast: 0.1, sat: -0.05, fade: 0.08, shadowHue: 180, highlightHue: 40, split: 0.25, grain: 0.12 }),
  look("high-contrast", "High Contrast", { contrast: 0.45, sat: 0.1 }),
  look("faded-film", "Faded Film", { contrast: -0.2, sat: -0.2, fade: 0.25, temp: 0.08 }),
  look("warm-sunset", "Warm Sunset", { temp: 0.45, tint: 0.08, sat: 0.15, highlightHue: 30, split: 0.3 }),
  look("cold-blue", "Cold Blue", { temp: -0.45, sat: -0.1, shadowHue: 220, split: 0.3 }),
  look("matrix-green", "Matrix Green", { tint: -0.4, sat: -0.2, contrast: 0.2, shadowHue: 120, highlightHue: 100, split: 0.5 }),
  look("bleach-bypass", "Bleach Bypass", { contrast: 0.35, sat: -0.55 }),
  look("pastel", "Pastel Dream", { contrast: -0.25, sat: -0.15, fade: 0.15, exposure: 0.2, highlightHue: 320, split: 0.25 }),
  look("noir-tint", "Noir Tint", { sat: -0.9, contrast: 0.35, shadowHue: 220, split: 0.2, vignette: 0.5 }),
  look("golden-hour", "Golden Hour", { temp: 0.35, exposure: 0.1, sat: 0.2, highlightHue: 42, split: 0.45 }),
  look("cyberpunk", "Cyberpunk", { contrast: 0.25, sat: 0.3, shadowHue: 280, highlightHue: 180, split: 0.7, tint: 0.2 }),
  look("horror-green", "Horror Green", { exposure: -0.3, contrast: 0.3, sat: -0.45, tint: -0.3, shadowHue: 110, split: 0.4, vignette: 0.55 }),
  e("black-white", "Black and White", "Color", "mono", [amount(1), P("contrast", "Contrast", -1, 1, 0.1), P("filter", "Filter Hue", 0, 360, 40, 1)]),
  e("sepia", "Sepia", "Color", "duotone", [amount(1)], { r1: 0.12, g1: 0.07, b1: 0.03, r2: 1.0, g2: 0.9, b2: 0.7 }),
  e("duotone-sunset", "Duotone Sunset", "Color", "duotone", [amount(1)], { r1: 0.25, g1: 0.02, b1: 0.35, r2: 1.0, g2: 0.6, b2: 0.2 }),
  e("duotone-ocean", "Duotone Ocean", "Color", "duotone", [amount(1)], { r1: 0.0, g1: 0.08, b1: 0.25, r2: 0.3, g2: 0.95, b2: 0.9 }),
  e("color-isolation", "Color Isolation", "Color", "isolate", [P("hue", "Keep Hue", 0, 360, 0, 1), P("range", "Range", 0.01, 0.5, 0.08), amount(1)]),
  e("invert", "Invert", "Color", "invert", [amount(1)]),
  e("posterize", "Posterize", "Color", "posterize", [P("levels", "Levels", 2, 16, 5, 1), amount(1)]),
  e("hue-shift", "Hue Shift", "Color", "hueshift", [P("hue", "Hue", -180, 180, 60, 1), P("cycle", "Cycle Speed", 0, 2, 0)]),
  e("thermal", "Thermal Vision", "Color", "colormap", [amount(1)], { map: 0 }),
  e("night-vision", "Night Vision", "Color", "colormap", [amount(1), P("noise", "Noise", 0, 1, 0.3)], { map: 1 }),
  e("infrared", "Infrared", "Color", "colormap", [amount(1)], { map: 2 }),

  // --- Blur -----------------------------------------------------------------
  e("gaussian-blur", "Gaussian Blur", "Blur", "blur", [P("radius", "Radius", 0, 40, 8, 0.5)], undefined, true),
  e("motion-blur", "Motion Blur", "Blur", "dirblur", [P("length", "Length", 0, 80, 24, 1), P("angle", "Angle", 0, 360, 0, 1)], undefined, true),
  e("radial-blur", "Radial Blur", "Blur", "spinblur", [P("angle", "Angle", 0, 30, 6, 0.5), P("cx", "Center X", 0, 1, 0.5), P("cy", "Center Y", 0, 1, 0.5)], undefined, true),
  e("zoom-blur", "Zoom Blur", "Blur", "zoomblur", [P("strength", "Strength", 0, 0.5, 0.15), P("cx", "Center X", 0, 1, 0.5), P("cy", "Center Y", 0, 1, 0.5)], undefined, true),
  e("directional-blur", "Directional Blur", "Blur", "dirblur", [P("length", "Length", 0, 80, 40, 1), P("angle", "Angle", 0, 360, 90, 1)], undefined, true),
  e("lens-blur", "Lens Blur", "Blur", "lensblur", [P("radius", "Radius", 0, 30, 10, 0.5), P("bokeh", "Bokeh Boost", 0, 3, 1.2)], undefined, true),
  e("background-blur", "Background Blur (Tilt Shift)", "Blur", "tiltshift", [P("radius", "Radius", 0, 30, 12, 0.5), P("focus", "Focus Y", 0, 1, 0.5), P("band", "Band", 0, 0.5, 0.15)], undefined, true),
  e("vignette-blur", "Vignette Blur", "Blur", "vigblur", [P("radius", "Radius", 0, 30, 14, 0.5), P("size", "Clear Size", 0, 1, 0.45)], undefined, true),
  e("frosted-glass", "Frosted Glass", "Blur", "frost", [P("amount", "Amount", 0, 30, 8, 0.5)]),

  // --- Distortion --------------------------------------------------------------
  e("glitch", "Glitch", "Distortion", "glitch", [amount(0.6), speed(1)]),
  e("rgb-split", "RGB Split", "Distortion", "rgbsplit", [P("offset", "Offset", 0, 40, 8, 0.5), P("angle", "Angle", 0, 360, 0, 1)]),
  e("chromatic-aberration", "Chromatic Aberration", "Distortion", "chromab", [P("amount", "Amount", 0, 0.05, 0.012, 0.001)]),
  e("wave-distortion", "Wave Distortion", "Distortion", "wave", [P("amp", "Amplitude", 0, 0.1, 0.02, 0.001), P("freq", "Frequency", 1, 60, 12, 0.5), speed(1)]),
  e("ripple", "Ripple", "Distortion", "ripple", [P("amp", "Amplitude", 0, 0.05, 0.012, 0.001), P("freq", "Frequency", 1, 80, 30, 0.5), speed(1)]),
  e("pixelate", "Pixelate", "Distortion", "pixelate", [P("size", "Block Size", 1, 120, 16, 1)]),
  e("vhs", "VHS", "Distortion", "vhs", [amount(0.7), speed(1)]),
  e("noise", "Noise", "Distortion", "noise", [amount(0.3), P("mono", "Monochrome", 0, 1, 1, 1)]),
  e("displacement", "Displacement", "Distortion", "displace", [P("amount", "Amount", 0, 0.1, 0.02, 0.001), P("scale", "Scale", 1, 40, 6, 0.5), speed(0.5)]),
  e("fisheye", "Fisheye", "Distortion", "fisheye", [P("amount", "Amount", -1, 1, 0.5)]),
  e("twirl", "Twirl", "Distortion", "twirl", [P("angle", "Angle", -10, 10, 3, 0.1), P("radius", "Radius", 0, 1, 0.5)]),
  e("mirror", "Mirror", "Distortion", "mirror", [P("mode", "Mode", 0, 3, 0, 1)]),
  e("kaleidoscope", "Kaleidoscope", "Distortion", "kaleido", [P("segments", "Segments", 2, 16, 6, 1), P("rotation", "Rotation", 0, 360, 0, 1), speed(0)]),
  e("tv-distortion", "TV Roll", "Distortion", "tvroll", [amount(0.6), speed(1)]),
  e("heat-haze", "Heat Haze", "Distortion", "displace", [P("amount", "Amount", 0, 0.05, 0.006, 0.001), P("scale", "Scale", 1, 40, 18, 0.5), speed(2)]),
  e("camera-shake", "Camera Shake", "Distortion", "shake", [P("amount", "Amount", 0, 0.1, 0.015, 0.001), speed(1)]),
  e("bulge", "Bulge", "Distortion", "fisheye", [P("amount", "Amount", -1, 1, -0.6)]),
  e("digital-glitch", "Digital Glitch Heavy", "Distortion", "glitch", [amount(1), speed(2)]),

  // --- Light ---------------------------------------------------------------------
  e("lens-flare", "Lens Flare", "Light", "flare", [P("x", "Position X", 0, 1, 0.25), P("y", "Position Y", 0, 1, 0.3), amount(0.8)]),
  e("glow", "Glow", "Light", "glow", [P("threshold", "Threshold", 0, 1, 0.6), P("radius", "Radius", 0, 30, 10, 0.5), amount(0.8)], undefined, true),
  e("bloom", "Bloom", "Light", "glow", [P("threshold", "Threshold", 0, 1, 0.75), P("radius", "Radius", 0, 30, 18, 0.5), amount(0.6)], { soft: 1 }, true),
  e("light-leak", "Light Leak", "Light", "lightleak", [amount(0.7), speed(0.5), P("hue", "Hue", 0, 360, 25, 1)]),
  e("light-rays", "Light Rays", "Light", "godrays", [P("x", "Source X", 0, 1, 0.5), P("y", "Source Y", 0, 1, 0.1), amount(0.6)], undefined, true),
  e("god-rays", "God Rays", "Light", "godrays", [P("x", "Source X", 0, 1, 0.7), P("y", "Source Y", 0, 1, 0.0), amount(0.9)], { decay: 0.97 }, true),
  e("flash", "Flash Strobe", "Light", "strobe", [amount(0.8), P("rate", "Rate (Hz)", 0.5, 20, 4, 0.5)]),
  e("neon-glow", "Neon Glow", "Light", "neon", [P("hue", "Hue", 0, 360, 190, 1), amount(1)]),
  e("volumetric-light", "Volumetric Light", "Light", "godrays", [P("x", "Source X", 0, 1, 0.5), P("y", "Source Y", 0, 1, -0.1), amount(1)], { decay: 0.985, fogged: 1 }, true),
  e("vignette", "Vignette", "Light", "vignette", [amount(0.6), P("size", "Size", 0, 1, 0.5), P("soft", "Softness", 0, 1, 0.5)]),
  e("exposure-pulse", "Exposure Pulse", "Light", "strobe", [amount(0.4), P("rate", "Rate (Hz)", 0.5, 8, 2, 0.5)], { smooth: 1 }),
  e("sun-glare", "Sun Glare", "Light", "flare", [P("x", "Position X", 0, 1, 0.8), P("y", "Position Y", 0, 1, 0.15), amount(1)], { warm: 1 }),

  // --- Film ------------------------------------------------------------------------
  e("film-grain", "Film Grain", "Film", "grain", [amount(0.35), P("size", "Size", 0.5, 4, 1.5, 0.1)]),
  e("film-scratches", "Film Scratches", "Film", "oldfilm", [amount(0.7)], { scratches: 1, dust: 0, flicker: 0, sepia: 0 }),
  e("dust", "Dust", "Film", "oldfilm", [amount(0.8)], { scratches: 0, dust: 1, flicker: 0, sepia: 0 }),
  e("old-film", "Old Film", "Film", "oldfilm", [amount(1)], { scratches: 1, dust: 1, flicker: 1, sepia: 1 }),
  e("vhs-film", "VHS Tape", "Film", "vhs", [amount(1), speed(1)], { tape: 1 }),
  e("retro-camera", "Retro Camera", "Film", "retrocam", [amount(1)]),
  e("gate-weave", "Film Gate Weave", "Film", "gateweave", [amount(0.6)]),
  e("film-burn", "Film Burn", "Film", "filmburn", [amount(0.8), speed(0.6)]),
  e("super8", "Super 8", "Film", "oldfilm", [amount(0.8)], { scratches: 0.5, dust: 0.7, flicker: 1, sepia: 0.6, weave: 1 }),
  e("letterbox", "Cinematic Bars", "Film", "letterbox", [P("ratio", "Aspect", 1.5, 3, 2.39, 0.01), P("opacity", "Opacity", 0, 1, 1)]),
  e("crt", "CRT Monitor", "Film", "crt", [amount(0.8)]),
  e("scanlines", "Scanlines", "Film", "scanlines", [amount(0.5), P("density", "Density", 100, 1200, 480, 10)]),

  // --- Atmosphere ----------------------------------------------------------------------
  e("rain", "Rain", "Atmosphere", "rain", [amount(0.7), speed(1), P("angle", "Angle", -45, 45, 10, 1)]),
  e("heavy-rain", "Heavy Rain", "Atmosphere", "rain", [amount(1), speed(1.6), P("angle", "Angle", -45, 45, 15, 1)], { dense: 1 }),
  e("snow", "Snow", "Atmosphere", "snow", [amount(0.8), speed(0.6)]),
  e("blizzard", "Blizzard", "Atmosphere", "snow", [amount(1), speed(1.8)], { dense: 1 }),
  e("fog", "Fog", "Atmosphere", "fog", [amount(0.6), speed(0.3)]),
  e("smoke", "Smoke", "Atmosphere", "fog", [amount(0.7), speed(0.6)], { smoke: 1 }),
  e("dust-particles", "Dust Particles", "Atmosphere", "particles", [amount(0.7), speed(0.4)], { mode: 0 }),
  e("fire-particles", "Fire Particles", "Atmosphere", "particles", [amount(0.9), speed(1)], { mode: 1 }),
  e("sparks", "Sparks", "Atmosphere", "particles", [amount(1), speed(1.5)], { mode: 2 }),
  e("floating-particles", "Floating Particles", "Atmosphere", "particles", [amount(0.7), speed(0.3)], { mode: 3 }),
  e("light-particles", "Light Particles", "Atmosphere", "particles", [amount(0.8), speed(0.5)], { mode: 4 }),
  e("bokeh-lights", "Bokeh Lights", "Atmosphere", "particles", [amount(0.8), speed(0.2)], { mode: 5 }),
  e("fireflies", "Fireflies", "Atmosphere", "particles", [amount(0.9), speed(0.5)], { mode: 6 }),
  e("underwater", "Underwater", "Atmosphere", "underwater", [amount(0.8), speed(1)]),

  // --- Stylize --------------------------------------------------------------------------
  e("sharpen", "Sharpen", "Stylize", "sharpen", [P("amount", "Amount", 0, 3, 0.8)]),
  e("edge-detect", "Edge Detect", "Stylize", "edges", [amount(1)]),
  e("sketch", "Pencil Sketch", "Stylize", "edges", [amount(1)], { sketch: 1 }),
  e("emboss", "Emboss", "Stylize", "emboss", [amount(1)]),
  e("halftone", "Halftone", "Stylize", "halftone", [P("size", "Dot Size", 2, 30, 8, 0.5), amount(1)]),
  e("dither", "Dither", "Stylize", "dither", [P("levels", "Levels", 2, 8, 2, 1), amount(1)]),
  e("oil-paint", "Oil Paint", "Stylize", "kuwahara", [P("radius", "Radius", 1, 6, 3, 1)], undefined, true),
  e("cartoon", "Cartoon", "Stylize", "cartoon", [amount(1)], undefined, true),
  e("ascii-mosaic", "Mosaic Tiles", "Stylize", "tiles", [P("size", "Tile Size", 4, 60, 20, 1)]),
  e("comic", "Comic Book", "Stylize", "halftone", [P("size", "Dot Size", 2, 30, 5, 0.5), amount(1)], { comic: 1 }),

  // --- Advanced ----------------------------------------------------------------------------
  e("noise-reduction", "Noise Reduction", "Advanced", "denoise", [P("strength", "Strength", 0, 1, 0.5)], undefined, true),
  e("luma-key", "Luma Key", "Advanced", "lumakey", [P("threshold", "Threshold", 0, 1, 0.1), P("soft", "Softness", 0, 0.5, 0.05), P("invert", "Key Bright", 0, 1, 0, 1)]),
  e("clarity", "Clarity", "Advanced", "sharpen", [P("amount", "Amount", 0, 2, 0.5)], { wide: 1 }),
  e("skin-smooth", "Skin Smoothing", "Advanced", "denoise", [P("strength", "Strength", 0, 1, 0.7)], { skin: 1 }, true),
  e("auto-levels", "Auto Contrast", "Advanced", "look", [amount(1)], { contrast: 0.12, sat: 0.05 }),
];

export const EFFECT_MAP: Record<string, EffectPreset> = Object.fromEntries(EFFECTS.map((x) => [x.id, x]));

export function defaultEffectParams(preset: EffectPreset): Record<string, number> {
  const out: Record<string, number> = {};
  for (const p of preset.params) out[p.key] = p.default;
  return out;
}
