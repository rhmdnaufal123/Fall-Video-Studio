// Browser self-test: compiles every shader and renders every effect/transition/background preset.
import { Renderer } from "../client/engine/renderer";
import { MediaManager } from "../client/engine/media";
import { createClip, createProject, createTextData } from "../shared/model";
import { EFFECTS } from "../shared/presets/effects";
import { TRANSITIONS } from "../shared/presets/transitions";
import { BACKGROUNDS } from "../shared/presets/color-backgrounds";
import { TEXT_ANIMATIONS } from "../shared/presets/text-animations";
import { setTransition, insertClip } from "../shared/edits";

function readCenter(canvas: HTMLCanvasElement): number[] {
  const c2 = document.createElement("canvas");
  c2.width = canvas.width; c2.height = canvas.height;
  const ctx = c2.getContext("2d")!;
  ctx.drawImage(canvas, 0, 0);
  const d = ctx.getImageData(Math.floor(canvas.width / 2), Math.floor(canvas.height / 2), 1, 1).data;
  return [d[0], d[1], d[2]];
}

(window as unknown as { runSelfTest: () => unknown }).runSelfTest = () => {
  const canvas = document.createElement("canvas");
  document.body.appendChild(canvas);
  const media = new MediaManager();
  const r = new Renderer(canvas, media);
  const errors: string[] = r.compileAll();
  const glErr = () => { const e = r.gpu.gl.getError(); return e === 0 ? null : e; };
  let p = createProject({ resolution: "480p" });
  const video = p.tracks.find((t) => t.type === "video")!;
  const text = p.tracks.find((t) => t.type === "text")!;
  const a = createClip({ trackId: video.id, kind: "background", start: 0, duration: 2, background: { preset: "grad-sunset", ...BACKGROUNDS[3].data } });
  const b = createClip({ trackId: video.id, kind: "background", start: 2, duration: 2, background: { preset: "solid-white", ...BACKGROUNDS[1].data } });
  p = insertClip(insertClip(p, a), b);
  const results: Record<string, number[]> = {};
  for (const tr of TRANSITIONS) {
    const q = setTransition(p, a.id, b.id, tr.id, 1, tr.params);
    try { r.render(q, 2.0, 1); const e = glErr(); if (e) errors.push(`transition ${tr.id}: GL error ${e}`); } catch (e) { errors.push(`transition ${tr.id}: ${e}`); }
  }
  for (const fx of EFFECTS) {
    const q = { ...p, clips: { ...p.clips, [a.id]: { ...a, effects: [{ id: "fx_1", type: fx.id, enabled: true, mix: 1, params: {} }] } } };
    try { r.render(q, 1.0, 1); const e = glErr(); if (e) errors.push(`effect ${fx.id}: GL error ${e}`); results[fx.id] = readCenter(canvas); } catch (e) { errors.push(`effect ${fx.id}: ${e}`); }
  }
  for (const bg of BACKGROUNDS) {
    const q = { ...p, clips: { ...p.clips, [a.id]: { ...a, background: { preset: bg.id, ...bg.data } } } };
    try { r.render(q, 1.0, 1); const e = glErr(); if (e) errors.push(`bg ${bg.id}: GL error ${e}`); } catch (e) { errors.push(`bg ${bg.id}: ${e}`); }
  }
  for (const an of TEXT_ANIMATIONS) {
    const td = createTextData("Hello World test");
    if (an.kind === "out") td.animOut.preset = an.id; else if (an.kind === "loop") td.animLoop.preset = an.id; else td.animIn.preset = an.id;
    const tc = createClip({ trackId: text.id, kind: "text", start: 0, duration: 3, text: td });
    const q = { ...p, clips: { ...p.clips, [tc.id]: tc } };
    for (const t of [0.05, 0.3, 1.5, 2.8]) {
      try { r.render(q, t, 1); } catch (e) { errors.push(`text ${an.id} @${t}: ${e}`); }
    }
  }
  // Blend modes + grade + mask + chroma sanity.
  r.render(p, 1, 1);
  const plain = readCenter(canvas);
  return { errors, plain, sample: results["invert"], count: { tr: TRANSITIONS.length, fx: EFFECTS.length } };
};
