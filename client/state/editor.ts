// Editor controller: engine singletons + high-level editing actions used by the UI.
import { addAsset, addTrack, applyTransitionToAllCuts, findFreeStart, insertClip, nextAdjacent, setTransition, updateClips } from "../../shared/edits";
import {
  type AssetRef, type Clip, type Project, type TrackType, clipEnd, clipsOnTrack, createClip, createProject, createTextData,
  defaultTransform, isVisualTrack, uid,
} from "../../shared/model";
import { BACKGROUND_MAP, COLOR_PRESETS, applyColorPreset } from "../../shared/presets/color-backgrounds";
import { EFFECT_MAP, defaultEffectParams } from "../../shared/presets/effects";
import { GENERATED_SOUNDS } from "../../shared/presets/audio";
import { TEXT_TEMPLATE_MAP, buildTextTemplate } from "../../shared/presets/text-templates";
import { getTransition } from "../../shared/presets/transitions";
import { VIDEO_TEMPLATE_MAP, buildVideoTemplate } from "../../shared/presets/video-templates";
import { AudioEngine } from "../engine/audio/engine";
import { encodeWav } from "../engine/audio/analysis";
import { generateSound } from "../engine/audio/generate";
import { ensureFontsForProject } from "../engine/fonts";
import { MediaManager, importFile } from "../engine/media";
import { Player } from "../engine/player";
import { Renderer } from "../engine/renderer";
import { mediaStore } from "../storage/idb";
import { cloudApi, downloadMissingMedia, loadFromCloud, saveToCloud, syncTimelineIndex, uploadMedia } from "./cloud";
import { getMeta, loadLocal, saveLocal, scheduleAutosave, updateMeta } from "./persist";
import { store } from "./store";

export const media = new MediaManager();
export const audio = new AudioEngine({ blob: (a) => media.blob(a) });
export let renderer: Renderer | null = null;
export let player: Player | null = null;

export function initEngine(canvas: HTMLCanvasElement): Player {
  if (player) return player;
  renderer = new Renderer(canvas, media);
  player = new Player(renderer, media, audio, () => store.project);
  player.onTime = (t) => store.set({ time: t });
  player.onState = () => store.set({ playing: player!.playing, quality: player!.quality });
  player.quality = store.get().quality;
  return player;
}

export const project = () => store.project;

// ---------------------------------------------------------------------------
// Change propagation: autosave, engine refresh, cloud sync.
// ---------------------------------------------------------------------------

let cloudTimer: ReturnType<typeof setTimeout> | null = null;
let indexSyncedAt = 0;

store.onProjectChange = (p, meta) => {
  player?.projectChanged();
  void audio.loadProject(p);
  void ensureFontsForProject(p).then(() => player?.requestRender());
  if (meta.source === "load") return;
  store.set({ saveStatus: "saving" });
  scheduleAutosave(
    () => store.project,
    () => store.set({ saveStatus: "saved" }),
    (e) => { store.set({ saveStatus: "error" }); store.toast(`Autosave failed: ${String(e)}`, "error"); },
  );
  void updateMeta(p.id, { pendingSync: true });
  scheduleCloudSync();
};

export function scheduleCloudSync(delay = 6000): void {
  if (cloudTimer) clearTimeout(cloudTimer);
  cloudTimer = setTimeout(() => { void syncNow({ quiet: true }); }, delay);
}

let syncing = false;

/** Saves to the cloud now. Handles offline mode and conflicts. */
export async function syncNow(opts: { quiet?: boolean; force?: boolean; label?: string } = {}): Promise<void> {
  if (syncing) { scheduleCloudSync(3000); return; }
  // While a conflict is unresolved only an explicit user choice may write to the cloud.
  if (store.get().cloudStatus === "conflict" && !opts.force) {
    if (!opts.quiet) store.set({ dialog: "conflict" });
    return;
  }
  if (!cloudApi.ready) { store.set({ cloudStatus: "local-only", cloudMessage: "Cloud not connected" }); return; }
  if (!navigator.onLine) { store.set({ cloudStatus: "offline", cloudMessage: "Offline — changes are queued and will sync when you reconnect." }); return; }
  syncing = true;
  const p = store.project;
  store.set({ cloudStatus: "syncing", cloudMessage: "Syncing…" });
  try {
    const res = await saveToCloud(p, { force: opts.force, label: opts.label, thumb: await projectThumb() });
    if (!res.ok) {
      store.set({ cloudStatus: "conflict", conflict: res.conflict, dialog: "conflict", cloudMessage: "Conflict with another device" });
      return;
    }
    store.set({ cloudStatus: "synced", cloudMessage: `Synced · revision ${res.revision}`, conflict: null });
    // Media and the normalised index sync in the background.
    void (async () => {
      try {
        const uploaded = await uploadMedia(store.project, res.cloudId, (id, f) => store.set({ uploads: { ...store.get().uploads, [id]: f } }), async (id, parts, partSize) => {
          const cur = store.project;
          if (!cur.assets[id]) return;
          store.set({ project: { ...cur, assets: { ...cur.assets, [id]: { ...cur.assets[id], cloud: { parts, partSize, complete: false } } } } });
          await saveLocal(store.project);
        });
        if (Object.keys(uploaded).length) {
          const cur = store.project;
          const assets = { ...cur.assets };
          for (const [id, u] of Object.entries(uploaded)) if (assets[id]) assets[id] = { ...assets[id], cloud: { parts: u.parts, partSize: u.partSize, complete: true } };
          store.set({ project: { ...cur, assets }, uploads: {} });
          await saveLocal(store.project);
          scheduleCloudSync(1500);
        }
        if (Date.now() - indexSyncedAt > 120_000 || opts.label) { indexSyncedAt = Date.now(); await syncTimelineIndex(store.project, res.cloudId); }
      } catch (e) {
        store.set({ cloudMessage: `Media upload paused: ${e instanceof Error ? e.message : String(e)}` });
      }
    })();
    if (!opts.quiet) store.toast("Saved to cloud", "success");
  } catch (e) {
    const offline = !navigator.onLine || /connection|network|closed|fetch/i.test(String(e));
    store.set({ cloudStatus: offline ? "pending" : "error", cloudMessage: offline ? "Will retry when the connection returns." : String(e instanceof Error ? e.message : e) });
    if (!opts.quiet) store.toast(`Cloud save failed: ${e instanceof Error ? e.message : String(e)}`, "error");
    scheduleCloudSync(20000);
  } finally {
    syncing = false;
  }
}

window.addEventListener("online", () => { if (store.get().cloudStatus !== "synced") void syncNow({ quiet: true }); });
window.addEventListener("offline", () => store.set({ cloudStatus: "offline", cloudMessage: "Offline — editing continues locally." }));

export async function resolveConflict(choice: "mine" | "cloud" | "copy"): Promise<void> {
  const p = store.project;
  store.set({ dialog: null });
  if (choice === "mine") return syncNow({ force: true, label: "Kept local version" });
  const meta = await getMeta(p.id);
  if (choice === "copy") {
    const copy: Project = { ...p, id: uid("prj"), name: `${p.name} (conflict copy)` };
    store.load(copy);
    await saveLocal(copy);
    await syncNow({ label: "Conflict copy" });
    return;
  }
  if (meta?.cloudId) await openCloudProject(meta.cloudId, p.id);
}

/** Opens a cloud project (downloads snapshot + missing media). */
export async function openCloudProject(cloudId: string, clientId?: string, headSnapshotId?: string): Promise<void> {
  store.set({ busy: { label: "Downloading project…", progress: 0 } });
  try {
    let snap = headSnapshotId;
    if (snap === undefined) {
      const heads = store.get().cloudHeads?.[cloudId];
      snap = heads?.headSnapshotId ?? "";
    }
    const p = await loadFromCloud(cloudId, snap ?? "");
    const revision = store.get().cloudHeads?.[cloudId]?.revision;
    await saveLocal(p);
    await updateMeta(p.id, { cloudId, cloudRevision: revision, pendingSync: false });
    void clientId;
    store.load(p);
    store.set({ cloudStatus: "synced", cloudMessage: "Opened from cloud" });
    const restored = await downloadMissingMedia(p, (id, f) => store.set({ busy: { label: `Downloading media (${p.assets[id]?.name ?? id})…`, progress: f } }));
    if (restored.length) { media.missing.clear(); player?.projectChanged(); }
    await ensureGeneratedAssets(p);
  } catch (e) {
    store.toast(`Could not open cloud project: ${e instanceof Error ? e.message : String(e)}`, "error", 7000);
  } finally {
    store.set({ busy: null });
  }
}

// ---------------------------------------------------------------------------
// Project lifecycle
// ---------------------------------------------------------------------------

export async function openProject(p: Project): Promise<void> {
  store.load(p);
  await saveLocal(p);
  await ensureGeneratedAssets(p);
  const meta = await getMeta(p.id);
  store.set({ cloudStatus: meta?.cloudId ? (meta.pendingSync ? "pending" : "synced") : "local-only", cloudMessage: "" });
}

export async function openLocalProject(id: string): Promise<void> {
  const p = await loadLocal(id);
  if (!p) { store.toast("That project could not be opened (missing or damaged).", "error"); return; }
  await openProject(p);
}

export async function newProject(opts: { name?: string; resolution?: string; aspect?: string; fps?: number } = {}): Promise<void> {
  await openProject(createProject(opts));
}

export async function newFromTemplate(templateId: string, resolution = "1080p"): Promise<void> {
  const tpl = VIDEO_TEMPLATE_MAP[templateId];
  if (!tpl) return;
  const p = buildVideoTemplate(tpl, resolution);
  await openProject(p);
  store.toast(`Template "${tpl.name}" loaded — every layer is editable.`, "success");
}

/** Synthesises built-in sounds referenced by the project that are not stored yet. */
export async function ensureGeneratedAssets(p: Project): Promise<void> {
  for (const a of Object.values(p.assets)) {
    if (a.source !== "generated" || !a.recipe?.soundId) continue;
    if (await mediaStore.has(a.id)) continue;
    const buf = await generateSound(String(a.recipe.soundId));
    audio.setBuffer(a.id, buf);
    await media.register(a, encodeWav(buf));
  }
  player?.projectChanged();
}

// ---------------------------------------------------------------------------
// Media & timeline insertion
// ---------------------------------------------------------------------------

function trackFor(p: Project, type: TrackType): { project: Project; trackId: string } {
  const existing = p.tracks.find((t) => t.type === type && !t.locked);
  if (existing) return { project: p, trackId: existing.id };
  const r = addTrack(p, type);
  return { project: r.project, trackId: r.track.id };
}

export async function importFiles(files: File[]): Promise<AssetRef[]> {
  const out: AssetRef[] = [];
  for (const [i, f] of files.entries()) {
    store.set({ busy: { label: `Importing ${f.name}…`, progress: i / files.length } });
    try {
      const { asset, blob } = await importFile(f);
      await media.register(asset, blob);
      store.commit((p) => addAsset(p, asset));
      out.push(asset);
    } catch (e) {
      store.toast(e instanceof Error ? e.message : String(e), "error", 8000);
    }
  }
  store.set({ busy: null });
  return out;
}

/** Adds an imported/online blob with licence metadata. */
export async function addBlobAsset(blob: Blob, name: string, extra: Partial<AssetRef>): Promise<AssetRef | null> {
  const file = new File([blob], name, { type: blob.type });
  try {
    const { asset, blob: b } = await importFile(file, { source: extra.source ?? "online" });
    const full = { ...asset, ...extra, id: asset.id, type: asset.type, mime: asset.mime, duration: asset.duration || extra.duration || 0 } as AssetRef;
    await media.register(full, b);
    store.commit((p) => addAsset(p, full));
    return full;
  } catch (e) {
    store.toast(e instanceof Error ? e.message : String(e), "error", 8000);
    return null;
  }
}

export function addAssetToTimeline(assetId: string, opts: { at?: number; trackId?: string } = {}): string | null {
  const p0 = store.project;
  const asset = p0.assets[assetId];
  if (!asset) return null;
  let p = p0;
  let trackId = opts.trackId;
  if (!trackId) {
    const type: TrackType = asset.type === "audio" ? (asset.duration < 8 ? "sfx" : "music") : asset.type === "image" ? (Object.values(p.clips).some((c) => c.kind === "video") ? "overlay" : "video") : "video";
    const r = trackFor(p, type);
    p = r.project;
    trackId = r.trackId;
  }
  const track = p.tracks.find((t) => t.id === trackId)!;
  const duration = asset.type === "image" ? 5 : Math.max(0.1, asset.duration);
  const kind = asset.type === "audio" ? "audio" : asset.type === "image" ? "image" : "video";
  if ((kind === "audio") === isVisualTrack(track.type)) {
    const r = trackFor(p, kind === "audio" ? "music" : "video");
    p = r.project;
    trackId = r.trackId;
  }
  const at = opts.at ?? (clipsOnTrack(p, trackId).reduce((m, c) => Math.max(m, clipEnd(c)), 0));
  const clip = createClip({ trackId, kind, assetId, start: findFreeStart(p, trackId, at, duration), duration, name: asset.name });
  store.commit(insertClip(p, clip));
  store.set({ selection: [clip.id] });
  return clip.id;
}

export async function addGeneratedSound(soundId: string, at?: number): Promise<void> {
  const s = GENERATED_SOUNDS.find((g) => g.id === soundId);
  if (!s) return;
  store.set({ busy: { label: `Generating "${s.name}"…`, progress: 0.5 } });
  try {
    const buf = await generateSound(soundId);
    const asset: AssetRef = {
      id: uid("ast"), name: s.name, type: "audio", mime: "audio/wav", size: 0, duration: buf.duration, width: 0, height: 0, hasAudio: true,
      source: "generated", recipe: { soundId },
      license: { provider: "FALL VIDEO STUDIO", creator: "Procedurally generated", licenseType: "Generated in-app (no third-party rights)", sourceUrl: "", attribution: "", downloadedAt: new Date().toISOString(), commercialUse: "allowed" },
    };
    const wav = encodeWav(buf);
    asset.size = wav.size;
    audio.setBuffer(asset.id, buf);
    await media.register(asset, wav);
    let p = addAsset(store.project, asset);
    const r = trackFor(p, s.kind === "music" ? "music" : "sfx");
    p = r.project;
    const start = findFreeStart(p, r.trackId, at ?? store.get().time, buf.duration);
    const clip = createClip({ trackId: r.trackId, kind: "audio", assetId: asset.id, start, duration: buf.duration, name: s.name });
    if (s.kind === "music") clip.audio = { ...clip.audio, volume: 0.6, fadeOut: 1.5 };
    store.commit(insertClip(p, clip));
    store.set({ selection: [clip.id] });
  } finally {
    store.set({ busy: null });
  }
}

export function addTextTemplate(templateId: string, at?: number): void {
  const tpl = TEXT_TEMPLATE_MAP[templateId];
  if (!tpl) return;
  let p = store.project;
  const t = trackFor(p, "text"); p = t.project;
  const o = trackFor(p, "overlay"); p = o.project;
  const start = at ?? store.get().time;
  const clips = buildTextTemplate(tpl, { start, textTrackId: t.trackId, shapeTrackId: o.trackId, width: p.settings.width, height: p.settings.height, groupId: uid("grp") });
  for (const c of clips) p = insertClip(p, { ...c, start: findFreeStart(p, c.trackId, c.start, c.duration) });
  store.commit(p);
  store.set({ selection: clips.map((c) => c.id), inspectorTab: "text" });
  void ensureFontsForProject(p).then(() => player?.requestRender());
}

export function addPlainText(content = "Your text here"): void {
  let p = store.project;
  const t = trackFor(p, "text"); p = t.project;
  const clip = createClip({ trackId: t.trackId, kind: "text", start: findFreeStart(p, t.trackId, store.get().time, 4), duration: 4, name: content.slice(0, 30), text: createTextData(content, { fontSize: Math.round(p.settings.height * 0.08) }) });
  clip.text!.animIn.preset = "fade-up";
  clip.text!.animOut.preset = "fade-out";
  store.commit(insertClip(p, clip));
  store.set({ selection: [clip.id], inspectorTab: "text" });
}

export function addShape(kind: NonNullable<Clip["shape"]>["kind"], glyph = "", fill = "#ff5a1f"): void {
  let p = store.project;
  const o = trackFor(p, kind === "emoji" || kind === "svg" ? "animation" : "overlay"); p = o.project;
  const size = Math.round(p.settings.height * 0.3);
  const clip = createClip({
    trackId: o.trackId, kind: "shape", start: findFreeStart(p, o.trackId, store.get().time, 4), duration: 4, name: glyph && kind === "emoji" ? glyph : kind,
    shape: { kind, width: kind === "line" ? size * 2 : size, height: kind === "line" ? Math.max(4, size * 0.04) : size, fill, stroke: "#ffffff", strokeWidth: 0, radius: kind === "rectangle" ? size * 0.08 : 0, sides: kind === "star" ? 5 : 6, glyph },
  });
  clip.motion = { preset: "pop-in", intensity: 1, speed: 1 };
  store.commit(insertClip(p, clip));
  store.set({ selection: [clip.id], inspectorTab: "video" });
}

export function addBackground(presetId: string): void {
  const b = BACKGROUND_MAP[presetId];
  if (!b) return;
  let p = store.project;
  const v = trackFor(p, "video"); p = v.project;
  const sel = store.get().selection.map((id) => p.clips[id]).find((c) => c?.kind === "background");
  if (sel) {
    store.commit(updateClips(p, [sel.id], (c) => ({ ...c, background: { preset: b.id, ...b.data }, name: b.name })));
    return;
  }
  const clip = createClip({ trackId: v.trackId, kind: "background", start: findFreeStart(p, v.trackId, store.get().time, 5), duration: 5, name: b.name, background: { preset: b.id, ...b.data } });
  store.commit(insertClip(p, clip));
  store.set({ selection: [clip.id] });
}

export function addAdjustmentLayer(effectId?: string): string {
  let p = store.project;
  const a = trackFor(p, "adjustment"); p = a.project;
  // Adjustment tracks sit at the top of the visual stack.
  const ti = p.tracks.findIndex((t) => t.id === a.trackId);
  if (ti > 0) { const tracks = [...p.tracks]; const [t] = tracks.splice(ti, 1); tracks.unshift(t); p = { ...p, tracks }; }
  const dur = Math.max(3, Object.values(p.clips).reduce((m, c) => Math.max(m, clipEnd(c)), 0) - store.get().time);
  const clip = createClip({ trackId: a.trackId, kind: "adjustment", start: findFreeStart(p, a.trackId, store.get().time, dur), duration: dur, name: "Adjustment Layer" });
  if (effectId && EFFECT_MAP[effectId]) clip.effects = [{ id: uid("fx"), type: effectId, enabled: true, mix: 1, params: defaultEffectParams(EFFECT_MAP[effectId]) }];
  store.commit(insertClip(p, clip));
  store.set({ selection: [clip.id], inspectorTab: "effects" });
  return clip.id;
}

const VISUAL_KINDS = new Set(["video", "image", "text", "shape", "background", "adjustment"]);

export function selectedVisualClips(): Clip[] {
  const p = store.project;
  return store.get().selection.map((id) => p.clips[id]).filter((c) => c && VISUAL_KINDS.has(c.kind));
}

export function applyEffect(effectId: string, target: "selection" | "all" | "adjustment" = "selection"): void {
  const preset = EFFECT_MAP[effectId];
  if (!preset) return;
  const p = store.project;
  let ids = target === "all" ? Object.values(p.clips).filter((c) => VISUAL_KINDS.has(c.kind)).map((c) => c.id) : selectedVisualClips().map((c) => c.id);
  if (target === "adjustment" || ids.length === 0) {
    addAdjustmentLayer(effectId);
    store.toast(`"${preset.name}" added on an adjustment layer.`, "info");
    return;
  }
  ids = ids.filter((id) => p.clips[id]);
  store.commit(updateClips(p, ids, (c) => ({ ...c, effects: [...c.effects, { id: uid("fx"), type: effectId, enabled: true, mix: 1, params: defaultEffectParams(preset) }] })));
  store.set({ inspectorTab: "effects" });
}

export function applyColorPresetTo(presetId: string, ids?: string[]): void {
  const preset = COLOR_PRESETS.find((c) => c.id === presetId);
  if (!preset) return;
  const p = store.project;
  const targets = ids ?? selectedVisualClips().map((c) => c.id);
  if (targets.length === 0) { store.toast("Select a clip first (or use an adjustment layer).", "warning"); return; }
  store.commit(updateClips(p, targets, (c) => ({ ...c, color: applyColorPreset(c.color, preset) })));
  store.set({ inspectorTab: "color" });
}

export function applyMotion(presetId: string): void {
  const ids = selectedVisualClips().map((c) => c.id);
  if (!ids.length) { store.toast("Select one or more clips to animate.", "warning"); return; }
  store.commit(updateClips(store.project, ids, (c) => ({ ...c, motion: { preset: presetId, intensity: c.motion?.intensity ?? 1, speed: c.motion?.speed ?? 1 } })));
  store.set({ inspectorTab: "animation" });
}

/** Applies a transition to the cut after the selected clip, or to every cut. */
export function applyTransition(presetId: string, scope: "selected" | "all" = "selected"): void {
  const preset = getTransition(presetId);
  const p = store.project;
  if (scope === "all") {
    const next = applyTransitionToAllCuts(p, preset.id, preset.duration);
    if (next.transitions.length === p.transitions.length && next === p) store.toast("No adjacent clips found to transition between.", "warning");
    store.commit(next);
    return;
  }
  const sel = store.get().selection.map((id) => p.clips[id]).filter(Boolean);
  for (const c of sel) {
    const nxt = nextAdjacent(p, c.id);
    if (nxt) {
      store.commit(setTransition(p, c.id, nxt.id, preset.id, preset.duration, preset.params));
      const tr = store.project.transitions.find((t) => t.fromClipId === c.id && t.toClipId === nxt.id);
      store.set({ selectedTransition: tr?.id ?? null, inspectorTab: "transition" });
      return;
    }
    // Selected clip is the second of a pair?
    const prev = Object.values(p.clips).find((o) => o.trackId === c.trackId && Math.abs(clipEnd(o) - c.start) < 0.05 && o.id !== c.id);
    if (prev) {
      store.commit(setTransition(p, prev.id, c.id, preset.id, preset.duration, preset.params));
      return;
    }
  }
  store.toast("Select a clip that touches another clip on the same track, or use “Apply to all cuts”.", "warning", 6000);
}

export function resetTransform(id: string): void {
  store.commit(updateClips(store.project, [id], (c) => ({ ...c, transform: defaultTransform(), keyframes: {} })));
}

export async function projectThumb(): Promise<string | undefined> {
  const canvas = renderer?.canvas as HTMLCanvasElement | undefined;
  if (!canvas || !canvas.width) return undefined;
  try {
    const c = document.createElement("canvas");
    c.width = 240;
    c.height = Math.round((canvas.height / canvas.width) * 240);
    c.getContext("2d")!.drawImage(canvas, 0, 0, c.width, c.height);
    return c.toDataURL("image/jpeg", 0.6);
  } catch {
    return undefined;
  }
}

declare module "./store" {
  interface EditorState {
    cloudHeads?: Record<string, { headSnapshotId: string; revision: number }>;
  }
}
