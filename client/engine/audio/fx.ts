// Builds Web Audio node chains for audio effect presets. Works with both
// AudioContext (preview) and OfflineAudioContext (export), so both sound the same.
import type { AudioEffectInstance } from "../../../shared/model";
import { AUDIO_EFFECT_MAP } from "../../../shared/presets/audio";

export interface Chain {
  input: AudioNode;
  output: AudioNode;
  /** Oscillators etc. that must be started/stopped with the source. */
  sources: AudioScheduledSourceNode[];
}

const irCache = new WeakMap<BaseAudioContext, Map<string, AudioBuffer>>();

function impulse(ctx: BaseAudioContext, seconds: number, decay: number, bright: boolean, metallic: boolean): AudioBuffer {
  let m = irCache.get(ctx);
  if (!m) { m = new Map(); irCache.set(ctx, m); }
  const key = `${seconds}|${decay}|${bright}|${metallic}`;
  const hit = m.get(key);
  if (hit) return hit;
  const rate = ctx.sampleRate;
  const len = Math.max(1, Math.floor(rate * Math.min(8, seconds)));
  const buf = ctx.createBuffer(2, len, rate);
  let seed = 1234567;
  const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647 * 2 - 1; };
  for (let c = 0; c < 2; c++) {
    const d = buf.getChannelData(c);
    let lp = 0;
    for (let i = 0; i < len; i++) {
      const t = i / len;
      let n = rnd();
      if (!bright) { lp = lp * 0.6 + n * 0.4; n = lp; }
      if (metallic) n *= 1 + 0.6 * Math.sin(i * 0.05 + c);
      d[i] = n * Math.pow(1 - t, decay);
    }
  }
  m.set(key, buf);
  return buf;
}

function curveFor(amount: number, hard: boolean): Float32Array<ArrayBuffer> {
  const n = 2048;
  const curve = new Float32Array(n);
  const k = amount * 100 + 1;
  for (let i = 0; i < n; i++) {
    const x = (i * 2) / n - 1;
    curve[i] = hard ? Math.max(-1, Math.min(1, x * k * 0.2)) : ((1 + k) * x) / (1 + k * Math.abs(x));
  }
  return curve;
}

function dryWet(ctx: BaseAudioContext, input: AudioNode, wetPath: AudioNode, wetOut: AudioNode, mix: number): AudioNode {
  const out = ctx.createGain();
  const dry = ctx.createGain();
  const wet = ctx.createGain();
  dry.gain.value = 1 - mix * 0.5;
  wet.gain.value = mix;
  input.connect(dry).connect(out);
  input.connect(wetPath);
  wetOut.connect(wet).connect(out);
  return out;
}

function single(input: AudioNode, output?: AudioNode): Chain {
  return { input, output: output ?? input, sources: [] };
}

/** Builds one effect. Worklet-based effects require loadWorklets(ctx) first. */
export function buildEffect(ctx: BaseAudioContext, fx: AudioEffectInstance): Chain | null {
  const preset = AUDIO_EFFECT_MAP[fx.type];
  if (!preset || !fx.enabled) return null;
  const v: Record<string, number> = { ...preset.fixed };
  for (const d of preset.params) v[d.key] = d.default;
  Object.assign(v, fx.params);
  switch (preset.node) {
    case "eq3": {
      const low = ctx.createBiquadFilter(); low.type = "lowshelf"; low.frequency.value = 220; low.gain.value = v.low;
      const mid = ctx.createBiquadFilter(); mid.type = "peaking"; mid.frequency.value = 1500; mid.Q.value = 0.8; mid.gain.value = v.mid;
      const high = ctx.createBiquadFilter(); high.type = "highshelf"; high.frequency.value = 5000; high.gain.value = v.high;
      low.connect(mid).connect(high);
      return single(low, high);
    }
    case "eq5": {
      const bands: [number, string][] = [[60, "b60"], [250, "b250"], [1000, "b1k"], [4000, "b4k"], [12000, "b12k"]];
      const nodes = bands.map(([f, k], i) => {
        const b = ctx.createBiquadFilter();
        b.type = i === 0 ? "lowshelf" : i === bands.length - 1 ? "highshelf" : "peaking";
        b.frequency.value = f; b.Q.value = 1; b.gain.value = v[k] ?? 0;
        return b;
      });
      for (let i = 0; i < nodes.length - 1; i++) nodes[i].connect(nodes[i + 1]);
      return single(nodes[0], nodes[nodes.length - 1]);
    }
    case "filter": {
      const f = ctx.createBiquadFilter();
      f.type = (["lowpass", "highpass", "bandpass", "notch"] as BiquadFilterType[])[Math.round(v.type ?? 0)] ?? "lowpass";
      f.frequency.value = v.freq; f.Q.value = v.q;
      if (v.quiet) { const g = ctx.createGain(); g.gain.value = 0.6; f.connect(g); return single(f, g); }
      return single(f);
    }
    case "compressor": {
      const c = ctx.createDynamicsCompressor();
      c.threshold.value = v.threshold; c.ratio.value = Math.min(20, v.ratio ?? 4); c.attack.value = v.attack ?? 0.01; c.release.value = v.release ?? 0.25; c.knee.value = 6;
      const g = ctx.createGain(); g.gain.value = Math.pow(10, (v.makeup ?? 0) / 20);
      if (preset.id === "limiter") { const pre = ctx.createGain(); pre.gain.value = Math.pow(10, (v.makeup ?? 0) / 20); pre.connect(c); c.knee.value = 0; return single(pre, c); }
      c.connect(g);
      return single(c, g);
    }
    case "gate": {
      const node = new AudioWorkletNode(ctx, "fvs-gate", { outputChannelCount: [2] });
      node.parameters.get("threshold")!.value = v.threshold;
      node.parameters.get("release")!.value = v.release ?? 0.12;
      node.parameters.get("floor")!.value = v.floor ?? 0;
      return single(node);
    }
    case "reverb": {
      const input = ctx.createGain();
      const conv = ctx.createConvolver();
      conv.buffer = impulse(ctx, v.size ?? 1.5, v.decay ?? 2.5, !!v.bright, !!v.metallic);
      const out = dryWet(ctx, input, conv, conv, v.mix ?? 0.3);
      return single(input, out);
    }
    case "delay": {
      const input = ctx.createGain();
      const d = ctx.createDelay(3); d.delayTime.value = v.time;
      const fb = ctx.createGain(); fb.gain.value = Math.min(0.95, v.feedback);
      let tail: AudioNode = d;
      if (v.darken) { const lp = ctx.createBiquadFilter(); lp.type = "lowpass"; lp.frequency.value = 2200; d.connect(lp); tail = lp; }
      tail.connect(fb).connect(d);
      const out = dryWet(ctx, input, d, tail, v.mix ?? 0.35);
      return single(input, out);
    }
    case "pingpong": {
      const input = ctx.createGain();
      const merger = ctx.createChannelMerger(2);
      const dl = ctx.createDelay(3); const dr = ctx.createDelay(3);
      dl.delayTime.value = v.time; dr.delayTime.value = v.time;
      const fb = ctx.createGain(); fb.gain.value = Math.min(0.9, v.feedback);
      const mono = ctx.createGain();
      input.connect(mono);
      mono.connect(dl);
      dl.connect(dr);
      dr.connect(fb).connect(dl);
      dl.connect(merger, 0, 0);
      dr.connect(merger, 0, 1);
      const out = ctx.createGain();
      const dry = ctx.createGain(); dry.gain.value = 1 - (v.mix ?? 0.35) * 0.5;
      const wet = ctx.createGain(); wet.gain.value = v.mix ?? 0.35;
      input.connect(dry).connect(out);
      merger.connect(wet).connect(out);
      return single(input, out);
    }
    case "chorus":
    case "flanger": {
      const input = ctx.createGain();
      const d = ctx.createDelay(0.1);
      const base = preset.node === "chorus" ? 0.02 : 0.004;
      d.delayTime.value = base;
      const lfo = ctx.createOscillator(); lfo.frequency.value = v.rate;
      const depth = ctx.createGain(); depth.gain.value = base * 0.8 * v.depth;
      lfo.connect(depth).connect(d.delayTime);
      let wetOut: AudioNode = d;
      if (preset.node === "flanger") { const fb = ctx.createGain(); fb.gain.value = Math.min(0.95, v.feedback ?? 0.5); d.connect(fb).connect(d); wetOut = d; }
      const out = dryWet(ctx, input, d, wetOut, v.mix ?? 0.5);
      return { input, output: out, sources: [lfo] };
    }
    case "tremolo": {
      const g = ctx.createGain(); g.gain.value = 1 - v.depth / 2;
      const lfo = ctx.createOscillator(); lfo.frequency.value = v.rate;
      const amt = ctx.createGain(); amt.gain.value = v.depth / 2;
      lfo.connect(amt).connect(g.gain);
      return { input: g, output: g, sources: [lfo] };
    }
    case "autopan": {
      const p = ctx.createStereoPanner();
      const lfo = ctx.createOscillator(); lfo.frequency.value = v.rate;
      const amt = ctx.createGain(); amt.gain.value = v.depth;
      lfo.connect(amt).connect(p.pan);
      return { input: p, output: p, sources: [lfo] };
    }
    case "ringmod": {
      const input = ctx.createGain();
      const mod = ctx.createGain(); mod.gain.value = 0;
      const osc = ctx.createOscillator(); osc.frequency.value = v.freq; osc.type = v.metallic ? "square" : "sine";
      osc.connect(mod.gain);
      const out = dryWet(ctx, input, mod, mod, v.mix ?? 1);
      return { input, output: out, sources: [osc] };
    }
    case "distortion": {
      const input = ctx.createGain();
      const ws = ctx.createWaveShaper(); ws.curve = curveFor(v.drive, !!v.hard); ws.oversample = "4x";
      const post = ctx.createGain(); post.gain.value = 0.6;
      ws.connect(post);
      const out = dryWet(ctx, input, ws, post, v.mix ?? 1);
      return single(input, out);
    }
    case "bitcrush": {
      const node = new AudioWorkletNode(ctx, "fvs-crush", { outputChannelCount: [2] });
      node.parameters.get("bits")!.value = v.bits;
      node.parameters.get("down")!.value = v.down;
      if (v.lowpass) { const lp = ctx.createBiquadFilter(); lp.type = "lowpass"; lp.frequency.value = v.lowpass; node.connect(lp); return single(node, lp); }
      return single(node);
    }
    case "pitch": {
      const node = new AudioWorkletNode(ctx, "fvs-pitch", { outputChannelCount: [2] });
      node.parameters.get("semitones")!.value = v.semitones;
      return single(node);
    }
    case "bandvoice": {
      const hp = ctx.createBiquadFilter(); hp.type = "highpass"; hp.frequency.value = v.low; hp.Q.value = 0.9;
      const lp = ctx.createBiquadFilter(); lp.type = "lowpass"; lp.frequency.value = v.high; lp.Q.value = 0.9;
      const ws = ctx.createWaveShaper(); ws.curve = curveFor(v.drive ?? 0.2, false);
      const g = ctx.createGain(); g.gain.value = 0.8;
      hp.connect(lp).connect(ws).connect(g);
      return single(hp, g);
    }
    case "voiceenhance": {
      const hp = ctx.createBiquadFilter(); hp.type = "highpass"; hp.frequency.value = 85;
      const presence = ctx.createBiquadFilter(); presence.type = "peaking"; presence.frequency.value = 3200; presence.Q.value = 0.9; presence.gain.value = 5 * v.amount;
      const mud = ctx.createBiquadFilter(); mud.type = "peaking"; mud.frequency.value = 300; mud.Q.value = 1; mud.gain.value = -4 * v.amount;
      const comp = ctx.createDynamicsCompressor(); comp.threshold.value = -26; comp.ratio.value = 3; comp.attack.value = 0.005; comp.release.value = 0.2;
      const g = ctx.createGain(); g.gain.value = Math.pow(10, (4 * v.amount) / 20);
      hp.connect(mud).connect(presence).connect(comp).connect(g);
      return single(hp, g);
    }
    case "deesser": {
      const f = ctx.createBiquadFilter(); f.type = "peaking"; f.frequency.value = 6500; f.Q.value = 2.5; f.gain.value = -v.amount;
      return single(f);
    }
    case "denoise": {
      // Broadband noise reduction: band-limit + downward expander (no spectral subtraction).
      const hp = ctx.createBiquadFilter(); hp.type = "highpass"; hp.frequency.value = 70 + 60 * v.amount;
      const lp = ctx.createBiquadFilter(); lp.type = "lowpass"; lp.frequency.value = 14000 - 6000 * v.amount;
      const gate = new AudioWorkletNode(ctx, "fvs-gate", { outputChannelCount: [2] });
      gate.parameters.get("threshold")!.value = -60 + 25 * v.amount;
      gate.parameters.get("release")!.value = 0.25;
      gate.parameters.get("floor")!.value = 0.35 - 0.25 * v.amount;
      hp.connect(lp).connect(gate);
      return single(hp, gate);
    }
    case "widen": {
      if (v.mono) { const g = ctx.createGain(); g.channelCount = 1; g.channelCountMode = "explicit"; g.channelInterpretation = "speakers"; return single(g); }
      const split = ctx.createChannelSplitter(2);
      const merge = ctx.createChannelMerger(2);
      const w = v.width ?? 1.5;
      const ll = ctx.createGain(); ll.gain.value = (1 + w) / 2;
      const lr = ctx.createGain(); lr.gain.value = (1 - w) / 2;
      const rl = ctx.createGain(); rl.gain.value = (1 - w) / 2;
      const rr = ctx.createGain(); rr.gain.value = (1 + w) / 2;
      split.connect(ll, 0); split.connect(lr, 0); split.connect(rl, 1); split.connect(rr, 1);
      ll.connect(merge, 0, 0); rl.connect(merge, 0, 0); lr.connect(merge, 0, 1); rr.connect(merge, 0, 1);
      return single(split, merge);
    }
    case "gain": {
      const g = ctx.createGain(); g.gain.value = (v.invert ? -1 : 1) * Math.pow(10, (v.db ?? 0) / 20);
      return single(g);
    }
    default:
      return null;
  }
}

export function buildChain(ctx: BaseAudioContext, effects: AudioEffectInstance[]): Chain | null {
  const parts = effects.map((e) => buildEffect(ctx, e)).filter(Boolean) as Chain[];
  if (parts.length === 0) return null;
  for (let i = 0; i < parts.length - 1; i++) parts[i].output.connect(parts[i + 1].input);
  return { input: parts[0].input, output: parts[parts.length - 1].output, sources: parts.flatMap((p) => p.sources) };
}
