// Audio analysis: waveform peaks, RMS envelope, silence detection,
// beat / BPM detection and loudness normalisation.

export function mixToMono(buf: AudioBuffer): Float32Array {
  const n = buf.length;
  const out = new Float32Array(n);
  for (let c = 0; c < buf.numberOfChannels; c++) {
    const d = buf.getChannelData(c);
    for (let i = 0; i < n; i++) out[i] += d[i] / buf.numberOfChannels;
  }
  return out;
}

const peakCache = new WeakMap<AudioBuffer, Map<number, Float32Array>>();

/** Min/max peaks: returns 2*n values [min0,max0,min1,max1...]. */
export function peaks(buf: AudioBuffer, n: number): Float32Array {
  let m = peakCache.get(buf);
  if (!m) { m = new Map(); peakCache.set(buf, m); }
  const hit = m.get(n);
  if (hit) return hit;
  const out = new Float32Array(n * 2);
  const step = buf.length / n;
  const chans = Array.from({ length: buf.numberOfChannels }, (_, c) => buf.getChannelData(c));
  for (let i = 0; i < n; i++) {
    let lo = 1, hi = -1;
    const s = Math.floor(i * step);
    const e = Math.min(buf.length, Math.floor((i + 1) * step));
    const stride = Math.max(1, Math.floor((e - s) / 64));
    for (let j = s; j < e; j += stride) {
      for (const d of chans) { const v = d[j]; if (v < lo) lo = v; if (v > hi) hi = v; }
    }
    out[i * 2] = lo === 1 ? 0 : lo;
    out[i * 2 + 1] = hi === -1 ? 0 : hi;
  }
  m.set(n, out);
  return out;
}

const rmsCache = new WeakMap<AudioBuffer, Map<number, Float32Array>>();

export function rmsEnvelope(buf: AudioBuffer, rate: number): Float32Array {
  let m = rmsCache.get(buf);
  if (!m) { m = new Map(); rmsCache.set(buf, m); }
  const hit = m.get(rate);
  if (hit) return hit;
  const win = Math.max(1, Math.floor(buf.sampleRate / rate));
  const n = Math.ceil(buf.length / win);
  const out = new Float32Array(n);
  const chans = Array.from({ length: buf.numberOfChannels }, (_, c) => buf.getChannelData(c));
  for (let i = 0; i < n; i++) {
    let sum = 0, count = 0;
    for (let j = i * win; j < Math.min(buf.length, (i + 1) * win); j += 2) {
      for (const d of chans) { sum += d[j] * d[j]; count++; }
    }
    out[i] = Math.sqrt(sum / Math.max(1, count));
  }
  m.set(rate, out);
  return out;
}

export interface Interval { start: number; end: number }

/** Finds silent stretches (in source seconds) quieter than thresholdDb lasting at least minDuration. */
export function detectSilence(buf: AudioBuffer, thresholdDb = -40, minDuration = 0.6, padding = 0.1): Interval[] {
  const rate = 100;
  const env = rmsEnvelope(buf, rate);
  const th = Math.pow(10, thresholdDb / 20);
  const out: Interval[] = [];
  let startIdx = -1;
  for (let i = 0; i <= env.length; i++) {
    const silent = i < env.length && env[i] < th;
    if (silent && startIdx < 0) startIdx = i;
    if (!silent && startIdx >= 0) {
      const s = startIdx / rate + padding;
      const e = i / rate - padding;
      if (e - s >= minDuration - 2 * padding) out.push({ start: Math.max(0, s), end: Math.min(buf.duration, e) });
      startIdx = -1;
    }
  }
  return out;
}

/** Onset-based beat detection with tempo estimation by autocorrelation. */
export function detectBeats(buf: AudioBuffer): { bpm: number; beats: number[] } {
  const rate = 100;
  const mono = mixToMono(buf);
  const win = Math.floor(buf.sampleRate / rate);
  const n = Math.floor(mono.length / win);
  // Low-frequency-weighted energy flux.
  const energy = new Float32Array(n);
  let lp = 0;
  for (let i = 0; i < n; i++) {
    let e = 0;
    for (let j = i * win; j < (i + 1) * win; j++) { lp = lp * 0.9 + mono[j] * 0.1; e += lp * lp + mono[j] * mono[j] * 0.3; }
    energy[i] = Math.sqrt(e / win);
  }
  const flux = new Float32Array(n);
  for (let i = 1; i < n; i++) flux[i] = Math.max(0, energy[i] - energy[i - 1]);
  // Tempo via autocorrelation over 60–180 BPM.
  let bestLag = 50, bestScore = -1;
  for (let lag = Math.floor((60 / 180) * rate); lag <= Math.floor((60 / 60) * rate); lag++) {
    let s = 0;
    for (let i = lag; i < n; i++) s += flux[i] * flux[i - lag];
    if (s > bestScore) { bestScore = s; bestLag = lag; }
  }
  let bpm = (60 * rate) / bestLag;
  while (bpm < 80) bpm *= 2;
  while (bpm > 170) bpm /= 2;
  // Adaptive threshold peak picking.
  const beats: number[] = [];
  const minGap = Math.floor((60 / bpm) * rate * 0.6);
  let last = -minGap;
  for (let i = 8; i < n - 1; i++) {
    let mean = 0;
    for (let j = i - 8; j < i + 8 && j < n; j++) mean += flux[j];
    mean /= 16;
    if (flux[i] > mean * 1.8 && flux[i] > flux[i - 1] && flux[i] >= flux[i + 1] && i - last >= minGap) {
      beats.push(i / rate);
      last = i;
    }
  }
  return { bpm: Math.round(bpm * 10) / 10, beats };
}

/** Gain that brings the peak to targetDb (default -1 dBFS). */
export function normalizeGain(buf: AudioBuffer, targetDb = -1): number {
  let peak = 0;
  for (let c = 0; c < buf.numberOfChannels; c++) {
    const d = buf.getChannelData(c);
    for (let i = 0; i < d.length; i += 2) peak = Math.max(peak, Math.abs(d[i]));
  }
  if (peak < 1e-5) return 1;
  return Math.min(64, Math.pow(10, targetDb / 20) / peak);
}

/** Encodes an AudioBuffer as 16-bit PCM WAV. */
export function encodeWav(buf: AudioBuffer): Blob {
  const ch = buf.numberOfChannels;
  const len = buf.length;
  const out = new ArrayBuffer(44 + len * ch * 2);
  const v = new DataView(out);
  const w = (o: number, s: string) => { for (let i = 0; i < s.length; i++) v.setUint8(o + i, s.charCodeAt(i)); };
  w(0, "RIFF"); v.setUint32(4, 36 + len * ch * 2, true); w(8, "WAVE"); w(12, "fmt ");
  v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, ch, true); v.setUint32(24, buf.sampleRate, true);
  v.setUint32(28, buf.sampleRate * ch * 2, true); v.setUint16(32, ch * 2, true); v.setUint16(34, 16, true); w(36, "data"); v.setUint32(40, len * ch * 2, true);
  const chans = Array.from({ length: ch }, (_, c) => buf.getChannelData(c));
  let o = 44;
  for (let i = 0; i < len; i++) {
    for (let c = 0; c < ch; c++) {
      const s = Math.max(-1, Math.min(1, chans[c][i]));
      v.setInt16(o, s < 0 ? s * 0x8000 : s * 0x7fff, true);
      o += 2;
    }
  }
  return new Blob([out], { type: "audio/wav" });
}
