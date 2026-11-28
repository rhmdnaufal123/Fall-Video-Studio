// AI smart tools and the async executors for plan follow-ups.
import { authenticatedFetch } from "@spacefast/zero/client";
import { ArrayBufferTarget, Muxer } from "webm-muxer";
import { addTrack, applyTransitionToAllCuts, closeGaps, findFreeStart, insertClip, setTransition, splitAt, updateClips } from "../../shared/edits";
import { type AssetRef, type Clip, type Project, clipEnd, clipsOnTrack, createClip, createTextData, frameSize, projectDuration, resolutionLabel, uid } from "../../shared/model";
import { GENERATED_SOUNDS, AUDIO_EFFECT_MAP, defaultAudioParams } from "../../shared/presets/audio";
import { TEXT_TEMPLATE_MAP, buildTextTemplate } from "../../shared/presets/text-templates";
import { getTransition } from "../../shared/presets/transitions";
import { type Cue, estimateWordTimings, parseSubtitles, toSRT, toVTT, wordsToCues } from "../../shared/subtitles";
import { BACKGROUND_MAP } from "../../shared/presets/color-backgrounds";
import { detectBeats, detectSilence, encodeWav } from "../engine/audio/analysis";
import { autoColor, detectScenes, smartCropPath } from "../engine/video-analysis";
import { addBlobAsset, addGeneratedSound, audio, media } from "../state/editor";
import { store } from "../state/store";
import { type PlanOp, type Storyboard, cutRanges } from "./plan";

const mainVideoTrack = (p: Project) => p.tracks.find((t) => t.type === "video");

function busy(label: string, progress = 0) { store.set({ busy: { label, progress } }); }
function done() { store.set({ busy: null }); }

// ---------------------------------------------------------------------------
// Auto subtitle (speech-to-text through the server)
// ---------------------------------------------------------------------------

async function encodeChunk(buf: AudioBuffer, from: number, to: number): Promise<{ blob: Blob; mime: string }> {
  // Resample to 16 kHz mono for speech recognition.
  const len = Math.max(1, Math.ceil((to - from) * 16000));
  const ctx = new OfflineAudioContext(1, len, 16000);
  const src = ctx.createBufferSource();
  src.buffer = buf;
  src.connect(ctx.destination);
  src.start(0, from, to - from);
  const mono = await ctx.startRendering();
  if (typeof AudioEncoder !== "undefined") {
    try {
      const ok = (await AudioEncoder.isConfigSupported({ codec: "opus", sampleRate: 16000, numberOfChannels: 1, bitrate: 32000 })).supported;
      if (ok) {
        const muxer = new Muxer({ target: new ArrayBufferTarget(), audio: { codec: "A_OPUS", sampleRate: 16000, numberOfChannels: 1 }, firstTimestampBehavior: "offset" });
        const enc = new AudioEncoder({ output: (c, m) => muxer.addAudioChunk(c, m), error: () => undefined });
        enc.configure({ codec: "opus", sampleRate: 16000, numberOfChannels: 1, bitrate: 32000 });
        const data = mono.getChannelData(0);
        for (let o = 0; o < data.length; o += 4000) {
          const n = Math.min(4000, data.length - o);
          const ad = new AudioData({ format: "f32-planar", sampleRate: 16000, numberOfFrames: n, numberOfChannels: 1, timestamp: Math.round((o / 16000) * 1e6), data: data.slice(o, o + n) });
          enc.encode(ad);
          ad.close();
        }
        await enc.flush();
        muxer.finalize();
        return { blob: new Blob([muxer.target.buffer], { type: "audio/webm" }), mime: "audio/webm" };
      }
    } catch { /* fall back to WAV */ }
  }
  return { blob: encodeWav(mono), mime: "audio/wav" };
}

/** Transcribes the dialogue (voice tracks, else everything) and creates timed caption clips. */
export async function autoSubtitle(language: "id" | "en", templateId = "clean-subtitle", mode: "plain" | "word-highlight" | "karaoke" | "word-pop" = "word-highlight"): Promise<number> {
  const p = store.project;
  const dur = projectDuration(p);
  if (dur <= 0) throw new Error("Add video or audio with speech first.");
  const voice = p.tracks.filter((t) => t.type === "voice");
  const hasVoice = voice.some((t) => clipsOnTrack(p, t.id).length > 0);
  const muted = p.tracks.map((t) => ({ ...t, muted: hasVoice ? t.type !== "voice" : t.type === "music" || t.type === "sfx" || t.muted }));
  busy("Extracting dialogue audio…", 0.05);
  const mix = await audio.mixdown({ ...p, tracks: muted }, 0, dur, 48000);
  const chunk = 30;
  const words: { text: string; start: number; end: number }[] = [];
  try {
    for (let t0 = 0; t0 < dur; t0 += chunk) {
      const t1 = Math.min(dur, t0 + chunk);
      busy(`Transcribing ${Math.round(t0)}–${Math.round(t1)}s…`, t0 / dur);
      const { blob, mime } = await encodeChunk(mix, t0, t1);
      const res = await authenticatedFetch(`/api/transcribe?lang=${language}`, { method: "POST", headers: { "content-type": mime }, body: blob });
      const j = (await res.json().catch(() => ({}))) as { words?: { text: string; start: number; end: number }[]; message?: string };
      if (!res.ok) throw new Error(j.message ?? `Transcription failed (HTTP ${res.status}).`);
      for (const w of j.words ?? []) words.push({ text: w.text, start: w.start + t0, end: w.end + t0 });
    }
  } finally { done(); }
  if (!words.length) throw new Error("No speech was recognised.");
  return addCaptions(wordsToCues(words), templateId, mode);
}

/** Places cues on a dedicated subtitle track using a text template's style. */
export function addCaptions(cues: Cue[], templateId = "clean-subtitle", mode: "plain" | "word-highlight" | "karaoke" | "word-pop" = "plain"): number {
  let p = store.project;
  let track = p.tracks.find((t) => t.type === "text" && t.name === "Subtitles");
  if (!track) { const r = addTrack(p, "text", 0); p = r.project; track = { ...r.track, name: "Subtitles" }; p = { ...p, tracks: p.tracks.map((t) => (t.id === track!.id ? track! : t)) }; }
  const tpl = TEXT_TEMPLATE_MAP[templateId] ?? TEXT_TEMPLATE_MAP["clean-subtitle"];
  const styleLayer = tpl.layers.find((l) => l.kind === "text");
  const scaleF = p.settings.height / 1080;
  for (const c of cues) {
    const td = createTextData(c.text, { ...styleLayer?.style, fontSize: (styleLayer?.style?.fontSize ?? 44) * scaleF, strokeWidth: (styleLayer?.style?.strokeWidth ?? 0) * scaleF, boxPadding: (styleLayer?.style?.boxPadding ?? 18) * scaleF });
    td.boxWidth = p.settings.width * 0.8;
    td.animIn = { ...td.animIn, preset: mode === "word-pop" ? "pop-words" : "fade", duration: 0.15 };
    const words = c.words ?? estimateWordTimings(c.text, c.start, c.end);
    td.caption = { mode, highlightColor: "#ffd400", words: words.map((w) => ({ text: w.text, start: w.start - c.start, end: w.end - c.start })) };
    const clip = createClip({ trackId: track.id, kind: "text", start: c.start, duration: Math.max(0.3, c.end - c.start), name: c.text.slice(0, 40), text: td });
    clip.transform = { ...clip.transform, y: p.settings.height * (styleLayer?.y ?? 0.36) };
    p = insertClip(p, { ...clip, start: findFreeStart(p, track.id, c.start, clip.duration) });
  }
  store.commit(p);
  return cues.length;
}

export async function importSubtitleFile(file: File, templateId: string): Promise<number> {
  const cues = parseSubtitles(await file.text());
  return addCaptions(cues, templateId, "plain");
}

export function exportSubtitles(format: "srt" | "vtt"): string {
  const p = store.project;
  const track = p.tracks.find((t) => t.name === "Subtitles") ?? p.tracks.find((t) => t.type === "text");
  const cues = (track ? clipsOnTrack(p, track.id) : []).filter((c) => c.text).map((c) => ({ start: c.start, end: clipEnd(c), text: c.text!.content }));
  if (!cues.length) throw new Error("No subtitle/text clips to export.");
  return format === "srt" ? toSRT(cues) : toVTT(cues);
}

// ---------------------------------------------------------------------------
// Smart editing tools
// ---------------------------------------------------------------------------

export async function removeSilence(thresholdDb = -40): Promise<number> {
  const p = store.project;
  const candidates = [...p.tracks.filter((t) => t.type === "voice"), mainVideoTrack(p)].filter(Boolean) as Project["tracks"];
  let removed = 0;
  let next = p;
  for (const track of candidates) {
    const ranges: { start: number; end: number }[] = [];
    for (const c of clipsOnTrack(next, track.id)) {
      const a = next.assets[c.assetId ?? ""];
      if (!a || (!a.hasAudio && a.type !== "audio")) continue;
      busy(`Analysing silence in ${c.name}…`, 0.3);
      const buf = await audio.load(a);
      if (!buf) continue;
      for (const s of detectSilence(buf, thresholdDb, 0.7)) {
        const st = c.start + (s.start - c.sourceIn) / c.speed;
        const en = c.start + (s.end - c.sourceIn) / c.speed;
        const a0 = Math.max(c.start, st), a1 = Math.min(clipEnd(c), en);
        if (a1 - a0 > 0.3) ranges.push({ start: a0, end: a1 });
      }
    }
    if (ranges.length) { next = cutRanges(next, track.id, ranges); removed += ranges.length; }
  }
  done();
  if (removed) store.commit(next);
  return removed;
}

export async function detectScenesAndSplit(): Promise<number> {
  const p = store.project;
  const track = mainVideoTrack(p);
  if (!track) return 0;
  let next = p;
  let count = 0;
  for (const c of clipsOnTrack(p, track.id)) {
    const a = p.assets[c.assetId ?? ""];
    if (c.kind !== "video" || !a) continue;
    const cuts = await detectScenes(media, a, { onProgress: (f) => busy(`Detecting scenes in ${c.name}…`, f) });
    for (const ct of cuts) {
      const tt = c.start + (ct - c.sourceIn) / c.speed;
      if (tt > c.start + 0.3 && tt < clipEnd(c) - 0.3) { next = splitAt(next, tt, undefined); count++; }
    }
  }
  done();
  if (count) store.commit(next);
  return count;
}

function firstMusicBuffer(p: Project): { clip: Clip; buf: AudioBuffer } | null {
  for (const t of p.tracks.filter((x) => x.type === "music")) {
    for (const c of clipsOnTrack(p, t.id)) {
      const buf = audio.buffer(c.assetId ?? "");
      if (buf) return { clip: c, buf };
    }
  }
  return null;
}

/** Splits the main video track on musical beats and adds transitions there. */
export async function beatSync(transitionId = "flash-cut", everyNBeats = 4): Promise<number> {
  const p = store.project;
  for (const t of p.tracks.filter((x) => x.type === "music")) for (const c of clipsOnTrack(p, t.id)) { const a = p.assets[c.assetId ?? ""]; if (a) await audio.load(a); }
  const m = firstMusicBuffer(p);
  if (!m) throw new Error("Add music to a Music track first.");
  busy("Detecting beats…", 0.4);
  const { bpm, beats } = detectBeats(m.buf);
  done();
  const track = mainVideoTrack(p);
  if (!track) return 0;
  const times = beats.map((b) => m.clip.start + (b - m.clip.sourceIn) / m.clip.speed).filter((t, i) => i % everyNBeats === 0 && t > m.clip.start && t < clipEnd(m.clip));
  let next = p;
  for (const tt of times) next = splitAt(next, tt, clipsOnTrack(next, track.id).map((c) => c.id));
  const tr = getTransition(transitionId);
  next = applyTransitionToAllCuts(next, tr.id, Math.min(0.4, 60 / bpm / 2));
  store.commit(next);
  store.toast(`Beat sync: ${bpm} BPM, ${times.length} cuts.`, "success");
  return times.length;
}

export async function autoColorClips(ids?: string[]): Promise<number> {
  const p = store.project;
  const targets = (ids?.length ? ids : Object.keys(p.clips)).map((id) => p.clips[id]).filter((c) => c && (c.kind === "video" || c.kind === "image"));
  let next = p;
  for (const [i, c] of targets.entries()) {
    busy(`Auto colour ${i + 1}/${targets.length}…`, i / targets.length);
    const a = p.assets[c.assetId ?? ""];
    if (!a) continue;
    const g = await autoColor(media, a, c.sourceIn, c.sourceIn + c.duration * c.speed);
    next = updateClips(next, [c.id], (cc) => ({ ...cc, color: { ...cc.color, ...g } }));
  }
  done();
  store.commit(next);
  return targets.length;
}

/** Changes the project aspect ratio and keeps the subject in frame (auto reframe / smart crop). */
export async function autoReframe(aspect: string): Promise<void> {
  const p = store.project;
  const { width, height } = frameSize(resolutionLabel(p.settings.width, p.settings.height), aspect);
  let next: Project = { ...p, settings: { ...p.settings, aspect, width, height } };
  const vids = Object.values(p.clips).filter((c) => c.kind === "video" || c.kind === "image");
  for (const [i, c] of vids.entries()) {
    const a = p.assets[c.assetId ?? ""];
    if (!a) continue;
    busy(`Reframing ${i + 1}/${vids.length}…`, i / vids.length);
    const fit = Math.min(width / a.width, height / a.height);
    const fill = Math.max(width / a.width, height / a.height);
    const scale = fill / fit;
    const dispW = a.width * fit * scale;
    const maxShift = Math.max(0, (dispW - width) / 2);
    let kfs: Clip["keyframes"]["x"] = [];
    if (a.type === "video") {
      const path = await smartCropPath(media, a, c.sourceIn, c.sourceIn + c.duration * c.speed, 10);
      kfs = path.map((pt) => ({ t: (pt.t - c.sourceIn) / c.speed, v: Math.max(-maxShift, Math.min(maxShift, (0.5 - pt.cx) * dispW)), ease: "easeInOut" as const }));
    } else {
      const [pt] = await smartCropPath(media, a, 0, 0, 1).catch(() => [{ t: 0, cx: 0.5, cy: 0.5 }]);
      kfs = [{ t: 0, v: Math.max(-maxShift, Math.min(maxShift, (0.5 - (pt?.cx ?? 0.5)) * dispW)), ease: "linear" }];
    }
    next = updateClips(next, [c.id], (cc) => ({ ...cc, transform: { ...cc.transform, scale, x: kfs![0]?.v ?? 0 }, keyframes: kfs!.length > 1 ? { ...cc.keyframes, x: kfs } : cc.keyframes }));
  }
  done();
  store.commit(next);
}

export function audioCleanup(ids?: string[], voiceOnly = false): number {
  const p = store.project;
  const targets = (ids?.length ? ids : Object.keys(p.clips)).map((id) => p.clips[id]).filter((c) => {
    if (!c) return false;
    const tr = p.tracks.find((t) => t.id === c.trackId);
    return (c.kind === "audio" && tr?.type !== "music" && tr?.type !== "sfx") || (c.kind === "video" && p.assets[c.assetId ?? ""]?.hasAudio);
  });
  const chain = voiceOnly ? ["voice-enhance"] : ["rumble-remove", "noise-reduction", "voice-enhance", "de-esser", "podcast-comp"];
  store.commit(updateClips(p, targets.map((c) => c.id), (c) => ({
    ...c, audio: { ...c.audio, effects: [...c.audio.effects.filter((e) => !chain.includes(e.type)), ...chain.map((id) => ({ id: uid("afx"), type: id, enabled: true, params: defaultAudioParams(AUDIO_EFFECT_MAP[id]) }))] },
  })));
  return targets.length;
}

export async function addMusicCategory(category: string, volume = 0.55): Promise<void> {
  const s = GENERATED_SOUNDS.find((g) => g.kind === "music" && g.category.toLowerCase() === category.toLowerCase()) ?? GENERATED_SOUNDS.find((g) => g.kind === "music");
  if (!s) return;
  await addGeneratedSound(s.id, 0);
  const p = store.project;
  const sel = store.get().selection[0];
  const dur = projectDuration(p);
  if (sel && p.clips[sel]) {
    const c = p.clips[sel];
    store.commit(updateClips(p, [sel], (cc) => ({ ...cc, start: 0, duration: Math.min(cc.duration, Math.max(2, dur)), audio: { ...cc.audio, volume, fadeOut: 2, duckUnderVoice: true } })));
    void c;
  }
}

export async function addSfxCategory(category: string, at: "cuts" | number): Promise<number> {
  const s = GENERATED_SOUNDS.find((g) => g.kind === "sfx" && g.category.toLowerCase() === category.toLowerCase()) ?? GENERATED_SOUNDS.find((g) => g.recipe === "whoosh");
  if (!s) return 0;
  const p = store.project;
  const times = at === "cuts" ? p.transitions.map((t) => { const a = p.clips[t.fromClipId]; return a ? clipEnd(a) - 0.3 : 0; }).filter((t) => t > 0) : [at];
  for (const tt of times.slice(0, 30)) await addGeneratedSound(s.id, Math.max(0, tt));
  return times.length;
}

/** Suggests transitions for every cut based on how different the two sides are. */
export function suggestTransitions(): number {
  const p = store.project;
  let next = p;
  let n = 0;
  for (const track of p.tracks) {
    const list = clipsOnTrack(p, track.id);
    for (let i = 0; i < list.length - 1; i++) {
      const a = list[i], b = list[i + 1];
      if (Math.abs(b.start - clipEnd(a)) > 0.05 || p.transitions.some((t) => t.fromClipId === a.id)) continue;
      const sameAsset = a.assetId && a.assetId === b.assetId;
      const type = sameAsset ? "cross-dissolve" : a.kind === "background" || b.kind === "background" ? "zoom-blur" : i % 3 === 0 ? "push-left" : i % 3 === 1 ? "blur-dissolve" : "light-leak";
      const pr = getTransition(type);
      next = setTransition(next, a.id, b.id, pr.id, pr.duration, pr.params);
      n++;
    }
  }
  store.commit(next);
  return n;
}

// ---------------------------------------------------------------------------
// Auto edit & script/text to video
// ---------------------------------------------------------------------------

/** Builds a draft from several videos: scene detection → best segments → transitions → music. */
export async function autoEdit(assetIds: string[], opts: { targetSeconds: number; music: string; subtitles: boolean; language: "id" | "en" }): Promise<void> {
  let p = store.project;
  const track = mainVideoTrack(p) ?? addTrack(p, "video").track;
  if (!p.tracks.find((t) => t.id === track.id)) p = { ...p, tracks: [...p.tracks, track] };
  const segments: { asset: AssetRef; from: number; to: number; score: number }[] = [];
  for (const [i, id] of assetIds.entries()) {
    const a = p.assets[id];
    if (!a || a.type !== "video") continue;
    busy(`Analysing ${a.name} (${i + 1}/${assetIds.length})…`, i / assetIds.length);
    const cuts = await detectScenes(media, a, { sampleRate: 3 });
    const bounds = [0, ...cuts, a.duration];
    let silences: { start: number; end: number }[] = [];
    if (a.hasAudio) { const buf = await audio.load(a); if (buf) silences = detectSilence(buf, -45, 1.2); }
    for (let k = 0; k < bounds.length - 1; k++) {
      const s = bounds[k], e = bounds[k + 1];
      if (e - s < 0.8) continue;
      const silentPart = silences.reduce((acc, r) => acc + Math.max(0, Math.min(e, r.end) - Math.max(s, r.start)), 0) / (e - s);
      const len = Math.min(e - s, 4);
      const mid = s + (e - s - len) / 2;
      segments.push({ asset: a, from: mid, to: mid + len, score: (1 - silentPart) + Math.min(1, (e - s) / 6) * 0.3 });
    }
  }
  if (!segments.length) { done(); throw new Error("Select at least one video in the Media panel."); }
  // Keep the best segments until the target duration, then restore chronological order per file.
  const chosen = [...segments].sort((a, b) => b.score - a.score);
  const keep: typeof segments = [];
  let total = 0;
  for (const s of chosen) { if (total >= opts.targetSeconds) break; keep.push(s); total += s.to - s.from; }
  keep.sort((a, b) => assetIds.indexOf(a.asset.id) - assetIds.indexOf(b.asset.id) || a.from - b.from);
  let at = clipsOnTrack(p, track.id).reduce((m, c) => Math.max(m, clipEnd(c)), 0);
  for (const s of keep) {
    const c = createClip({ trackId: track.id, kind: "video", assetId: s.asset.id, start: at, duration: s.to - s.from, sourceIn: s.from, name: s.asset.name });
    p = insertClip(p, c);
    at += c.duration;
  }
  p = closeGaps(p, track.id);
  p = applyTransitionToAllCuts(p, "cross-dissolve", 0.5);
  done();
  store.commit(p);
  if (opts.music) await addMusicCategory(opts.music, 0.5);
  if (opts.subtitles) await autoSubtitle(opts.language).catch((e) => store.toast(String(e instanceof Error ? e.message : e), "warning", 7000));
}

export interface StockHit { thumb: string; downloadUrl: string; previewUrl: string; title: string; provider: string; creator: string; license: string; licenseUrl: string; attribution: string; pageUrl: string; commercialUse: "allowed" | "restricted" | "unknown"; width: number; height: number; duration: number; type: "video" | "image" | "audio"; id: string }

export async function searchStock(provider: string, query: string, type: "video" | "image" | "audio", extra: Record<string, unknown> = {}): Promise<StockHit[]> {
  const res = await authenticatedFetch("/api/assets/search", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ provider, query, type, ...extra }) });
  const j = (await res.json().catch(() => ({}))) as { items?: StockHit[]; message?: string };
  if (!res.ok) throw new Error(j.message ?? `Search failed (HTTP ${res.status}).`);
  return j.items ?? [];
}

/** Downloads an online asset (via its CDN URL) and records its licence. */
export async function downloadStock(hit: StockHit, onProgress?: (f: number) => void): Promise<AssetRef | null> {
  let res: Response;
  try {
    res = await fetch(hit.downloadUrl, { mode: "cors" });
  } catch {
    throw new Error(`The provider's file server does not allow direct downloads from the browser. Open ${hit.pageUrl} to download it, then import the file.`);
  }
  if (!res.ok || !res.body) throw new Error(`Download failed (HTTP ${res.status}).`);
  const total = Number(res.headers.get("content-length")) || 0;
  const reader = res.body.getReader();
  const parts: Uint8Array[] = [];
  let got = 0;
  for (;;) {
    const { value, done: d } = await reader.read();
    if (d) break;
    parts.push(value);
    got += value.length;
    if (total) onProgress?.(got / total);
  }
  const type = res.headers.get("content-type") ?? (hit.type === "video" ? "video/mp4" : hit.type === "audio" ? "audio/mpeg" : "image/jpeg");
  const ext = type.includes("mp4") ? "mp4" : type.includes("webm") ? "webm" : type.includes("png") ? "png" : type.includes("mpeg") ? "mp3" : type.includes("jpeg") ? "jpg" : "bin";
  const blob = new Blob(parts as BlobPart[], { type });
  const license = { provider: hit.provider, creator: hit.creator, licenseType: hit.license, sourceUrl: hit.pageUrl, attribution: hit.attribution, downloadedAt: new Date().toISOString(), commercialUse: hit.commercialUse };
  return addBlobAsset(blob, `${hit.title.slice(0, 50) || hit.provider}.${ext}`, { source: "online", provider: hit.provider, sourceUrl: hit.pageUrl, license });
}

/** Builds an editable draft timeline from a storyboard (Script / Text to Video). */
export async function buildFromStoryboard(sb: Storyboard, opts: { provider: string; useStock: boolean }): Promise<void> {
  let p = store.project;
  const videoT = mainVideoTrack(p)!;
  const textT = p.tracks.find((t) => t.type === "text")!;
  const overlayT = p.tracks.find((t) => t.type === "overlay")!;
  let at = clipsOnTrack(p, videoT.id).reduce((m, c) => Math.max(m, clipEnd(c)), 0);
  const sceneClips: Clip[] = [];
  const cues: Cue[] = [];
  const failures: string[] = [];
  for (const [i, sc] of sb.scenes.entries()) {
    busy(`Scene ${i + 1}/${sb.scenes.length}: ${sc.visualQuery}`, i / sb.scenes.length);
    let clip: Clip | null = null;
    if (opts.useStock) {
      try {
        const hits = await searchStock(opts.provider, sc.visualQuery, sc.visualType, { orientation: p.settings.width >= p.settings.height ? "landscape" : "portrait" });
        const hit = hits.find((h) => h.type === sc.visualType) ?? hits[0];
        if (hit) {
          const asset = await downloadStock(hit);
          if (asset) {
            p = store.project;
            clip = createClip({ trackId: videoT.id, kind: asset.type === "image" ? "image" : "video", assetId: asset.id, start: at, duration: asset.type === "video" ? Math.min(sc.duration, asset.duration) : sc.duration, name: sc.visualQuery });
          }
        }
      } catch (e) { failures.push(`${sc.visualQuery}: ${e instanceof Error ? e.message : String(e)}`); }
    }
    if (!clip) {
      const bg = BACKGROUND_MAP[["grad-night", "aurora", "radial-spot", "medical-blue", "blobs-neon"][i % 5]];
      clip = createClip({ trackId: videoT.id, kind: "background", start: at, duration: sc.duration, name: `Replace: ${sc.visualQuery}`, background: { preset: bg.id, ...bg.data }, label: "#ffb000" });
    }
    clip.duration = sc.duration;
    if (sc.motion) clip.motion = { preset: sc.motion, intensity: 1, speed: 1 };
    if (sc.effect) clip.effects = [{ id: uid("fx"), type: sc.effect, enabled: true, mix: 1, params: {} }];
    p = insertClip(store.project, clip);
    sceneClips.push(clip);
    if (sc.onScreenText && sc.textTemplate && TEXT_TEMPLATE_MAP[sc.textTemplate]) {
      const built = buildTextTemplate(TEXT_TEMPLATE_MAP[sc.textTemplate], { start: at, textTrackId: textT.id, shapeTrackId: overlayT.id, width: p.settings.width, height: p.settings.height, duration: sc.duration, groupId: uid("grp") });
      const firstText = built.find((c) => c.text);
      if (firstText?.text) firstText.text = { ...firstText.text, content: sc.onScreenText };
      for (const c of built) p = insertClip(p, { ...c, start: findFreeStart(p, c.trackId, c.start, c.duration) });
    }
    if (sc.narration) cues.push({ start: at, end: at + sc.duration, text: sc.narration });
    store.commit(p);
    at += sc.duration;
  }
  p = store.project;
  for (let i = 0; i < sceneClips.length - 1; i++) {
    const tr = sb.scenes[i].transition;
    if (tr) { const pr = getTransition(tr); p = setTransition(p, sceneClips[i].id, sceneClips[i + 1].id, pr.id, Math.min(0.8, pr.duration), pr.params); }
  }
  store.commit(p);
  done();
  if (cues.length) addCaptions(cues, sb.subtitleTemplate, "word-highlight");
  await addMusicCategory(sb.music, 0.45);
  const sfxTimes = sb.scenes.map((s, i) => ({ s, t: sb.scenes.slice(0, i).reduce((a, x) => a + x.duration, 0) })).filter((x) => x.s.sfx);
  for (const x of sfxTimes.slice(0, 12)) await addSfxCategory(x.s.sfx, x.t);
  if (failures.length) store.toast(`Some scenes use placeholders (replace them in the Inspector): ${failures.slice(0, 2).join(" · ")}`, "warning", 9000);
}

/** Runs plan follow-ups that need engine work. */
export async function runFollowUps(ops: PlanOp[]): Promise<void> {
  for (const op of ops) {
    const a = (k: string, d = "") => op.args.find((x) => x.key === k)?.value ?? d;
    try {
      if (op.op === "add_music") await addMusicCategory(a("category", "Cinematic"), Number(a("volume", "0.55")) || 0.55);
      else if (op.op === "add_sfx") await addSfxCategory(a("category", "Whoosh"), a("at", "cuts") === "cuts" ? "cuts" : Number(a("at", "0")));
      else if (op.op === "add_subtitles") await autoSubtitle(a("language", "en") === "id" ? "id" : "en", a("template", "clean-subtitle"));
      else if (op.op === "beat_sync_transitions") await beatSync(a("transition", "flash-cut"));
      else if (op.op === "remove_silence") await removeSilence(Number(a("threshold_db", "-40")) || -40);
      else if (op.op === "detect_scenes") await detectScenesAndSplit();
      else if (op.op === "auto_color") await autoColorClips(store.get().selection);
    } catch (e) {
      store.toast(`${op.op.replace(/_/g, " ")}: ${e instanceof Error ? e.message : String(e)}`, "warning", 8000);
    }
  }
}
