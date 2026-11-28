// AudioWorklet processors (loaded from a Blob URL into both live and offline contexts).
export const WORKLET_SOURCE = `
class PitchShifter extends AudioWorkletProcessor {
  static get parameterDescriptors() { return [{ name: 'semitones', defaultValue: 0, minValue: -24, maxValue: 24 }]; }
  constructor() {
    super();
    this.size = 4096; this.buf = [new Float32Array(this.size), new Float32Array(this.size)];
    this.w = 0; this.phase = 0; this.grain = 2048;
  }
  process(inputs, outputs, params) {
    const input = inputs[0]; const output = outputs[0];
    if (!input || input.length === 0) return true;
    const ratio = Math.pow(2, params.semitones[0] / 12);
    const n = output[0].length; const G = this.grain; const S = this.size;
    for (let i = 0; i < n; i++) {
      for (let c = 0; c < output.length; c++) { const inp = input[Math.min(c, input.length - 1)]; this.buf[c % 2][this.w] = inp ? inp[i] : 0; }
      this.phase = (this.phase + (1 - ratio) + G) % G;
      const p2 = (this.phase + G / 2) % G;
      const w1 = Math.sin(Math.PI * this.phase / G); const w2 = Math.sin(Math.PI * p2 / G);
      for (let c = 0; c < output.length; c++) {
        const b = this.buf[c % 2];
        const r1 = (this.w - this.phase + S) % S; const r2 = (this.w - p2 + S) % S;
        const i1 = Math.floor(r1), f1 = r1 - i1, i2 = Math.floor(r2), f2 = r2 - i2;
        const s1 = b[i1] * (1 - f1) + b[(i1 + 1) % S] * f1; const s2 = b[i2] * (1 - f2) + b[(i2 + 1) % S] * f2;
        output[c][i] = ratio === 1 ? (input[Math.min(c, input.length - 1)] || [])[i] || 0 : s1 * w1 * w1 + s2 * w2 * w2;
      }
      this.w = (this.w + 1) % S;
    }
    return true;
  }
}
registerProcessor('fvs-pitch', PitchShifter);

class Gate extends AudioWorkletProcessor {
  static get parameterDescriptors() { return [{ name: 'threshold', defaultValue: -45 }, { name: 'release', defaultValue: 0.12 }, { name: 'floor', defaultValue: 0 }]; }
  constructor() { super(); this.env = 0; this.gain = 0; }
  process(inputs, outputs, params) {
    const input = inputs[0]; const output = outputs[0]; if (!input || !input.length) return true;
    const th = Math.pow(10, params.threshold[0] / 20); const rel = Math.exp(-1 / (sampleRate * Math.max(0.005, params.release[0]))); const att = Math.exp(-1 / (sampleRate * 0.002)); const floor = params.floor[0];
    for (let i = 0; i < output[0].length; i++) {
      let peak = 0; for (let c = 0; c < input.length; c++) peak = Math.max(peak, Math.abs(input[c][i]));
      this.env = peak > this.env ? peak : this.env * rel + peak * (1 - rel);
      const target = this.env > th ? 1 : floor;
      this.gain = target > this.gain ? target + (this.gain - target) * att : target + (this.gain - target) * rel;
      for (let c = 0; c < output.length; c++) output[c][i] = (input[Math.min(c, input.length - 1)][i] || 0) * this.gain;
    }
    return true;
  }
}
registerProcessor('fvs-gate', Gate);

class Crusher extends AudioWorkletProcessor {
  static get parameterDescriptors() { return [{ name: 'bits', defaultValue: 8 }, { name: 'down', defaultValue: 4 }]; }
  constructor() { super(); this.hold = [0, 0]; this.count = 0; }
  process(inputs, outputs, params) {
    const input = inputs[0]; const output = outputs[0]; if (!input || !input.length) return true;
    const step = Math.pow(0.5, Math.max(1, params.bits[0]) - 1); const down = Math.max(1, Math.round(params.down[0]));
    for (let i = 0; i < output[0].length; i++) {
      if (this.count % down === 0) for (let c = 0; c < output.length; c++) { const v = input[Math.min(c, input.length - 1)][i] || 0; this.hold[c % 2] = step * Math.floor(v / step + 0.5); }
      this.count++;
      for (let c = 0; c < output.length; c++) output[c][i] = this.hold[c % 2];
    }
    return true;
  }
}
registerProcessor('fvs-crush', Crusher);
`;

const loaded = new WeakMap<BaseAudioContext, Promise<void>>();

export function loadWorklets(ctx: BaseAudioContext): Promise<void> {
  const existing = loaded.get(ctx);
  if (existing) return existing;
  const url = URL.createObjectURL(new Blob([WORKLET_SOURCE], { type: "application/javascript" }));
  const p = ctx.audioWorklet.addModule(url).finally(() => URL.revokeObjectURL(url));
  loaded.set(ctx, p);
  return p;
}
