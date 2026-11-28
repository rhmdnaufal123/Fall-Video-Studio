// Video templates: complete, editable starter projects. Each template is a list
// of scenes; buildVideoTemplate() lays them out as ordinary tracks and clips.
import { setTransition } from "../edits";
import {
  type AssetRef, type Clip, type Project, createClip, createProject, uid,
} from "../model";
import { BACKGROUND_MAP, COLOR_PRESETS, applyColorPreset } from "./color-backgrounds";
import { GENERATED_SOUNDS } from "./audio";
import { TEXT_TEMPLATE_MAP, buildTextTemplate } from "./text-templates";

export interface TemplateScene {
  duration: number;
  background: string;
  /** Text template id and optional replacement lines (one per text layer). */
  text?: string;
  lines?: string[];
  effects?: string[];
  motion?: string;
  transition?: string;
  /** Marks the scene as a slot meant to be replaced with the user's footage. */
  mediaSlot?: boolean;
}

export interface VideoTemplate {
  id: string;
  name: string;
  category: string;
  aspect: "16:9" | "9:16" | "1:1" | "4:5";
  fps: number;
  music?: string;
  sfxOnTransitions?: string;
  colorPreset?: string;
  scenes: TemplateScene[];
}

export const VIDEO_TEMPLATE_CATEGORIES = [
  "YouTube Intro", "YouTube Outro", "TikTok Video", "Instagram Reels", "Cinematic Trailer", "Documentary", "Podcast",
  "News", "Educational", "Product Advertisement", "Medical Education", "Horror Story", "Gaming", "Travel", "Wedding",
  "Corporate", "Promotional Video",
];

const V = (id: string, name: string, category: string, aspect: VideoTemplate["aspect"], scenes: TemplateScene[], extra: Partial<VideoTemplate> = {}): VideoTemplate => ({
  id, name, category, aspect, fps: 30, scenes, ...extra,
});
const sc = (duration: number, background: string, text?: string, lines?: string[], extra: Partial<TemplateScene> = {}): TemplateScene => ({ duration, background, text, lines, ...extra });

export const VIDEO_TEMPLATES: VideoTemplate[] = [
  V("yt-intro-bold", "Bold Channel Intro", "YouTube Intro", "16:9", [
    sc(2, "anim-gradient", "kinetic-pop", ["HELLO"], { transition: "zoom-blur" }),
    sc(3, "blobs-neon", "gradient-headline", ["Your Channel"], { transition: "flash-cut" }),
    sc(2.5, "radial-spot", "youtube-intro", ["", "SUBSCRIBE"]),
  ], { music: "music-electronic", sfxOnTransitions: "whoosh-1" }),
  V("yt-intro-clean", "Clean Vlog Intro", "YouTube Intro", "16:9", [
    sc(3, "grad-ocean", "minimal-title", ["welcome back."], { transition: "cross-dissolve", motion: "ken-burns-in" }),
    sc(3, "soft-placeholder", "lt-gradient", ["", "@yourchannel"], { mediaSlot: true }),
  ], { music: "music-happy" }),
  V("yt-outro", "Subscribe Outro", "YouTube Outro", "16:9", [
    sc(3, "grad-night", "end-card", ["THANKS FOR WATCHING", "Like · Share · Subscribe"], { transition: "dip-black" }),
    sc(4, "radial-spot", "youtube-intro", ["", "SUBSCRIBE"]),
  ], { music: "music-corporate" }),
  V("yt-outro-cards", "End Screen Cards", "YouTube Outro", "16:9", [
    sc(6, "aurora", "quote", ["See you in the next video!", "— Your Channel"]),
  ], { music: "music-ambient" }),
  V("tiktok-hook", "Hook & Reveal", "TikTok Video", "9:16", [
    sc(1.5, "anim-candy", "viral-subtitle", ["wait for it..."], { transition: "social-zoom" }),
    sc(3, "soft-placeholder", "tiktok-captions", ["THIS CHANGED EVERYTHING"], { mediaSlot: true, transition: "beat-flash" }),
    sc(3, "soft-placeholder", "emoji-pop", ["so good 🔥🔥"], { mediaSlot: true }),
  ], { music: "music-electronic", sfxOnTransitions: "whoosh-1" }),
  V("tiktok-story", "Storytime", "TikTok Video", "9:16", [
    sc(3, "grad-purple", "bold-dynamic", ["STORY\nTIME"], { transition: "glitch-pop" }),
    sc(4, "soft-placeholder", "podcast-captions", ["So this is what happened"], { mediaSlot: true }),
  ], { music: "music-lofi" }),
  V("reels-aesthetic", "Aesthetic Reel", "Instagram Reels", "9:16", [
    sc(2.5, "blobs-soft", "reels-title", ["Day in my life"], { transition: "blur-dissolve" }),
    sc(2.5, "soft-placeholder", undefined, undefined, { mediaSlot: true, transition: "light-leak", effects: ["faded-film"] }),
    sc(2.5, "soft-placeholder", undefined, undefined, { mediaSlot: true, effects: ["faded-film"] }),
  ], { music: "music-lofi", colorPreset: "pastel" }),
  V("reels-promo", "Reel Promo", "Instagram Reels", "4:5", [
    sc(2, "solid-ember", "kinetic-scale", ["SALE"], { transition: "punch-zoom" }),
    sc(3, "grad-sunset", "gradient-headline", ["50% OFF"], { transition: "fast-swipe" }),
    sc(2, "radial-warm", "end-card", ["SHOP NOW", "Link in bio"]),
  ], { music: "music-happy", sfxOnTransitions: "whoosh-1" }),
  V("trailer-epic", "Epic Trailer", "Cinematic Trailer", "16:9", [
    sc(3, "noise-film", "trailer-flash", ["THIS SUMMER", "PREPARE YOURSELF"], { transition: "dip-black", effects: ["film-grain"] }),
    sc(4, "radial-spot", "epic-title", ["LEGENDS RISE"], { transition: "film-burn", effects: ["letterbox"] }),
    sc(4, "grad-night", "cinematic-title", ["THE LAST HORIZON", "COMING SOON"], { effects: ["letterbox"] }),
  ], { music: "music-epic", sfxOnTransitions: "hit-1", colorPreset: "teal-orange" }),
  V("trailer-mystery", "Mystery Teaser", "Cinematic Trailer", "16:9", [
    sc(4, "horror-fog", "dramatic-reveal", ["NOTHING WILL EVER BE THE SAME"], { transition: "film-flash", effects: ["vignette"] }),
    sc(4, "radial-spot", "movie-opening", ["A film by", "YOUR NAME"]),
  ], { music: "music-suspense", sfxOnTransitions: "hit-2" }),
  V("doc-opener", "Documentary Opener", "Documentary", "16:9", [
    sc(5, "soft-placeholder", "documentary-title", ["", "The Deep Ocean", "Chapter One · The Abyss"], { mediaSlot: true, motion: "ken-burns-in", transition: "cross-dissolve" }),
    sc(5, "soft-placeholder", "lt-minimal", ["Dr. Maya Putri", "Marine Biologist"], { mediaSlot: true, motion: "pan-right" }),
  ], { music: "music-documentary", colorPreset: "doc-neutral" }),
  V("doc-chapter", "Chapter Card", "Documentary", "16:9", [
    sc(4, "grad-night", "chapter-title", ["CHAPTER 02", "THE TURNING POINT"], { transition: "dip-black" }),
    sc(5, "soft-placeholder", undefined, undefined, { mediaSlot: true, motion: "ken-burns-out" }),
  ], { music: "music-documentary" }),
  V("podcast-clip", "Podcast Clip", "Podcast", "9:16", [
    sc(8, "grad-night", "podcast-captions", ["The real question is how we get there"], { mediaSlot: true }),
  ], { music: "music-podcast" }),
  V("podcast-intro", "Podcast Intro", "Podcast", "16:9", [
    sc(3, "rings", "kinetic-tracking", ["THE DEEP TALK"], { transition: "circle-reveal" }),
    sc(4, "soft-placeholder", "lt-podcast", ["", "EP. 42 — Guest: Rina"], { mediaSlot: true }),
  ], { music: "music-podcast" }),
  V("news-breaking", "Breaking News", "News", "16:9", [
    sc(2.5, "stripes-diag", "trailer-flash", ["BREAKING", "NEWS"], { transition: "push-left" }),
    sc(6, "soft-placeholder", "lt-news", ["", "BREAKING NEWS · Your headline here"], { mediaSlot: true }),
  ], { music: "music-news", sfxOnTransitions: "whoosh-2" }),
  V("edu-explainer", "Explainer", "Educational", "16:9", [
    sc(3, "grid-tech", "corporate-title", ["", "HOW IT WORKS", "Step by step"], { transition: "slide-left" }),
    sc(4, "dots-halftone", "kinetic-word", ["first, we start with the basics"], { transition: "slide-left" }),
    sc(4, "grid-tech", "kinetic-slide", ["THEN WE BUILD ON IT"]),
  ], { music: "music-corporate", sfxOnTransitions: "ui-3" }),
  V("edu-quiz", "Quiz Countdown", "Educational", "1:1", [
    sc(3, "conic", "countdown", ["3", "2", "1"], { transition: "flash-cut" }),
    sc(4, "grad-ocean", "kinetic-letter", ["what is the answer?"]),
  ], { music: "music-happy", sfxOnTransitions: "notify-1" }),
  V("product-ad", "Product Showcase", "Product Advertisement", "16:9", [
    sc(2.5, "radial-spot", "minimal-title", ["introducing."], { transition: "zoom-in" }),
    sc(3.5, "soft-placeholder", "split-title", ["CREATE", "EVERYTHING"], { mediaSlot: true, motion: "dolly-zoom", transition: "whip-zoom" }),
    sc(3, "solid-black", "end-card", ["AVAILABLE NOW", "yourbrand.com"]),
  ], { music: "music-corporate", sfxOnTransitions: "whoosh-2", colorPreset: "crisp" }),
  V("product-flash-sale", "Flash Sale", "Product Advertisement", "9:16", [
    sc(2, "sunburst", "kinetic-pop", ["SALE"], { transition: "beat-flash" }),
    sc(3, "solid-ember", "bold-dynamic", ["UP TO\n70% OFF"], { transition: "shake" }),
    sc(2.5, "grad-sunset", "end-card", ["SHOP NOW", "Today only"]),
  ], { music: "music-action", sfxOnTransitions: "impact-1" }),
  V("medical-heart", "Medical Explainer", "Medical Education", "16:9", [
    sc(4, "medical-blue", "documentary-title", ["", "The Human Heart", "Anatomy · Function · Health"], { transition: "cross-dissolve" }),
    sc(5, "soft-placeholder", "medical-label", ["", "Left Ventricle"], { mediaSlot: true, motion: "ken-burns-in", transition: "blur-dissolve" }),
    sc(4, "medical-blue", "lt-minimal", ["Dr. Maya Putri", "Cardiologist"]),
  ], { music: "music-documentary", colorPreset: "medical-clean", sfxOnTransitions: "heartbeat-1" }),
  V("medical-tips", "Health Tips", "Medical Education", "9:16", [
    sc(3, "grad-ocean", "kinetic-word", ["3 tips for a healthy heart"], { transition: "slide-up" }),
    sc(3, "medical-blue", "kinetic-slide", ["1. MOVE EVERY DAY"], { transition: "slide-up" }),
    sc(3, "medical-blue", "kinetic-slide", ["2. SLEEP WELL"], { transition: "slide-up" }),
    sc(3, "medical-blue", "kinetic-slide", ["3. EAT REAL FOOD"]),
  ], { music: "music-corporate" }),
  V("horror-story", "Horror Story", "Horror Story", "16:9", [
    sc(5, "horror-fog", "suspense-reveal", ["Something is wrong."], { transition: "film-flash", effects: ["film-grain", "vignette"] }),
    sc(5, "noise-film", "horror-title", ["THE HOUSE"], { transition: "glitch-cinematic", effects: ["old-film"] }),
    sc(4, "solid-black", "flickering-text", ["DON'T LOOK BACK"]),
  ], { music: "music-horror", sfxOnTransitions: "horror-2", colorPreset: "horror-green" }),
  V("horror-short", "Creepy Short", "Horror Story", "9:16", [
    sc(4, "horror-fog", "haunted-text", ["they are here"], { transition: "vhs-glitch", effects: ["vhs"] }),
    sc(4, "solid-black", "blood-drip", ["RUN"]),
  ], { music: "music-horror", sfxOnTransitions: "glitch-1" }),
  V("gaming-montage", "Gaming Montage", "Gaming", "16:9", [
    sc(2.5, "grid-synth", "gaming-intro", ["LEVEL UP"], { transition: "rgb-glitch" }),
    sc(3, "soft-placeholder", "hud-typography", ["", "> TARGET ACQUIRED"], { mediaSlot: true, transition: "spin-blur" }),
    sc(3, "blobs-neon", "esports-title", ["GRAND FINALS", "TEAM ALPHA vs TEAM OMEGA"]),
  ], { music: "music-action", sfxOnTransitions: "glitch-2", colorPreset: "cyberpunk" }),
  V("gaming-neon", "Neon Stream Starting", "Gaming", "16:9", [
    sc(6, "grid-synth", "neon-title", ["STREAM STARTING"]),
  ], { music: "music-electronic" }),
  V("travel-vlog", "Travel Vlog", "Travel", "16:9", [
    sc(3, "soft-placeholder", "reels-title", ["Bali, Indonesia"], { mediaSlot: true, motion: "ken-burns-in", transition: "light-leak" }),
    sc(3, "soft-placeholder", undefined, undefined, { mediaSlot: true, motion: "pan-left", transition: "fast-swipe" }),
    sc(3, "soft-placeholder", "end-card", ["SEE YOU SOON", "@traveller"], { mediaSlot: true }),
  ], { music: "music-happy", colorPreset: "golden-hour", sfxOnTransitions: "whoosh-1" }),
  V("wedding", "Wedding Highlights", "Wedding", "16:9", [
    sc(4, "radial-warm", "quote", ["Two hearts, one love", "— Anna & David"], { transition: "cross-dissolve", effects: ["bloom"] }),
    sc(4, "soft-placeholder", undefined, undefined, { mediaSlot: true, motion: "ken-burns-in", transition: "bokeh-fade" }),
    sc(4, "radial-warm", "movie-opening", ["June 14, 2026", "ANNA & DAVID"]),
  ], { music: "music-emotional", colorPreset: "vintage-warm" }),
  V("corporate-pitch", "Company Pitch", "Corporate", "16:9", [
    sc(3.5, "grad-night", "corporate-title", ["", "QUARTERLY RESULTS", "Growth · Strategy · Vision"], { transition: "push-left" }),
    sc(4, "soft-placeholder", "modern-lower-third", ["", "", "Sarah Johnson", "Creative Director"], { mediaSlot: true, transition: "cross-dissolve" }),
    sc(3, "grad-night", "end-card", ["THANK YOU", "company.com"]),
  ], { music: "music-corporate" }),
  V("promo-event", "Event Promo", "Promotional Video", "1:1", [
    sc(2.5, "plasma", "kinetic-scale", ["LIVE"], { transition: "zoom-through" }),
    sc(3, "anim-gradient", "esports-title", ["MUSIC FEST", "AUG 20 · JAKARTA"], { transition: "film-flash" }),
    sc(2.5, "radial-spot", "end-card", ["GET TICKETS", "festival.id"]),
  ], { music: "music-electronic", sfxOnTransitions: "riser-1" }),
  V("promo-app", "App Launch", "Promotional Video", "9:16", [
    sc(2.5, "grad-purple", "gradient-headline", ["Future Ready"], { transition: "push-up" }),
    sc(3, "soft-placeholder", "kinetic-word", ["built for creators like you"], { mediaSlot: true, transition: "push-up" }),
    sc(2.5, "blobs-neon", "end-card", ["DOWNLOAD NOW", "App Store · Play Store"]),
  ], { music: "music-electronic", sfxOnTransitions: "ui-3" }),
];

export const VIDEO_TEMPLATE_MAP: Record<string, VideoTemplate> = Object.fromEntries(VIDEO_TEMPLATES.map((t) => [t.id, t]));

function generatedAsset(soundId: string): AssetRef | undefined {
  const s = GENERATED_SOUNDS.find((g) => g.id === soundId);
  if (!s) return undefined;
  return {
    id: uid("ast"), name: s.name, type: "audio", mime: "audio/wav", size: 0, duration: s.seconds, width: 0, height: 0,
    hasAudio: true, source: "generated", recipe: { soundId: s.id },
    license: {
      provider: "FALL VIDEO STUDIO", creator: "Procedurally generated", licenseType: "Generated in-app (no third-party rights)",
      sourceUrl: "", attribution: "", downloadedAt: new Date().toISOString(), commercialUse: "allowed",
    },
  };
}

/** Builds a fully editable project from a video template. */
export function buildVideoTemplate(tpl: VideoTemplate, resolution = "1080p"): Project {
  let p = createProject({ name: tpl.name, aspect: tpl.aspect, fps: tpl.fps, resolution });
  p.templateId = tpl.id;
  const [textTrack, overlayTrack, videoTrack, musicTrack, sfxTrack] = p.tracks;
  const { width, height } = p.settings;
  const clips: Record<string, Clip> = {};
  const sceneClips: Clip[] = [];
  let t = 0;
  for (const scene of tpl.scenes) {
    const bgId = scene.background === "soft-placeholder" ? "grad-night" : scene.background;
    const bg = BACKGROUND_MAP[bgId] ?? BACKGROUND_MAP["solid-black"];
    const clip = createClip({
      trackId: videoTrack.id, kind: "background", start: t, duration: scene.duration,
      name: scene.mediaSlot ? "Replace with your media" : bg.name,
      background: { preset: bg.id, ...bg.data },
      label: scene.mediaSlot ? "#ffb000" : undefined,
    });
    if (scene.motion) clip.motion = { preset: scene.motion, intensity: 1, speed: 1 };
    clip.effects = (scene.effects ?? []).map((type) => ({ id: uid("fx"), type, enabled: true, mix: 1, params: {} }));
    const cp = tpl.colorPreset ? COLOR_PRESETS.find((c) => c.id === tpl.colorPreset) : undefined;
    if (cp) clip.color = applyColorPreset(clip.color, cp);
    clips[clip.id] = clip;
    sceneClips.push(clip);
    if (scene.text && TEXT_TEMPLATE_MAP[scene.text]) {
      const tt = TEXT_TEMPLATE_MAP[scene.text];
      const built = buildTextTemplate(tt, { start: t, textTrackId: textTrack.id, shapeTrackId: overlayTrack.id, width, height, duration: scene.duration, groupId: uid("grp") });
      let li = 0;
      for (const c of built) {
        if (c.text && scene.lines) {
          const line = scene.lines[li];
          if (line !== undefined && line !== "") { c.text = { ...c.text, content: line }; c.name = line.split("\n")[0].slice(0, 40); }
          li++;
        } else if (!c.text && scene.lines) {
          li++;
        }
        clips[c.id] = c;
      }
    }
    t += scene.duration;
  }
  p = { ...p, clips };
  for (let i = 0; i < sceneClips.length - 1; i++) {
    const tr = tpl.scenes[i].transition;
    if (tr) p = setTransition(p, sceneClips[i].id, sceneClips[i + 1].id, tr, 0.6);
  }
  const total = t;
  if (tpl.music) {
    const a = generatedAsset(tpl.music);
    if (a) {
      p = { ...p, assets: { ...p.assets, [a.id]: a } };
      const m = createClip({ trackId: musicTrack.id, kind: "audio", assetId: a.id, start: 0, duration: Math.min(total, a.duration), name: a.name });
      m.audio = { ...m.audio, volume: 0.6, fadeIn: 0.5, fadeOut: 1.5 };
      p = { ...p, clips: { ...p.clips, [m.id]: m } };
    }
  }
  if (tpl.sfxOnTransitions) {
    const a = generatedAsset(tpl.sfxOnTransitions);
    if (a) {
      p = { ...p, assets: { ...p.assets, [a.id]: a } };
      let acc = 0;
      for (let i = 0; i < tpl.scenes.length - 1; i++) {
        acc += tpl.scenes[i].duration;
        if (!tpl.scenes[i].transition) continue;
        const start = Math.max(0, acc - Math.min(0.4, a.duration / 2));
        const s = createClip({ trackId: sfxTrack.id, kind: "audio", assetId: a.id, start, duration: Math.min(a.duration, total - start), name: a.name });
        s.audio = { ...s.audio, volume: 0.8 };
        p = { ...p, clips: { ...p.clips, [s.id]: s } };
      }
    }
  }
  return p;
}
