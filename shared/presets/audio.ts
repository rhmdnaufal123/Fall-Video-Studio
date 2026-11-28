// Audio effect presets (Web Audio node chains built by client/engine/audio/fx.ts)
// and the categories of the built-in, procedurally generated music & SFX library.

export interface AudioParamDef {
  key: string;
  label: string;
  min: number;
  max: number;
  step: number;
  default: number;
}

export interface AudioEffectPreset {
  id: string;
  name: string;
  category: "EQ" | "Dynamics" | "Space" | "Modulation" | "Distortion" | "Voice" | "Restoration" | "Utility";
  /** Builder id in the audio engine. */
  node: string;
  params: AudioParamDef[];
  fixed?: Record<string, number>;
}

const P = (key: string, label: string, min: number, max: number, def: number, step = 0.01): AudioParamDef => ({ key, label, min, max, step, default: def });
const mix = (d = 0.35) => P("mix", "Mix", 0, 1, d);
const fx = (id: string, name: string, category: AudioEffectPreset["category"], node: string, params: AudioParamDef[], fixed?: Record<string, number>): AudioEffectPreset => ({ id, name, category, node, params, fixed });

const eq3 = (id: string, name: string, low: number, mid: number, high: number, cat: AudioEffectPreset["category"] = "EQ") =>
  fx(id, name, cat, "eq3", [P("low", "Low (dB)", -24, 24, low, 0.5), P("mid", "Mid (dB)", -24, 24, mid, 0.5), P("high", "High (dB)", -24, 24, high, 0.5)]);

export const AUDIO_EFFECTS: AudioEffectPreset[] = [
  // EQ
  fx("equalizer", "Equalizer (5-band)", "EQ", "eq5", [
    P("b60", "60 Hz", -24, 24, 0, 0.5), P("b250", "250 Hz", -24, 24, 0, 0.5), P("b1k", "1 kHz", -24, 24, 0, 0.5),
    P("b4k", "4 kHz", -24, 24, 0, 0.5), P("b12k", "12 kHz", -24, 24, 0, 0.5),
  ]),
  eq3("bass-boost", "Bass Boost", 9, 0, 0),
  eq3("treble-boost", "Treble Boost", 0, 0, 8),
  eq3("vocal-presence", "Vocal Presence", -3, 4, 3),
  eq3("warmth", "Warmth", 4, 1, -3),
  fx("low-cut", "Low Cut (High-pass)", "EQ", "filter", [P("freq", "Frequency", 20, 2000, 100, 1), P("q", "Q", 0.1, 10, 0.7)], { type: 1 }),
  fx("high-cut", "High Cut (Low-pass)", "EQ", "filter", [P("freq", "Frequency", 500, 20000, 8000, 10), P("q", "Q", 0.1, 10, 0.7)], { type: 0 }),
  fx("band-pass", "Band Pass", "EQ", "filter", [P("freq", "Frequency", 100, 8000, 1200, 10), P("q", "Q", 0.1, 20, 1.5)], { type: 2 }),
  fx("notch", "Notch (Hum Removal)", "Restoration", "filter", [P("freq", "Frequency", 40, 400, 50, 1), P("q", "Q", 1, 60, 20)], { type: 3 }),
  // Dynamics
  fx("compressor", "Compressor", "Dynamics", "compressor", [P("threshold", "Threshold (dB)", -60, 0, -24, 1), P("ratio", "Ratio", 1, 20, 4, 0.1), P("attack", "Attack (s)", 0, 1, 0.01, 0.001), P("release", "Release (s)", 0.01, 1, 0.25, 0.01), P("makeup", "Makeup (dB)", 0, 24, 4, 0.5)]),
  fx("podcast-comp", "Broadcast Compressor", "Dynamics", "compressor", [P("threshold", "Threshold (dB)", -60, 0, -30, 1), P("ratio", "Ratio", 1, 20, 6, 0.1), P("attack", "Attack (s)", 0, 1, 0.003, 0.001), P("release", "Release (s)", 0.01, 1, 0.2, 0.01), P("makeup", "Makeup (dB)", 0, 24, 8, 0.5)]),
  fx("gentle-comp", "Gentle Leveler", "Dynamics", "compressor", [P("threshold", "Threshold (dB)", -60, 0, -18, 1), P("ratio", "Ratio", 1, 20, 2, 0.1), P("attack", "Attack (s)", 0, 1, 0.03, 0.001), P("release", "Release (s)", 0.01, 1, 0.4, 0.01), P("makeup", "Makeup (dB)", 0, 24, 2, 0.5)]),
  fx("limiter", "Limiter", "Dynamics", "compressor", [P("threshold", "Ceiling (dB)", -30, 0, -1, 0.5), P("makeup", "Input Gain (dB)", 0, 24, 3, 0.5)], { ratio: 20, attack: 0.001, release: 0.05 }),
  fx("noise-gate", "Noise Gate", "Dynamics", "gate", [P("threshold", "Threshold (dB)", -90, 0, -45, 1), P("release", "Release (s)", 0.01, 1, 0.12, 0.01)]),
  fx("expander", "Downward Expander", "Dynamics", "gate", [P("threshold", "Threshold (dB)", -90, 0, -35, 1), P("release", "Release (s)", 0.01, 1, 0.3, 0.01)], { floor: 0.2 }),
  // Space
  fx("reverb-room", "Reverb — Small Room", "Space", "reverb", [mix(0.25)], { size: 0.6, decay: 2.5 }),
  fx("reverb-hall", "Reverb — Concert Hall", "Space", "reverb", [mix(0.35)], { size: 2.4, decay: 2 }),
  fx("reverb-cathedral", "Reverb — Cathedral", "Space", "reverb", [mix(0.45)], { size: 5, decay: 1.5 }),
  fx("reverb-plate", "Reverb — Plate", "Space", "reverb", [mix(0.3)], { size: 1.4, decay: 3.5, bright: 1 }),
  fx("reverb-spring", "Reverb — Spring", "Space", "reverb", [mix(0.3)], { size: 0.9, decay: 3, metallic: 1 }),
  fx("echo", "Echo", "Space", "delay", [P("time", "Time (s)", 0.02, 2, 0.35, 0.01), P("feedback", "Feedback", 0, 0.95, 0.4), mix(0.35)]),
  fx("slapback", "Slapback Delay", "Space", "delay", [P("time", "Time (s)", 0.02, 0.3, 0.09, 0.005), P("feedback", "Feedback", 0, 0.5, 0.1), mix(0.3)]),
  fx("ping-pong", "Ping-Pong Delay", "Space", "pingpong", [P("time", "Time (s)", 0.05, 1.5, 0.3, 0.01), P("feedback", "Feedback", 0, 0.9, 0.45), mix(0.35)]),
  fx("cave", "Cave Echo", "Space", "delay", [P("time", "Time (s)", 0.1, 1, 0.45, 0.01), P("feedback", "Feedback", 0, 0.95, 0.6), mix(0.4)], { darken: 1 }),
  // Modulation
  fx("chorus", "Chorus", "Modulation", "chorus", [P("rate", "Rate (Hz)", 0.05, 8, 1.5, 0.05), P("depth", "Depth", 0, 1, 0.5), mix(0.5)]),
  fx("flanger", "Flanger", "Modulation", "flanger", [P("rate", "Rate (Hz)", 0.05, 4, 0.25, 0.05), P("depth", "Depth", 0, 1, 0.7), P("feedback", "Feedback", 0, 0.95, 0.6), mix(0.5)]),
  fx("tremolo", "Tremolo", "Modulation", "tremolo", [P("rate", "Rate (Hz)", 0.5, 20, 6, 0.1), P("depth", "Depth", 0, 1, 0.6)]),
  fx("auto-pan", "Auto Pan", "Modulation", "autopan", [P("rate", "Rate (Hz)", 0.05, 8, 0.5, 0.05), P("depth", "Depth", 0, 1, 0.8)]),
  fx("ring-mod", "Ring Modulator", "Modulation", "ringmod", [P("freq", "Carrier (Hz)", 10, 2000, 60, 1), mix(1)]),
  // Distortion
  fx("overdrive", "Overdrive", "Distortion", "distortion", [P("drive", "Drive", 0, 1, 0.4), mix(1)]),
  fx("fuzz", "Fuzz", "Distortion", "distortion", [P("drive", "Drive", 0, 1, 0.9), mix(1)], { hard: 1 }),
  fx("bitcrusher", "Bitcrusher", "Distortion", "bitcrush", [P("bits", "Bits", 2, 16, 6, 1), P("down", "Downsample", 1, 40, 8, 1)]),
  fx("lofi", "Lo-Fi", "Distortion", "bitcrush", [P("bits", "Bits", 2, 16, 10, 1), P("down", "Downsample", 1, 40, 3, 1)], { lowpass: 3500 }),
  // Voice
  fx("pitch-shift", "Pitch Shift", "Voice", "pitch", [P("semitones", "Semitones", -12, 12, 4, 0.5)]),
  fx("chipmunk", "Chipmunk", "Voice", "pitch", [P("semitones", "Semitones", 0, 12, 7, 0.5)]),
  fx("deep-voice", "Deep Voice", "Voice", "pitch", [P("semitones", "Semitones", -12, 0, -5, 0.5)]),
  fx("robot", "Robot Voice", "Voice", "ringmod", [P("freq", "Carrier (Hz)", 10, 400, 50, 1), mix(0.85)], { metallic: 1 }),
  fx("telephone", "Telephone", "Voice", "bandvoice", [], { low: 400, high: 3400, drive: 0.2 }),
  fx("radio", "Vintage Radio", "Voice", "bandvoice", [], { low: 300, high: 4500, drive: 0.35, noise: 0.02 }),
  fx("megaphone", "Megaphone", "Voice", "bandvoice", [], { low: 600, high: 3000, drive: 0.7 }),
  fx("walkie", "Walkie-Talkie", "Voice", "bandvoice", [], { low: 500, high: 2600, drive: 0.5, noise: 0.04 }),
  fx("underwater", "Underwater", "Voice", "filter", [P("freq", "Frequency", 100, 2000, 500, 10), P("q", "Q", 0.1, 10, 2)], { type: 0 }),
  fx("behind-wall", "Behind the Wall", "Voice", "filter", [P("freq", "Frequency", 100, 2000, 350, 10), P("q", "Q", 0.1, 10, 0.5)], { type: 0, quiet: 1 }),
  fx("voice-enhance", "Voice Enhancement", "Voice", "voiceenhance", [P("amount", "Amount", 0, 1, 0.7)]),
  fx("de-esser", "De-esser", "Voice", "deesser", [P("amount", "Amount (dB)", 0, 18, 8, 0.5)]),
  // Restoration
  fx("noise-reduction", "Noise Reduction", "Restoration", "denoise", [P("amount", "Amount", 0, 1, 0.6)]),
  fx("rumble-remove", "Rumble Removal", "Restoration", "filter", [P("freq", "Frequency", 20, 300, 80, 1), P("q", "Q", 0.1, 4, 0.7)], { type: 1 }),
  // Utility
  fx("stereo-widen", "Stereo Widener", "Utility", "widen", [P("width", "Width", 0, 2, 1.5)]),
  fx("mono", "Mono", "Utility", "widen", [], { mono: 1 }),
  fx("gain", "Gain", "Utility", "gain", [P("db", "Gain (dB)", -36, 24, 0, 0.5)]),
  fx("phase-invert", "Phase Invert", "Utility", "gain", [], { invert: 1 }),
];

export const AUDIO_EFFECT_MAP: Record<string, AudioEffectPreset> = Object.fromEntries(AUDIO_EFFECTS.map((x) => [x.id, x]));

export function defaultAudioParams(p: AudioEffectPreset): Record<string, number> {
  const o: Record<string, number> = {};
  for (const d of p.params) o[d.key] = d.default;
  return o;
}

// ---------------------------------------------------------------------------
// Built-in generated sound library (synthesised in the browser; no licence
// restrictions because the audio is generated, not downloaded).
// ---------------------------------------------------------------------------

export interface GeneratedSound {
  id: string;
  name: string;
  category: string;
  kind: "sfx" | "music";
  recipe: string;
  seconds: number;
  /** Recipe-specific variation. */
  v: number;
}

const S = (id: string, name: string, category: string, recipe: string, seconds: number, v = 0): GeneratedSound => ({ id, name, category, kind: "sfx", recipe, seconds, v });
const M = (id: string, name: string, category: string, recipe: string, seconds: number, v = 0): GeneratedSound => ({ id, name, category, kind: "music", recipe, seconds, v });

export const SFX_CATEGORIES = ["Whoosh", "Impact", "Explosion", "Cinematic Hit", "Riser", "Drop", "Glitch", "Horror", "Suspense", "Heartbeat", "Footsteps", "Door", "Wind", "Rain", "Thunder", "Fire", "Machinery", "UI Sounds", "Notification", "Camera Shutter"];
export const MUSIC_CATEGORIES = ["Cinematic", "Horror", "Suspense", "Documentary", "Corporate", "Emotional", "Happy", "Sad", "Action", "Epic", "Ambient", "Lo-Fi", "Electronic", "Podcast", "News"];

export const GENERATED_SOUNDS: GeneratedSound[] = [
  S("whoosh-1", "Whoosh Fast", "Whoosh", "whoosh", 0.6, 0), S("whoosh-2", "Whoosh Long", "Whoosh", "whoosh", 1.4, 1), S("whoosh-3", "Whoosh Low", "Whoosh", "whoosh", 1, 2),
  S("impact-1", "Impact Punch", "Impact", "impact", 1.2, 0), S("impact-2", "Impact Metal", "Impact", "impact", 1.6, 1),
  S("explosion-1", "Explosion", "Explosion", "explosion", 3, 0), S("explosion-2", "Distant Blast", "Explosion", "explosion", 3.5, 1),
  S("hit-1", "Cinematic Hit", "Cinematic Hit", "cinehit", 3, 0), S("hit-2", "Trailer Boom", "Cinematic Hit", "cinehit", 4, 1),
  S("riser-1", "Riser Noise", "Riser", "riser", 4, 0), S("riser-2", "Riser Tonal", "Riser", "riser", 5, 1),
  S("drop-1", "Sub Drop", "Drop", "drop", 2.5, 0), S("drop-2", "Bass Drop", "Drop", "drop", 2, 1),
  S("glitch-1", "Digital Glitch", "Glitch", "glitch", 0.8, 0), S("glitch-2", "Data Stutter", "Glitch", "glitch", 1.2, 1),
  S("horror-1", "Horror Drone", "Horror", "horror", 6, 0), S("horror-2", "Creepy Stinger", "Horror", "horror", 2.5, 1),
  S("suspense-1", "Suspense Pulse", "Suspense", "suspense", 6, 0), S("suspense-2", "Tension Strings", "Suspense", "suspense", 6, 1),
  S("heartbeat-1", "Heartbeat", "Heartbeat", "heartbeat", 4, 0), S("heartbeat-2", "Heartbeat Fast", "Heartbeat", "heartbeat", 4, 1),
  S("footsteps-1", "Footsteps", "Footsteps", "footsteps", 4, 0), S("footsteps-2", "Running", "Footsteps", "footsteps", 3, 1),
  S("door-1", "Door Knock", "Door", "door", 1.5, 0), S("door-2", "Door Slam", "Door", "door", 1.5, 1),
  S("wind-1", "Wind", "Wind", "wind", 8, 0), S("wind-2", "Howling Wind", "Wind", "wind", 8, 1),
  S("rain-1", "Rain", "Rain", "rain", 8, 0), S("rain-2", "Heavy Rain", "Rain", "rain", 8, 1),
  S("thunder-1", "Thunder", "Thunder", "thunder", 5, 0), S("thunder-2", "Thunder Close", "Thunder", "thunder", 4, 1),
  S("fire-1", "Campfire", "Fire", "fire", 8, 0), S("fire-2", "Fire Whoosh", "Fire", "fire", 2, 1),
  S("machine-1", "Machinery Hum", "Machinery", "machine", 6, 0), S("machine-2", "Engine Rev", "Machinery", "machine", 3, 1),
  S("ui-1", "UI Click", "UI Sounds", "ui", 0.2, 0), S("ui-2", "UI Pop", "UI Sounds", "ui", 0.3, 1), S("ui-3", "UI Swipe", "UI Sounds", "ui", 0.35, 2),
  S("notify-1", "Notification Ding", "Notification", "notify", 1, 0), S("notify-2", "Success Chime", "Notification", "notify", 1.2, 1), S("notify-3", "Error Buzz", "Notification", "notify", 0.6, 2),
  S("shutter-1", "Camera Shutter", "Camera Shutter", "shutter", 0.4, 0), S("shutter-2", "Film Camera Wind", "Camera Shutter", "shutter", 1, 1),
  M("music-cinematic", "Cinematic Rise", "Cinematic", "music", 32, 0),
  M("music-horror", "Dark Corridor", "Horror", "music", 32, 1),
  M("music-suspense", "Ticking Tension", "Suspense", "music", 32, 2),
  M("music-documentary", "Discovery", "Documentary", "music", 32, 3),
  M("music-corporate", "Forward Motion", "Corporate", "music", 32, 4),
  M("music-emotional", "Memories", "Emotional", "music", 32, 5),
  M("music-happy", "Sunny Day", "Happy", "music", 32, 6),
  M("music-sad", "Rainy Window", "Sad", "music", 32, 7),
  M("music-action", "Chase", "Action", "music", 32, 8),
  M("music-epic", "Titans", "Epic", "music", 32, 9),
  M("music-ambient", "Drift", "Ambient", "music", 32, 10),
  M("music-lofi", "Late Night Study", "Lo-Fi", "music", 32, 11),
  M("music-electronic", "Pulse City", "Electronic", "music", 32, 12),
  M("music-podcast", "Coffee Talk", "Podcast", "music", 32, 13),
  M("music-news", "Headline", "News", "music", 32, 14),
];
