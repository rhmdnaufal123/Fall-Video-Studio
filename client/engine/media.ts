// Media manager: turns project assets into decodable browser objects
// (object URLs, <video> elements, ImageBitmaps) and probes imported files.
import type { AssetRef, AssetType, Clip } from "../../shared/model";
import { uid } from "../../shared/model";
import { mediaStore } from "../storage/idb";

export const SUPPORTED = {
  video: ["video/mp4", "video/quicktime", "video/webm", "video/x-matroska", "video/ogg"],
  image: ["image/jpeg", "image/png", "image/webp", "image/svg+xml", "image/gif"],
  audio: ["audio/mpeg", "audio/mp3", "audio/wav", "audio/x-wav", "audio/wave", "audio/aac", "audio/mp4", "audio/x-m4a", "audio/ogg", "audio/webm", "audio/flac"],
};

const EXT_MIME: Record<string, string> = {
  mp4: "video/mp4", m4v: "video/mp4", mov: "video/quicktime", webm: "video/webm", mkv: "video/x-matroska", ogv: "video/ogg",
  jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png", webp: "image/webp", svg: "image/svg+xml", gif: "image/gif",
  mp3: "audio/mpeg", wav: "audio/wav", aac: "audio/aac", m4a: "audio/mp4", ogg: "audio/ogg", oga: "audio/ogg", flac: "audio/flac",
  cube: "application/x-cube-lut",
};

export function guessMime(file: File): string {
  if (file.type) return file.type;
  const ext = file.name.split(".").pop()?.toLowerCase() ?? "";
  return EXT_MIME[ext] ?? "";
}

export function assetTypeFor(mime: string, name = ""): AssetType | null {
  if (name.toLowerCase().endsWith(".cube")) return "lut";
  if (mime.startsWith("video/")) return "video";
  if (mime.startsWith("image/")) return "image";
  if (mime.startsWith("audio/")) return "audio";
  return null;
}

export class MediaError extends Error {}

function withTimeout<T>(p: Promise<T>, ms: number, msg: string): Promise<T> {
  return new Promise((resolve, reject) => {
    const id = setTimeout(() => reject(new MediaError(msg)), ms);
    p.then((v) => { clearTimeout(id); resolve(v); }, (e) => { clearTimeout(id); reject(e); });
  });
}

async function makeThumb(source: CanvasImageSource, w: number, h: number): Promise<string> {
  const tw = 160;
  const th = Math.max(1, Math.round((h / Math.max(1, w)) * tw));
  const c = document.createElement("canvas");
  c.width = tw;
  c.height = th;
  const ctx = c.getContext("2d")!;
  ctx.drawImage(source, 0, 0, tw, th);
  return c.toDataURL("image/jpeg", 0.7);
}

/** Probes a file, validates the codec and returns an AssetRef (the blob is stored locally). */
export async function importFile(file: File, opts: { source?: AssetRef["source"] } = {}): Promise<{ asset: AssetRef; blob: Blob }> {
  const mime = guessMime(file);
  const type = assetTypeFor(mime, file.name);
  if (!type) throw new MediaError(`"${file.name}" is not a supported media type. Supported: MP4, MOV, WebM, MKV, JPG, PNG, WebP, SVG, MP3, WAV, AAC, OGG.`);
  if (file.size > 4 * 1024 * 1024 * 1024) throw new MediaError(`"${file.name}" is larger than 4 GB, which browsers cannot reliably decode.`);
  const blob = file.type === mime ? file : new Blob([file], { type: mime });
  const id = uid("ast");
  const base: AssetRef = { id, name: file.name, type, mime, size: file.size, duration: 0, width: 0, height: 0, hasAudio: false, source: opts.source ?? "upload" };
  const url = URL.createObjectURL(blob);
  try {
    if (type === "lut") {
      const text = await file.text();
      parseCubeLut(text);
      return { asset: { ...base, mime: "application/x-cube-lut" }, blob: new Blob([text], { type: "text/plain" }) };
    }
    if (type === "image") {
      if (mime === "image/svg+xml") {
        // SVGs are rasterised through an <img>, which never runs scripts inside the file.
        const text = await file.text();
        if (/<script|on\w+\s*=|javascript:/i.test(text)) throw new MediaError("This SVG contains scripts or event handlers and was rejected for safety.");
      }
      const img = new Image();
      img.decoding = "async";
      img.src = url;
      await withTimeout(img.decode(), 20000, `Could not decode image "${file.name}".`);
      const w = img.naturalWidth || 1024;
      const h = img.naturalHeight || 1024;
      return { asset: { ...base, width: w, height: h, thumb: await makeThumb(img, w, h) }, blob };
    }
    if (type === "video") {
      const v = document.createElement("video");
      v.muted = true;
      v.playsInline = true;
      v.preload = "auto";
      v.src = url;
      await withTimeout(new Promise<void>((resolve, reject) => {
        v.onloadeddata = () => resolve();
        v.onerror = () => reject(new MediaError(
          mime === "video/x-matroska"
            ? `"${file.name}" (MKV) cannot be decoded by this browser. Convert it to MP4 (H.264/AAC) or WebM.`
            : `"${file.name}" uses a codec this browser cannot decode (for example HEVC/ProRes). Convert it to MP4 H.264 or WebM VP9.`,
        ));
      }), 30000, `Timed out reading "${file.name}".`);
      const duration = Number.isFinite(v.duration) ? v.duration : 0;
      if (!duration) throw new MediaError(`"${file.name}" has no readable duration.`);
      v.currentTime = Math.min(duration * 0.1, 1);
      await withTimeout(new Promise<void>((r) => { v.onseeked = () => r(); }), 10000, "Seek timeout").catch(() => undefined);
      const hasAudio = await detectAudio(blob);
      const thumb = await makeThumb(v, v.videoWidth, v.videoHeight);
      v.removeAttribute("src");
      v.load();
      return { asset: { ...base, duration, width: v.videoWidth, height: v.videoHeight, hasAudio, thumb }, blob };
    }
    // audio
    const a = document.createElement("audio");
    a.preload = "metadata";
    a.src = url;
    await withTimeout(new Promise<void>((resolve, reject) => {
      a.onloadedmetadata = () => resolve();
      a.onerror = () => reject(new MediaError(`"${file.name}" uses an audio codec this browser cannot decode.`));
    }), 20000, `Timed out reading "${file.name}".`);
    return { asset: { ...base, duration: a.duration, hasAudio: true }, blob };
  } finally {
    URL.revokeObjectURL(url);
  }
}

async function detectAudio(blob: Blob): Promise<boolean> {
  // Decoding the first few MB is enough to know whether an audio track exists.
  try {
    const ctx = new OfflineAudioContext(1, 1, 44100);
    const head = blob.size > 64 * 1024 * 1024 ? blob.slice(0, 8 * 1024 * 1024) : blob;
    const buf = await ctx.decodeAudioData(await head.arrayBuffer());
    return buf.length > 0;
  } catch {
    return false;
  }
}

/** Parses an Adobe/Resolve .cube 3D LUT into RGBA8 data. */
export function parseCubeLut(text: string): { size: number; data: Uint8Array } {
  let size = 0;
  const values: number[] = [];
  let domainMin = [0, 0, 0];
  let domainMax = [1, 1, 1];
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith("#")) continue;
    if (line.startsWith("LUT_3D_SIZE")) { size = parseInt(line.split(/\s+/)[1], 10); continue; }
    if (line.startsWith("DOMAIN_MIN")) { domainMin = line.split(/\s+/).slice(1).map(Number); continue; }
    if (line.startsWith("DOMAIN_MAX")) { domainMax = line.split(/\s+/).slice(1).map(Number); continue; }
    if (/^[A-Z_]/.test(line)) continue;
    const parts = line.split(/\s+/).map(Number);
    if (parts.length >= 3 && parts.every(Number.isFinite)) values.push(parts[0], parts[1], parts[2]);
  }
  if (!size || size < 2 || size > 128) throw new MediaError("Not a valid .cube 3D LUT (missing LUT_3D_SIZE).");
  if (values.length < size * size * size * 3) throw new MediaError("The .cube LUT is incomplete.");
  const data = new Uint8Array(size * size * size * 4);
  for (let i = 0; i < size * size * size; i++) {
    for (let c = 0; c < 3; c++) {
      const v = (values[i * 3 + c] - domainMin[c]) / Math.max(1e-6, domainMax[c] - domainMin[c]);
      data[i * 4 + c] = Math.max(0, Math.min(255, Math.round(v * 255)));
    }
    data[i * 4 + 3] = 255;
  }
  return { size, data };
}

/** Runtime cache of decodable media for the current project. */
export class MediaManager {
  private urls = new Map<string, string>();
  private images = new Map<string, ImageBitmap | HTMLImageElement>();
  private videos = new Map<string, HTMLVideoElement>();
  private loading = new Map<string, Promise<string | null>>();
  private luts = new Map<string, { size: number; data: Uint8Array }>();
  missing = new Set<string>();
  onChange: () => void = () => undefined;

  async url(asset: AssetRef): Promise<string | null> {
    const existing = this.urls.get(asset.id);
    if (existing) return existing;
    const inflight = this.loading.get(asset.id);
    if (inflight) return inflight;
    const p = (async () => {
      const blob = await mediaStore.get(asset.id);
      if (!blob) { this.missing.add(asset.id); this.onChange(); return null; }
      this.missing.delete(asset.id);
      const u = URL.createObjectURL(blob);
      this.urls.set(asset.id, u);
      return u;
    })();
    this.loading.set(asset.id, p);
    try { return await p; } finally { this.loading.delete(asset.id); }
  }

  /** Registers a blob that was just imported or generated. */
  async register(asset: AssetRef, blob: Blob): Promise<void> {
    await mediaStore.put(asset.id, blob);
    const old = this.urls.get(asset.id);
    if (old) URL.revokeObjectURL(old);
    this.urls.set(asset.id, URL.createObjectURL(blob));
    this.missing.delete(asset.id);
    this.images.delete(asset.id);
    this.onChange();
  }

  async blob(asset: AssetRef): Promise<Blob | undefined> {
    return mediaStore.get(asset.id);
  }

  image(asset: AssetRef): ImageBitmap | HTMLImageElement | null {
    const hit = this.images.get(asset.id);
    if (hit) return hit;
    void this.url(asset).then(async (u) => {
      if (!u || this.images.has(asset.id)) return;
      const img = new Image();
      img.src = u;
      try {
        await img.decode();
        const bmp = asset.mime === "image/svg+xml" ? img : await createImageBitmap(img);
        this.images.set(asset.id, bmp);
        this.onChange();
      } catch {
        this.missing.add(asset.id);
      }
    });
    return null;
  }

  /** One <video> element per clip so overlapping clips of the same asset decode independently. */
  video(clip: Clip, asset: AssetRef): HTMLVideoElement | null {
    const key = clip.id;
    const v = this.videos.get(key);
    if (v) return v;
    const url = this.urls.get(asset.id);
    if (!url) { void this.url(asset).then(() => this.onChange()); return null; }
    const el = document.createElement("video");
    el.muted = true;
    el.playsInline = true;
    el.preload = "auto";
    el.crossOrigin = "anonymous";
    el.src = url;
    el.addEventListener("loadeddata", () => this.onChange());
    el.addEventListener("seeked", () => this.onChange());
    this.videos.set(key, el);
    return el;
  }

  hasVideoFrame(el: HTMLVideoElement | null): boolean {
    return !!el && el.readyState >= 2 && el.videoWidth > 0;
  }

  /** Frame-accurate seek used by export (resolves once the frame is decoded). */
  async seek(el: HTMLVideoElement, time: number, fps: number): Promise<void> {
    if (el.readyState < 1) await new Promise<void>((r) => el.addEventListener("loadedmetadata", () => r(), { once: true }));
    const target = Math.max(0, Math.min(time, (el.duration || time) - 1e-3));
    if (Math.abs(el.currentTime - target) < 0.25 / fps && el.readyState >= 2 && !el.seeking) return;
    await withTimeout(new Promise<void>((resolve) => {
      const done = () => {
        el.removeEventListener("seeked", done);
        const rvfc = (el as HTMLVideoElement & { requestVideoFrameCallback?: (cb: () => void) => number }).requestVideoFrameCallback;
        if (rvfc && el.paused) {
          // seeked fires before the frame is guaranteed to be presented on some browsers.
          let settled = false;
          rvfc.call(el, () => { settled = true; resolve(); });
          setTimeout(() => { if (!settled) resolve(); }, 120);
        } else resolve();
      };
      el.addEventListener("seeked", done);
      el.currentTime = target;
    }), 8000, "Video seek timed out").catch(() => undefined);
  }

  lut(asset: AssetRef): { size: number; data: Uint8Array } | null {
    const hit = this.luts.get(asset.id);
    if (hit) return hit;
    void mediaStore.get(asset.id).then(async (b) => {
      if (!b) return;
      try { this.luts.set(asset.id, parseCubeLut(await b.text())); this.onChange(); } catch { /* invalid */ }
    });
    return null;
  }

  /** Pauses and releases video elements for clips that no longer exist. */
  prune(liveClipIds: Set<string>): void {
    for (const [key, el] of this.videos) {
      if (!liveClipIds.has(key)) {
        el.pause();
        el.removeAttribute("src");
        el.load();
        this.videos.delete(key);
      }
    }
  }

  allVideos(): Map<string, HTMLVideoElement> {
    return this.videos;
  }

  dispose(): void {
    this.prune(new Set());
    for (const u of this.urls.values()) URL.revokeObjectURL(u);
    this.urls.clear();
    this.images.clear();
    this.luts.clear();
  }
}
