// Export / rendering engine. Renders every frame with the same Renderer used
// for preview (frame-accurate seeks), mixes audio offline, then encodes with
// WebCodecs (H.264/VP9 + AAC/Opus) and muxes to MP4 or WebM. GIF, WAV and MP3
// are encoded in JavaScript. Work yields between frames so the UI stays live.
import { ArrayBufferTarget as Mp4Target, Muxer as Mp4Muxer } from "mp4-muxer";
import { ArrayBufferTarget as WebmTarget, Muxer as WebmMuxer } from "webm-muxer";
import { GIFEncoder, applyPalette, quantize } from "gifenc";
import { Mp3Encoder } from "@breezystack/lamejs";
import { type Project, projectDuration } from "../../shared/model";
import { AudioEngine } from "./audio/engine";
import { encodeWav } from "./audio/analysis";
import { MediaManager } from "./media";
import { Renderer, visualClipsAt } from "./renderer";
import { ensureFontsForProject } from "./fonts";

export type ExportFormat = "mp4" | "webm" | "gif" | "wav" | "mp3";

export interface ExportSettings {
  format: ExportFormat;
  width: number;
  height: number;
  fps: number;
  /** Video bitrate in bits/s. */
  bitrate: number;
  audioBitrate: number;
  filename: string;
  range?: { start: number; end: number };
  quality: "draft" | "standard" | "high";
}

export interface ExportProgress {
  phase: "preparing" | "audio" | "video" | "finalizing" | "done";
  progress: number;
  frame: number;
  totalFrames: number;
  etaSeconds: number;
  message: string;
}

export class ExportCancelled extends Error {
  constructor() { super("Export cancelled"); }
}

export interface ExportControl {
  signal: AbortSignal;
  /** Resolves when not paused. */
  waitIfPaused: () => Promise<void>;
}

export interface CodecSupport {
  webcodecs: boolean;
  h264: boolean;
  vp9: boolean;
  aac: boolean;
  opus: boolean;
  mediaRecorder: boolean;
}

export async function detectCodecs(width = 1920, height = 1080): Promise<CodecSupport> {
  const out: CodecSupport = { webcodecs: typeof VideoEncoder !== "undefined", h264: false, vp9: false, aac: false, opus: false, mediaRecorder: typeof MediaRecorder !== "undefined" };
  if (!out.webcodecs) return out;
  try { out.h264 = !!(await VideoEncoder.isConfigSupported({ codec: h264Codec(width, height), width, height, bitrate: 8e6, framerate: 30 })).supported; } catch { /* no */ }
  try { out.vp9 = !!(await VideoEncoder.isConfigSupported({ codec: "vp09.00.40.08", width, height, bitrate: 8e6, framerate: 30 })).supported; } catch { /* no */ }
  try { out.aac = !!(await AudioEncoder.isConfigSupported({ codec: "mp4a.40.2", sampleRate: 48000, numberOfChannels: 2, bitrate: 192000 })).supported; } catch { /* no */ }
  try { out.opus = !!(await AudioEncoder.isConfigSupported({ codec: "opus", sampleRate: 48000, numberOfChannels: 2, bitrate: 160000 })).supported; } catch { /* no */ }
  return out;
}

function h264Codec(w: number, h: number): string {
  const px = w * h;
  // High profile; level chosen by frame size.
  if (px <= 1280 * 720) return "avc1.64001f"; // 3.1
  if (px <= 1920 * 1088) return "avc1.640028"; // 4.0
  if (px <= 2560 * 1440) return "avc1.640032"; // 5.0
  return "avc1.640033"; // 5.1
}

const tick = () => new Promise<void>((r) => setTimeout(r, 0));

async function audioDataChunks(buf: AudioBuffer, onData: (d: AudioData) => void) {
  const frames = 4096;
  const ch = buf.numberOfChannels;
  for (let off = 0; off < buf.length; off += frames) {
    const n = Math.min(frames, buf.length - off);
    const planar = new Float32Array(n * ch);
    for (let c = 0; c < ch; c++) planar.set(buf.getChannelData(c).subarray(off, off + n), c * n);
    onData(new AudioData({ format: "f32-planar", sampleRate: buf.sampleRate, numberOfFrames: n, numberOfChannels: ch, timestamp: Math.round((off / buf.sampleRate) * 1e6), data: planar }));
  }
}

export class Exporter {
  constructor(private audioEngine: AudioEngine) {}

  async run(project: Project, s: ExportSettings, ctl: ExportControl, onProgress: (p: ExportProgress) => void): Promise<Blob> {
    const total = projectDuration(project);
    const start = s.range?.start ?? 0;
    const end = Math.min(total, s.range?.end ?? total);
    if (end - start <= 0) throw new Error("The timeline is empty — add media before exporting.");
    const check = async () => {
      if (ctl.signal.aborted) throw new ExportCancelled();
      await ctl.waitIfPaused();
      if (ctl.signal.aborted) throw new ExportCancelled();
    };
    onProgress({ phase: "preparing", progress: 0, frame: 0, totalFrames: 0, etaSeconds: 0, message: "Preparing media…" });

    if (s.format === "wav" || s.format === "mp3") {
      onProgress({ phase: "audio", progress: 0.1, frame: 0, totalFrames: 0, etaSeconds: 0, message: "Mixing audio…" });
      const mix = await this.audioEngine.mixdown(project, start, end, 48000, (f) => onProgress({ phase: "audio", progress: 0.1 + f * 0.6, frame: 0, totalFrames: 0, etaSeconds: 0, message: "Mixing audio…" }));
      await check();
      if (s.format === "wav") return encodeWav(mix);
      return this.encodeMp3(mix, s.audioBitrate, ctl, onProgress);
    }

    // Separate media manager + renderer so the preview keeps working during export.
    const media = new MediaManager();
    const canvas = document.createElement("canvas");
    const renderer = new Renderer(canvas, media);
    renderer.strict = true;
    try {
      await ensureFontsForProject(project);
      await this.preloadMedia(project, media);
      const scale = s.width / project.settings.width;
      const fps = s.format === "gif" ? Math.min(s.fps, 15) : s.fps;
      const totalFrames = Math.max(1, Math.round((end - start) * fps));
      if (s.format === "gif") return await this.encodeGif(project, renderer, media, s, scale, fps, start, totalFrames, check, onProgress);
      return await this.encodeVideo(project, renderer, media, s, scale, fps, start, end, totalFrames, check, onProgress);
    } finally {
      renderer.dispose();
      media.dispose();
    }
  }

  private async preloadMedia(p: Project, media: MediaManager) {
    const assets = new Set(Object.values(p.clips).map((c) => c.assetId).filter(Boolean) as string[]);
    for (const id of assets) {
      const a = p.assets[id];
      if (!a) continue;
      const url = await media.url(a);
      if (!url) throw new Error(`Media "${a.name}" is not available on this device. Re-link or download it before exporting.`);
      if (a.type === "image") {
        media.image(a);
        for (let i = 0; i < 100 && !media.image(a); i++) await new Promise((r) => setTimeout(r, 30));
      }
      if (a.type === "lut") { media.lut(a); for (let i = 0; i < 50 && !media.lut(a); i++) await new Promise((r) => setTimeout(r, 20)); }
    }
  }

  /** Seeks every video needed for time t, then renders. */
  private async renderAt(p: Project, renderer: Renderer, media: MediaManager, t: number, scale: number, fps: number) {
    const waits: Promise<void>[] = [];
    for (const { clip, sourceT } of visualClipsAt(p, t)) {
      if (clip.kind !== "video" || !clip.assetId) continue;
      const a = p.assets[clip.assetId];
      if (!a) continue;
      const el = media.video(clip, a);
      if (!el) continue;
      waits.push(media.seek(el, sourceT, fps));
    }
    await Promise.all(waits);
    renderer.render(p, t, scale);
  }

  private async encodeVideo(
    p: Project, renderer: Renderer, media: MediaManager, s: ExportSettings, scale: number, fps: number,
    start: number, end: number, totalFrames: number, check: () => Promise<void>, onProgress: (p: ExportProgress) => void,
  ): Promise<Blob> {
    if (typeof VideoEncoder === "undefined") throw new Error("This browser does not support WebCodecs video encoding. Use a recent Chrome, Edge, Firefox or Safari 17+.");
    const W = Math.round(s.width / 2) * 2;
    const H = Math.round(s.height / 2) * 2;
    const codecs = await detectCodecs(W, H);
    const isMp4 = s.format === "mp4";
    const vcodec = isMp4 ? h264Codec(W, H) : "vp09.00.40.08";
    if (isMp4 && !codecs.h264) throw new Error(`H.264 encoding at ${W}×${H} is not supported by this browser/GPU. Try a lower resolution or WebM.`);
    if (!isMp4 && !codecs.vp9) throw new Error("VP9 encoding is not supported by this browser. Try MP4.");
    const audioCodec = isMp4 ? (codecs.aac ? "aac" : codecs.opus ? "opus" : null) : codecs.opus ? "opus" : null;
    const hasAudio = this.audioEngine.audibleClips(p).length > 0 && audioCodec !== null;

    onProgress({ phase: "audio", progress: 0.02, frame: 0, totalFrames, etaSeconds: 0, message: "Mixing audio…" });
    const mix = hasAudio ? await this.audioEngine.mixdown(p, start, end, 48000) : null;
    await check();

    let muxer: Mp4Muxer<Mp4Target> | WebmMuxer<WebmTarget>;
    if (isMp4) {
      muxer = new Mp4Muxer({
        target: new Mp4Target(),
        video: { codec: "avc", width: W, height: H, frameRate: fps },
        audio: hasAudio ? { codec: audioCodec as "aac" | "opus", numberOfChannels: 2, sampleRate: 48000 } : undefined,
        fastStart: "in-memory",
        firstTimestampBehavior: "offset",
      });
    } else {
      muxer = new WebmMuxer({
        target: new WebmTarget(),
        video: { codec: "V_VP9", width: W, height: H, frameRate: fps },
        audio: hasAudio ? { codec: "A_OPUS", numberOfChannels: 2, sampleRate: 48000 } : undefined,
        firstTimestampBehavior: "offset",
      });
    }
    let encError: unknown = null;
    const venc = new VideoEncoder({
      output: (chunk, meta) => (muxer as Mp4Muxer<Mp4Target>).addVideoChunk(chunk, meta),
      error: (e) => { encError = e; },
    });
    venc.configure({
      codec: vcodec, width: W, height: H, bitrate: s.bitrate, framerate: fps,
      latencyMode: "quality", bitrateMode: s.quality === "high" ? "variable" : "variable",
      ...(isMp4 ? { avc: { format: "avc" as const } } : {}),
    });

    if (mix && hasAudio) {
      const aenc = new AudioEncoder({
        output: (chunk, meta) => (muxer as Mp4Muxer<Mp4Target>).addAudioChunk(chunk, meta),
        error: (e) => { encError = e; },
      });
      aenc.configure({ codec: audioCodec === "aac" ? "mp4a.40.2" : "opus", sampleRate: 48000, numberOfChannels: 2, bitrate: s.audioBitrate });
      await audioDataChunks(mix, (d) => { aenc.encode(d); d.close(); });
      await aenc.flush();
      aenc.close();
    }

    const t0 = performance.now();
    const frameDur = 1e6 / fps;
    const gop = Math.round(fps * 2);
    for (let i = 0; i < totalFrames; i++) {
      await check();
      if (encError) throw encError;
      const t = start + i / fps;
      await this.renderAt(p, renderer, media, t, scale, fps);
      const frame = new VideoFrame(renderer.canvas as HTMLCanvasElement, { timestamp: Math.round(i * frameDur), duration: Math.round(frameDur) });
      venc.encode(frame, { keyFrame: i % gop === 0 });
      frame.close();
      while (venc.encodeQueueSize > 6) await new Promise((r) => setTimeout(r, 4));
      if (i % 2 === 0) {
        const elapsed = (performance.now() - t0) / 1000;
        const per = elapsed / (i + 1);
        onProgress({ phase: "video", progress: 0.05 + 0.9 * ((i + 1) / totalFrames), frame: i + 1, totalFrames, etaSeconds: per * (totalFrames - i - 1), message: `Rendering frame ${i + 1} / ${totalFrames}` });
        await tick();
      }
    }
    onProgress({ phase: "finalizing", progress: 0.97, frame: totalFrames, totalFrames, etaSeconds: 0, message: "Finalising file…" });
    await venc.flush();
    venc.close();
    if (encError) throw encError;
    muxer.finalize();
    const buffer = (muxer.target as Mp4Target).buffer;
    onProgress({ phase: "done", progress: 1, frame: totalFrames, totalFrames, etaSeconds: 0, message: hasAudio && isMp4 && audioCodec === "opus" ? "Done (audio encoded as Opus: this browser has no AAC encoder)" : "Done" });
    return new Blob([buffer], { type: isMp4 ? "video/mp4" : "video/webm" });
  }

  private async encodeGif(
    p: Project, renderer: Renderer, media: MediaManager, s: ExportSettings, scale: number, fps: number, start: number,
    totalFrames: number, check: () => Promise<void>, onProgress: (p: ExportProgress) => void,
  ): Promise<Blob> {
    const maxW = Math.min(s.width, 640);
    const gscale = scale * (maxW / s.width);
    const gif = GIFEncoder();
    const c2 = document.createElement("canvas");
    const t0 = performance.now();
    for (let i = 0; i < totalFrames; i++) {
      await check();
      await this.renderAt(p, renderer, media, start + i / fps, gscale, fps);
      const src = renderer.canvas as HTMLCanvasElement;
      c2.width = src.width;
      c2.height = src.height;
      const ctx = c2.getContext("2d", { willReadFrequently: true })!;
      ctx.drawImage(src, 0, 0);
      const { data, width, height } = ctx.getImageData(0, 0, c2.width, c2.height);
      const palette = quantize(data, 256);
      const index = applyPalette(data, palette);
      gif.writeFrame(index, width, height, { palette, delay: Math.round(1000 / fps) });
      const per = (performance.now() - t0) / 1000 / (i + 1);
      onProgress({ phase: "video", progress: (i + 1) / totalFrames, frame: i + 1, totalFrames, etaSeconds: per * (totalFrames - i - 1), message: `GIF frame ${i + 1} / ${totalFrames}` });
      await tick();
    }
    gif.finish();
    return new Blob([new Uint8Array(gif.bytes())], { type: "image/gif" });
  }

  private async encodeMp3(mix: AudioBuffer, bitrate: number, ctl: ExportControl, onProgress: (p: ExportProgress) => void): Promise<Blob> {
    const kbps = Math.max(96, Math.min(320, Math.round(bitrate / 1000)));
    const enc = new Mp3Encoder(2, mix.sampleRate, kbps);
    const L = mix.getChannelData(0);
    const R = mix.numberOfChannels > 1 ? mix.getChannelData(1) : L;
    const block = 1152 * 20;
    const parts: Uint8Array[] = [];
    const toI16 = (f: Float32Array) => { const o = new Int16Array(f.length); for (let i = 0; i < f.length; i++) { const v = Math.max(-1, Math.min(1, f[i])); o[i] = v < 0 ? v * 0x8000 : v * 0x7fff; } return o; };
    for (let i = 0; i < L.length; i += block) {
      if (ctl.signal.aborted) throw new ExportCancelled();
      await ctl.waitIfPaused();
      const buf = enc.encodeBuffer(toI16(L.subarray(i, i + block)), toI16(R.subarray(i, i + block)));
      if (buf.length) parts.push(new Uint8Array(buf));
      onProgress({ phase: "audio", progress: 0.7 + 0.3 * (i / L.length), frame: 0, totalFrames: 0, etaSeconds: 0, message: "Encoding MP3…" });
      if ((i / block) % 10 === 0) await tick();
    }
    const end = enc.flush();
    if (end.length) parts.push(new Uint8Array(end));
    return new Blob(parts as BlobPart[], { type: "audio/mpeg" });
  }
}

/** Hardware capability check used to warn before heavy exports. */
export function hardwareReport(width: number, height: number, heavyEffects: number): { ok: boolean; warnings: string[] } {
  const warnings: string[] = [];
  const nav = navigator as Navigator & { deviceMemory?: number };
  const mem = nav.deviceMemory ?? 4;
  const cores = navigator.hardwareConcurrency ?? 4;
  const px = width * height;
  if (px > 1920 * 1080 && mem < 8) warnings.push(`This device reports ${mem} GB of memory; rendering above 1080p may fail or be very slow.`);
  if (px >= 3840 * 2160 && cores < 8) warnings.push("4K rendering on a CPU with fewer than 8 threads can take a very long time.");
  if (heavyEffects > 6) warnings.push(`${heavyEffects} heavy effects (blur, glow, god rays…) are active; expect slower rendering.`);
  try {
    const c = document.createElement("canvas");
    const gl = c.getContext("webgl2");
    const max = gl ? (gl.getParameter(gl.MAX_TEXTURE_SIZE) as number) : 0;
    if (!gl) warnings.push("WebGL2 is unavailable — rendering cannot run on this device.");
    else if (max < Math.max(width, height)) warnings.push(`The GPU's maximum texture size (${max}px) is smaller than the export size.`);
  } catch { /* ignore */ }
  return { ok: warnings.length === 0, warnings };
}
