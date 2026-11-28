// Text templates: editable multi-layer title designs (text + decorative shapes).
// buildTextTemplate() turns a template into ordinary clips on the timeline.
import {
  type Clip, type ShapeData, type TextStyle, createClip, createTextData, defaultTextAnim,
} from "../model";

export interface TemplateLayer {
  kind: "text" | "shape";
  content?: string;
  style?: Partial<TextStyle>;
  animIn?: string;
  animOut?: string;
  animLoop?: string;
  animDuration?: number;
  stagger?: number;
  /** Position relative to frame (fractions of width/height from centre). */
  x?: number;
  y?: number;
  /** Start offset and duration as fractions of the template duration. */
  t0?: number;
  t1?: number;
  shape?: Partial<ShapeData>;
  /** Shape size as fraction of frame width/height. */
  w?: number;
  h?: number;
  effects?: string[];
}

export interface TextTemplate {
  id: string;
  name: string;
  category: string;
  duration: number;
  font: string;
  layers: TemplateLayer[];
}

export const TEXT_TEMPLATE_CATEGORIES = ["Cinematic", "Modern", "Social Media", "Horror", "Gaming", "Kinetic", "Lower Thirds", "Quotes & Credits"];

const T = (id: string, name: string, category: string, font: string, layers: TemplateLayer[], duration = 4): TextTemplate => ({ id, name, category, font, layers, duration });
const txt = (content: string, style: Partial<TextStyle>, extra: Partial<TemplateLayer> = {}): TemplateLayer => ({ kind: "text", content, style, ...extra });
const bar = (extra: Partial<TemplateLayer>): TemplateLayer => ({ kind: "shape", shape: { kind: "rectangle", fill: "#ff5a1f", radius: 0 }, ...extra });

export const TEXT_TEMPLATES: TextTemplate[] = [
  // Cinematic
  T("cinematic-title", "Cinematic Title", "Cinematic", "Cinzel", [
    txt("THE LAST HORIZON", { fontFamily: "Cinzel", fontSize: 120, fontWeight: 700, letterSpacing: 18, glowSize: 18, glowColor: "rgba(255,200,140,0.6)" }, { animIn: "tracking-in", animOut: "blur-out", animDuration: 1.6 }),
    txt("A STORY ABOUT TIME", { fontFamily: "Cinzel", fontSize: 34, fontWeight: 400, letterSpacing: 12, color: "#d9c7a8" }, { y: 0.12, t0: 0.25, animIn: "fade", animOut: "fade-out" }),
  ], 5),
  T("movie-opening", "Movie Opening", "Cinematic", "Playfair Display", [
    txt("Directed by", { fontFamily: "Playfair Display", fontSize: 36, fontWeight: 400, italic: true, color: "#cfcfcf" }, { y: -0.06, animIn: "fade", animOut: "fade-out" }),
    txt("ALEX MORGAN", { fontFamily: "Playfair Display", fontSize: 92, fontWeight: 700, letterSpacing: 8 }, { y: 0.04, t0: 0.15, animIn: "blur-in", animOut: "fade-out", animDuration: 1.2 }),
  ], 5),
  T("epic-title", "Epic Title", "Cinematic", "Cinzel", [
    txt("LEGENDS RISE", { fontFamily: "Cinzel", fontSize: 150, fontWeight: 900, gradient: true, color: "#fff3d6", gradientColor2: "#c8892b", gradientAngle: 90, shadowBlur: 30, shadowColor: "rgba(0,0,0,0.9)", depth3d: 6, depthColor: "#3a2508" }, { animIn: "punch-in", animOut: "zoom-out-text", animDuration: 1, effects: ["light-leak"] }),
  ]),
  T("dramatic-reveal", "Dramatic Reveal", "Cinematic", "Bebas Neue", [
    txt("NOTHING WILL EVER BE THE SAME", { fontFamily: "Bebas Neue", fontSize: 110, letterSpacing: 6 }, { animIn: "focus-pull", animOut: "blur-out", animDuration: 2 }),
  ], 5),
  T("film-credits", "Film Credits", "Cinematic", "Montserrat", [
    txt("PRODUCED BY\nJORDAN LEE\n\nMUSIC BY\nSAM RIVERA\n\nEDITED BY\nFALL VIDEO STUDIO", { fontFamily: "Montserrat", fontSize: 44, fontWeight: 600, letterSpacing: 6, lineHeight: 1.5 }, { animIn: "fade-lines", animOut: "fade-out", stagger: 0.2 }),
  ], 6),
  T("documentary-title", "Documentary Title", "Cinematic", "Source Serif 4", [
    bar({ x: -0.3, y: 0.0, w: 0.004, h: 0.18, shape: { kind: "rectangle", fill: "#ffffff" }, animIn: "fade" }),
    txt("The Deep Ocean", { fontFamily: "Source Serif 4", fontSize: 84, fontWeight: 700, align: "left" }, { x: -0.06, y: -0.03, animIn: "slide-in", animOut: "fade-out" }),
    txt("Chapter One · The Abyss", { fontFamily: "Inter", fontSize: 32, fontWeight: 400, align: "left", color: "#bfc8d6" }, { x: -0.1, y: 0.05, t0: 0.15, animIn: "fade-up", animOut: "fade-out" }),
  ], 5),
  T("trailer-flash", "Trailer Flash", "Cinematic", "Anton", [
    txt("THIS SUMMER", { fontFamily: "Anton", fontSize: 140, letterSpacing: 10 }, { t1: 0.45, animIn: "scale-reveal", animOut: "fade-out", animDuration: 0.5 }),
    txt("PREPARE YOURSELF", { fontFamily: "Anton", fontSize: 140, letterSpacing: 10, color: "#ff3b30" }, { t0: 0.5, animIn: "impact", animOut: "fade-out", animDuration: 0.5 }),
  ], 4),

  // Modern
  T("minimal-title", "Minimalist Title", "Modern", "Inter", [
    txt("minimal.", { fontFamily: "Inter", fontSize: 120, fontWeight: 300, letterSpacing: -2 }, { animIn: "fade-up", animOut: "fade-out" }),
  ]),
  T("modern-lower-third", "Modern Lower Third", "Lower Thirds", "Inter", [
    bar({ x: -0.28, y: 0.33, w: 0.36, h: 0.085, shape: { kind: "rectangle", fill: "rgba(15,15,20,0.85)", radius: 10 }, animIn: "slide-in", animOut: "slide-out-left" }),
    bar({ x: -0.455, y: 0.33, w: 0.006, h: 0.085, shape: { kind: "rectangle", fill: "#ff5a1f" }, animIn: "fade" }),
    txt("Sarah Johnson", { fontFamily: "Inter", fontSize: 40, fontWeight: 700, align: "left" }, { x: -0.3, y: 0.315, t0: 0.08, animIn: "slide-in", animOut: "fade-out" }),
    txt("Creative Director", { fontFamily: "Inter", fontSize: 24, fontWeight: 400, align: "left", color: "#ff9a6b" }, { x: -0.326, y: 0.352, t0: 0.12, animIn: "fade", animOut: "fade-out" }),
  ], 5),
  T("clean-subtitle", "Clean Subtitle", "Modern", "Inter", [
    txt("Clean subtitles that are easy to read", { fontFamily: "Inter", fontSize: 44, fontWeight: 600, backgroundBox: true, boxColor: "rgba(0,0,0,0.65)", boxPadding: 18, boxRadius: 10 }, { y: 0.38, animIn: "fade", animOut: "fade-out", animDuration: 0.3 }),
  ], 3),
  T("corporate-title", "Corporate Title", "Modern", "Montserrat", [
    bar({ y: 0.08, w: 0.2, h: 0.006, shape: { kind: "rectangle", fill: "#2f80ff" }, animIn: "wipe-reveal", animDuration: 0.8 }),
    txt("QUARTERLY RESULTS", { fontFamily: "Montserrat", fontSize: 80, fontWeight: 800, letterSpacing: 4 }, { animIn: "slide-up-words", animOut: "fade-out" }),
    txt("Growth · Strategy · Vision", { fontFamily: "Montserrat", fontSize: 30, fontWeight: 400, color: "#9fb7d9" }, { y: 0.13, t0: 0.2, animIn: "fade", animOut: "fade-out" }),
  ], 5),
  T("modern-typography", "Modern Typography", "Modern", "Syne", [
    txt("MAKE IT\nBOLD", { fontFamily: "Syne", fontSize: 150, fontWeight: 800, lineHeight: 0.95, letterSpacing: -4 }, { animIn: "mask-rise", animOut: "slide-out-up", stagger: 0.15 }),
  ]),
  T("split-title", "Split Title", "Modern", "Space Grotesk", [
    txt("CREATE", { fontFamily: "Space Grotesk", fontSize: 130, fontWeight: 700 }, { y: -0.08, animIn: "slide-in", animOut: "slide-out-left" }),
    txt("EVERYTHING", { fontFamily: "Space Grotesk", fontSize: 130, fontWeight: 700, color: "rgba(0,0,0,0)", strokeColor: "#ffffff", strokeWidth: 3 }, { y: 0.08, animIn: "slide-in-right", animOut: "fade-out" }),
  ]),
  T("gradient-headline", "Gradient Headline", "Modern", "Poppins", [
    txt("Future Ready", { fontFamily: "Poppins", fontSize: 130, fontWeight: 900, gradient: true, color: "#7b5cff", gradientColor2: "#00d4ff", gradientAngle: 0 }, { animIn: "pop-up", animOut: "pop-out" }),
  ]),

  // Social media
  T("tiktok-captions", "Social Captions", "Social Media", "Montserrat", [
    txt("THIS CHANGED EVERYTHING", { fontFamily: "Montserrat", fontSize: 72, fontWeight: 900, strokeColor: "#000000", strokeWidth: 10, uppercase: true }, { y: 0.15, animIn: "pop-words", animOut: "fade-out", stagger: 0.12 }),
  ], 3),
  T("viral-subtitle", "Viral Subtitle", "Social Media", "Poppins", [
    txt("wait for it...", { fontFamily: "Poppins", fontSize: 76, fontWeight: 900, color: "#ffe600", strokeColor: "#000000", strokeWidth: 8, shadowBlur: 0, shadowX: 6, shadowY: 6, shadowColor: "#000000" }, { y: 0.2, animIn: "impact", animOut: "pop-out", animLoop: "pulse" }),
  ], 3),
  T("podcast-captions", "Podcast Captions", "Social Media", "Inter", [
    txt("So the real question is how we get there", { fontFamily: "Inter", fontSize: 54, fontWeight: 800, backgroundBox: true, boxColor: "rgba(255,255,255,0.95)", color: "#111111", boxPadding: 16, boxRadius: 14 }, { y: 0.3, animIn: "highlight-words", animOut: "fade-out" }),
  ], 4),
  T("reels-title", "Reels Title", "Social Media", "Poppins", [
    txt("Day in my life", { fontFamily: "Pacifico", fontSize: 110, fontWeight: 400, color: "#ffffff", shadowBlur: 20, shadowColor: "rgba(255,80,160,0.8)" }, { y: -0.2, animIn: "pop-up", animOut: "fade-out", animLoop: "float" }),
  ]),
  T("youtube-intro", "YouTube Intro", "Social Media", "Montserrat", [
    bar({ w: 0.5, h: 0.2, shape: { kind: "rectangle", fill: "#ff0033", radius: 30 }, animIn: "pop-up", animOut: "pop-out" }),
    txt("SUBSCRIBE", { fontFamily: "Montserrat", fontSize: 96, fontWeight: 900 }, { t0: 0.1, animIn: "pop-chars", animOut: "pop-out" }),
  ], 3),
  T("bold-dynamic", "Bold Dynamic Text", "Social Media", "Anton", [
    txt("NO\nLIMITS", { fontFamily: "Anton", fontSize: 200, lineHeight: 0.9, color: "#ffffff" }, { animIn: "punch-in", animOut: "zoom-out-text", animLoop: "shake-text", animDuration: 0.4 }),
  ], 3),
  T("emoji-pop", "Emoji Pop Caption", "Social Media", "Poppins", [
    txt("so good 🔥🔥", { fontFamily: "Poppins", fontSize: 80, fontWeight: 800, strokeColor: "#000000", strokeWidth: 6 }, { y: 0.2, animIn: "bounce-text", animOut: "pop-out" }),
  ], 3),

  // Horror
  T("horror-title", "Horror Title", "Horror", "Creepster", [
    txt("THE HOUSE", { fontFamily: "Creepster", fontSize: 160, color: "#b30000", shadowBlur: 30, shadowColor: "rgba(255,0,0,0.6)" }, { animIn: "suspense-reveal", animOut: "flicker-out", animLoop: "flicker-loop", animDuration: 2, effects: ["film-grain", "vignette"] }),
  ], 5),
  T("blood-drip", "Blood Dripping Text", "Horror", "Nosifer", [
    txt("BLOOD MOON", { fontFamily: "Nosifer", fontSize: 120, color: "#8a0000", glowSize: 10, glowColor: "rgba(200,0,0,0.6)" }, { animIn: "blood-drip", animOut: "fade-out", animDuration: 2 }),
  ], 5),
  T("glitch-horror", "Glitch Horror", "Horror", "Special Elite", [
    txt("DON'T LOOK BEHIND YOU", { fontFamily: "Special Elite", fontSize: 90, color: "#e8e8e8" }, { animIn: "glitch-in", animOut: "glitch-out", animLoop: "glitch-loop", effects: ["rgb-split"] }),
  ], 4),
  T("haunted-text", "Haunted Text", "Horror", "Butcherman", [
    txt("they are here", { fontFamily: "Butcherman", fontSize: 110, color: "#cfe8d4", glowSize: 22, glowColor: "rgba(120,255,170,0.4)" }, { animIn: "haunted", animOut: "blur-out", animLoop: "float", animDuration: 2.5 }),
  ], 5),
  T("distorted-type", "Distorted Typography", "Horror", "Eater", [
    txt("NIGHTMARE", { fontFamily: "Eater", fontSize: 140, color: "#ffffff" }, { animIn: "distorted", animOut: "glitch-out", animLoop: "jitter-chars" }),
  ], 4),
  T("flickering-text", "Flickering Text", "Horror", "Special Elite", [
    txt("SIGNAL LOST", { fontFamily: "Special Elite", fontSize: 110, color: "#f2f2f2" }, { animIn: "flicker-in", animOut: "flicker-out", animLoop: "flicker-loop" }),
  ], 4),
  T("suspense-reveal", "Suspense Reveal", "Horror", "Playfair Display", [
    txt("Something is wrong.", { fontFamily: "Playfair Display", fontSize: 96, italic: true, color: "#d6d6d6" }, { animIn: "suspense-reveal", animOut: "fade-out", animDuration: 3 }),
  ], 6),

  // Gaming
  T("gaming-intro", "Gaming Intro", "Gaming", "Orbitron", [
    txt("LEVEL UP", { fontFamily: "Orbitron", fontSize: 140, fontWeight: 900, gradient: true, color: "#00ffa3", gradientColor2: "#00b3ff", glowSize: 30, glowColor: "rgba(0,255,200,0.6)" }, { animIn: "cyber-boot", animOut: "glitch-out", effects: ["scanlines"] }),
  ]),
  T("neon-title", "Neon Title", "Gaming", "Monoton", [
    txt("NEON NIGHTS", { fontFamily: "Monoton", fontSize: 120, color: "#ff2bd6", glowSize: 40, glowColor: "#ff2bd6" }, { animIn: "flicker-in", animOut: "fade-out", animLoop: "neon-flicker" }),
  ]),
  T("cyberpunk-text", "Cyberpunk Text", "Gaming", "Rajdhani", [
    txt("NIGHT CITY 2099", { fontFamily: "Rajdhani", fontSize: 120, fontWeight: 700, color: "#fcee0a", letterSpacing: 8, shadowX: 6, shadowY: 0, shadowColor: "#00f0ff" }, { animIn: "rgb-glitch-text", animOut: "glitch-out", animLoop: "glitch-loop" }),
  ]),
  T("hud-typography", "HUD Typography", "Gaming", "Roboto Mono", [
    bar({ w: 0.45, h: 0.16, shape: { kind: "rectangle", fill: "rgba(0,0,0,0)", stroke: "#38e8ff", strokeWidth: 3, radius: 4 }, animIn: "wipe-reveal" }),
    txt("> TARGET ACQUIRED", { fontFamily: "Roboto Mono", fontSize: 56, fontWeight: 700, color: "#38e8ff" }, { t0: 0.1, animIn: "terminal", animOut: "glitch-out" }),
  ]),
  T("esports-title", "Esports Title", "Gaming", "Russo One", [
    txt("GRAND FINALS", { fontFamily: "Russo One", fontSize: 130, color: "#ffffff", strokeColor: "#ff2e4d", strokeWidth: 4, depth3d: 8, depthColor: "#7a0010" }, { animIn: "punch-in", animOut: "zoom-out-text" }),
    txt("TEAM ALPHA vs TEAM OMEGA", { fontFamily: "Russo One", fontSize: 40, color: "#ffcf3d" }, { y: 0.13, t0: 0.2, animIn: "tracking-in", animOut: "fade-out" }),
  ]),
  T("retro-arcade", "Retro Arcade", "Gaming", "Press Start 2P", [
    txt("GAME OVER", { fontFamily: "Press Start 2P", fontSize: 90, color: "#ff3b30", shadowX: 8, shadowY: 8, shadowColor: "#000000" }, { animIn: "letter-by-letter", animOut: "flicker-out", animLoop: "heartbeat" }),
  ]),

  // Kinetic
  T("kinetic-word", "Word by Word", "Kinetic", "Montserrat", [
    txt("every word tells a story", { fontFamily: "Montserrat", fontSize: 96, fontWeight: 800 }, { animIn: "word-by-word", animOut: "fade-out", stagger: 0.35 }),
  ]),
  T("kinetic-letter", "Letter by Letter", "Kinetic", "Poppins", [
    txt("one letter at a time", { fontFamily: "Poppins", fontSize: 90, fontWeight: 700 }, { animIn: "letter-by-letter", animOut: "fade-out", stagger: 0.06 }),
  ]),
  T("kinetic-typewriter", "Typewriter", "Kinetic", "Special Elite", [
    txt("Once upon a time...", { fontFamily: "Special Elite", fontSize: 84 }, { animIn: "typewriter-cursor", animOut: "fade-out", stagger: 0.08 }),
  ], 5),
  T("kinetic-bounce", "Bounce Text", "Kinetic", "Bungee", [
    txt("BOUNCE!", { fontFamily: "Bungee", fontSize: 150, color: "#ffd400" }, { animIn: "bounce-text", animOut: "drop-out", animLoop: "bounce-loop" }),
  ]),
  T("kinetic-pop", "Pop Up", "Kinetic", "Poppins", [
    txt("POP", { fontFamily: "Poppins", fontSize: 220, fontWeight: 900, color: "#ff4fa3" }, { animIn: "pop-up", animOut: "pop-out" }),
  ], 3),
  T("kinetic-slide", "Slide In", "Kinetic", "Oswald", [
    txt("SLIDE INTO FOCUS", { fontFamily: "Oswald", fontSize: 120, fontWeight: 700 }, { animIn: "slide-up-words", animOut: "slide-out-up" }),
  ]),
  T("kinetic-scale", "Scale Reveal", "Kinetic", "Archivo Black", [
    txt("REVEAL", { fontFamily: "Archivo Black", fontSize: 180 }, { animIn: "scale-reveal", animOut: "zoom-out-text" }),
  ]),
  T("kinetic-rotate", "Rotate Reveal", "Kinetic", "Righteous", [
    txt("SPIN IT", { fontFamily: "Righteous", fontSize: 150 }, { animIn: "rotate-reveal", animOut: "scatter-out" }),
  ]),
  T("kinetic-wave", "Wave Text", "Kinetic", "Lobster", [
    txt("Riding the wave", { fontFamily: "Lobster", fontSize: 120, color: "#5fd4ff" }, { animIn: "wave-in", animOut: "fade-out", animLoop: "wave-text" }),
  ]),
  T("kinetic-elastic", "Elastic Text", "Kinetic", "Bungee", [
    txt("ELASTIC", { fontFamily: "Bungee", fontSize: 150, color: "#7cff6b" }, { animIn: "elastic-text", animOut: "pop-out" }),
  ]),
  T("kinetic-stagger", "Staggered Text", "Kinetic", "Kanit", [
    txt("STAGGERED MOTION", { fontFamily: "Kanit", fontSize: 110, fontWeight: 900 }, { animIn: "staggered-text", animOut: "scatter-out" }),
  ]),
  T("kinetic-tracking", "Tracking Animation", "Kinetic", "Raleway", [
    txt("BREATHE", { fontFamily: "Raleway", fontSize: 120, fontWeight: 300, letterSpacing: 20 }, { animIn: "tracking-in", animOut: "tracking-out", animLoop: "breathe", animDuration: 2 }),
  ], 5),

  // Lower thirds
  T("lt-minimal", "Minimal Lower Third", "Lower Thirds", "Inter", [
    txt("Dr. Maya Putri", { fontFamily: "Inter", fontSize: 44, fontWeight: 700, align: "left" }, { x: -0.3, y: 0.32, animIn: "wipe-reveal", animOut: "wipe-out" }),
    txt("Cardiologist", { fontFamily: "Inter", fontSize: 28, fontWeight: 400, align: "left", color: "#bcd" }, { x: -0.345, y: 0.37, t0: 0.1, animIn: "fade", animOut: "fade-out" }),
  ], 5),
  T("lt-news", "News Lower Third", "Lower Thirds", "Roboto", [
    bar({ y: 0.36, w: 1, h: 0.09, shape: { kind: "rectangle", fill: "rgba(170,0,20,0.92)" }, animIn: "wipe-reveal" }),
    txt("BREAKING NEWS · Markets rally to new highs", { fontFamily: "Roboto", fontSize: 40, fontWeight: 900, align: "left" }, { x: -0.18, y: 0.36, t0: 0.1, animIn: "slide-in-right", animOut: "fade-out" }),
  ], 6),
  T("lt-gradient", "Gradient Lower Third", "Lower Thirds", "Poppins", [
    bar({ x: -0.25, y: 0.34, w: 0.4, h: 0.1, shape: { kind: "rectangle", fill: "#6a3dff", radius: 50 }, animIn: "pop-up", animOut: "pop-out" }),
    txt("@fallstudio", { fontFamily: "Poppins", fontSize: 44, fontWeight: 700 }, { x: -0.25, y: 0.34, t0: 0.1, animIn: "fade-chars", animOut: "fade-out" }),
  ], 5),
  T("lt-podcast", "Podcast Guest", "Lower Thirds", "Space Grotesk", [
    bar({ x: -0.27, y: 0.33, w: 0.38, h: 0.11, shape: { kind: "rectangle", fill: "rgba(255,255,255,0.92)", radius: 14 }, animIn: "slide-in", animOut: "slide-out-left" }),
    txt("EP. 42 — Guest: Rina", { fontFamily: "Space Grotesk", fontSize: 40, fontWeight: 700, color: "#111111" }, { x: -0.27, y: 0.33, t0: 0.1, animIn: "fade", animOut: "fade-out" }),
  ], 5),

  // Quotes & credits
  T("quote", "Quote Card", "Quotes & Credits", "Playfair Display", [
    txt("“Simplicity is the ultimate sophistication.”", { fontFamily: "Playfair Display", fontSize: 72, italic: true, lineHeight: 1.3 }, { y: -0.04, animIn: "fade-words", animOut: "fade-out", stagger: 0.1 }),
    txt("— Leonardo da Vinci", { fontFamily: "Inter", fontSize: 32, color: "#c8c8c8" }, { y: 0.14, t0: 0.4, animIn: "fade", animOut: "fade-out" }),
  ], 6),
  T("end-card", "End Card", "Quotes & Credits", "Montserrat", [
    txt("THANKS FOR WATCHING", { fontFamily: "Montserrat", fontSize: 90, fontWeight: 900 }, { y: -0.05, animIn: "slide-up-words", animOut: "fade-out" }),
    txt("Like · Share · Subscribe", { fontFamily: "Montserrat", fontSize: 38, fontWeight: 500, color: "#ffb38a" }, { y: 0.08, t0: 0.25, animIn: "fade-up", animOut: "fade-out" }),
  ], 5),
  T("chapter-title", "Chapter Title", "Quotes & Credits", "Bebas Neue", [
    txt("CHAPTER 02", { fontFamily: "Bebas Neue", fontSize: 44, letterSpacing: 14, color: "#ff9a6b" }, { y: -0.08, animIn: "tracking-in", animOut: "fade-out" }),
    txt("THE TURNING POINT", { fontFamily: "Bebas Neue", fontSize: 130, letterSpacing: 4 }, { y: 0.02, t0: 0.15, animIn: "mask-rise", animOut: "fade-out" }),
  ], 5),
  T("countdown", "Countdown Number", "Quotes & Credits", "Anton", [
    txt("3", { fontFamily: "Anton", fontSize: 360 }, { t0: 0, t1: 0.33, animIn: "punch-in", animOut: "fade-out", animDuration: 0.3 }),
    txt("2", { fontFamily: "Anton", fontSize: 360 }, { t0: 0.33, t1: 0.66, animIn: "punch-in", animOut: "fade-out", animDuration: 0.3 }),
    txt("1", { fontFamily: "Anton", fontSize: 360 }, { t0: 0.66, t1: 1, animIn: "punch-in", animOut: "fade-out", animDuration: 0.3 }),
  ], 3),
  T("medical-label", "Medical Label", "Quotes & Credits", "Lexend", [
    bar({ x: 0.22, y: -0.1, w: 0.2, h: 0.004, shape: { kind: "rectangle", fill: "#4dd2ff" }, animIn: "wipe-reveal" }),
    txt("Left Ventricle", { fontFamily: "Lexend", fontSize: 44, fontWeight: 700, color: "#e6fbff", align: "left" }, { x: 0.25, y: -0.14, t0: 0.15, animIn: "fade-up", animOut: "fade-out" }),
  ], 5),
];

export const TEXT_TEMPLATE_MAP: Record<string, TextTemplate> = Object.fromEntries(TEXT_TEMPLATES.map((t) => [t.id, t]));

/** Creates editable clips for a text template at `start` on the given tracks. */
export function buildTextTemplate(
  tpl: TextTemplate, opts: { start: number; textTrackId: string; shapeTrackId: string; width: number; height: number; duration?: number; groupId?: string },
): Clip[] {
  const dur = opts.duration ?? tpl.duration;
  const scaleF = opts.height / 1080;
  const clips: Clip[] = [];
  for (const layer of tpl.layers) {
    const t0 = (layer.t0 ?? 0) * dur;
    const t1 = (layer.t1 ?? 1) * dur;
    const base = {
      start: opts.start + t0,
      duration: Math.max(0.1, t1 - t0),
      groupId: opts.groupId,
    };
    const x = (layer.x ?? 0) * opts.width;
    const y = (layer.y ?? 0) * opts.height;
    const anim = (preset?: string) => ({ ...defaultTextAnim(preset ?? ""), duration: layer.animDuration ?? 0.7, stagger: layer.stagger ?? 0.04 });
    const effects = (layer.effects ?? []).map((type, i) => ({ id: `fx_${i}_${Math.random().toString(36).slice(2, 8)}`, type, enabled: true, mix: 1, params: {} }));
    if (layer.kind === "text") {
      const td = createTextData(layer.content ?? "Text", {
        ...layer.style,
        fontSize: (layer.style?.fontSize ?? 96) * scaleF,
        letterSpacing: (layer.style?.letterSpacing ?? 0) * scaleF,
        strokeWidth: (layer.style?.strokeWidth ?? 0) * scaleF,
        boxPadding: (layer.style?.boxPadding ?? 24) * scaleF,
      });
      td.animIn = anim(layer.animIn);
      td.animOut = anim(layer.animOut);
      td.animLoop = { ...anim(layer.animLoop), duration: 2 };
      const c = createClip({ ...base, trackId: opts.textTrackId, kind: "text", name: (layer.content ?? "Text").split("\n")[0].slice(0, 40), text: td, effects });
      c.transform = { ...c.transform, x, y };
      clips.push(c);
    } else {
      const c = createClip({
        ...base, trackId: opts.shapeTrackId, kind: "shape", name: "Shape",
        shape: {
          kind: "rectangle", width: (layer.w ?? 0.3) * opts.width, height: (layer.h ?? 0.1) * opts.height,
          fill: "#ff5a1f", stroke: "#ffffff", strokeWidth: 0, radius: 0, sides: 6, glyph: "",
          ...layer.shape,
          ...(layer.shape?.radius !== undefined ? { radius: layer.shape.radius * scaleF } : {}),
          ...(layer.shape?.strokeWidth !== undefined ? { strokeWidth: layer.shape.strokeWidth * scaleF } : {}),
        },
        effects,
      });
      c.transform = { ...c.transform, x, y };
      if (layer.animIn) c.motion = { preset: motionForTextAnim(layer.animIn), intensity: 1, speed: 1 };
      clips.push(c);
    }
  }
  return clips;
}

/** Maps a text animation name to the closest clip motion preset for shapes. */
function motionForTextAnim(anim: string): string {
  if (anim.includes("slide-in-right")) return "slide-in-right";
  if (anim.includes("slide")) return "slide-in-left";
  if (anim.includes("pop")) return "pop-in";
  if (anim.includes("wipe")) return "reveal-x";
  return "fade-in";
}
