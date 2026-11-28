// Audio engine. One scheduling routine builds the same node graph in a live
// AudioContext (preview) and an OfflineAudioContext (export/mixdown).
import { evalKeyframes, fadeEnvelope } from "../../../shared/animation";
import { type AssetRef, type Clip, type Project, clipEnd, isVisualTrack, projectDuration } from "../../../shared/model";
import { buildChain } from "./fx";
import { loadWorklets } from "./worklets";
import { rmsEnvelope } from "./analysis";

export interface BufferProvider {
  blob(asset: AssetRef): Promise<Blob | undefined>;
}

const ENV_RATE = 50; // gain automation samples per second

export class AudioEngine {
  ctx: AudioContext | null = null;
  private buffers = new Map<string, AudioBuffer>();
  private reversed = new Map<string, AudioBuffer>();
  private decoding = new Map<string, Promise<AudioBuffer | null>>();
  private live: { stop: () => void } | null = null;
  analyser: AnalyserNode | null = null;
  failed = new Map<string, string>();
  onBuffer: () => void = () => undefined;

  constructor(private provider: BufferProvider) {}

  ensureContext(): AudioContext {
    if (!this.ctx) {
      this.ctx = new AudioContext({ latencyHint: "interactive" });
      this.analyser = this.ctx.createAnalyser();
      this.analyser.fftSize = 2048;
      this.analyser.connect(this.ctx.destination);
    }
    return this.ctx;
  }

  buffer(assetId: string): AudioBuffer | undefined {
    return this.buffers.get(assetId);
  }

  /** Decodes an asset's audio (video files included). */
  async load(asset: AssetRef): Promise<AudioBuffer | null> {
    const hit = this.buffers.get(asset.id);
    if (hit) return hit;
    if (!asset.hasAudio && asset.type !== "audio") return null;
    const inflight = this.decoding.get(asset.id);
    if (inflight) return inflight;
    const p = (async () => {
      const blob = await this.provider.blob(asset);
      if (!blob) return null;
      if (blob.size > 1024 * 1024 * 1024) { this.failed.set(asset.id, "File too large to decode audio in the browser (over 1 GB)."); return null; }
      try {
        const ctx = new OfflineAudioContext(2, 1, 48000);
        const buf = await ctx.decodeAudioData(await blob.arrayBuffer());
        this.buffers.set(asset.id, buf);
        this.onBuffer();
        return buf;
      } catch {
        this.failed.set(asset.id, "This browser could not decode the audio track.");
        return null;
      }
    })();
    this.decoding.set(asset.id, p);
    try { return await p; } finally { this.decoding.delete(asset.id); }
  }

  /** Registers an already-decoded buffer (generated sounds). */
  setBuffer(assetId: string, buf: AudioBuffer): void {
    this.buffers.set(assetId, buf);
  }

  async loadProject(p: Project): Promise<void> {
    const ids = new Set(Object.values(p.clips).map((c) => c.assetId).filter(Boolean) as string[]);
    await Promise.all([...ids].map((id) => (p.assets[id] ? this.load(p.assets[id]) : null)));
  }

  private reversedBuffer(assetId: string, buf: AudioBuffer): AudioBuffer {
    const hit = this.reversed.get(assetId);
    if (hit) return hit;
    const out = new AudioBuffer({ length: buf.length, numberOfChannels: buf.numberOfChannels, sampleRate: buf.sampleRate });
    for (let c = 0; c < buf.numberOfChannels; c++) {
      const src = buf.getChannelData(c);
      const dst = out.getChannelData(c);
      for (let i = 0, n = src.length; i < n; i++) dst[i] = src[n - 1 - i];
    }
    this.reversed.set(assetId, out);
    return out;
  }

  /** Clips that produce sound, respecting mute/solo. */
  audibleClips(p: Project): Clip[] {
    const solo = p.tracks.some((t) => t.solo);
    const trackOk = new Map(p.tracks.map((t) => [t.id, !t.muted && (!solo || t.solo)]));
    return Object.values(p.clips).filter((c) => {
      if (!trackOk.get(c.trackId) || c.audio.muted || !c.assetId) return false;
      const a = p.assets[c.assetId];
      if (!a) return false;
      if (c.kind === "audio") return true;
      return c.kind === "video" && a.hasAudio && c.freezeAt === undefined;
    });
  }

  /** Voice activity envelope (0..1) across the timeline, sampled at ENV_RATE. */
  voiceEnvelope(p: Project): Float32Array {
    const dur = projectDuration(p);
    const env = new Float32Array(Math.ceil(dur * ENV_RATE) + 2);
    const voiceTracks = new Set(p.tracks.filter((t) => t.type === "voice").map((t) => t.id));
    for (const c of this.audibleClips(p)) {
      if (!voiceTracks.has(c.trackId)) continue;
      const buf = this.buffers.get(c.assetId!);
      if (!buf) continue;
      const rms = rmsEnvelope(buf, ENV_RATE);
      for (let i = 0; i < env.length; i++) {
        const t = i / ENV_RATE;
        if (t < c.start || t >= clipEnd(c)) continue;
        const st = c.sourceIn + (t - c.start) * c.speed;
        const v = rms[Math.min(rms.length - 1, Math.floor(st * ENV_RATE))] ?? 0;
        if (v > 0.02) env[i] = 1;
      }
    }
    // Smooth: fast attack, slow release.
    let g = 0;
    for (let i = 0; i < env.length; i++) {
      g = env[i] > g ? g + (env[i] - g) * 0.5 : g + (env[i] - g) * 0.06;
      env[i] = g;
    }
    return env;
  }

  /**
   * Schedules every audible clip into `ctx`, mapping project time `from` to
   * context time `when`. Returns a stopper.
   */
  async schedule(ctx: BaseAudioContext, dest: AudioNode, p: Project, from: number, when: number, until = Infinity): Promise<{ stop: () => void }> {
    await loadWorklets(ctx);
    const sources: AudioScheduledSourceNode[] = [];
    const nodes: AudioNode[] = [];
    const master = ctx.createGain();
    master.gain.value = 1;
    const limiter = ctx.createDynamicsCompressor();
    limiter.threshold.value = -1.5;
    limiter.knee.value = 0;
    limiter.ratio.value = 20;
    limiter.attack.value = 0.002;
    limiter.release.value = 0.1;
    master.connect(limiter).connect(dest);
    nodes.push(master, limiter);
    const trackVol = new Map(p.tracks.map((t) => [t.id, t.volume]));
    const duckEnv = Object.values(p.clips).some((c) => c.audio.duckUnderVoice) ? this.voiceEnvelope(p) : null;

    for (const c of this.audibleClips(p)) {
      const end = Math.min(clipEnd(c), until);
      if (end <= from) continue;
      const asset = p.assets[c.assetId!];
      let buf = this.buffers.get(asset.id);
      if (!buf) continue;
      if (c.reverse) buf = this.reversedBuffer(asset.id, buf);
      const startT = Math.max(from, c.start);
      const localStart = startT - c.start;
      let offset = c.sourceIn + localStart * c.speed;
      if (c.reverse) offset = buf.duration - (c.sourceIn + c.duration * c.speed) + localStart * c.speed;
      if (offset >= buf.duration) continue;
      const src = ctx.createBufferSource();
      src.buffer = buf;
      src.playbackRate.value = c.speed;
      let head: AudioNode = src;
      // Pitch: user semitones, plus compensation so speed changes keep the original pitch.
      const semis = c.audio.pitch - (c.speed !== 1 ? 12 * Math.log2(c.speed) : 0);
      if (Math.abs(semis) > 0.01) {
        const ps = new AudioWorkletNode(ctx, "fvs-pitch", { outputChannelCount: [2] });
        ps.parameters.get("semitones")!.value = Math.max(-24, Math.min(24, semis));
        head.connect(ps);
        head = ps;
        nodes.push(ps);
      }
      const chain = buildChain(ctx, c.audio.effects);
      if (chain) {
        head.connect(chain.input);
        head = chain.output;
        for (const s of chain.sources) { s.start(when); sources.push(s); }
      }
      const gain = ctx.createGain();
      const pan = ctx.createStereoPanner();
      pan.pan.value = c.audio.pan;
      head.connect(gain).connect(pan).connect(master);
      nodes.push(gain, pan);
      // Gain automation: volume × keyframes × fades × normalise × track × ducking.
      const span = end - startT;
      const n = Math.max(2, Math.ceil(span * ENV_RATE) + 1);
      const curve = new Float32Array(n);
      const tv = trackVol.get(c.trackId) ?? 1;
      for (let i = 0; i < n; i++) {
        const t = startT + (i / (n - 1)) * span;
        const lt = t - c.start;
        const vol = evalKeyframes(c.keyframes.volume, lt) ?? c.audio.volume;
        const fade = fadeEnvelope(lt, c.duration, c.audio.fadeIn, c.audio.fadeOut) * (c.kind === "video" ? fadeEnvelope(lt, c.duration, c.fadeIn, c.fadeOut) : 1);
        let duck = 1;
        if (duckEnv && c.audio.duckUnderVoice) duck = 1 - c.audio.duckAmount * (duckEnv[Math.min(duckEnv.length - 1, Math.floor(t * ENV_RATE))] ?? 0);
        curve[i] = Math.max(0, vol * fade * tv * duck * (c.audio.normalize ? c.audio.normalizeGain : 1));
      }
      const at = when + (startT - from);
      gain.gain.setValueAtTime(curve[0], at);
      gain.gain.setValueCurveAtTime(curve, at, Math.max(0.001, span));
      src.start(at, offset, span * c.speed);
      sources.push(src);
    }
    return {
      stop: () => {
        for (const s of sources) { try { s.stop(); } catch { /* already stopped */ } }
        for (const nd of nodes) { try { nd.disconnect(); } catch { /* ignore */ } }
      },
    };
  }

  async play(p: Project, from: number): Promise<void> {
    this.stop();
    const ctx = this.ensureContext();
    if (ctx.state === "suspended") await ctx.resume();
    const when = ctx.currentTime + 0.06;
    const handle = await this.schedule(ctx, this.analyser!, p, from, when);
    this.live = handle;
    this.liveStart = { ctxTime: when, projectTime: from };
  }

  liveStart: { ctxTime: number; projectTime: number } | null = null;

  /** Project time according to the audio clock (keeps video in sync with sound). */
  clockTime(): number | null {
    if (!this.ctx || !this.liveStart || !this.live) return null;
    return this.liveStart.projectTime + Math.max(0, this.ctx.currentTime - this.liveStart.ctxTime);
  }

  stop(): void {
    this.live?.stop();
    this.live = null;
    this.liveStart = null;
  }

  /** Offline mixdown of [from, to) to an AudioBuffer. */
  async mixdown(p: Project, from: number, to: number, sampleRate = 48000, onProgress?: (f: number) => void): Promise<AudioBuffer> {
    await this.loadProject(p);
    const length = Math.max(1, Math.ceil((to - from) * sampleRate));
    const ctx = new OfflineAudioContext(2, length, sampleRate);
    await this.schedule(ctx, ctx.destination, p, from, 0, to);
    if (onProgress) {
      const total = to - from;
      for (let s = 1; s < Math.ceil(total); s++) {
        void ctx.suspend(s).then(() => { onProgress(s / total); return ctx.resume(); }).catch(() => undefined);
      }
    }
    return ctx.startRendering();
  }

  /** Audio level (0..1) for the meter. */
  level(): number {
    if (!this.analyser) return 0;
    const data = new Float32Array(this.analyser.fftSize);
    this.analyser.getFloatTimeDomainData(data);
    let peak = 0;
    for (let i = 0; i < data.length; i++) peak = Math.max(peak, Math.abs(data[i]));
    return peak;
  }
}

/** True when a visual clip carries audio that the engine should play. */
export function clipHasAudio(p: Project, c: Clip): boolean {
  const a = c.assetId ? p.assets[c.assetId] : undefined;
  if (!a) return false;
  const track = p.tracks.find((t) => t.id === c.trackId);
  return c.kind === "audio" || (c.kind === "video" && a.hasAudio && !!track && isVisualTrack(track.type));
}
