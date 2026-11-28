// Renders preset thumbnails and hover previews with the real compositor, so
// what a card shows is exactly what the preset does.
import { insertClip, setTransition } from "../../shared/edits";
import { type Project, createClip, createProject, createTextData } from "../../shared/model";
import { BACKGROUND_MAP } from "../../shared/presets/color-backgrounds";
import { EFFECT_MAP, defaultEffectParams } from "../../shared/presets/effects";
import { COLOR_PRESETS, applyColorPreset } from "../../shared/presets/color-backgrounds";
import { TEXT_TEMPLATE_MAP, buildTextTemplate } from "../../shared/presets/text-templates";
import { getTransition } from "../../shared/presets/transitions";
import { VIDEO_TEMPLATE_MAP, buildVideoTemplate } from "../../shared/presets/video-templates";
import { TEXT_ANIM_MAP } from "../../shared/presets/text-animations";
import { MediaManager } from "../engine/media";
import { Renderer } from "../engine/renderer";

let renderer: Renderer | null = null;
const cache = new Map<string, string>();
const queue: { key: string; build: () => { p: Project; t: number }; resolve: (u: string) => void }[] = [];
let running = false;

function getRenderer(): Renderer {
  if (!renderer) renderer = new Renderer(document.createElement("canvas"), new MediaManager());
  return renderer;
}

const W = 1920, H = 1080, SCALE = 0.1;

function base(): Project {
  return createProject({ resolution: "1080p", aspect: "16:9" });
}

function twoScenes(): { p: Project; a: string; b: string } {
  let p = base();
  const v = p.tracks.find((t) => t.type === "video")!;
  const g1 = BACKGROUND_MAP["grad-sunset"], g2 = BACKGROUND_MAP["grad-ocean"];
  const a = createClip({ trackId: v.id, kind: "background", start: 0, duration: 2, background: { preset: g1.id, ...g1.data } });
  const b = createClip({ trackId: v.id, kind: "background", start: 2, duration: 2, background: { preset: "hex", ...BACKGROUND_MAP["hex"].data, color1: "#7fd8ff", color2: "#0d2a4a" } });
  const tt = p.tracks.find((t) => t.type === "text")!;
  const label = createClip({ trackId: tt.id, kind: "text", start: 0, duration: 4, text: createTextData("A  B", { fontSize: 260, fontWeight: 900, letterSpacing: 140 }) });
  p = insertClip(insertClip(insertClip(p, a), b), label);
  void g2;
  return { p, a: a.id, b: b.id };
}

export function transitionScene(id: string): { p: Project; dur: number } {
  const { p, a, b } = twoScenes();
  const pr = getTransition(id);
  return { p: setTransition(p, a, b, pr.id, 1.6, pr.params), dur: 1.6 };
}

function effectScene(id: string): Project {
  let p = base();
  const v = p.tracks.find((t) => t.type === "video")!;
  const bg = BACKGROUND_MAP["anim-candy"];
  const c = createClip({ trackId: v.id, kind: "background", start: 0, duration: 4, background: { preset: bg.id, ...bg.data } });
  const pr = EFFECT_MAP[id];
  if (pr) c.effects = [{ id: "fx_t", type: id, enabled: true, mix: 1, params: defaultEffectParams(pr) }];
  const tt = p.tracks.find((t) => t.type === "text")!;
  const label = createClip({ trackId: tt.id, kind: "text", start: 0, duration: 4, text: createTextData("FALL", { fontSize: 300, fontWeight: 900 }) });
  label.effects = c.effects;
  p = insertClip(insertClip(p, c), label);
  return p;
}

function textTemplateScene(id: string): Project {
  let p = base();
  const tpl = TEXT_TEMPLATE_MAP[id];
  const v = p.tracks.find((t) => t.type === "video")!;
  const bg = createClip({ trackId: v.id, kind: "background", start: 0, duration: tpl.duration, background: { preset: "radial-spot", ...BACKGROUND_MAP["radial-spot"].data } });
  p = insertClip(p, bg);
  const textT = p.tracks.find((t) => t.type === "text")!.id;
  const overlayT = p.tracks.find((t) => t.type === "overlay")!.id;
  for (const c of buildTextTemplate(tpl, { start: 0, textTrackId: textT, shapeTrackId: overlayT, width: W, height: H })) p = insertClip(p, c);
  return p;
}

function textAnimScene(id: string): Project {
  let p = base();
  const v = p.tracks.find((t) => t.type === "video")!;
  p = insertClip(p, createClip({ trackId: v.id, kind: "background", start: 0, duration: 3, background: { preset: "radial-spot", ...BACKGROUND_MAP["radial-spot"].data } }));
  const td = createTextData("Text Motion", { fontSize: 200, fontWeight: 800 });
  const a = TEXT_ANIM_MAP[id];
  if (a?.kind === "loop") td.animLoop.preset = id; else if (a?.kind === "out") td.animOut.preset = id; else td.animIn.preset = id;
  td.animIn.duration = 1; td.animOut.duration = 1;
  p = insertClip(p, createClip({ trackId: p.tracks.find((t) => t.type === "text")!.id, kind: "text", start: 0, duration: 3, text: td }));
  return p;
}

function bgScene(id: string): Project {
  const p = base();
  const v = p.tracks.find((t) => t.type === "video")!;
  const b = BACKGROUND_MAP[id];
  return insertClip(p, createClip({ trackId: v.id, kind: "background", start: 0, duration: 4, background: { preset: b.id, ...b.data } }));
}

function colorScene(id: string): Project {
  const p = effectScene("");
  const preset = COLOR_PRESETS.find((c) => c.id === id);
  if (!preset) return p;
  const clips = { ...p.clips };
  for (const c of Object.values(clips)) clips[c.id] = { ...c, effects: [], color: applyColorPreset(c.color, preset) };
  return { ...p, clips };
}

export function sceneFor(kind: string, id: string): { p: Project; t: number; loop: number } {
  switch (kind) {
    case "transition": { const s = transitionScene(id); return { p: s.p, t: 2, loop: 4 }; }
    case "effect": return { p: effectScene(id), t: 1.2, loop: 4 };
    case "text": return { p: textTemplateScene(id), t: TEXT_TEMPLATE_MAP[id].duration * 0.45, loop: TEXT_TEMPLATE_MAP[id].duration };
    case "textanim": { const a = TEXT_ANIM_MAP[id]; return { p: textAnimScene(id), t: a?.kind === "out" ? 2.6 : a?.kind === "loop" ? 1.4 : 0.35, loop: 3 }; }
    case "bg": return { p: bgScene(id), t: 1.5, loop: 4 };
    case "color": return { p: colorScene(id), t: 1, loop: 4 };
    case "template": { const p = buildVideoTemplate(VIDEO_TEMPLATE_MAP[id], "1080p"); return { p, t: 1.2, loop: Math.min(8, p.tracks.length ? Object.values(p.clips).reduce((m, c) => Math.max(m, c.start + c.duration), 0) : 4) }; }
    default: return { p: base(), t: 0, loop: 1 };
  }
}

async function pump() {
  if (running) return;
  running = true;
  while (queue.length) {
    const job = queue.shift()!;
    if (cache.has(job.key)) { job.resolve(cache.get(job.key)!); continue; }
    try {
      const r = getRenderer();
      const { p, t } = job.build();
      const scale = p.settings.width >= p.settings.height ? SCALE : SCALE * 1.6;
      r.render(p, t, scale);
      const url = (r.canvas as HTMLCanvasElement).toDataURL("image/jpeg", 0.75);
      cache.set(job.key, url);
      job.resolve(url);
    } catch {
      job.resolve("");
    }
    await new Promise((res) => setTimeout(res, 0));
  }
  running = false;
}

export function thumb(kind: string, id: string): Promise<string> {
  const key = `${kind}:${id}`;
  const hit = cache.get(key);
  if (hit !== undefined) return Promise.resolve(hit);
  return new Promise((resolve) => {
    queue.push({ key, build: () => sceneFor(kind, id), resolve });
    void pump();
  });
}

/** Animated hover preview drawn into a card canvas. Returns a stop function. */
export function playPreview(kind: string, id: string, target: HTMLCanvasElement): () => void {
  const r = getRenderer();
  const { p, loop } = sceneFor(kind, id);
  const start = performance.now();
  let raf = 0;
  const ctx = target.getContext("2d")!;
  const frame = () => {
    const t = ((performance.now() - start) / 1000) % loop;
    try {
      r.render(p, t, p.settings.width >= p.settings.height ? SCALE : SCALE * 1.6);
      target.width = (r.canvas as HTMLCanvasElement).width;
      target.height = (r.canvas as HTMLCanvasElement).height;
      ctx.drawImage(r.canvas as HTMLCanvasElement, 0, 0);
    } catch { /* ignore */ }
    raf = requestAnimationFrame(frame);
  };
  raf = requestAnimationFrame(frame);
  return () => cancelAnimationFrame(raf);
}
