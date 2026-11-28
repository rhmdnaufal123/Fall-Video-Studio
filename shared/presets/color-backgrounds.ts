// Colour grading presets (applied to a clip's ColorGrade) and background presets
// (procedural backgrounds rendered by the background shader).
import { type BackgroundData, type ColorGrade, defaultColorGrade } from "../model";

export interface ColorPreset {
  id: string;
  name: string;
  grade: Partial<ColorGrade>;
}

const C = (id: string, name: string, grade: Partial<ColorGrade>): ColorPreset => ({ id, name, grade });

export const COLOR_PRESETS: ColorPreset[] = [
  C("teal-orange", "Cinematic Teal Orange", { contrast: 0.18, saturation: 0.08, lift: [-0.03, 0.02, 0.06], gain: [0.06, 0.02, -0.04], temperature: 0.05 }),
  C("kodak", "Film Kodak Style", { contrast: 0.12, saturation: 0.1, temperature: 0.12, lift: [0.02, 0.01, -0.01], gain: [0.03, 0.02, -0.02], curveMaster: [0.03, 0.24, 0.5, 0.77, 0.97] }),
  C("fuji", "Film Fuji Style", { contrast: 0.1, saturation: -0.05, tint: -0.06, lift: [-0.01, 0.02, 0.03], gain: [-0.01, 0.03, 0.02], curveMaster: [0.04, 0.26, 0.5, 0.76, 0.96] }),
  C("moody-dark", "Moody Dark", { exposure: -0.35, contrast: 0.25, saturation: -0.3, shadows: -0.2, lift: [0, 0.01, 0.04], vignette: 0.35 }),
  C("horror-green", "Horror Green", { exposure: -0.3, contrast: 0.3, saturation: -0.4, tint: -0.35, gammaWheel: [-0.04, 0.05, -0.03], vignette: 0.5 }),
  C("vintage-warm", "Vintage Warm", { temperature: 0.35, saturation: -0.2, contrast: -0.08, blacks: 0.12, curveMaster: [0.08, 0.28, 0.52, 0.76, 0.94], vignette: 0.25 }),
  C("cold-blue", "Cold Blue", { temperature: -0.4, saturation: -0.1, contrast: 0.1, gain: [-0.04, 0, 0.06] }),
  C("doc-neutral", "Documentary Neutral", { contrast: 0.06, saturation: 0.02, vibrance: 0.1, sharpness: 0.2 }),
  C("bleach", "Bleach Bypass", { contrast: 0.35, saturation: -0.55, highlights: -0.1 }),
  C("golden-hour", "Golden Hour", { temperature: 0.4, exposure: 0.1, vibrance: 0.25, highlights: -0.15, gain: [0.06, 0.03, -0.03] }),
  C("blockbuster", "Blockbuster", { contrast: 0.28, saturation: 0.1, lift: [-0.04, 0.0, 0.05], gain: [0.07, 0.03, -0.05], vignette: 0.2 }),
  C("noir", "Film Noir", { saturation: -1, contrast: 0.45, blacks: -0.1, vignette: 0.55 }),
  C("mono-soft", "Soft Monochrome", { saturation: -1, contrast: -0.05, blacks: 0.08 }),
  C("pastel", "Pastel", { contrast: -0.25, saturation: -0.15, exposure: 0.2, blacks: 0.12, tint: 0.05 }),
  C("vibrant", "Vibrant Pop", { saturation: 0.35, vibrance: 0.3, contrast: 0.12 }),
  C("matte", "Matte Film", { contrast: -0.12, blacks: 0.15, curveMaster: [0.1, 0.28, 0.5, 0.74, 0.92] }),
  C("cyberpunk", "Cyberpunk Neon", { contrast: 0.2, saturation: 0.25, tint: 0.25, lift: [0.04, -0.02, 0.08], gain: [-0.02, 0.06, 0.06] }),
  C("desert", "Desert Heat", { temperature: 0.55, saturation: 0.05, contrast: 0.15, highlights: -0.2 }),
  C("arctic", "Arctic", { temperature: -0.55, exposure: 0.15, saturation: -0.25, contrast: 0.05 }),
  C("forest", "Forest Green", { tint: -0.2, saturation: 0.1, shadows: 0.1, gammaWheel: [-0.02, 0.04, -0.01] }),
  C("sunset-pink", "Sunset Pink", { temperature: 0.25, tint: 0.25, saturation: 0.15, gain: [0.05, -0.01, 0.03] }),
  C("hdr", "HDR Look", { contrast: 0.2, highlights: -0.5, shadows: 0.45, vibrance: 0.3, sharpness: 0.5 }),
  C("faded", "Faded Memories", { contrast: -0.2, saturation: -0.3, blacks: 0.18, temperature: 0.1 }),
  C("night", "Day for Night", { exposure: -0.9, temperature: -0.5, saturation: -0.4, contrast: 0.2 }),
  C("sepia-tone", "Sepia Tone", { saturation: -0.75, temperature: 0.45, tint: 0.05 }),
  C("crisp", "Crisp Clean", { contrast: 0.1, whites: 0.1, sharpness: 0.4, vibrance: 0.1 }),
  C("medical-clean", "Medical Clean", { temperature: -0.12, saturation: -0.05, contrast: 0.08, whites: 0.1 }),
  C("retro-80s", "Retro 80s", { contrast: 0.15, saturation: 0.2, tint: 0.15, lift: [0.05, 0, 0.08], curveMaster: [0.06, 0.27, 0.52, 0.76, 0.95] }),
  C("bronze", "Bronze", { temperature: 0.3, saturation: -0.35, contrast: 0.2, gain: [0.05, 0.02, -0.05] }),
  C("emerald", "Emerald City", { tint: -0.3, saturation: 0.15, contrast: 0.15 }),
  C("lavender", "Lavender Haze", { tint: 0.3, temperature: -0.1, exposure: 0.1, contrast: -0.1 }),
  C("high-key", "High Key", { exposure: 0.45, contrast: -0.1, highlights: -0.2, blacks: 0.1 }),
  C("low-key", "Low Key", { exposure: -0.4, contrast: 0.35, shadows: -0.3, vignette: 0.4 }),
];

export function applyColorPreset(base: ColorGrade, preset: ColorPreset): ColorGrade {
  return { ...defaultColorGrade(), lutAssetId: base.lutAssetId, lutMix: base.lutMix, ...preset.grade };
}

export interface BackgroundPreset {
  id: string;
  name: string;
  /** Background shader mode. */
  mode: number;
  data: Omit<BackgroundData, "preset">;
}

const B = (id: string, name: string, mode: number, c1: string, c2: string, c3: string, speed = 1, angle = 0): BackgroundPreset => ({
  id, name, mode, data: { color1: c1, color2: c2, color3: c3, speed, angle },
});

export const BACKGROUND_MODES = {
  solid: 0, linear: 1, radial: 2, animatedGradient: 3, blobs: 4, stripes: 5, grid: 6, dots: 7,
  noise: 8, aurora: 9, waves: 10, plasma: 11, bokeh: 12, starfield: 13, checker: 14, conic: 15,
  sunburst: 16, hex: 17, rings: 18, vhsBars: 19,
};

export const BACKGROUNDS: BackgroundPreset[] = [
  B("solid-black", "Solid Black", 0, "#000000", "#000000", "#000000"),
  B("solid-white", "Solid White", 0, "#ffffff", "#ffffff", "#ffffff"),
  B("solid-ember", "Ember Orange", 0, "#ff5a1f", "#ff5a1f", "#ff5a1f"),
  B("grad-sunset", "Sunset Gradient", 1, "#ff512f", "#dd2476", "#000000", 0, 90),
  B("grad-ocean", "Ocean Gradient", 1, "#2193b0", "#6dd5ed", "#000000", 0, 135),
  B("grad-night", "Night Gradient", 1, "#0f2027", "#2c5364", "#000000", 0, 180),
  B("grad-purple", "Purple Haze", 1, "#41295a", "#2f0743", "#000000", 0, 45),
  B("radial-spot", "Spotlight", 2, "#3a3a46", "#050508", "#000000"),
  B("radial-warm", "Warm Glow", 2, "#ffb36b", "#3a1100", "#000000"),
  B("anim-gradient", "Animated Gradient", 3, "#ff5a1f", "#7b2dff", "#00c2ff", 0.6),
  B("anim-candy", "Candy Flow", 3, "#ff6ec4", "#7873f5", "#4adede", 0.8),
  B("blobs-neon", "Neon Blobs", 4, "#ff2bd6", "#00f0ff", "#140022", 0.5),
  B("blobs-soft", "Soft Blobs", 4, "#ffd1b3", "#b3d9ff", "#fff6f0", 0.3),
  B("stripes-diag", "Diagonal Stripes", 5, "#ff5a1f", "#1a1a1a", "#000000", 0.5, 45),
  B("stripes-retro", "Retro Stripes", 5, "#f7c548", "#f05a28", "#2d1e2f", 0.3, 0),
  B("grid-tech", "Tech Grid", 6, "#00e5ff", "#020816", "#000000", 0.4),
  B("grid-synth", "Synthwave Grid", 6, "#ff2bd6", "#12001f", "#ff9a3d", 1),
  B("dots-halftone", "Halftone Dots", 7, "#ffffff", "#ff5a1f", "#000000", 0.2),
  B("noise-film", "Film Noise", 8, "#1a1a1a", "#3a3a3a", "#000000", 1),
  B("aurora", "Aurora", 9, "#00ffa3", "#7b2dff", "#020414", 0.4),
  B("waves", "Ocean Waves", 10, "#0077b6", "#00b4d8", "#03045e", 0.6),
  B("plasma", "Plasma", 11, "#ff0080", "#7928ca", "#00dfd8", 0.7),
  B("bokeh", "Bokeh Lights", 12, "#ffcf6b", "#ff6b9d", "#0a0510", 0.3),
  B("starfield", "Starfield", 13, "#ffffff", "#8ab4ff", "#000008", 0.5),
  B("checker", "Checkerboard", 14, "#222222", "#333333", "#000000", 0),
  B("conic", "Conic Swirl", 15, "#ff5a1f", "#ffd400", "#7b2dff", 0.2),
  B("sunburst", "Sunburst", 16, "#ffd400", "#ff8a00", "#000000", 0.3),
  B("hex", "Hexagon Pattern", 17, "#1fd1f9", "#0a1a2a", "#000000", 0.3),
  B("rings", "Pulse Rings", 18, "#ff5a1f", "#120804", "#000000", 0.6),
  B("vhs-bars", "Color Bars", 19, "#ffffff", "#000000", "#000000", 0),
  B("horror-fog", "Horror Fog", 8, "#0d1a0d", "#3a5a3a", "#000000", 0.4),
  B("medical-blue", "Medical Blue", 9, "#4dd2ff", "#0a3d62", "#020a14", 0.25),
];

export const BACKGROUND_MAP: Record<string, BackgroundPreset> = Object.fromEntries(BACKGROUNDS.map((b) => [b.id, b]));
