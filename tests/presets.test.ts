import { test } from "node:test";
import assert from "node:assert/strict";
import { TRANSITIONS } from "../shared/presets/transitions";
import { EFFECTS } from "../shared/presets/effects";
import { TEXT_ANIMATIONS } from "../shared/presets/text-animations";
import { TEXT_TEMPLATES, buildTextTemplate } from "../shared/presets/text-templates";
import { MOTION_PRESETS, motionAt, bakeMotion } from "../shared/presets/motion";
import { AUDIO_EFFECTS, GENERATED_SOUNDS } from "../shared/presets/audio";
import { VIDEO_TEMPLATES, buildVideoTemplate } from "../shared/presets/video-templates";
import { COLOR_PRESETS, BACKGROUNDS } from "../shared/presets/color-backgrounds";
import { validateProject } from "../shared/validate";
import { createClip } from "../shared/model";

const unique = (ids: string[]) => new Set(ids).size === ids.length;

test("preset counts meet the product minimums", () => {
  assert.ok(TRANSITIONS.length >= 100, `transitions ${TRANSITIONS.length}`);
  assert.ok(EFFECTS.length >= 100, `effects ${EFFECTS.length}`);
  assert.ok(TEXT_ANIMATIONS.length >= 80, `text animations ${TEXT_ANIMATIONS.length}`);
  assert.ok(TEXT_TEMPLATES.length >= 50, `text templates ${TEXT_TEMPLATES.length}`);
  assert.ok(MOTION_PRESETS.length >= 50, `motion ${MOTION_PRESETS.length}`);
  assert.ok(AUDIO_EFFECTS.length >= 40, `audio fx ${AUDIO_EFFECTS.length}`);
  assert.ok(VIDEO_TEMPLATES.length >= 30, `video templates ${VIDEO_TEMPLATES.length}`);
  assert.ok(COLOR_PRESETS.length >= 30, `color ${COLOR_PRESETS.length}`);
  assert.ok(BACKGROUNDS.length >= 30, `backgrounds ${BACKGROUNDS.length}`);
});

test("preset ids are unique", () => {
  for (const list of [TRANSITIONS, EFFECTS, TEXT_ANIMATIONS, TEXT_TEMPLATES, MOTION_PRESETS, AUDIO_EFFECTS, VIDEO_TEMPLATES, COLOR_PRESETS, BACKGROUNDS, GENERATED_SOUNDS]) {
    assert.ok(unique(list.map((x) => x.id)), "duplicate id");
  }
});

test("text templates reference existing text animations", () => {
  const ids = new Set(TEXT_ANIMATIONS.map((a) => a.id));
  for (const t of TEXT_TEMPLATES) for (const l of t.layers) for (const a of [l.animIn, l.animOut, l.animLoop]) if (a) assert.ok(ids.has(a), `${t.id} uses missing anim ${a}`);
});

test("text templates build clips", () => {
  for (const t of TEXT_TEMPLATES) {
    const clips = buildTextTemplate(t, { start: 0, textTrackId: "trk_a", shapeTrackId: "trk_b", width: 1920, height: 1080 });
    assert.equal(clips.length, t.layers.length);
  }
});

test("every video template builds a valid project", () => {
  const fx = new Set(EFFECTS.map((e) => e.id));
  const tr = new Set(TRANSITIONS.map((e) => e.id));
  for (const tpl of VIDEO_TEMPLATES) {
    for (const s of tpl.scenes) {
      for (const e of s.effects ?? []) assert.ok(fx.has(e), `${tpl.id} effect ${e}`);
      if (s.transition) assert.ok(tr.has(s.transition), `${tpl.id} transition ${s.transition}`);
    }
    const p = buildVideoTemplate(tpl);
    const v = validateProject(JSON.parse(JSON.stringify(p)));
    assert.ok(Object.keys(v.clips).length >= tpl.scenes.length);
    assert.equal(v.transitions.length, p.transitions.length, tpl.id);
  }
});

test("motion presets produce finite values and bake", () => {
  for (const m of MOTION_PRESETS) {
    const clip = createClip({ trackId: "trk_a", kind: "image", start: 0, duration: 3, motion: { preset: m.id, intensity: 1, speed: 1 } });
    for (const t of [0, 0.1, 0.5, 1.5, 2.9, 3]) {
      const d = motionAt(clip, t);
      for (const v of Object.values(d)) assert.ok(Number.isFinite(v), `${m.id} at ${t}`);
    }
    bakeMotion(clip, 1080, 30);
  }
});
