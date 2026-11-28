// Playback controller: one clock drives the renderer, the per-clip <video>
// elements and the Web Audio graph.
import { type Project, clipEnd, projectDuration, snapToFrame } from "../../shared/model";
import { AudioEngine } from "./audio/engine";
import { MediaManager } from "./media";
import { Renderer, sourceTimeExtended, visualClipsAt } from "./renderer";

export type PreviewQuality = "draft" | "low" | "medium" | "high" | "full";
export const QUALITY_SCALE: Record<PreviewQuality, number> = { draft: 0.25, low: 0.35, medium: 0.5, high: 0.75, full: 1 };

export class Player {
  time = 0;
  playing = false;
  rate = 1;
  loop = false;
  quality: PreviewQuality = "medium";
  adaptive = true;
  private raf = 0;
  private startPerf = 0;
  private startTime = 0;
  private dirty = true;
  private slowFrames = 0;
  onTime: (t: number) => void = () => undefined;
  onState: () => void = () => undefined;
  lastError: string | null = null;
  /** Optional transform applied before rendering (e.g. colour before/after compare). */
  override: ((p: Project) => Project) | null = null;

  constructor(
    readonly renderer: Renderer,
    readonly media: MediaManager,
    readonly audio: AudioEngine,
    private getProject: () => Project,
  ) {
    media.onChange = () => this.requestRender();
    audio.onBuffer = () => undefined;
    this.raf = requestAnimationFrame(this.frameLoop);
  }

  get scale(): number {
    return QUALITY_SCALE[this.quality];
  }

  requestRender(): void {
    this.dirty = true;
  }

  duration(): number {
    return projectDuration(this.getProject());
  }

  play(): void {
    if (this.playing) return;
    const dur = this.duration();
    if (dur <= 0) return;
    if (this.time >= dur - 1 / 60) this.time = 0;
    this.playing = true;
    this.startPerf = performance.now();
    this.startTime = this.time;
    if (this.rate === 1) void this.audio.play(this.getProject(), this.time).catch((e) => { this.lastError = String(e); });
    this.onState();
  }

  pause(): void {
    if (!this.playing) return;
    this.playing = false;
    this.audio.stop();
    for (const el of this.media.allVideos().values()) el.pause();
    this.time = snapToFrame(this.time, this.getProject().settings.fps);
    this.syncVideos(this.time, false);
    this.requestRender();
    this.onState();
  }

  toggle(): void {
    if (this.playing) this.pause(); else this.play();
  }

  stop(): void {
    this.pause();
    this.seek(0);
  }

  seek(t: number): void {
    const dur = this.duration();
    this.time = Math.max(0, Math.min(t, Math.max(0, dur)));
    if (this.playing) {
      this.startPerf = performance.now();
      this.startTime = this.time;
      if (this.rate === 1) void this.audio.play(this.getProject(), this.time);
    }
    this.syncVideos(this.time, this.playing);
    this.requestRender();
    this.onTime(this.time);
  }

  step(frames: number): void {
    this.pause();
    const fps = this.getProject().settings.fps;
    this.seek(snapToFrame(this.time + frames / fps, fps));
  }

  setRate(r: number): void {
    this.rate = r;
    if (this.playing) {
      this.startPerf = performance.now();
      this.startTime = this.time;
      if (r === 1) void this.audio.play(this.getProject(), this.time); else this.audio.stop();
    }
  }

  /** Called whenever the project changes (edits). */
  projectChanged(): void {
    const p = this.getProject();
    const live = new Set(Object.keys(p.clips));
    this.media.prune(live);
    this.renderer.prune(live);
    if (this.playing && this.rate === 1) void this.audio.play(p, this.time);
    this.syncVideos(this.time, this.playing);
    this.requestRender();
  }

  private syncVideos(t: number, playing: boolean): void {
    const p = this.getProject();
    const fps = p.settings.fps;
    const active = new Set<string>();
    for (const { clip, sourceT } of visualClipsAt(p, t)) {
      if (clip.kind !== "video" || !clip.assetId) continue;
      const asset = p.assets[clip.assetId];
      if (!asset) continue;
      const el = this.media.video(clip, asset);
      if (!el) continue;
      active.add(clip.id);
      const needsSeekMode = !playing || clip.reverse || clip.freezeAt !== undefined || this.rate * clip.speed > 16;
      if (needsSeekMode) {
        if (!el.paused) el.pause();
        if (Math.abs(el.currentTime - sourceT) > 0.5 / fps && !el.seeking) el.currentTime = sourceT;
      } else {
        const rate = Math.max(0.0625, Math.min(16, clip.speed * this.rate));
        if (Math.abs(el.playbackRate - rate) > 1e-3) el.playbackRate = rate;
        if (el.paused) {
          el.currentTime = sourceT;
          void el.play().catch(() => undefined);
        } else if (Math.abs(el.currentTime - sourceT) > 0.2) {
          el.currentTime = sourceT;
        }
      }
    }
    // Pause inactive clips; pre-roll clips that begin within the next second.
    for (const [clipId, el] of this.media.allVideos()) {
      if (active.has(clipId)) continue;
      if (!el.paused) el.pause();
      const c = p.clips[clipId];
      if (c && c.start > t && c.start - t < 1 && !el.seeking) {
        const st = sourceTimeExtended(c, c.start, p.assets[c.assetId ?? ""]?.duration ?? 0);
        if (Math.abs(el.currentTime - st) > 0.05) el.currentTime = st;
      }
    }
  }

  private frameLoop = (): void => {
    this.raf = requestAnimationFrame(this.frameLoop);
    const p = this.getProject();
    if (this.playing) {
      const audioT = this.rate === 1 ? this.audio.clockTime() : null;
      const t = audioT ?? this.startTime + ((performance.now() - this.startPerf) / 1000) * this.rate;
      const dur = projectDuration(p);
      if (t >= dur) {
        if (this.loop && dur > 0) { this.seek(0); return; }
        this.time = dur;
        this.pause();
        this.onTime(this.time);
        return;
      }
      this.time = t;
      this.syncVideos(t, true);
      this.dirty = true;
      this.onTime(t);
    }
    if (!this.dirty) return;
    this.dirty = false;
    try {
      this.renderer.render(this.override ? this.override(p) : p, this.time, this.scale);
      this.lastError = null;
      if (this.playing && this.adaptive) {
        if (this.renderer.stats.ms > 28) this.slowFrames++; else this.slowFrames = Math.max(0, this.slowFrames - 1);
        if (this.slowFrames > 30) {
          const order: PreviewQuality[] = ["full", "high", "medium", "low", "draft"];
          const i = order.indexOf(this.quality);
          if (i < order.length - 1) { this.quality = order[i + 1]; this.onState(); }
          this.slowFrames = 0;
        }
      }
    } catch (e) {
      this.lastError = e instanceof Error ? e.message : String(e);
    }
    if (this.renderer.stats.missing > 0 && !this.playing) {
      // Re-render shortly while media is still loading.
      setTimeout(() => this.requestRender(), 120);
    }
  };

  dispose(): void {
    cancelAnimationFrame(this.raf);
    this.audio.stop();
    this.media.dispose();
    this.renderer.dispose();
  }
}

export function clipAtTime(p: Project, trackId: string, t: number) {
  return Object.values(p.clips).find((c) => c.trackId === trackId && t >= c.start && t < clipEnd(c));
}
