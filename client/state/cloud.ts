// Spacefast cloud sync: gzip+base64 snapshots chunked into Zero mutations,
// conflict detection by revision, offline queue, media upload to Spacefast
// Storage in ≤ 4 MiB parts (the per-object limit is 5 MiB), and mirroring of the
// timeline into the normalised tables.
import { type Project, clipEnd, projectDuration, resolutionLabel, uid } from "../../shared/model";
import { validateProject } from "../../shared/validate";
import { mediaStore } from "../storage/idb";
import { getMeta, updateMeta } from "./persist";

/** Server functions, filled in by <ApiBridge/> (hooks must run inside components). */
export interface CloudApi {
  createProject: (meta: Record<string, unknown>) => Promise<{ id: string; revision: number; headSnapshotId: string }>;
  updateProjectMeta: (id: string, meta: Record<string, unknown>) => Promise<unknown>;
  putSnapshotChunks: (id: string, snapshotId: string, chunks: { part: number; data: string }[]) => Promise<unknown>;
  commitSnapshot: (id: string, input: Record<string, unknown>) => Promise<{ ok: true; revision: number } | { ok: false; conflict: true; serverRevision: number; serverUpdatedAt: string; serverDevice: string }>;
  fetchSnapshot: (id: string, snapshotId: string, fromPart: number, shareToken?: string) => Promise<{ parts: { part: number; data: string }[]; done: boolean }>;
  restoreVersion: (id: string, snapshotId: string) => Promise<{ revision: number }>;
  deleteProject: (id: string) => Promise<unknown>;
  purgeProjectRows: (id: string) => Promise<{ done: boolean }>;
  setShare: (id: string, enabled: boolean) => Promise<{ shareToken: string }>;
  syncIndex: (id: string, table: string, reset: boolean, rows: Record<string, unknown>[]) => Promise<{ more: boolean }>;
  upsertProjectAsset: (id: string, a: Record<string, unknown>) => Promise<unknown>;
  toggleFavorite: (provider: string, assetId: string, assetType: string, meta: string) => Promise<{ favorite: boolean }>;
  recordLicense: (rec: Record<string, unknown>) => Promise<unknown>;
  createRenderJob: (job: Record<string, unknown>) => Promise<{ id: string }>;
  updateRenderJob: (id: string, patch: Record<string, unknown>) => Promise<unknown>;
  savePreferences: (prefs: Record<string, unknown>) => Promise<unknown>;
  storage: {
    upload(file: Blob, options?: { public?: boolean }): Promise<{ id: string; size: number; url: string }>;
    get(id: string): Promise<Response | null>;
    delete(id: string): Promise<void>;
  };
}

export const cloudApi: { current: CloudApi | null; ready: boolean } = { current: null, ready: false };

const CHUNK = 48_000;
const INLINE_MAX = 40_000;
let partSize = 4 * 1024 * 1024;

export function deviceName(): string {
  const ua = navigator.userAgent;
  const os = /Android/.test(ua) ? "Android" : /iPhone|iPad/.test(ua) ? "iOS" : /Mac/.test(ua) ? "macOS" : /Windows/.test(ua) ? "Windows" : /Linux/.test(ua) ? "Linux" : "Device";
  const br = /Edg\//.test(ua) ? "Edge" : /Chrome\//.test(ua) ? "Chrome" : /Firefox\//.test(ua) ? "Firefox" : /Safari\//.test(ua) ? "Safari" : "Browser";
  return `${br} on ${os}`;
}

function toB64(bytes: Uint8Array): string {
  let s = "";
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}
function fromB64(b64: string): Uint8Array {
  const s = atob(b64);
  const out = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
  return out;
}

async function gzip(text: string): Promise<Uint8Array> {
  const stream = new Blob([text]).stream().pipeThrough(new CompressionStream("gzip"));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}
async function gunzip(bytes: Uint8Array): Promise<string> {
  const stream = new Blob([bytes as BlobPart]).stream().pipeThrough(new DecompressionStream("gzip"));
  return new Response(stream).text();
}

export async function encodeProject(p: Project): Promise<string> {
  return toB64(await gzip(JSON.stringify(p)));
}
export async function decodeProject(b64: string): Promise<Project> {
  return validateProject(JSON.parse(await gunzip(fromB64(b64))));
}

function api(): CloudApi {
  if (!cloudApi.current) throw new Error("Cloud is not connected yet.");
  return cloudApi.current;
}

export type SaveResult =
  | { ok: true; revision: number; cloudId: string }
  | { ok: false; conflict: { serverRevision: number; serverUpdatedAt: string; serverDevice: string }; cloudId: string };

function metaOf(p: Project, thumb?: string) {
  return {
    clientId: p.id, projectName: p.name, description: p.description, thumbnail: thumb ?? "",
    aspectRatio: p.settings.aspect, resolution: resolutionLabel(p.settings.width, p.settings.height),
    frameRate: p.settings.fps, duration: projectDuration(p),
  };
}

/** Saves the project head to the cloud. Media uploads run separately (uploadMedia). */
export async function saveToCloud(p: Project, opts: { force?: boolean; label?: string; thumb?: string } = {}): Promise<SaveResult> {
  const a = api();
  const local = await getMeta(p.id);
  let cloudId = local?.cloudId;
  let baseRevision = local?.cloudRevision ?? 0;
  if (!cloudId) {
    const created = await a.createProject(metaOf(p, opts.thumb));
    cloudId = created.id;
    baseRevision = created.revision;
    await updateMeta(p.id, { cloudId, cloudRevision: baseRevision });
  }
  const b64 = await encodeProject(p);
  const snapshotId = uid("snap");
  let res: Awaited<ReturnType<CloudApi["commitSnapshot"]>>;
  const common = { snapshotId, baseRevision, force: !!opts.force, label: opts.label ?? "", device: deviceName(), sizeBytes: b64.length, meta: metaOf(p, opts.thumb) };
  if (b64.length <= INLINE_MAX) {
    res = await a.commitSnapshot(cloudId, { ...common, chunkCount: 0, inline: b64 });
  } else {
    const chunks: { part: number; data: string }[] = [];
    for (let i = 0, part = 0; i < b64.length; i += CHUNK, part++) chunks.push({ part, data: b64.slice(i, i + CHUNK) });
    for (let i = 0; i < chunks.length; i += 2) await a.putSnapshotChunks(cloudId, snapshotId, chunks.slice(i, i + 2));
    res = await a.commitSnapshot(cloudId, { ...common, chunkCount: chunks.length });
  }
  if (!res.ok) return { ok: false, conflict: res, cloudId };
  await updateMeta(p.id, { cloudId, cloudRevision: res.revision, pendingSync: false });
  return { ok: true, revision: res.revision, cloudId };
}

/** Downloads and validates a cloud snapshot. */
export async function loadFromCloud(cloudId: string, snapshotId: string, shareToken?: string): Promise<Project> {
  const a = api();
  if (!snapshotId) {
    const r = await a.fetchSnapshot(cloudId, "inline", 0, shareToken);
    if (!r.parts.length) throw new Error("This cloud project has no saved data yet.");
    return decodeProject(r.parts[0].data);
  }
  const parts: string[] = [];
  let from = 0;
  for (let guard = 0; guard < 1000; guard++) {
    const r = await a.fetchSnapshot(cloudId, snapshotId, from, shareToken);
    for (const p of r.parts) parts[p.part] = p.data;
    if (r.done || r.parts.length === 0) break;
    from = r.parts[r.parts.length - 1].part + 1;
  }
  return decodeProject(parts.join(""));
}

/** Uploads media not yet in the cloud. Returns assets updated with storage parts. */
export async function uploadMedia(
  p: Project, cloudId: string, onProgress: (assetId: string, f: number) => void,
  onPart?: (assetId: string, parts: string[], partSize: number) => Promise<void> | void,
): Promise<Record<string, { parts: string[]; partSize: number }>> {
  const a = api();
  const done: Record<string, { parts: string[]; partSize: number }> = {};
  const assets = Object.values(p.assets).filter((x) => !x.cloud?.complete && x.source !== "generated").sort((x, y) => x.size - y.size);
  for (const asset of assets) {
    const blob = await mediaStore.get(asset.id);
    if (!blob) continue;
    const parts: string[] = [...(asset.cloud?.parts ?? [])];
    let size = asset.cloud?.partSize || partSize;
    let offset = parts.length * size;
    while (offset < blob.size) {
      const slice = blob.slice(offset, Math.min(blob.size, offset + size), "application/octet-stream");
      try {
        const obj = await a.storage.upload(slice, { public: false });
        parts.push(obj.id);
        offset += slice.size;
        onProgress(asset.id, offset / blob.size);
        // Persist progress so an interrupted upload resumes from the next part.
        await onPart?.(asset.id, [...parts], size);
      } catch (e) {
        // Storage may enforce a smaller per-object size (local dev: 1 MiB): retry with smaller parts.
        if (size > 900 * 1024 && parts.length === 0) { size = 900 * 1024; partSize = size; continue; }
        throw e;
      }
    }
    done[asset.id] = { parts, partSize: size };
    await a.upsertProjectAsset(cloudId, {
      assetId: asset.id, assetName: asset.name, assetType: asset.type, sourceType: asset.source, sourceUrl: asset.sourceUrl ?? "",
      storageParts: parts, originalFilename: asset.name, licenseType: asset.license?.licenseType ?? "", attribution: asset.license?.attribution ?? "",
      metadata: JSON.stringify({ mime: asset.mime, size: asset.size, duration: asset.duration, width: asset.width, height: asset.height, partSize: size }),
    });
  }
  return done;
}

/** Downloads media that exists in the cloud but not on this device. */
export async function downloadMissingMedia(p: Project, onProgress: (assetId: string, f: number) => void): Promise<string[]> {
  const a = api();
  const restored: string[] = [];
  for (const asset of Object.values(p.assets)) {
    if (await mediaStore.has(asset.id)) continue;
    if (!asset.cloud?.parts.length) continue;
    const blobs: Blob[] = [];
    for (let i = 0; i < asset.cloud.parts.length; i++) {
      const res = await a.storage.get(asset.cloud.parts[i]);
      if (!res || !res.ok) throw new Error(`Cloud media for "${asset.name}" is missing.`);
      blobs.push(await res.blob());
      onProgress(asset.id, (i + 1) / asset.cloud.parts.length);
    }
    await mediaStore.put(asset.id, new Blob(blobs, { type: asset.mime }));
    restored.push(asset.id);
  }
  return restored;
}

/** Mirrors the timeline into the normalised Spacefast tables. */
export async function syncTimelineIndex(p: Project, cloudId: string): Promise<void> {
  const a = api();
  const rows: Record<string, Record<string, unknown>[]> = {
    timeline_tracks: p.tracks.map((t, i) => ({ trackId: t.id, trackName: t.name, trackType: t.type, trackOrder: i, isLocked: t.locked, isMuted: t.muted })),
    timeline_clips: Object.values(p.clips).map((c) => ({
      clipId: c.id, trackId: c.trackId, assetId: c.assetId ?? "", clipType: c.kind, startTime: c.start, endTime: clipEnd(c),
      sourceIn: c.sourceIn, sourceOut: c.sourceIn + c.duration * c.speed, transformData: c.transform, effectData: { effects: c.effects, color: c.color, blend: c.blend, chroma: c.chroma, mask: c.mask }, keyframeData: c.keyframes,
    })),
    transitions: p.transitions.map((t) => ({ transitionId: t.id, clipFromId: t.fromClipId, clipToId: t.toClipId, transitionType: t.type, duration: t.duration, settings: t.params })),
    text_layers: Object.values(p.clips).filter((c) => c.text).map((c) => ({
      clipId: c.id, trackId: c.trackId, textContent: c.text!.content, fontFamily: c.text!.style.fontFamily, fontSize: c.text!.style.fontSize,
      color: c.text!.style.color, animationData: { in: c.text!.animIn, out: c.text!.animOut, loop: c.text!.animLoop }, positionData: { x: c.transform.x, y: c.transform.y, scale: c.transform.scale, rotation: c.transform.rotation },
    })),
    audio_layers: Object.values(p.clips).filter((c) => c.kind === "audio").map((c) => ({
      clipId: c.id, trackId: c.trackId, audioAssetId: c.assetId ?? "", volume: c.audio.volume, fadeIn: c.audio.fadeIn, fadeOut: c.audio.fadeOut, effectsData: c.audio.effects,
    })),
  };
  for (const [table, list] of Object.entries(rows)) {
    let more = true;
    while (more) more = (await a.syncIndex(cloudId, table, true, [])).more;
    for (let i = 0; i < list.length; i += 40) await a.syncIndex(cloudId, table, false, list.slice(i, i + 40));
  }
}
