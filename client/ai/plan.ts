// AI editing plans: a local rule-based planner (works offline, English +
// Bahasa Indonesia) and the executor that turns a plan into a new project.
// The UI always previews the plan and asks for approval before committing.
import { applyTransitionToAllCuts, closeGaps, findFreeStart, insertClip, setClipSpeed, splitAt, updateClips } from "../../shared/edits";
import { type Clip, type Project, clipEnd, clipsOnTrack, createClip, isVisualTrack, projectDuration } from "../../shared/model";
import { COLOR_PRESETS, applyColorPreset } from "../../shared/presets/color-backgrounds";
import { EFFECT_MAP, defaultEffectParams } from "../../shared/presets/effects";
import { MOTION_PRESETS } from "../../shared/presets/motion";
import { TEXT_TEMPLATE_MAP, buildTextTemplate } from "../../shared/presets/text-templates";
import { TRANSITION_MAP, getTransition } from "../../shared/presets/transitions";
import { uid } from "../../shared/model";

export interface PlanOp {
  op: string;
  target: "all" | "selected" | "video" | "text" | "audio" | "first" | "last";
  args: { key: string; value: string }[];
  reason: string;
}

export interface EditPlan {
  summary: string;
  operations: PlanOp[];
  source: "ai" | "local";
}

export interface StoryScene {
  narration: string;
  onScreenText: string;
  duration: number;
  visualQuery: string;
  visualType: "video" | "image";
  textTemplate: string;
  transition: string;
  effect: string;
  sfx: string;
  motion: string;
}

export interface Storyboard {
  title: string;
  language: "id" | "en";
  music: string;
  subtitleTemplate: string;
  scenes: StoryScene[];
}

const arg = (op: PlanOp, k: string, def = ""): string => op.args.find((a) => a.key === k)?.value ?? def;
const num = (op: PlanOp, k: string, def: number): number => { const v = Number(arg(op, k)); return Number.isFinite(v) ? v : def; };
const A = (key: string, value: string | number) => ({ key, value: String(value) });

/** Compact project description sent as AI context (no media bytes). */
export function projectContext(p: Project, selection: string[]): string {
  const lines = [`name=${p.name}; ${p.settings.width}x${p.settings.height}@${p.settings.fps}; duration=${projectDuration(p).toFixed(1)}s`];
  for (const t of p.tracks) {
    const cs = clipsOnTrack(p, t.id);
    if (!cs.length) continue;
    lines.push(`track ${t.type} "${t.name}": ` + cs.slice(0, 40).map((c) => `[${c.kind}${selection.includes(c.id) ? "*" : ""} ${c.start.toFixed(1)}-${clipEnd(c).toFixed(1)} "${(c.text?.content ?? c.name).slice(0, 30)}"${c.effects.length ? ` fx:${c.effects.map((e) => e.type).join(",")}` : ""}]`).join(" "));
  }
  if (p.transitions.length) lines.push(`transitions: ${p.transitions.map((t) => t.type).join(", ")}`);
  return lines.join("\n").slice(0, 11000);
}

// ---------------------------------------------------------------------------
// Local planner
// ---------------------------------------------------------------------------

const has = (s: string, ...words: string[]) => words.some((w) => s.includes(w));

export function localPlan(prompt: string): EditPlan {
  const s = prompt.toLowerCase();
  const id = /\b(buat|tambahkan|semua|klip|lebih|warna|gelap|transisi|musik|teks|sinkronkan|seperti)\b/.test(s);
  const ops: PlanOp[] = [];
  const target: PlanOp["target"] = has(s, "selected", "terpilih", "dipilih") ? "selected" : "all";
  if (has(s, "cinematic", "sinematik", "film look")) {
    ops.push({ op: "add_effect", target, args: [A("effect", "cinematic-grade"), A("mix", 0.9)], reason: id ? "Tampilan sinematik" : "Cinematic look" });
    ops.push({ op: "add_effect", target: "all", args: [A("effect", "letterbox"), A("mix", 1)], reason: id ? "Bar sinematik 2.39:1" : "2.39:1 cinematic bars" });
  }
  if (has(s, "dark", "gelap", "dramatic", "dramatis", "moody")) ops.push({ op: "adjust_color", target, args: [A("exposure", -0.35), A("contrast", 0.3), A("saturation", -0.25), A("vignette", 0.45)], reason: id ? "Lebih gelap & dramatis" : "Darker and more dramatic" });
  if (has(s, "bright", "terang", "cerah")) ops.push({ op: "adjust_color", target, args: [A("exposure", 0.35), A("contrast", 0.05), A("saturation", 0.1)], reason: id ? "Lebih terang" : "Brighter" });
  if (has(s, "warm", "hangat")) ops.push({ op: "set_color_preset", target, args: [A("preset", "golden-hour")], reason: id ? "Nada hangat" : "Warm tones" });
  if (has(s, "cold", "dingin", "biru")) ops.push({ op: "set_color_preset", target, args: [A("preset", "cold-blue")], reason: id ? "Nada dingin" : "Cool tones" });
  if (has(s, "vintage", "retro", "jadul")) ops.push({ op: "set_color_preset", target, args: [A("preset", "vintage-warm")], reason: "Vintage" });
  if (has(s, "horror", "seram", "horor")) { ops.push({ op: "set_color_preset", target, args: [A("preset", "horror-green")], reason: "Horror grade" }); ops.push({ op: "add_effect", target, args: [A("effect", "film-grain"), A("mix", 0.8)], reason: "Grain" }); }
  if (has(s, "black and white", "hitam putih", "monochrome")) ops.push({ op: "add_effect", target, args: [A("effect", "black-white"), A("mix", 1)], reason: "Black & white" });
  if (has(s, "auto color", "warna otomatis", "koreksi warna")) ops.push({ op: "auto_color", target, args: [], reason: id ? "Koreksi warna otomatis" : "Automatic colour correction" });
  const trMatch = Object.values(TRANSITION_MAP).find((t) => s.includes(t.name.toLowerCase()));
  if (has(s, "transition", "transisi")) {
    const tr = trMatch?.id ?? (has(s, "zoom") ? "zoom-blur" : has(s, "glitch") ? "digital-glitch" : has(s, "slide", "geser") ? "push-left" : has(s, "fade", "pudar") ? "cross-dissolve" : has(s, "flash") ? "flash-cut" : "zoom-in");
    if (has(s, "beat", "ketukan", "irama")) ops.push({ op: "beat_sync_transitions", target: "video", args: [A("transition", tr)], reason: id ? "Potong & transisi mengikuti beat musik" : "Cut and transition on the music beat" });
    else ops.push({ op: "add_transition_all", target: "video", args: [A("transition", tr), A("duration", 0.6)], reason: id ? `Transisi ${getTransition(tr).name} di setiap pergantian` : `${getTransition(tr).name} on every cut` });
  } else if (has(s, "beat", "ketukan")) ops.push({ op: "beat_sync_transitions", target: "video", args: [A("transition", "flash-cut")], reason: "Beat sync" });
  if (has(s, "subtitle", "caption", "takarir", "teks otomatis")) {
    const tpl = has(s, "tiktok", "viral", "bold") ? "tiktok-captions" : has(s, "podcast") ? "podcast-captions" : "clean-subtitle";
    ops.push({ op: "add_subtitles", target: "audio", args: [A("template", tpl), A("language", has(s, "indonesia", "bahasa") || id ? "id" : "en")], reason: id ? "Subtitle otomatis" : "Automatic subtitles" });
  }
  if (has(s, "music", "musik", "lagu")) {
    const cat = has(s, "suspense", "tegang") ? "Suspense" : has(s, "horror", "horor", "seram") ? "Horror" : has(s, "epic", "epik") ? "Epic" : has(s, "happy", "ceria", "senang") ? "Happy" : has(s, "sad", "sedih") ? "Sad" : has(s, "lofi", "lo-fi") ? "Lo-Fi" : has(s, "corporate") ? "Corporate" : "Cinematic";
    ops.push({ op: "add_music", target: "audio", args: [A("category", cat), A("volume", 0.55)], reason: id ? `Musik ${cat}` : `${cat} music bed` });
  }
  if (has(s, "trailer", "opening", "pembuka")) {
    const title = prompt.match(/["“']([^"”']+)["”']/)?.[1] ?? (id ? "SEGERA HADIR" : "COMING SOON");
    ops.push({ op: "trailer_opening", target: "first", args: [A("title", title)], reason: id ? "Pembuka bergaya trailer film" : "Movie-trailer style opening" });
  }
  if (has(s, "silence", "hening", "diam", "jeda kosong")) ops.push({ op: "remove_silence", target: "audio", args: [A("threshold_db", -40)], reason: id ? "Hapus bagian hening" : "Remove silent parts" });
  if (has(s, "scene", "adegan")) ops.push({ op: "detect_scenes", target: "video", args: [], reason: id ? "Deteksi & potong per adegan" : "Detect and split scenes" });
  const speed = s.match(/(\d+(?:\.\d+)?)\s*(x|×|kali)/);
  if (speed && has(s, "speed", "cepat", "lambat", "kecepatan", "slow", "fast")) ops.push({ op: "set_speed", target, args: [A("speed", speed[1])], reason: `${speed[1]}×` });
  else if (has(s, "slow motion", "gerak lambat")) ops.push({ op: "set_speed", target, args: [A("speed", 0.5)], reason: "Slow motion" });
  if (has(s, "zoom in", "ken burns", "perbesar")) ops.push({ op: "apply_motion", target, args: [A("preset", "ken-burns-in"), A("intensity", 1)], reason: "Ken Burns" });
  if (has(s, "shake", "goyang", "guncang")) ops.push({ op: "apply_motion", target, args: [A("preset", "handheld"), A("intensity", 1)], reason: id ? "Efek kamera genggam" : "Handheld camera" });
  if (has(s, "fade", "pudar") && !has(s, "transition", "transisi")) ops.push({ op: "fade_all", target: "all", args: [A("seconds", 0.5)], reason: "Fade in/out" });
  if (has(s, "glitch") && !has(s, "transition", "transisi")) ops.push({ op: "add_effect", target, args: [A("effect", "glitch"), A("mix", 0.7)], reason: "Glitch" });
  if (has(s, "remove effect", "hapus efek")) ops.push({ op: "remove_effects", target, args: [], reason: id ? "Hapus semua efek" : "Remove all effects" });
  if (ops.length === 0) {
    const fx = Object.values(EFFECT_MAP).find((e) => s.includes(e.name.toLowerCase()));
    if (fx) ops.push({ op: "add_effect", target, args: [A("effect", fx.id), A("mix", 1)], reason: fx.name });
  }
  return {
    source: "local",
    summary: ops.length ? (id ? `Rencana ${ops.length} langkah (perencana lokal).` : `${ops.length}-step plan (local planner).`) : (id ? "Perintah tidak dikenali. Coba: \"tambahkan efek cinematic pada semua klip\"." : "I couldn't map that instruction. Try: \"add a cinematic effect to all clips\"."),
    operations: ops,
  };
}

/** Cleans an AI plan: unknown ops / ids are dropped so nothing invalid reaches the project. */
export function sanitizePlan(raw: unknown): EditPlan {
  const r = (raw ?? {}) as { summary?: unknown; operations?: unknown };
  const ops = Array.isArray(r.operations) ? r.operations : [];
  const out: PlanOp[] = [];
  for (const o of ops.slice(0, 20) as Record<string, unknown>[]) {
    const op = String(o.op ?? "");
    const args = Array.isArray(o.args) ? (o.args as Record<string, unknown>[]).map((a) => ({ key: String(a.key ?? "").slice(0, 40), value: String(a.value ?? "").slice(0, 300) })) : [];
    const plan: PlanOp = { op, target: (["all", "selected", "video", "text", "audio", "first", "last"].includes(String(o.target)) ? o.target : "all") as PlanOp["target"], args, reason: String(o.reason ?? "").slice(0, 300) };
    const a = (k: string) => args.find((x) => x.key === k)?.value ?? "";
    if (op === "add_effect" && !EFFECT_MAP[a("effect")]) continue;
    if ((op === "add_transition_all" || op === "beat_sync_transitions") && !TRANSITION_MAP[a("transition")]) continue;
    if (op === "set_color_preset" && !COLOR_PRESETS.some((c) => c.id === a("preset"))) continue;
    if (op === "apply_motion" && !MOTION_PRESETS.some((m) => m.id === a("preset"))) continue;
    out.push(plan);
  }
  return { source: "ai", summary: String(r.summary ?? "").slice(0, 600), operations: out };
}

function targets(p: Project, op: PlanOp, selection: string[]): string[] {
  const visualTracks = new Set(p.tracks.filter((t) => isVisualTrack(t.type)).map((t) => t.id));
  const all = Object.values(p.clips).sort((a, b) => a.start - b.start);
  const visual = all.filter((c) => visualTracks.has(c.trackId) && c.kind !== "adjustment");
  switch (op.target) {
    case "selected": return selection.length ? selection : visual.map((c) => c.id);
    case "video": return visual.filter((c) => c.kind === "video" || c.kind === "image" || c.kind === "background").map((c) => c.id);
    case "text": return all.filter((c) => c.kind === "text").map((c) => c.id);
    case "audio": return all.filter((c) => c.kind === "audio").map((c) => c.id);
    case "first": return visual.slice(0, 1).map((c) => c.id);
    case "last": return visual.slice(-1).map((c) => c.id);
    default: return visual.map((c) => c.id);
  }
}

/** Ops that need async engine work (audio analysis, STT, generation) are returned as follow-ups. */
export interface ApplyResult {
  project: Project;
  applied: string[];
  followUps: PlanOp[];
}

export function applyPlan(p0: Project, plan: EditPlan, selection: string[]): ApplyResult {
  let p = p0;
  const applied: string[] = [];
  const followUps: PlanOp[] = [];
  for (const op of plan.operations) {
    const ids = targets(p, op, selection);
    switch (op.op) {
      case "add_effect": {
        const pr = EFFECT_MAP[arg(op, "effect")];
        if (!pr) break;
        if (pr.id === "letterbox") {
          // Bars belong on top of everything: one adjustment layer across the timeline.
          const adj = p.tracks.find((t) => t.type === "adjustment");
          let trackId = adj?.id;
          if (!trackId) { const t = { id: uid("trk"), name: "Adjustment", type: "adjustment" as const, locked: false, hidden: false, muted: false, solo: false, volume: 1, height: 44 }; p = { ...p, tracks: [t, ...p.tracks] }; trackId = t.id; }
          const c = createClip({ trackId, kind: "adjustment", start: 0, duration: Math.max(1, projectDuration(p)), name: "Cinematic Bars" });
          c.effects = [{ id: uid("fx"), type: pr.id, enabled: true, mix: 1, params: defaultEffectParams(pr) }];
          p = insertClip(p, c);
        } else {
          p = updateClips(p, ids, (c) => ({ ...c, effects: [...c.effects, { id: uid("fx"), type: pr.id, enabled: true, mix: Math.max(0, Math.min(1, num(op, "mix", 1))), params: defaultEffectParams(pr) }] }));
        }
        applied.push(`Effect “${pr.name}” → ${pr.id === "letterbox" ? "adjustment layer" : `${ids.length} clip(s)`}`);
        break;
      }
      case "remove_effects": p = updateClips(p, ids, (c) => ({ ...c, effects: [] })); applied.push(`Removed effects from ${ids.length} clip(s)`); break;
      case "add_transition_all": {
        const tr = getTransition(arg(op, "transition", "cross-dissolve"));
        const before = p.transitions.length;
        p = applyTransitionToAllCuts(p, tr.id, Math.max(0.1, Math.min(3, num(op, "duration", tr.duration))));
        applied.push(`Transition “${tr.name}” on ${Math.max(0, p.transitions.length - before) || "existing"} cut(s)`);
        break;
      }
      case "set_color_preset": {
        const cp = COLOR_PRESETS.find((c) => c.id === arg(op, "preset"));
        if (!cp) break;
        p = updateClips(p, ids, (c) => ({ ...c, color: applyColorPreset(c.color, cp) }));
        applied.push(`Colour preset “${cp.name}” → ${ids.length} clip(s)`);
        break;
      }
      case "adjust_color": {
        const clampN = (k: string, lo: number, hi: number) => Math.max(lo, Math.min(hi, num(op, k, 0)));
        p = updateClips(p, ids, (c) => ({ ...c, color: { ...c.color, exposure: c.color.exposure + clampN("exposure", -2, 2), contrast: Math.max(-1, Math.min(1, c.color.contrast + clampN("contrast", -1, 1))), saturation: Math.max(-1, Math.min(1, c.color.saturation + clampN("saturation", -1, 1))), temperature: Math.max(-1, Math.min(1, c.color.temperature + clampN("temperature", -1, 1))), vignette: Math.max(c.color.vignette, clampN("vignette", 0, 1)) } }));
        applied.push(`Colour adjustment → ${ids.length} clip(s)`);
        break;
      }
      case "set_speed": {
        const sp = Math.max(0.25, Math.min(4, num(op, "speed", 1)));
        for (const id of ids) { const c = p.clips[id]; if (c && (c.kind === "video" || c.kind === "audio")) p = setClipSpeed(p, id, sp, p.assets[c.assetId ?? ""]?.duration ?? 0); }
        applied.push(`Speed ${sp}× → ${ids.length} clip(s)`);
        break;
      }
      case "apply_motion": {
        const m = MOTION_PRESETS.find((x) => x.id === arg(op, "preset"));
        if (!m) break;
        p = updateClips(p, ids, (c) => ({ ...c, motion: { preset: m.id, intensity: Math.max(0, Math.min(2, num(op, "intensity", 1))), speed: 1 } }));
        applied.push(`Motion “${m.name}” → ${ids.length} clip(s)`);
        break;
      }
      case "fade_all": {
        const s = Math.max(0.1, Math.min(3, num(op, "seconds", 0.5)));
        p = updateClips(p, ids, (c) => ({ ...c, fadeIn: Math.min(s, c.duration / 3), fadeOut: Math.min(s, c.duration / 3) }));
        applied.push(`Fades of ${s}s on ${ids.length} clip(s)`);
        break;
      }
      case "set_volume": p = updateClips(p, targets(p, { ...op, target: "audio" }, selection), (c) => ({ ...c, audio: { ...c.audio, volume: Math.max(0, Math.min(2, num(op, "volume", 1))) } })); applied.push("Volume adjusted"); break;
      case "add_text": {
        const tpl = TEXT_TEMPLATE_MAP[arg(op, "template", "minimal-title")] ?? TEXT_TEMPLATE_MAP["minimal-title"];
        const textT = p.tracks.find((t) => t.type === "text")?.id;
        const ovT = p.tracks.find((t) => t.type === "overlay")?.id ?? textT;
        if (!textT || !ovT) break;
        const start = Math.max(0, num(op, "start", 0));
        const clips = buildTextTemplate(tpl, { start, textTrackId: textT, shapeTrackId: ovT, width: p.settings.width, height: p.settings.height, duration: Math.max(1, num(op, "duration", tpl.duration)), groupId: uid("grp") });
        const firstText = clips.find((c) => c.text);
        if (firstText?.text) firstText.text = { ...firstText.text, content: arg(op, "text", firstText.text.content) };
        for (const c of clips) p = insertClip(p, { ...c, start: findFreeStart(p, c.trackId, c.start, c.duration) });
        applied.push(`Text “${arg(op, "text").slice(0, 30)}”`);
        break;
      }
      case "trailer_opening": {
        const tpl = TEXT_TEMPLATE_MAP["trailer-flash"];
        const textT = p.tracks.find((t) => t.type === "text")?.id;
        const ovT = p.tracks.find((t) => t.type === "overlay")?.id ?? textT;
        if (!textT || !ovT) break;
        const clips = buildTextTemplate(tpl, { start: 0, textTrackId: textT, shapeTrackId: ovT, width: p.settings.width, height: p.settings.height, duration: 4, groupId: uid("grp") });
        const title = arg(op, "title", "COMING SOON");
        const last = clips.filter((c) => c.text).pop();
        if (last?.text) last.text = { ...last.text, content: title };
        for (const c of clips) p = insertClip(p, { ...c, start: findFreeStart(p, c.trackId, c.start, c.duration) });
        const visual = targets(p, { ...op, target: "video" }, selection);
        p = updateClips(p, visual.slice(0, 2), (c) => ({ ...c, color: applyColorPreset(c.color, COLOR_PRESETS.find((x) => x.id === "blockbuster")!), fadeIn: Math.max(c.fadeIn, 0.6) }));
        applied.push(`Trailer opening “${title}”`);
        followUps.push({ op: "add_sfx", target: "audio", args: [A("category", "Cinematic Hit"), A("at", 0)], reason: "Opening hit" });
        break;
      }
      case "detect_scenes":
      case "remove_silence":
      case "beat_sync_transitions":
      case "add_music":
      case "add_sfx":
      case "add_subtitles":
      case "auto_color":
        followUps.push(op);
        applied.push(`${op.op.replace(/_/g, " ")} (runs after approval)`);
        break;
      default:
        break;
    }
  }
  return { project: p, applied, followUps };
}

/** Removes silent ranges (timeline seconds) from the given clips and closes the gaps. */
export function cutRanges(p: Project, trackId: string, ranges: { start: number; end: number }[]): Project {
  let next = p;
  const sorted = [...ranges].sort((a, b) => b.start - a.start);
  for (const r of sorted) {
    next = splitAt(next, r.end);
    next = splitAt(next, r.start);
    const victims = clipsOnTrack(next, trackId).filter((c) => c.start >= r.start - 1e-3 && clipEnd(c) <= r.end + 1e-3);
    const clips = { ...next.clips };
    for (const v of victims) delete clips[v.id];
    next = { ...next, clips };
  }
  return closeGaps(next, trackId);
}

/** Simple local storyboard: splits a script into sentences → timed scenes. */
export function localStoryboard(text: string, opts: { language: "id" | "en"; targetSeconds?: number; mood?: string }): Storyboard {
  const sentences = text.replace(/\s+/g, " ").split(/(?<=[.!?…])\s+|\n+/).map((s) => s.trim()).filter((s) => s.length > 1);
  const parts = sentences.length ? sentences : [text.trim() || "FALL VIDEO STUDIO"];
  const words = (s: string) => s.split(/\s+/).filter(Boolean).length;
  let durations = parts.map((s) => Math.max(2, words(s) / 2.6));
  if (opts.targetSeconds) { const total = durations.reduce((a, b) => a + b, 0); durations = durations.map((d) => Math.max(2, (d / total) * opts.targetSeconds!)); }
  const stop = new Set(["the", "a", "an", "and", "of", "to", "in", "is", "are", "dan", "yang", "di", "ke", "dari", "ini", "itu", "adalah", "untuk", "dengan", "kita", "akan", "pada"]);
  const moodText = (opts.mood ?? text).toLowerCase();
  const music = /horor|horror|seram/.test(moodText) ? "Horror" : /suspense|tegang|misteri/.test(moodText) ? "Suspense" : /epic|epik/.test(moodText) ? "Epic" : /medis|medical|jantung|heart|health|kesehatan/.test(moodText) ? "Documentary" : /happy|ceria/.test(moodText) ? "Happy" : "Cinematic";
  const transitions = ["cross-dissolve", "zoom-blur", "push-left", "blur-dissolve", "light-leak"];
  return {
    title: parts[0].slice(0, 60),
    language: opts.language,
    music,
    subtitleTemplate: "clean-subtitle",
    scenes: parts.map((s, i) => {
      const kw = s.toLowerCase().replace(/[^\p{L}\p{N}\s]/gu, "").split(/\s+/).filter((w) => w.length > 3 && !stop.has(w)).slice(0, 3).join(" ");
      return {
        narration: s, onScreenText: i === 0 ? parts[0].slice(0, 50) : "", duration: Math.round(durations[i] * 10) / 10, visualQuery: kw || "abstract background",
        visualType: "video", textTemplate: i === 0 ? "cinematic-title" : "", transition: i < parts.length - 1 ? transitions[i % transitions.length] : "",
        effect: music === "Horror" ? "film-grain" : "", sfx: i === 0 ? "Cinematic Hit" : i % 3 === 0 ? "Whoosh" : "", motion: i % 2 === 0 ? "ken-burns-in" : "pan-right",
      };
    }),
  };
}

export function sanitizeStoryboard(raw: unknown, fallbackLang: "id" | "en"): Storyboard {
  const r = (raw ?? {}) as Record<string, unknown>;
  const scenes = Array.isArray(r.scenes) ? (r.scenes as Record<string, unknown>[]).slice(0, 60) : [];
  return {
    title: String(r.title ?? "Untitled").slice(0, 100),
    language: r.language === "id" ? "id" : r.language === "en" ? "en" : fallbackLang,
    music: String(r.music ?? "Cinematic"),
    subtitleTemplate: TEXT_TEMPLATE_MAP[String(r.subtitleTemplate)] ? String(r.subtitleTemplate) : "clean-subtitle",
    scenes: scenes.map((s) => ({
      narration: String(s.narration ?? "").slice(0, 600), onScreenText: String(s.onScreenText ?? "").slice(0, 120),
      duration: Math.max(1.5, Math.min(30, Number(s.duration) || 3)), visualQuery: String(s.visualQuery ?? "").slice(0, 80) || "abstract background",
      visualType: s.visualType === "image" ? "image" : "video",
      textTemplate: TEXT_TEMPLATE_MAP[String(s.textTemplate)] ? String(s.textTemplate) : "",
      transition: TRANSITION_MAP[String(s.transition)] ? String(s.transition) : "",
      effect: EFFECT_MAP[String(s.effect)] ? String(s.effect) : "",
      sfx: String(s.sfx ?? "").slice(0, 40), motion: MOTION_PRESETS.some((m) => m.id === s.motion) ? String(s.motion) : "",
    })),
  };
}

