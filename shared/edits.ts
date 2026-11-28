// Pure, immutable editing operations on a Project.
// Every function returns a new Project; inputs are never mutated.
import { sortKeyframes } from "./animation";
import {
  type AssetRef, type Clip, type Project, type Track, type TrackType, type TransitionInstance,
  clipEnd, clipsOnTrack, createClip, createTrack, deepClone, defaultTransitionParams, isVisualTrack, snapToFrame, uid,
} from "./model";

export const MIN_CLIP_DURATION = 1 / 30;

function touch(p: Project): Project {
  return { ...p, updatedAt: new Date().toISOString() };
}

export function withClips(p: Project, clips: Record<string, Clip>): Project {
  return touch({ ...p, clips });
}

export function updateClip(p: Project, id: string, patch: Partial<Clip> | ((c: Clip) => Clip)): Project {
  const c = p.clips[id];
  if (!c) return p;
  const next = typeof patch === "function" ? patch(c) : { ...c, ...patch };
  return withClips(p, { ...p.clips, [id]: next });
}

export function updateClips(p: Project, ids: string[], fn: (c: Clip) => Clip): Project {
  const clips = { ...p.clips };
  for (const id of ids) if (clips[id]) clips[id] = fn(clips[id]);
  return withClips(p, clips);
}

export function updateTrack(p: Project, id: string, patch: Partial<Track>): Project {
  return touch({ ...p, tracks: p.tracks.map((t) => (t.id === id ? { ...t, ...patch } : t)) });
}

export function addTrack(p: Project, type: TrackType, index?: number): { project: Project; track: Track } {
  const track = createTrack(type);
  const tracks = [...p.tracks];
  if (index === undefined) {
    // Visual tracks go above existing visual tracks; audio tracks at the end.
    if (isVisualTrack(type)) tracks.splice(0, 0, track);
    else tracks.push(track);
  } else tracks.splice(index, 0, track);
  return { project: touch({ ...p, tracks }), track };
}

export function removeTrack(p: Project, id: string): Project {
  const clips: Record<string, Clip> = {};
  const removed = new Set<string>();
  for (const c of Object.values(p.clips)) {
    if (c.trackId === id) removed.add(c.id);
    else clips[c.id] = c;
  }
  return touch({
    ...p,
    tracks: p.tracks.filter((t) => t.id !== id),
    clips,
    transitions: p.transitions.filter((tr) => !removed.has(tr.fromClipId) && !removed.has(tr.toClipId)),
  });
}

export function moveTrack(p: Project, id: string, toIndex: number): Project {
  const tracks = [...p.tracks];
  const from = tracks.findIndex((t) => t.id === id);
  if (from < 0) return p;
  const [t] = tracks.splice(from, 1);
  tracks.splice(Math.max(0, Math.min(tracks.length, toIndex)), 0, t);
  return touch({ ...p, tracks });
}

export function addAsset(p: Project, asset: AssetRef): Project {
  return touch({ ...p, assets: { ...p.assets, [asset.id]: asset } });
}

export function removeAsset(p: Project, assetId: string): Project {
  const assets = { ...p.assets };
  delete assets[assetId];
  const clips: Record<string, Clip> = {};
  for (const c of Object.values(p.clips)) if (c.assetId !== assetId) clips[c.id] = c;
  const live = new Set(Object.keys(clips));
  return touch({
    ...p, assets, clips,
    transitions: p.transitions.filter((t) => live.has(t.fromClipId) && live.has(t.toClipId)),
  });
}

/** Returns true when [start, start+duration) overlaps any clip on the track (except ignored ids). */
export function overlaps(p: Project, trackId: string, start: number, duration: number, ignore: Set<string> = new Set()): boolean {
  const end = start + duration;
  const eps = 1e-6;
  for (const c of clipsOnTrack(p, trackId)) {
    if (ignore.has(c.id)) continue;
    if (start < clipEnd(c) - eps && end > c.start + eps) return true;
  }
  return false;
}

/** Finds the earliest start >= wanted where a clip of `duration` fits on the track. */
export function findFreeStart(p: Project, trackId: string, wanted: number, duration: number, ignore: Set<string> = new Set()): number {
  let start = Math.max(0, wanted);
  const clips = clipsOnTrack(p, trackId).filter((c) => !ignore.has(c.id));
  for (let guard = 0; guard < clips.length + 1; guard++) {
    const hit = clips.find((c) => start < clipEnd(c) - 1e-6 && start + duration > c.start + 1e-6);
    if (!hit) return start;
    start = clipEnd(hit);
  }
  return start;
}

export function insertClip(p: Project, clip: Clip): Project {
  let c = clip;
  if (overlaps(p, c.trackId, c.start, c.duration)) c = { ...c, start: findFreeStart(p, c.trackId, c.start, c.duration) };
  return withClips(p, { ...p.clips, [c.id]: c });
}

/** Magnetic insert: pushes later clips on the track to the right to make room. */
export function insertClipRipple(p: Project, clip: Clip): Project {
  const clips = { ...p.clips };
  for (const c of clipsOnTrack(p, clip.trackId)) {
    if (clipEnd(c) > clip.start + 1e-6) {
      if (c.start < clip.start - 1e-6) continue; // straddling clip: leave (caller should split first)
      clips[c.id] = { ...c, start: c.start + clip.duration };
    }
  }
  clips[clip.id] = clip;
  return withClips(p, clips);
}

export function removeClips(p: Project, ids: string[]): Project {
  const set = new Set(ids);
  const clips: Record<string, Clip> = {};
  for (const c of Object.values(p.clips)) if (!set.has(c.id)) clips[c.id] = c;
  return touch({
    ...p, clips,
    transitions: p.transitions.filter((t) => !set.has(t.fromClipId) && !set.has(t.toClipId)),
  });
}

/** Deletes clips and closes the gap they leave on their track. */
export function rippleDelete(p: Project, ids: string[]): Project {
  let next = p;
  const targets = ids.map((id) => p.clips[id]).filter(Boolean).sort((a, b) => b.start - a.start);
  for (const t of targets) {
    next = removeClips(next, [t.id]);
    const clips = { ...next.clips };
    for (const c of clipsOnTrack(next, t.trackId)) {
      if (c.start >= clipEnd(t) - 1e-6) clips[c.id] = { ...c, start: Math.max(0, c.start - t.duration) };
    }
    next = withClips(next, clips);
  }
  return next;
}

function splitKeyframes(c: Clip, at: number): { left: Clip["keyframes"]; right: Clip["keyframes"] } {
  const left: Clip["keyframes"] = {};
  const right: Clip["keyframes"] = {};
  for (const [prop, kfs] of Object.entries(c.keyframes)) {
    if (!kfs || kfs.length === 0) continue;
    const l = kfs.filter((k) => k.t <= at);
    const r = kfs.filter((k) => k.t >= at).map((k) => ({ ...k, t: k.t - at }));
    (left as Record<string, unknown>)[prop] = l.length ? l : [kfs[0]];
    (right as Record<string, unknown>)[prop] = r.length ? r : [{ ...kfs[kfs.length - 1], t: 0 }];
  }
  return { left, right };
}

/** Splits a clip at timeline time t. Returns the new project and the id of the right half. */
export function splitClip(p: Project, id: string, t: number): { project: Project; rightId?: string } {
  const c = p.clips[id];
  if (!c) return { project: p };
  const local = t - c.start;
  if (local < MIN_CLIP_DURATION || c.duration - local < MIN_CLIP_DURATION) return { project: p };
  const { left: lk, right: rk } = splitKeyframes(c, local);
  const left: Clip = { ...c, duration: local, fadeOut: 0, keyframes: lk };
  const rightSourceIn = c.reverse ? c.sourceIn : c.sourceIn + local * c.speed;
  const right: Clip = {
    ...deepClone(c),
    id: uid("clip"),
    start: t,
    duration: c.duration - local,
    sourceIn: c.freezeAt !== undefined ? c.sourceIn : rightSourceIn,
    fadeIn: 0,
    keyframes: rk,
  };
  if (c.reverse) left.sourceIn = c.sourceIn + (c.duration - local) * c.speed;
  if (c.text?.caption) {
    const words = c.text.caption.words;
    left.text = { ...c.text, caption: { ...c.text.caption, words: words.filter((w) => w.start < local) } };
    right.text = {
      ...right.text!,
      caption: {
        ...c.text.caption,
        words: words.filter((w) => w.end > local).map((w) => ({ ...w, start: Math.max(0, w.start - local), end: w.end - local })),
      },
    };
  }
  const clips = { ...p.clips, [left.id]: left, [right.id]: right };
  // Transitions that started from the original clip now start from the right half.
  const transitions = p.transitions.map((tr) => (tr.fromClipId === c.id ? { ...tr, fromClipId: right.id } : tr));
  return { project: touch({ ...p, clips, transitions }), rightId: right.id };
}

/** Splits every unlocked clip under the playhead (or only the given ids). */
export function splitAt(p: Project, t: number, onlyIds?: string[]): Project {
  let next = p;
  const locked = new Set(p.tracks.filter((tr) => tr.locked).map((tr) => tr.id));
  const candidates = Object.values(p.clips).filter(
    (c) => (!onlyIds || onlyIds.includes(c.id)) && !locked.has(c.trackId) && t > c.start && t < clipEnd(c),
  );
  for (const c of candidates) next = splitClip(next, c.id, t).project;
  return next;
}

/** Trims the start (edge = "start") or end of a clip to timeline time t. */
export function trimClip(p: Project, id: string, edge: "start" | "end", t: number, assetDuration: number): Project {
  const c = p.clips[id];
  if (!c) return p;
  const unlimited = assetDuration <= 0 || c.freezeAt !== undefined || c.kind === "image" || c.kind === "text" || c.kind === "shape" || c.kind === "background" || c.kind === "adjustment";
  if (edge === "start") {
    const end = clipEnd(c);
    let start = Math.min(t, end - MIN_CLIP_DURATION);
    // Cannot extend before the source in-point (unless unlimited media).
    if (!unlimited && !c.reverse) start = Math.max(start, c.start - c.sourceIn / c.speed);
    start = Math.max(0, start);
    const delta = start - c.start;
    const sourceIn = unlimited || c.reverse ? c.sourceIn : c.sourceIn + delta * c.speed;
    const kf: Clip["keyframes"] = {};
    for (const [prop, list] of Object.entries(c.keyframes)) {
      (kf as Record<string, unknown>)[prop] = sortKeyframes((list ?? []).map((k) => ({ ...k, t: k.t - delta })));
    }
    return updateClip(p, id, { start, duration: end - start, sourceIn: Math.max(0, sourceIn), keyframes: kf });
  }
  let duration = Math.max(MIN_CLIP_DURATION, t - c.start);
  if (!unlimited) duration = Math.min(duration, (assetDuration - c.sourceIn) / c.speed);
  return updateClip(p, id, { duration });
}

export function duplicateClips(p: Project, ids: string[]): { project: Project; newIds: string[] } {
  let next = p;
  const newIds: string[] = [];
  const groupMap = new Map<string, string>();
  for (const id of ids) {
    const c = p.clips[id];
    if (!c) continue;
    const copy = deepClone(c);
    copy.id = uid("clip");
    if (c.groupId) {
      if (!groupMap.has(c.groupId)) groupMap.set(c.groupId, uid("grp"));
      copy.groupId = groupMap.get(c.groupId);
    }
    copy.start = findFreeStart(next, c.trackId, clipEnd(c), c.duration);
    next = withClips(next, { ...next.clips, [copy.id]: copy });
    newIds.push(copy.id);
  }
  return { project: next, newIds };
}

/** Moves clips by a time delta (and optionally to another track for a single clip). */
export function moveClips(p: Project, ids: string[], delta: number, targetTrackId?: string): Project {
  const ignore = new Set(ids);
  const clips = { ...p.clips };
  const minStart = Math.min(...ids.map((id) => p.clips[id]?.start ?? 0));
  const d = Math.max(-minStart, delta);
  for (const id of ids) {
    const c = p.clips[id];
    if (!c) continue;
    const trackId = ids.length === 1 && targetTrackId ? targetTrackId : c.trackId;
    clips[id] = { ...c, start: c.start + d, trackId };
  }
  const moved = withClips(p, clips);
  // Reject moves that collide with clips not being moved.
  for (const id of ids) {
    const c = moved.clips[id];
    if (overlaps(moved, c.trackId, c.start, c.duration, ignore)) return p;
  }
  return moved;
}

/** Snap candidates: clip edges, playhead and markers. Returns the snapped time or the input. */
export function snapTime(p: Project, t: number, playhead: number, threshold: number, ignore: Set<string> = new Set()): number {
  const points: number[] = [0, playhead, ...p.markers.map((m) => m.t)];
  for (const c of Object.values(p.clips)) {
    if (ignore.has(c.id)) continue;
    points.push(c.start, clipEnd(c));
  }
  let best = t;
  let bestD = threshold;
  for (const pt of points) {
    const d = Math.abs(pt - t);
    if (d < bestD) { bestD = d; best = pt; }
  }
  return best;
}

/** Closes all gaps on a track so clips sit back to back (magnetic timeline). */
export function closeGaps(p: Project, trackId: string): Project {
  const clips = { ...p.clips };
  let cursor = 0;
  for (const c of clipsOnTrack(p, trackId)) {
    clips[c.id] = { ...c, start: cursor };
    cursor += c.duration;
  }
  return withClips(p, clips);
}

export function groupClips(p: Project, ids: string[]): Project {
  const gid = uid("grp");
  return updateClips(p, ids, (c) => ({ ...c, groupId: gid }));
}

export function ungroupClips(p: Project, ids: string[]): Project {
  return updateClips(p, ids, (c) => ({ ...c, groupId: undefined }));
}

/** Expands a selection to all clips sharing a group with any selected clip. */
export function expandGroups(p: Project, ids: string[]): string[] {
  const groups = new Set(ids.map((id) => p.clips[id]?.groupId).filter(Boolean) as string[]);
  if (groups.size === 0) return ids;
  const out = new Set(ids);
  for (const c of Object.values(p.clips)) if (c.groupId && groups.has(c.groupId)) out.add(c.id);
  return [...out];
}

/** Changes clip speed keeping its start; duration scales inversely. */
export function setClipSpeed(p: Project, id: string, speed: number, assetDuration: number): Project {
  const c = p.clips[id];
  if (!c) return p;
  const s = Math.max(0.1, Math.min(16, speed));
  const sourceSpan = c.duration * c.speed;
  let duration = sourceSpan / s;
  if (assetDuration > 0 && c.kind !== "image") duration = Math.min(duration, (assetDuration - c.sourceIn) / s);
  const scale = duration / c.duration;
  const kf: Clip["keyframes"] = {};
  for (const [prop, list] of Object.entries(c.keyframes)) {
    (kf as Record<string, unknown>)[prop] = (list ?? []).map((k) => ({ ...k, t: k.t * scale }));
  }
  const next = updateClip(p, id, { speed: s, duration: Math.max(MIN_CLIP_DURATION, duration), keyframes: kf });
  const moved = next.clips[id];
  if (overlaps(next, moved.trackId, moved.start, moved.duration, new Set([id]))) {
    // Make room by rippling later clips.
    const clips = { ...next.clips };
    const shift = moved.duration - c.duration;
    for (const o of clipsOnTrack(next, moved.trackId)) if (o.id !== id && o.start >= c.start + c.duration - 1e-6) clips[o.id] = { ...o, start: o.start + shift };
    return withClips(next, clips);
  }
  return next;
}

/** Inserts a freeze frame of `holdSeconds` at timeline time t on a video clip. */
export function freezeFrame(p: Project, id: string, t: number, holdSeconds: number, assetDuration: number): { project: Project; freezeId?: string } {
  const c = p.clips[id];
  if (!c || c.kind !== "video") return { project: p };
  const local = t - c.start;
  const sourceT = c.reverse ? c.sourceIn + (c.duration - local) * c.speed : c.sourceIn + local * c.speed;
  let next = p;
  let rightId: string | undefined;
  if (local > MIN_CLIP_DURATION && c.duration - local > MIN_CLIP_DURATION) {
    const r = splitClip(next, id, t);
    next = r.project;
    rightId = r.rightId;
  }
  const freeze: Clip = {
    ...deepClone(c), id: uid("clip"), name: `${c.name} (freeze)`, start: t, duration: holdSeconds,
    freezeAt: Math.min(Math.max(0, sourceT), Math.max(0, assetDuration - 1 / 60)), fadeIn: 0, fadeOut: 0, keyframes: {},
  };
  // Push everything after t on this track to make room.
  const clips = { ...next.clips };
  for (const o of clipsOnTrack(next, c.trackId)) if (o.start >= t - 1e-6 && (o.id === rightId || o.start >= t)) clips[o.id] = { ...o, start: o.start + holdSeconds };
  clips[freeze.id] = freeze;
  return { project: withClips(next, clips), freezeId: freeze.id };
}

// ---------------------------------------------------------------------------
// Transitions
// ---------------------------------------------------------------------------

/** Finds the clip immediately following `clipId` on its track (touching within tolerance). */
export function nextAdjacent(p: Project, clipId: string, tolerance = 0.05): Clip | undefined {
  const c = p.clips[clipId];
  if (!c) return undefined;
  return clipsOnTrack(p, c.trackId).find((o) => o.id !== c.id && Math.abs(o.start - clipEnd(c)) <= tolerance);
}

export function transitionBetween(p: Project, fromId: string, toId: string): TransitionInstance | undefined {
  return p.transitions.find((t) => t.fromClipId === fromId && t.toClipId === toId);
}

/** Adds (or replaces) a transition between two adjacent clips. Duration is clamped to the clips. */
export function setTransition(p: Project, fromId: string, toId: string, type: string, duration = 0.8, params?: Partial<TransitionInstance["params"]>): Project {
  const a = p.clips[fromId];
  const b = p.clips[toId];
  if (!a || !b) return p;
  const maxD = Math.min(a.duration, b.duration) * 0.9;
  const d = Math.max(1 / p.settings.fps, Math.min(duration, maxD));
  const existing = transitionBetween(p, fromId, toId);
  const tr: TransitionInstance = {
    id: existing?.id ?? uid("tr"), type, fromClipId: fromId, toClipId: toId, duration: d,
    params: { ...defaultTransitionParams(), ...(existing?.params ?? {}), ...(params ?? {}) },
  };
  const rest = p.transitions.filter((t) => !(t.fromClipId === fromId && t.toClipId === toId));
  // Snap B to A's end so the cut point is exact.
  let next = touch({ ...p, transitions: [...rest, tr] });
  if (Math.abs(b.start - clipEnd(a)) > 1e-6) next = updateClip(next, toId, { start: clipEnd(a) });
  return next;
}

export function removeTransition(p: Project, id: string): Project {
  return touch({ ...p, transitions: p.transitions.filter((t) => t.id !== id) });
}

/** Adds a transition between every pair of touching visual clips, on any track. */
export function applyTransitionToAllCuts(p: Project, type: string, duration = 0.8): Project {
  let next = p;
  for (const track of p.tracks) {
    const list = clipsOnTrack(p, track.id);
    for (let i = 0; i < list.length - 1; i++) {
      if (list[i].kind === "audio" || list[i + 1].kind === "audio") continue;
      if (Math.abs(list[i + 1].start - clipEnd(list[i])) <= 0.05) next = setTransition(next, list[i].id, list[i + 1].id, type, duration);
    }
  }
  return next;
}

/** Builds a compound clip from selected visual clips on the same track. */
export function makeCompound(p: Project, ids: string[]): { project: Project; compoundId?: string } {
  const sel = ids.map((id) => p.clips[id]).filter(Boolean).sort((a, b) => a.start - b.start);
  if (sel.length < 2) return { project: p };
  const start = sel[0].start;
  const end = Math.max(...sel.map(clipEnd));
  const inner = sel.map((c) => ({ ...deepClone(c), start: c.start - start }));
  const compound = createClip({
    trackId: sel[0].trackId, kind: "adjustment", start, duration: end - start, name: "Compound Clip",
    compound: { clips: inner, duration: end - start },
  });
  let next = removeClips(p, ids);
  next = withClips(next, { ...next.clips, [compound.id]: compound });
  return { project: next, compoundId: compound.id };
}

/** Restores the clips of a compound clip onto the timeline. */
export function breakCompound(p: Project, id: string): Project {
  const c = p.clips[id];
  if (!c?.compound) return p;
  const clips = { ...p.clips };
  delete clips[id];
  for (const inner of c.compound.clips) {
    const restored = { ...deepClone(inner), id: uid("clip"), start: inner.start + c.start };
    clips[restored.id] = restored;
  }
  return withClips(p, clips);
}

export function normalizeTimes(p: Project): Project {
  const fps = p.settings.fps;
  const clips: Record<string, Clip> = {};
  for (const c of Object.values(p.clips)) clips[c.id] = { ...c, start: snapToFrame(c.start, fps), duration: Math.max(MIN_CLIP_DURATION, snapToFrame(c.duration, fps)) };
  return withClips(p, clips);
}
