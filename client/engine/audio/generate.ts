// Procedural sound library: every SFX and music bed in the built-in library is
// synthesised here with Web Audio in an OfflineAudioContext. Because nothing is
// downloaded, the results carry no third-party licence restrictions.
import { GENERATED_SOUNDS, type GeneratedSound } from "../../../shared/presets/audio";

const SR = 48000;

function noiseBuffer(ctx: BaseAudioContext, seconds: number, color: "white" | "pink" | "brown" = "white", seed = 1): AudioBuffer {
  const len = Math.max(1, Math.floor(seconds * ctx.sampleRate));
  const b = ctx.createBuffer(2, len, ctx.sampleRate);
  for (let c = 0; c < 2; c++) {
    const d = b.getChannelData(c);
    let s = seed * 9301 + c * 49297;
    let b0 = 0, b1 = 0, b2 = 0, last = 0;
    for (let i = 0; i < len; i++) {
      s = (s * 16807) % 2147483647;
      const w = (s / 2147483647) * 2 - 1;
      if (color === "white") d[i] = w;
      else if (color === "pink") { b0 = 0.99765 * b0 + w * 0.099046; b1 = 0.963 * b1 + w * 0.2965164; b2 = 0.57 * b2 + w * 1.0526913; d[i] = (b0 + b1 + b2 + w * 0.1848) * 0.2; }
      else { last = (last + 0.02 * w) / 1.02; d[i] = last * 3.5; }
    }
  }
  return b;
}

function env(g: GainNode, t0: number, a: number, d: number, peak = 1, sustain = 0, release = 0.05, hold = 0) {
  const p = g.gain;
  p.setValueAtTime(0.0001, t0);
  p.linearRampToValueAtTime(peak, t0 + a);
  p.exponentialRampToValueAtTime(Math.max(0.0001, sustain || 0.0001), t0 + a + d);
  if (hold > 0) {
    p.setValueAtTime(Math.max(0.0001, sustain || 0.0001), t0 + a + d + hold);
    p.exponentialRampToValueAtTime(0.0001, t0 + a + d + hold + release);
  }
}

function noise(ctx: BaseAudioContext, out: AudioNode, t0: number, dur: number, color: "white" | "pink" | "brown", seed = 1) {
  const src = ctx.createBufferSource();
  src.buffer = noiseBuffer(ctx, dur + 0.1, color, seed);
  src.connect(out);
  src.start(t0);
  src.stop(t0 + dur + 0.05);
  return src;
}

function osc(ctx: BaseAudioContext, out: AudioNode, type: OscillatorType, freq: number, t0: number, dur: number) {
  const o = ctx.createOscillator();
  o.type = type;
  o.frequency.setValueAtTime(freq, t0);
  o.connect(out);
  o.start(t0);
  o.stop(t0 + dur + 0.05);
  return o;
}

function filt(ctx: BaseAudioContext, type: BiquadFilterType, f: number, q = 1) {
  const b = ctx.createBiquadFilter();
  b.type = type;
  b.frequency.value = f;
  b.Q.value = q;
  return b;
}

const midi = (n: number) => 440 * Math.pow(2, (n - 69) / 12);

type Recipe = (ctx: OfflineAudioContext, out: AudioNode, s: GeneratedSound) => void;

const SFX: Record<string, Recipe> = {
  whoosh(ctx, out, s) {
    const g = ctx.createGain(); const f = filt(ctx, "bandpass", 400, 1.5);
    const d = s.seconds;
    f.frequency.setValueAtTime(s.v === 2 ? 150 : 300, 0);
    f.frequency.exponentialRampToValueAtTime(s.v === 2 ? 900 : 4000, d * 0.6);
    f.frequency.exponentialRampToValueAtTime(300, d);
    g.gain.setValueAtTime(0.0001, 0); g.gain.exponentialRampToValueAtTime(1.2, d * 0.55); g.gain.exponentialRampToValueAtTime(0.0001, d);
    const p = ctx.createStereoPanner(); p.pan.setValueAtTime(-0.8, 0); p.pan.linearRampToValueAtTime(0.8, d);
    noise(ctx, f, 0, d, "pink", 3); f.connect(g).connect(p).connect(out);
  },
  impact(ctx, out, s) {
    const g = ctx.createGain(); env(g, 0, 0.002, s.seconds * 0.8, 1.2);
    const o = osc(ctx, g, "sine", 120, 0, s.seconds); o.frequency.exponentialRampToValueAtTime(35, 0.4);
    g.connect(out);
    const ng = ctx.createGain(); env(ng, 0, 0.001, 0.25, s.v ? 0.6 : 0.9);
    const nf = filt(ctx, s.v ? "bandpass" : "lowpass", s.v ? 2500 : 1800, s.v ? 6 : 0.7);
    noise(ctx, nf, 0, 0.3, "white", 5); nf.connect(ng).connect(out);
    if (s.v) { const mg = ctx.createGain(); env(mg, 0, 0.001, 1.4, 0.3); [523, 787, 1103].forEach((f) => osc(ctx, mg, "triangle", f, 0, 1.5)); mg.connect(out); }
  },
  explosion(ctx, out, s) {
    const g = ctx.createGain(); env(g, 0, 0.005, s.seconds * 0.9, 1.5);
    const f = filt(ctx, "lowpass", 2000, 0.5); f.frequency.setValueAtTime(s.v ? 900 : 3000, 0); f.frequency.exponentialRampToValueAtTime(120, s.seconds);
    noise(ctx, f, 0, s.seconds, "brown", 7); f.connect(g).connect(out);
    const sub = ctx.createGain(); env(sub, 0, 0.005, 1.5, 1.2); const o = osc(ctx, sub, "sine", 70, 0, 2); o.frequency.exponentialRampToValueAtTime(25, 1.5); sub.connect(out);
  },
  cinehit(ctx, out, s) {
    const g = ctx.createGain(); env(g, 0, 0.003, s.seconds, 1.2);
    const o = osc(ctx, g, "sine", 60, 0, s.seconds); o.frequency.exponentialRampToValueAtTime(30, s.seconds);
    const o2 = osc(ctx, g, "sawtooth", 55, 0, s.seconds); o2.detune.value = 8;
    const lp = filt(ctx, "lowpass", 400, 1); g.connect(lp).connect(out);
    const ng = ctx.createGain(); env(ng, 0, 0.001, 0.6, 0.8); const nf = filt(ctx, "lowpass", 5000); noise(ctx, nf, 0, 0.6, "pink", 11); nf.connect(ng).connect(out);
    if (s.v) { const rv = ctx.createConvolver(); rv.buffer = noiseBuffer(ctx, 3, "pink", 2); const dec = rv.buffer; for (let c = 0; c < 2; c++) { const d = dec.getChannelData(c); for (let i = 0; i < d.length; i++) d[i] *= Math.pow(1 - i / d.length, 3) * 0.15; } g.connect(rv).connect(out); }
  },
  riser(ctx, out, s) {
    const d = s.seconds;
    const g = ctx.createGain(); g.gain.setValueAtTime(0.0001, 0); g.gain.exponentialRampToValueAtTime(1, d * 0.98); g.gain.linearRampToValueAtTime(0, d);
    if (s.v) {
      for (const det of [-12, 0, 7]) { const o = osc(ctx, g, "sawtooth", 110, 0, d); o.frequency.exponentialRampToValueAtTime(880, d); o.detune.value = det * 100 + 6; }
      const lp = filt(ctx, "lowpass", 300, 4); lp.frequency.exponentialRampToValueAtTime(8000, d); g.connect(lp).connect(out);
    } else {
      const f = filt(ctx, "bandpass", 200, 3); f.frequency.exponentialRampToValueAtTime(9000, d);
      noise(ctx, f, 0, d, "white", 13); f.connect(g).connect(out);
    }
  },
  drop(ctx, out, s) {
    const g = ctx.createGain(); env(g, 0, 0.01, s.seconds, 1.3);
    const o = osc(ctx, g, s.v ? "sawtooth" : "sine", s.v ? 110 : 90, 0, s.seconds); o.frequency.exponentialRampToValueAtTime(28, s.seconds);
    const lp = filt(ctx, "lowpass", s.v ? 700 : 300); g.connect(lp).connect(out);
  },
  glitch(ctx, out, s) {
    const d = s.seconds; const steps = s.v ? 18 : 10;
    for (let i = 0; i < steps; i++) {
      const t = (i / steps) * d; const len = d / steps * (0.4 + 0.5 * ((i * 7) % 3) / 2);
      const g = ctx.createGain(); env(g, t, 0.001, len, 0.5);
      if (i % 2) osc(ctx, g, "square", 200 + ((i * 397) % 1800), t, len); else { const f = filt(ctx, "highpass", 2000 + i * 300); noise(ctx, f, t, len, "white", i + 17); f.connect(g); }
      g.connect(out);
    }
  },
  horror(ctx, out, s) {
    const d = s.seconds;
    if (s.v) {
      const g = ctx.createGain(); env(g, 0, 0.01, d, 0.9);
      for (const f of [311, 330, 349, 466]) { const o = osc(ctx, g, "sawtooth", f, 0, d); o.detune.setValueAtTime(0, 0); o.detune.linearRampToValueAtTime(-150, d); }
      const hp = filt(ctx, "bandpass", 1200, 0.8); g.connect(hp).connect(out);
    } else {
      const g = ctx.createGain(); g.gain.setValueAtTime(0.0001, 0); g.gain.exponentialRampToValueAtTime(0.8, d * 0.3); g.gain.setValueAtTime(0.8, d * 0.8); g.gain.exponentialRampToValueAtTime(0.0001, d);
      for (const f of [36.7, 38.9, 55]) { const o = osc(ctx, g, "sawtooth", f, 0, d); const lfo = ctx.createOscillator(); lfo.frequency.value = 0.13 + f / 400; const lg = ctx.createGain(); lg.gain.value = 9; lfo.connect(lg).connect(o.detune); lfo.start(0); lfo.stop(d); }
      const lp = filt(ctx, "lowpass", 380, 2); g.connect(lp).connect(out);
      const ng = ctx.createGain(); ng.gain.value = 0.15; const nf = filt(ctx, "bandpass", 700, 4); noise(ctx, nf, 0, d, "pink", 23); nf.connect(ng).connect(out);
    }
  },
  suspense(ctx, out, s) {
    const d = s.seconds;
    if (s.v) {
      const g = ctx.createGain(); env(g, 0, 1.5, d - 1.5, 0.5, 0.3, 0.5);
      for (const n of [57, 58, 64]) { const o = osc(ctx, g, "sawtooth", midi(n), 0, d); const l = ctx.createOscillator(); l.frequency.value = 5.5; const lg = ctx.createGain(); lg.gain.value = 12; l.connect(lg).connect(o.detune); l.start(0); l.stop(d); }
      const lp = filt(ctx, "lowpass", 1800); g.connect(lp).connect(out);
    } else {
      const beat = 60 / 100;
      for (let t = 0; t < d; t += beat) { const g = ctx.createGain(); env(g, t, 0.005, 0.25, 0.9); const o = osc(ctx, g, "sine", 55, t, 0.3); o.frequency.exponentialRampToValueAtTime(40, t + 0.25); g.connect(out); }
      const pg = ctx.createGain(); pg.gain.value = 0.12; osc(ctx, pg, "triangle", midi(81), 0, d); pg.connect(out);
    }
  },
  heartbeat(ctx, out, s) {
    const interval = s.v ? 0.45 : 0.85;
    for (let t = 0.05; t < s.seconds; t += interval) {
      for (const [off, amp] of [[0, 1], [0.16, 0.7]] as const) {
        const g = ctx.createGain(); env(g, t + off, 0.004, 0.14, amp);
        const o = osc(ctx, g, "sine", 60, t + off, 0.2); o.frequency.exponentialRampToValueAtTime(38, t + off + 0.14);
        g.connect(filt(ctx, "lowpass", 180)).connect(out);
      }
    }
  },
  footsteps(ctx, out, s) {
    const interval = s.v ? 0.3 : 0.55;
    let k = 0;
    for (let t = 0.05; t < s.seconds - 0.1; t += interval, k++) {
      const g = ctx.createGain(); env(g, t, 0.002, 0.09, 0.9);
      const f = filt(ctx, "bandpass", 300 + (k % 2) * 90, 1.2); noise(ctx, f, t, 0.12, "brown", 31 + k); f.connect(g);
      const p = ctx.createStereoPanner(); p.pan.value = k % 2 ? 0.2 : -0.2; g.connect(p).connect(out);
    }
  },
  door(ctx, out, s) {
    if (s.v) {
      const g = ctx.createGain(); env(g, 0, 0.002, 0.8, 1.3);
      const f = filt(ctx, "lowpass", 900); noise(ctx, f, 0, 0.8, "brown", 41); f.connect(g).connect(out);
      const tg = ctx.createGain(); env(tg, 0, 0.002, 0.3, 0.8); const o = osc(ctx, tg, "sine", 90, 0, 0.4); o.frequency.exponentialRampToValueAtTime(50, 0.3); tg.connect(out);
    } else {
      for (const t of [0.05, 0.3, 0.55]) { const g = ctx.createGain(); env(g, t, 0.001, 0.12, 1); const f = filt(ctx, "bandpass", 500, 2); noise(ctx, f, t, 0.15, "brown", 43); f.connect(g).connect(out); const o = osc(ctx, g, "sine", 180, t, 0.1); o.frequency.exponentialRampToValueAtTime(110, t + 0.1); }
    }
  },
  wind(ctx, out, s) {
    const d = s.seconds;
    const f = filt(ctx, "bandpass", 500, s.v ? 6 : 1.5);
    const lfo = ctx.createOscillator(); lfo.frequency.value = s.v ? 0.25 : 0.12; const lg = ctx.createGain(); lg.gain.value = s.v ? 500 : 250; lfo.connect(lg).connect(f.frequency); lfo.start(0); lfo.stop(d);
    const g = ctx.createGain(); g.gain.setValueAtTime(0.0001, 0); g.gain.exponentialRampToValueAtTime(s.v ? 1.6 : 1, 1); g.gain.setValueAtTime(s.v ? 1.6 : 1, d - 1); g.gain.exponentialRampToValueAtTime(0.0001, d);
    noise(ctx, f, 0, d, "pink", 53); f.connect(g).connect(out);
  },
  rain(ctx, out, s) {
    const d = s.seconds;
    const g = ctx.createGain(); g.gain.setValueAtTime(0.0001, 0); g.gain.exponentialRampToValueAtTime(s.v ? 0.9 : 0.5, 0.8); g.gain.setValueAtTime(s.v ? 0.9 : 0.5, d - 0.8); g.gain.exponentialRampToValueAtTime(0.0001, d);
    const hp = filt(ctx, "highpass", s.v ? 600 : 1500); noise(ctx, hp, 0, d, "pink", 61); hp.connect(g).connect(out);
    for (let i = 0; i < (s.v ? 220 : 110); i++) { const t = (i * 0.6180339 * d) % d; const dg = ctx.createGain(); env(dg, t, 0.001, 0.02, 0.25); const f = filt(ctx, "bandpass", 2000 + (i * 733) % 4000, 8); noise(ctx, f, t, 0.03, "white", 70 + i); f.connect(dg).connect(out); }
  },
  thunder(ctx, out, s) {
    const d = s.seconds;
    const crack = ctx.createGain(); env(crack, s.v ? 0 : 0.3, 0.005, 0.6, s.v ? 1.2 : 0.6);
    const cf = filt(ctx, "highpass", 800); noise(ctx, cf, s.v ? 0 : 0.3, 0.7, "white", 81); cf.connect(crack).connect(out);
    const rum = ctx.createGain(); rum.gain.setValueAtTime(0.0001, 0); rum.gain.exponentialRampToValueAtTime(1.4, 0.5); rum.gain.exponentialRampToValueAtTime(0.0001, d);
    const lp = filt(ctx, "lowpass", 250); const lfo = ctx.createOscillator(); lfo.frequency.value = 2; const lg = ctx.createGain(); lg.gain.value = 120; lfo.connect(lg).connect(lp.frequency); lfo.start(0); lfo.stop(d);
    noise(ctx, lp, 0, d, "brown", 83); lp.connect(rum).connect(out);
  },
  fire(ctx, out, s) {
    const d = s.seconds;
    if (s.v) { const g = ctx.createGain(); env(g, 0, 0.2, d - 0.2, 1.2); const f = filt(ctx, "lowpass", 400); f.frequency.exponentialRampToValueAtTime(3000, d * 0.4); noise(ctx, f, 0, d, "pink", 91); f.connect(g).connect(out); return; }
    const g = ctx.createGain(); g.gain.value = 0.5; const lp = filt(ctx, "lowpass", 600); noise(ctx, lp, 0, d, "brown", 93); lp.connect(g).connect(out);
    for (let i = 0; i < 160; i++) { const t = ((i * 0.754877) % 1) * d; const cg = ctx.createGain(); env(cg, t, 0.0005, 0.012 + (i % 4) * 0.006, 0.3 + (i % 5) * 0.1); const f = filt(ctx, "bandpass", 1500 + (i * 911) % 5000, 3); noise(ctx, f, t, 0.03, "white", 100 + i); f.connect(cg).connect(out); }
  },
  machine(ctx, out, s) {
    const d = s.seconds;
    const g = ctx.createGain(); g.gain.setValueAtTime(0.0001, 0); g.gain.exponentialRampToValueAtTime(0.6, 0.3); g.gain.setValueAtTime(0.6, d - 0.3); g.gain.exponentialRampToValueAtTime(0.0001, d);
    const base = s.v ? 45 : 60;
    for (const h of [1, 2, 3, 5]) { const o = osc(ctx, g, h === 1 ? "sawtooth" : "square", base * h, 0, d); if (s.v) { o.frequency.setValueAtTime(base * h, 0); o.frequency.exponentialRampToValueAtTime(base * h * 3, d * 0.6); o.frequency.exponentialRampToValueAtTime(base * h * 1.5, d); } }
    const lp = filt(ctx, "lowpass", s.v ? 1500 : 700); g.connect(lp).connect(out);
  },
  ui(ctx, out, s) {
    const g = ctx.createGain();
    if (s.v === 0) { env(g, 0, 0.001, 0.05, 0.8); osc(ctx, g, "square", 2200, 0, 0.06); g.connect(filt(ctx, "lowpass", 5000)).connect(out); }
    else if (s.v === 1) { env(g, 0, 0.002, 0.15, 0.9); const o = osc(ctx, g, "sine", 400, 0, 0.2); o.frequency.exponentialRampToValueAtTime(1200, 0.08); g.connect(out); }
    else { env(g, 0, 0.01, 0.3, 0.7); const f = filt(ctx, "bandpass", 800, 2); f.frequency.exponentialRampToValueAtTime(5000, 0.3); noise(ctx, f, 0, 0.35, "pink", 120); f.connect(g).connect(out); }
  },
  notify(ctx, out, s) {
    const notes = s.v === 0 ? [[84, 0]] : s.v === 1 ? [[72, 0], [76, 0.12], [79, 0.24], [84, 0.36]] : [[45, 0], [45, 0.2]];
    for (const [n, t] of notes) {
      const g = ctx.createGain(); env(g, t, 0.003, s.v === 2 ? 0.18 : 0.7, s.v === 2 ? 0.5 : 0.6);
      osc(ctx, g, s.v === 2 ? "sawtooth" : "sine", midi(n), t, 0.8); if (s.v !== 2) osc(ctx, g, "sine", midi(n) * 2.01, t, 0.5);
      if (s.v === 2) g.connect(filt(ctx, "lowpass", 900)).connect(out); else g.connect(out);
    }
  },
  shutter(ctx, out, s) {
    const clicks = s.v ? [0, 0.08, 0.16, 0.24, 0.32, 0.5, 0.68] : [0, 0.06];
    clicks.forEach((t, i) => { const g = ctx.createGain(); env(g, t, 0.0005, 0.04, s.v ? 0.4 : 1); const f = filt(ctx, "bandpass", s.v ? 1800 : 3500, 2); noise(ctx, f, t, 0.05, "white", 130 + i); f.connect(g).connect(out); });
  },
};

// -------------------------------------------------------------------------------------
// Music generator: a small sequencer with genre-specific progressions and voices.
// -------------------------------------------------------------------------------------

interface Style {
  bpm: number;
  root: number;
  minor: boolean;
  prog: number[];
  pad: number;
  arp: number;
  bass: number;
  kick: string;
  snare: string;
  hat: string;
  piano: number;
  drone?: boolean;
  bright: number;
}

const STYLES: Style[] = [
  { bpm: 80, root: 50, minor: true, prog: [0, 5, 3, 4], pad: 0.5, arp: 0.25, bass: 0.5, kick: "x...............", snare: "................", hat: "................", piano: 0.2, bright: 1800 }, // cinematic
  { bpm: 60, root: 45, minor: true, prog: [0, 1, 0, 6], pad: 0.4, arp: 0, bass: 0.4, kick: "x.......x.......", snare: "................", hat: "................", piano: 0.15, drone: true, bright: 900 }, // horror
  { bpm: 96, root: 47, minor: true, prog: [0, 0, 5, 4], pad: 0.3, arp: 0.3, bass: 0.5, kick: "x...x...x...x...", snare: "................", hat: "..x...x...x...x.", piano: 0, bright: 1400 }, // suspense
  { bpm: 88, root: 53, minor: false, prog: [0, 4, 5, 3], pad: 0.35, arp: 0.3, bass: 0.35, kick: "x.......x.......", snare: "....x.......x...", hat: "x.x.x.x.x.x.x.x.", piano: 0.3, bright: 3000 }, // documentary
  { bpm: 112, root: 55, minor: false, prog: [0, 4, 5, 3], pad: 0.3, arp: 0.35, bass: 0.45, kick: "x...x...x...x...", snare: "....x.......x...", hat: "xxxxxxxxxxxxxxxx", piano: 0.25, bright: 4000 }, // corporate
  { bpm: 72, root: 52, minor: false, prog: [5, 3, 0, 4], pad: 0.5, arp: 0.15, bass: 0.35, kick: "x...............", snare: "................", hat: "................", piano: 0.4, bright: 2500 }, // emotional
  { bpm: 120, root: 60, minor: false, prog: [0, 3, 4, 3], pad: 0.2, arp: 0.45, bass: 0.45, kick: "x...x...x...x...", snare: "....x.......x...", hat: "x.x.x.x.x.x.x.x.", piano: 0.2, bright: 5000 }, // happy
  { bpm: 66, root: 50, minor: true, prog: [0, 5, 2, 6], pad: 0.4, arp: 0, bass: 0.3, kick: "................", snare: "................", hat: "................", piano: 0.5, bright: 1800 }, // sad
  { bpm: 140, root: 45, minor: true, prog: [0, 0, 5, 6], pad: 0.2, arp: 0.4, bass: 0.6, kick: "x..x..x.x..x..x.", snare: "....x.......x...", hat: "x.xxx.xxx.xxx.xx", piano: 0, bright: 3500 }, // action
  { bpm: 90, root: 43, minor: true, prog: [0, 5, 6, 4], pad: 0.55, arp: 0.2, bass: 0.6, kick: "x.....x.x.......", snare: "....x.......x..x", hat: "................", piano: 0, bright: 2500 }, // epic
  { bpm: 70, root: 57, minor: false, prog: [0, 3, 5, 3], pad: 0.6, arp: 0.15, bass: 0.2, kick: "................", snare: "................", hat: "................", piano: 0.15, bright: 2000 }, // ambient
  { bpm: 82, root: 53, minor: false, prog: [1, 4, 0, 5], pad: 0.25, arp: 0, bass: 0.45, kick: "x.......x.x.....", snare: "....x.......x...", hat: "x.x.x.x.x.x.x.x.", piano: 0.45, bright: 2200 }, // lofi
  { bpm: 124, root: 48, minor: true, prog: [0, 5, 3, 4], pad: 0.3, arp: 0.45, bass: 0.55, kick: "x...x...x...x...", snare: "....x.......x...", hat: "..x...x...x...x.", piano: 0, bright: 6000 }, // electronic
  { bpm: 92, root: 55, minor: false, prog: [0, 5, 3, 4], pad: 0.25, arp: 0.2, bass: 0.35, kick: "x.......x.......", snare: "....x.......x...", hat: "x.x.x.x.x.x.x.x.", piano: 0.25, bright: 2600 }, // podcast
  { bpm: 116, root: 50, minor: true, prog: [0, 6, 5, 6], pad: 0.3, arp: 0.4, bass: 0.5, kick: "x...x...x...x...", snare: "....x.......x...", hat: "xxxxxxxxxxxxxxxx", piano: 0, bright: 4500 }, // news
];

function chordNotes(root: number, minor: boolean, degree: number): number[] {
  const major = [0, 2, 4, 5, 7, 9, 11];
  const minorS = [0, 2, 3, 5, 7, 8, 10];
  const scale = minor ? minorS : major;
  const n = (d: number) => root + scale[((d % 7) + 7) % 7] + 12 * Math.floor(d / 7);
  return [n(degree), n(degree + 2), n(degree + 4)];
}

function music(ctx: OfflineAudioContext, out: AudioNode, s: GeneratedSound) {
  const st = STYLES[s.v] ?? STYLES[0];
  const beat = 60 / st.bpm;
  const bar = beat * 4;
  const d = s.seconds;
  const master = ctx.createGain();
  master.gain.value = 0.7;
  master.connect(out);
  const reverb = ctx.createConvolver();
  const ir = noiseBuffer(ctx, 2.5, "pink", 77);
  for (let c = 0; c < 2; c++) { const x = ir.getChannelData(c); for (let i = 0; i < x.length; i++) x[i] *= Math.pow(1 - i / x.length, 2.5) * 0.25; }
  reverb.buffer = ir;
  const wet = ctx.createGain(); wet.gain.value = 0.35;
  reverb.connect(wet).connect(master);
  for (let t = 0, b = 0; t < d; t += bar, b++) {
    const chord = chordNotes(st.root, st.minor, st.prog[b % st.prog.length]);
    if (st.pad > 0) {
      const g = ctx.createGain(); const len = Math.min(bar, d - t);
      g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(st.pad * 0.12, t + Math.min(0.8, len * 0.4)); g.gain.setValueAtTime(st.pad * 0.12, t + len - 0.3); g.gain.linearRampToValueAtTime(0.0001, t + len);
      const lp = filt(ctx, "lowpass", st.bright * 0.5, 0.7);
      for (const n of chord) for (const det of [-7, 7]) { const o = osc(ctx, g, "sawtooth", midi(n + 12), t, len); o.detune.value = det; }
      g.connect(lp); lp.connect(master); lp.connect(reverb);
    }
    if (st.drone) {
      const g = ctx.createGain(); g.gain.value = 0.08; const o = osc(ctx, g, "sawtooth", midi(st.root - 12), t, Math.min(bar, d - t)); o.detune.value = Math.sin(b) * 20;
      const lp = filt(ctx, "lowpass", 300, 3); g.connect(lp).connect(master);
    }
    if (st.bass > 0) {
      for (let k = 0; k < 4; k++) {
        const tt = t + k * beat; if (tt >= d) break;
        const g = ctx.createGain(); env(g, tt, 0.01, beat * 0.9, st.bass * 0.45);
        osc(ctx, g, "triangle", midi(chord[0] - 12), tt, beat); osc(ctx, g, "sine", midi(chord[0] - 24), tt, beat);
        g.connect(master);
      }
    }
    if (st.arp > 0) {
      const steps = st.bpm > 110 ? 8 : 4;
      for (let k = 0; k < steps * 2; k++) {
        const tt = t + (k * bar) / (steps * 2); if (tt >= d) break;
        const n = chord[k % 3] + 24 + (k % 6 === 5 ? 12 : 0);
        const g = ctx.createGain(); env(g, tt, 0.003, 0.25, st.arp * 0.18);
        osc(ctx, g, st.bright > 3500 ? "square" : "triangle", midi(n), tt, 0.3);
        const lp = filt(ctx, "lowpass", st.bright); g.connect(lp); lp.connect(master); lp.connect(reverb);
      }
    }
    if (st.piano > 0) {
      for (const [k, off] of [[0, 0], [1, beat * 1.5], [2, beat * 2.5]] as const) {
        const tt = t + off; if (tt >= d) break;
        const g = ctx.createGain(); env(g, tt, 0.002, 1.6, st.piano * 0.22);
        const f = midi(chord[k] + 12);
        osc(ctx, g, "sine", f, tt, 1.8); osc(ctx, g, "sine", f * 2, tt, 1.0); osc(ctx, g, "triangle", f * 3, tt, 0.4);
        g.connect(master); g.connect(reverb);
      }
    }
    for (let k = 0; k < 16; k++) {
      const tt = t + (k * bar) / 16; if (tt >= d) break;
      if (st.kick[k] === "x") { const g = ctx.createGain(); env(g, tt, 0.002, 0.3, 0.9); const o = osc(ctx, g, "sine", 120, tt, 0.35); o.frequency.exponentialRampToValueAtTime(42, tt + 0.15); g.connect(master); }
      if (st.snare[k] === "x") { const g = ctx.createGain(); env(g, tt, 0.001, 0.16, 0.45); const f = filt(ctx, "bandpass", 1800, 0.8); noise(ctx, f, tt, 0.2, "white", 200 + b * 16 + k); f.connect(g); const tg = ctx.createGain(); env(tg, tt, 0.001, 0.08, 0.3); osc(ctx, tg, "triangle", 190, tt, 0.1); tg.connect(master); g.connect(master); g.connect(reverb); }
      if (st.hat[k] === "x") { const g = ctx.createGain(); env(g, tt, 0.0005, 0.04, 0.12); const f = filt(ctx, "highpass", 7000); noise(ctx, f, tt, 0.05, "white", 400 + b * 16 + k); f.connect(g).connect(master); }
    }
  }
  // Fade the bed in/out so it loops and ends cleanly.
  master.gain.setValueAtTime(0.0001, 0);
  master.gain.linearRampToValueAtTime(0.7, 1.5);
  master.gain.setValueAtTime(0.7, Math.max(1.5, d - 2));
  master.gain.linearRampToValueAtTime(0.0001, d);
}

/** Synthesises a built-in sound to an AudioBuffer. */
export async function generateSound(soundId: string): Promise<AudioBuffer> {
  const s = GENERATED_SOUNDS.find((g) => g.id === soundId);
  if (!s) throw new Error(`Unknown sound ${soundId}`);
  const ctx = new OfflineAudioContext(2, Math.ceil(s.seconds * SR), SR);
  const out = ctx.createGain();
  out.gain.value = 0.8;
  const comp = ctx.createDynamicsCompressor();
  comp.threshold.value = -6;
  comp.ratio.value = 8;
  out.connect(comp).connect(ctx.destination);
  if (s.kind === "music") music(ctx, out, s);
  else (SFX[s.recipe] ?? SFX.ui)(ctx, out, s);
  return ctx.startRendering();
}
