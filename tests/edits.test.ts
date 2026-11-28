import { test } from "node:test";
import assert from "node:assert/strict";
import { createClip, createProject, projectDuration } from "../shared/model";
import { insertClip, splitClip, trimClip, rippleDelete, moveClips, setTransition, duplicateClips, freezeFrame, setClipSpeed, snapTime, groupClips, expandGroups, makeCompound, breakCompound } from "../shared/edits";
import { evalKeyframes, ease } from "../shared/animation";
import { parseSubtitles, toSRT, toVTT, estimateWordTimings, wordsToCues } from "../shared/subtitles";
import { validateProject, ValidationError } from "../shared/validate";

function setup() {
  let p = createProject();
  const v = p.tracks.find((t) => t.type === "video")!;
  const a = createClip({ trackId: v.id, kind: "video", assetId: "ast_x", start: 0, duration: 4 });
  const b = createClip({ trackId: v.id, kind: "video", assetId: "ast_x", start: 4, duration: 3 });
  p = insertClip(insertClip(p, a), b);
  return { p, v, a, b };
}

test("split keeps total duration and source continuity", () => {
  const { p, a } = setup();
  const { project, rightId } = splitClip(p, a.id, 1.5);
  assert.ok(rightId);
  assert.equal(project.clips[a.id].duration, 1.5);
  assert.equal(project.clips[rightId!].start, 1.5);
  assert.equal(project.clips[rightId!].sourceIn, 1.5);
  assert.equal(projectDuration(project), 7);
});

test("trim respects source bounds", () => {
  const { p, a } = setup();
  const t = trimClip(p, a.id, "end", 10, 5);
  assert.equal(t.clips[a.id].duration, 5);
  const s = trimClip(p, a.id, "start", 1, 5);
  assert.equal(s.clips[a.id].start, 1);
  assert.equal(s.clips[a.id].sourceIn, 1);
});

test("ripple delete closes gap", () => {
  const { p, a, b } = setup();
  const r = rippleDelete(p, [a.id]);
  assert.equal(r.clips[b.id].start, 0);
  assert.equal(r.clips[a.id], undefined);
});

test("move rejects collisions", () => {
  const { p, a } = setup();
  const m = moveClips(p, [a.id], 2);
  assert.equal(m.clips[a.id].start, 0);
});

test("transition is stored and clamped", () => {
  const { p, a, b } = setup();
  const t = setTransition(p, a.id, b.id, "cross-dissolve", 10);
  assert.equal(t.transitions.length, 1);
  assert.ok(t.transitions[0].duration <= 3);
});

test("duplicate, freeze, speed, snap, groups, compound", () => {
  const { p, a, b } = setup();
  const d = duplicateClips(p, [a.id]);
  assert.equal(Object.keys(d.project.clips).length, 3);
  const f = freezeFrame(p, a.id, 2, 1, 10);
  assert.ok(f.freezeId);
  assert.equal(projectDuration(f.project), 8);
  const s = setClipSpeed(p, a.id, 2, 10);
  assert.equal(s.clips[a.id].duration, 2);
  assert.equal(snapTime(p, 3.97, 0, 0.1), 4);
  const g = groupClips(p, [a.id, b.id]);
  assert.equal(expandGroups(g, [a.id]).length, 2);
  const c = makeCompound(p, [a.id, b.id]);
  assert.ok(c.compoundId);
  const back = breakCompound(c.project, c.compoundId!);
  assert.equal(Object.keys(back.clips).length, 2);
});

test("keyframes and easing", () => {
  const k = [{ t: 0, v: 0, ease: "linear" as const }, { t: 1, v: 10, ease: "linear" as const }];
  assert.equal(evalKeyframes(k, 0.5), 5);
  assert.equal(evalKeyframes(k, 2), 10);
  assert.ok(Math.abs(ease("bezier", 0.5, [0.42, 0, 0.58, 1]) - 0.5) < 1e-3);
});

test("SRT and VTT round trip", () => {
  const srt = "1\n00:00:01,000 --> 00:00:02,500\nHello <i>world</i>\n\n2\n00:00:03,000 --> 00:00:04,000\nSecond line\n";
  const cues = parseSubtitles(srt);
  assert.equal(cues.length, 2);
  assert.equal(cues[0].text, "Hello world");
  assert.deepEqual(parseSubtitles(toVTT(cues)).map((c) => c.start), [1, 3]);
  assert.match(toSRT(cues), /00:00:02,500/);
  const words = estimateWordTimings("halo apa kabar semuanya", 0, 2);
  assert.equal(words.length, 4);
  assert.equal(wordsToCues(words, 2).length, 2);
  assert.throws(() => parseSubtitles("garbage"));
});

test("validation sanitises and rejects bad input", () => {
  const { p } = setup();
  const raw = JSON.parse(JSON.stringify(p));
  const first = Object.values(raw.clips)[0] as Record<string, unknown>;
  first.blend = "javascript:alert(1)";
  (first.transform as Record<string, unknown>).opacity = 99;
  const v = validateProject(raw);
  const c = Object.values(v.clips)[0];
  assert.equal(c.blend, "normal");
  assert.equal(c.transform.opacity, 1);
  assert.throws(() => validateProject({ format: "nope" }), ValidationError);
  raw.settings.background = "url(javascript:x)";
  assert.equal(validateProject(raw).settings.background, "#000000");
});
