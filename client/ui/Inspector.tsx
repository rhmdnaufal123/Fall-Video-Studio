import { useEffect, useRef, useState } from "preact/hooks";
import { ArrowDown, ArrowUp, Crosshair, Plus, RotateCcw, Trash2, Wand2 } from "lucide-preact";
import { EASINGS, cubicBezier, ease, evalKeyframes, propAt, upsertKeyframe } from "../../shared/animation";
import {
  type AnimatableProp, type Clip, type ColorGrade, type EasingName, type Keyframe, type Project, BLEND_MODES,
  clipEnd, defaultColorGrade, formatTimecode, uid,
} from "../../shared/model";
import { setClipSpeed, updateClip, removeTransition } from "../../shared/edits";
import { AUDIO_EFFECTS, AUDIO_EFFECT_MAP, defaultAudioParams } from "../../shared/presets/audio";
import { BACKGROUNDS, BACKGROUND_MAP, COLOR_PRESETS } from "../../shared/presets/color-backgrounds";
import { EFFECTS, EFFECT_CATEGORIES, EFFECT_MAP, defaultEffectParams } from "../../shared/presets/effects";
import { FONTS } from "../../shared/presets/fonts";
import { MOTION_PRESETS, bakeMotion } from "../../shared/presets/motion";
import { TEXT_ANIMATIONS } from "../../shared/presets/text-animations";
import { TRANSITIONS, TRANSITION_CATEGORIES, getTransition } from "../../shared/presets/transitions";
import { normalizeGain } from "../engine/audio/analysis";
import { loadFont } from "../engine/fonts";
import { estimateShake, trackPoint } from "../engine/video-analysis";
import { applyColorPresetTo, audio, importFiles, media, player, renderer, resetTransform } from "../state/editor";
import { store, useStore } from "../state/store";
import { t } from "./i18n";
import { Btn, ColorInput, Field, Section, Select, Slider, Tabs, TextField, Toggle, capture, pickFiles } from "./primitives";

type Patch = Partial<Clip> | ((c: Clip) => Clip);
const commitClip = (id: string, patch: Patch) => store.commit((p) => updateClip(p, id, patch));

/** Slider for an animatable property: edits the keyframe at the playhead when the property is animated. */
function KSlider({ clip, prop, label, min, max, step }: { clip: Clip; prop: AnimatableProp; label: string; min: number; max: number; step?: number }) {
  const time = useStore((s) => s.time);
  const lt = Math.max(0, Math.min(clip.duration, time - clip.start));
  const kfs = clip.keyframes[prop];
  const value = propAt(clip, prop, lt);
  const fps = store.project.settings.fps;
  const onKf = kfs?.some((k) => Math.abs(k.t - lt) < 0.5 / fps);
  const set = (v: number) => {
    if (kfs && kfs.length) commitClip(clip.id, (c) => ({ ...c, keyframes: { ...c.keyframes, [prop]: upsertKeyframe(c.keyframes[prop], lt, v, fps) } }));
    else if (prop === "volume") commitClip(clip.id, (c) => ({ ...c, audio: { ...c.audio, volume: v } }));
    else if (prop === "blur") commitClip(clip.id, (c) => ({ ...c, keyframes: { ...c.keyframes, blur: upsertKeyframe(undefined, lt, v, fps) } }));
    else commitClip(clip.id, (c) => ({ ...c, transform: { ...c.transform, [prop]: v } }));
  };
  const toggleKf = () => {
    if (onKf) {
      commitClip(clip.id, (c) => {
        const list = (c.keyframes[prop] ?? []).filter((k) => Math.abs(k.t - lt) >= 0.5 / fps);
        const keyframes = { ...c.keyframes };
        if (list.length) keyframes[prop] = list; else delete keyframes[prop];
        return { ...c, keyframes };
      });
    } else commitClip(clip.id, (c) => ({ ...c, keyframes: { ...c.keyframes, [prop]: upsertKeyframe(c.keyframes[prop], lt, value, fps) } }));
  };
  return <Slider label={label} value={value} min={min} max={max} step={step} onChange={set} keyframed={!!onKf} onKeyframe={toggleKf} />;
}

function TransformSection({ clip }: { clip: Clip }) {
  const p = store.project;
  const W = p.settings.width, H = p.settings.height;
  return (
    <Section title="Transform" right={<Btn icon sm variant="ghost" title="Reset transform" onClick={() => resetTransform(clip.id)}><RotateCcw size={12} /></Btn>}>
      <KSlider clip={clip} prop="x" label="Position X" min={-W} max={W} step={1} />
      <KSlider clip={clip} prop="y" label="Position Y" min={-H} max={H} step={1} />
      <KSlider clip={clip} prop="scale" label="Scale" min={0.05} max={5} />
      <KSlider clip={clip} prop="scaleX" label="Scale X" min={-3} max={3} />
      <KSlider clip={clip} prop="scaleY" label="Scale Y" min={-3} max={3} />
      <KSlider clip={clip} prop="rotation" label="Rotation" min={-360} max={360} step={0.5} />
      <KSlider clip={clip} prop="opacity" label="Opacity" min={0} max={1} />
      <KSlider clip={clip} prop="anchorX" label="Anchor X" min={0} max={1} />
      <KSlider clip={clip} prop="anchorY" label="Anchor Y" min={0} max={1} />
      <KSlider clip={clip} prop="skewX" label="Skew X" min={-60} max={60} step={0.5} />
      <KSlider clip={clip} prop="skewY" label="Skew Y" min={-60} max={60} step={0.5} />
      <KSlider clip={clip} prop="blur" label="Blur" min={0} max={60} step={0.5} />
      <div class="row wrap">
        <Toggle on={clip.transform.flipH} label="Flip H" onChange={(v) => commitClip(clip.id, (c) => ({ ...c, transform: { ...c.transform, flipH: v } }))} />
        <Toggle on={clip.transform.flipV} label="Flip V" onChange={(v) => commitClip(clip.id, (c) => ({ ...c, transform: { ...c.transform, flipV: v } }))} />
        <Btn sm onClick={() => commitClip(clip.id, (c) => ({ ...c, transform: { ...c.transform, scale: Math.max(W / Math.max(1, p.assets[c.assetId ?? ""]?.width || W), H / Math.max(1, p.assets[c.assetId ?? ""]?.height || H)) / Math.min(W / Math.max(1, p.assets[c.assetId ?? ""]?.width || W), H / Math.max(1, p.assets[c.assetId ?? ""]?.height || H)) } }))}>Fill frame</Btn>
      </div>
    </Section>
  );
}

function CropSection({ clip }: { clip: Clip }) {
  const set = (k: "cropL" | "cropT" | "cropR" | "cropB") => (v: number) => commitClip(clip.id, (c) => ({ ...c, transform: { ...c.transform, [k]: v } }));
  return (
    <Section title="Crop">
      <Slider label="Left" value={clip.transform.cropL} min={0} max={0.49} onChange={set("cropL")} />
      <Slider label="Top" value={clip.transform.cropT} min={0} max={0.49} onChange={set("cropT")} />
      <Slider label="Right" value={clip.transform.cropR} min={0} max={0.49} onChange={set("cropR")} />
      <Slider label="Bottom" value={clip.transform.cropB} min={0} max={0.49} onChange={set("cropB")} />
    </Section>
  );
}

function TimingSection({ clip }: { clip: Clip }) {
  const p = store.project;
  const ad = p.assets[clip.assetId ?? ""]?.duration ?? 0;
  return (
    <Section title="Timing & Blend">
      {(clip.kind === "video" || clip.kind === "audio") && (
        <>
          <Slider label="Speed" value={clip.speed} min={0.1} max={8} step={0.05} onChange={(v) => store.commit((pp) => setClipSpeed(pp, clip.id, v, ad))} />
          <div class="row wrap" style={{ marginBottom: "8px" }}>
            {[0.25, 0.5, 1, 1.5, 2, 4].map((s) => <Btn sm active={Math.abs(clip.speed - s) < 1e-3} onClick={() => store.commit((pp) => setClipSpeed(pp, clip.id, s, ad))}>{s}×</Btn>)}
            <Toggle on={clip.reverse} label="Reverse" onChange={(v) => commitClip(clip.id, { reverse: v })} />
          </div>
        </>
      )}
      {clip.kind !== "audio" && (
        <>
          <Field label="Blend mode"><Select value={clip.blend} onChange={(v) => commitClip(clip.id, { blend: v })} options={BLEND_MODES.map((b) => ({ value: b, label: b }))} /></Field>
          <Slider label="Fade in (s)" value={clip.fadeIn} min={0} max={Math.min(10, clip.duration)} onChange={(v) => commitClip(clip.id, { fadeIn: v })} />
          <Slider label="Fade out (s)" value={clip.fadeOut} min={0} max={Math.min(10, clip.duration)} onChange={(v) => commitClip(clip.id, { fadeOut: v })} />
        </>
      )}
      <div class="small muted">Start {formatTimecode(clip.start, p.settings.fps)} · Duration {formatTimecode(clip.duration, p.settings.fps)}{clip.freezeAt !== undefined ? " · Freeze frame" : ""}</div>
    </Section>
  );
}

function ChromaSection({ clip }: { clip: Clip }) {
  const ch = clip.chroma;
  const set = (patch: Partial<Clip["chroma"]>) => commitClip(clip.id, (c) => ({ ...c, chroma: { ...c.chroma, ...patch } }));
  return (
    <Section title="Chroma Key · Green Screen" right={<Toggle on={ch.enabled} label="" onChange={(v) => set({ enabled: v })} />}>
      {ch.enabled && (
        <>
          <div class="row" style={{ marginBottom: "6px" }}><span class="lbl" style={{ flex: 1 }}>Key colour</span><ColorInput value={ch.color} onChange={(v) => set({ color: v })} />
            <Btn sm onClick={() => set({ color: "#00ff00" })}>Green</Btn><Btn sm onClick={() => set({ color: "#0047bb" })}>Blue</Btn></div>
          <Slider label="Similarity" value={ch.similarity} min={0} max={1} onChange={(v) => set({ similarity: v })} />
          <Slider label="Smoothness" value={ch.smoothness} min={0} max={1} onChange={(v) => set({ smoothness: v })} />
          <Slider label="Spill removal" value={ch.spill} min={0} max={1} onChange={(v) => set({ spill: v })} />
        </>
      )}
    </Section>
  );
}

function MaskSection({ clip }: { clip: Clip }) {
  const m = clip.mask;
  const set = (patch: Partial<Clip["mask"]>) => commitClip(clip.id, (c) => ({ ...c, mask: { ...c.mask, ...patch } }));
  return (
    <Section title="Mask">
      <Field label="Shape"><Select value={m.shape} onChange={(v) => set({ shape: v })} options={["none", "rectangle", "ellipse", "linear", "heart", "star"].map((s) => ({ value: s as Clip["mask"]["shape"], label: s }))} /></Field>
      {m.shape !== "none" && (
        <>
          <Slider label="Centre X" value={m.cx} min={-0.5} max={1.5} onChange={(v) => set({ cx: v })} />
          <Slider label="Centre Y" value={m.cy} min={-0.5} max={1.5} onChange={(v) => set({ cy: v })} />
          {m.shape !== "linear" && <Slider label="Width" value={m.w} min={0} max={2} onChange={(v) => set({ w: v })} />}
          {m.shape !== "linear" && <Slider label="Height" value={m.h} min={0} max={2} onChange={(v) => set({ h: v })} />}
          <Slider label="Rotation" value={m.rotation} min={-180} max={180} step={1} onChange={(v) => set({ rotation: v })} />
          <Slider label="Feather" value={m.feather} min={0} max={0.5} onChange={(v) => set({ feather: v })} />
          <Toggle on={m.invert} label="Invert mask" onChange={(v) => set({ invert: v })} />
        </>
      )}
    </Section>
  );
}

function TrackingSection({ clip }: { clip: Clip }) {
  const [busy, setBusy] = useState<string | null>(null);
  const p = store.project;
  const videos = Object.values(p.clips).filter((c) => c.kind === "video" && c.id !== clip.id && c.start < clipEnd(clip) && clipEnd(c) > clip.start);
  const [srcId, setSrcId] = useState(videos[0]?.id ?? "");
  const [pt, setPt] = useState({ x: 0.5, y: 0.5 });
  const run = async () => {
    const src = p.clips[srcId];
    const asset = src ? p.assets[src.assetId ?? ""] : undefined;
    if (!src || !asset) return;
    setBusy("Tracking…");
    try {
      const from = src.sourceIn;
      const to = src.sourceIn + src.duration * src.speed;
      const path = await trackPoint(media, asset, from, to, pt, { onProgress: (f) => setBusy(`Tracking ${Math.round(f * 100)}%`) });
      const W = p.settings.width, H = p.settings.height;
      const fit = Math.min(W / asset.width, H / asset.height);
      const samples = path.map((s) => [src.start + (s.t - from) / src.speed, (s.x - pt.x) * asset.width * fit * src.transform.scale, (s.y - pt.y) * asset.height * fit * src.transform.scale] as [number, number, number]);
      const id = uid("trk");
      store.commit((pp) => updateClip({ ...pp, tracking: { ...pp.tracking, [id]: { id, samples } } }, clip.id, { trackingId: id }));
      store.toast(`Motion tracking applied (${samples.length} samples). The layer now follows the point.`, "success");
    } catch (e) {
      store.toast(String(e instanceof Error ? e.message : e), "error");
    } finally { setBusy(null); }
  };
  if (!videos.length && !clip.trackingId) return null;
  return (
    <Section title="Motion Tracking">
      {clip.trackingId ? (
        <div class="row"><span class="badge ok">Attached to tracked point</span><div class="grow" /><Btn sm onClick={() => commitClip(clip.id, { trackingId: undefined })}>Detach</Btn></div>
      ) : (
        <>
          <Field label="Track a point in"><Select value={srcId} onChange={setSrcId} options={videos.map((v) => ({ value: v.id, label: v.name }))} /></Field>
          <div class="cols2"><Slider label="Point X" value={pt.x} min={0} max={1} onChange={(x) => setPt({ ...pt, x })} /><Slider label="Point Y" value={pt.y} min={0} max={1} onChange={(y) => setPt({ ...pt, y })} /></div>
          <Btn sm full disabled={!!busy || !srcId} onClick={() => void run()}><Crosshair size={13} />{busy ?? "Track point & attach this layer"}</Btn>
        </>
      )}
    </Section>
  );
}

function StabilizeSection({ clip }: { clip: Clip }) {
  const [busy, setBusy] = useState<string | null>(null);
  const run = async () => {
    const p = store.project;
    const asset = p.assets[clip.assetId ?? ""];
    if (!asset) return;
    setBusy("Analysing…");
    try {
      const from = clip.sourceIn;
      const to = clip.sourceIn + clip.duration * clip.speed;
      const shake = await estimateShake(media, asset, from, to, (f) => setBusy(`Analysing ${Math.round(f * 100)}%`));
      const fit = Math.min(p.settings.width / asset.width, p.settings.height / asset.height);
      const s = 1.08;
      const xs: Keyframe[] = shake.map((k) => ({ t: (k.t - from) / clip.speed, v: clip.transform.x - k.dx * asset.width * fit * s, ease: "linear" }));
      const ys: Keyframe[] = shake.map((k) => ({ t: (k.t - from) / clip.speed, v: clip.transform.y - k.dy * asset.height * fit * s, ease: "linear" }));
      commitClip(clip.id, (c) => ({ ...c, transform: { ...c.transform, scale: c.transform.scale * s }, keyframes: { ...c.keyframes, x: xs, y: ys } }));
      store.toast("Stabilisation applied (counter-motion keyframes + 8% zoom).", "success");
    } catch (e) { store.toast(String(e instanceof Error ? e.message : e), "error"); } finally { setBusy(null); }
  };
  return <Btn sm full disabled={!!busy} onClick={() => void run()}><Wand2 size={13} />{busy ?? "Stabilise (remove camera shake)"}</Btn>;
}

function ContentSection({ clip }: { clip: Clip }) {
  const p = store.project;
  if (clip.kind === "background" && clip.background) {
    const b = clip.background;
    const set = (patch: Partial<NonNullable<Clip["background"]>>) => commitClip(clip.id, (c) => ({ ...c, background: { ...c.background!, ...patch } }));
    return (
      <Section title="Background">
        <Field label="Preset"><Select value={b.preset} onChange={(v) => set({ preset: v, ...BACKGROUND_MAP[v].data })} options={BACKGROUNDS.map((x) => ({ value: x.id, label: x.name }))} /></Field>
        <div class="row" style={{ marginBottom: "8px" }}><ColorInput value={b.color1} onChange={(v) => set({ color1: v })} /><ColorInput value={b.color2} onChange={(v) => set({ color2: v })} /><ColorInput value={b.color3} onChange={(v) => set({ color3: v })} /></div>
        <Slider label="Speed" value={b.speed} min={0} max={4} onChange={(v) => set({ speed: v })} />
        <Slider label="Angle" value={b.angle} min={-180} max={180} step={1} onChange={(v) => set({ angle: v })} />
        <ReplaceMedia clip={clip} />
      </Section>
    );
  }
  if (clip.kind === "shape" && clip.shape) {
    const s = clip.shape;
    const set = (patch: Partial<NonNullable<Clip["shape"]>>) => commitClip(clip.id, (c) => ({ ...c, shape: { ...c.shape!, ...patch } }));
    return (
      <Section title="Shape">
        <div class="row" style={{ marginBottom: "8px" }}><span class="lbl" style={{ flex: 1 }}>Fill / Stroke</span><ColorInput value={s.fill} onChange={(v) => set({ fill: v })} /><ColorInput value={s.stroke} onChange={(v) => set({ stroke: v })} /></div>
        <Slider label="Width" value={s.width} min={4} max={p.settings.width * 2} step={1} onChange={(v) => set({ width: v })} />
        <Slider label="Height" value={s.height} min={2} max={p.settings.height * 2} step={1} onChange={(v) => set({ height: v })} />
        <Slider label="Stroke" value={s.strokeWidth} min={0} max={60} step={0.5} onChange={(v) => set({ strokeWidth: v })} />
        {s.kind === "rectangle" && <Slider label="Corner radius" value={s.radius} min={0} max={Math.min(s.width, s.height) / 2} step={1} onChange={(v) => set({ radius: v })} />}
        {(s.kind === "polygon" || s.kind === "star") && <Slider label="Sides / points" value={s.sides} min={3} max={16} step={1} onChange={(v) => set({ sides: v })} />}
      </Section>
    );
  }
  if (clip.kind === "video" || clip.kind === "image") return <Section title="Media"><ReplaceMedia clip={clip} /></Section>;
  return null;
}

function ReplaceMedia({ clip }: { clip: Clip }) {
  const p = store.project;
  const options = Object.values(p.assets).filter((a) => a.type === "video" || a.type === "image");
  return (
    <Field label="Replace with media" hint="keeps timing, effects and transitions">
      <div class="row">
        <Select value={""} onChange={(id) => {
          const a = p.assets[id];
          if (!a) return;
          commitClip(clip.id, (c) => ({ ...c, kind: a.type === "image" ? "image" : "video", assetId: a.id, name: a.name, sourceIn: 0, background: undefined, label: undefined, duration: a.type === "video" ? Math.min(c.duration, a.duration / c.speed) : c.duration }));
        }} options={[{ value: "", label: options.length ? "Choose media…" : "Import media first" }, ...options.map((a) => ({ value: a.id, label: a.name }))]} />
        <Btn sm onClick={async () => {
          const files = await pickFiles("video/*,image/*", false);
          const [a] = await importFiles(files);
          if (a) commitClip(clip.id, (c) => ({ ...c, kind: a.type === "image" ? "image" : "video", assetId: a.id, name: a.name, sourceIn: 0, background: undefined, label: undefined, duration: a.type === "video" ? Math.min(c.duration, a.duration) : c.duration }));
        }}>Upload</Btn>
      </div>
    </Field>
  );
}

function VideoTab({ clip }: { clip: Clip }) {
  return (
    <>
      <ContentSection clip={clip} />
      <TransformSection clip={clip} />
      {clip.kind === "video" || clip.kind === "image" ? <CropSection clip={clip} /> : null}
      <TimingSection clip={clip} />
      {clip.kind === "video" || clip.kind === "image" ? <ChromaSection clip={clip} /> : null}
      <MaskSection clip={clip} />
      {clip.kind !== "adjustment" && <TrackingSection clip={clip} />}
      {clip.kind === "video" && <Section title="Stabilisation"><StabilizeSection clip={clip} /></Section>}
    </>
  );
}

function AudioTab({ clip }: { clip: Clip }) {
  const a = clip.audio;
  const set = (patch: Partial<Clip["audio"]>) => commitClip(clip.id, (c) => ({ ...c, audio: { ...c.audio, ...patch } }));
  const [add, setAdd] = useState("");
  const asset = store.project.assets[clip.assetId ?? ""];
  const failed = asset ? audio.failed.get(asset.id) : undefined;
  return (
    <>
      <Section title="Audio">
        {failed && <div class="badge err" style={{ marginBottom: "8px" }}>{failed}</div>}
        <KSlider clip={clip} prop="volume" label="Volume" min={0} max={4} />
        <Slider label="Fade in (s)" value={a.fadeIn} min={0} max={Math.min(20, clip.duration)} onChange={(v) => set({ fadeIn: v })} />
        <Slider label="Fade out (s)" value={a.fadeOut} min={0} max={Math.min(20, clip.duration)} onChange={(v) => set({ fadeOut: v })} />
        <Slider label="Pan" value={a.pan} min={-1} max={1} onChange={(v) => set({ pan: v })} />
        <Slider label="Pitch (semitones)" value={a.pitch} min={-12} max={12} step={0.5} onChange={(v) => set({ pitch: v })} />
        <div class="row wrap">
          <Toggle on={a.muted} label="Mute clip" onChange={(v) => set({ muted: v })} />
          <Toggle on={a.normalize} label="Normalise" onChange={async (v) => {
            if (!v || !asset) { set({ normalize: v }); return; }
            const buf = await audio.load(asset);
            set({ normalize: true, normalizeGain: buf ? normalizeGain(buf) : 1 });
          }} />
          <Toggle on={a.duckUnderVoice} label="Auto-duck under voice" onChange={(v) => set({ duckUnderVoice: v })} />
        </div>
        {a.duckUnderVoice && <Slider label="Duck amount" value={a.duckAmount} min={0} max={1} onChange={(v) => set({ duckAmount: v })} />}
      </Section>
      {clip.kind === "audio" && <TimingSection clip={clip} />}
      <Section title="Audio effects">
        <div class="row" style={{ marginBottom: "8px" }}>
          <Select value={add} onChange={setAdd} options={[{ value: "", label: "Add audio effect…" }, ...AUDIO_EFFECTS.map((e) => ({ value: e.id, label: `${e.category} · ${e.name}` }))]} />
          <Btn sm disabled={!add} onClick={() => { const pr = AUDIO_EFFECT_MAP[add]; if (pr) set({ effects: [...a.effects, { id: uid("afx"), type: pr.id, enabled: true, params: defaultAudioParams(pr) }] }); setAdd(""); }}><Plus size={13} /></Btn>
        </div>
        {a.effects.length === 0 && <div class="muted small">No audio effects. Try Voice Enhancement, Noise Reduction or Reverb.</div>}
        {a.effects.map((fx, i) => {
          const pr = AUDIO_EFFECT_MAP[fx.type];
          if (!pr) return null;
          const upd = (patch: Partial<typeof fx>) => set({ effects: a.effects.map((e) => (e.id === fx.id ? { ...e, ...patch } : e)) });
          return (
            <div class="plan-op">
              <div class="row" style={{ marginBottom: "6px" }}>
                <Toggle on={fx.enabled} label={pr.name} onChange={(v) => upd({ enabled: v })} /><div class="grow" />
                <Btn icon sm variant="ghost" disabled={i === 0} onClick={() => { const l = [...a.effects]; [l[i - 1], l[i]] = [l[i], l[i - 1]]; set({ effects: l }); }}><ArrowUp size={12} /></Btn>
                <Btn icon sm variant="ghost" onClick={() => set({ effects: a.effects.filter((e) => e.id !== fx.id) })}><Trash2 size={12} /></Btn>
              </div>
              {pr.params.map((d) => <Slider label={d.label} value={fx.params[d.key] ?? d.default} min={d.min} max={d.max} step={d.step} onChange={(v) => upd({ params: { ...fx.params, [d.key]: v } })} />)}
            </div>
          );
        })}
      </Section>
    </>
  );
}

function TextTab({ clip }: { clip: Clip }) {
  const tx = clip.text!;
  const st = tx.style;
  const setStyle = (patch: Partial<typeof st>) => commitClip(clip.id, (c) => ({ ...c, text: { ...c.text!, style: { ...c.text!.style, ...patch } } }));
  const setText = (patch: Partial<typeof tx>) => commitClip(clip.id, (c) => ({ ...c, text: { ...c.text!, ...patch } }));
  const animOpts = (kind: "in" | "out" | "loop") => [{ value: "", label: "None" }, ...TEXT_ANIMATIONS.filter((a) => (kind === "loop" ? a.kind === "loop" : kind === "out" ? a.kind === "out" || a.kind === "in" : a.kind === "in")).map((a) => ({ value: a.id, label: `${a.category} · ${a.name}` }))];
  const AnimEditor = ({ k, label }: { k: "animIn" | "animOut" | "animLoop"; label: string }) => {
    const r = tx[k];
    const upd = (patch: Partial<typeof r>) => setText({ [k]: { ...r, ...patch } } as Partial<typeof tx>);
    return (
      <div class="plan-op">
        <Field label={label}><Select value={r.preset} onChange={(v) => upd({ preset: v })} options={animOpts(k === "animIn" ? "in" : k === "animOut" ? "out" : "loop")} /></Field>
        {r.preset && (
          <>
            {k !== "animLoop" && <Slider label="Duration" value={r.duration} min={0.05} max={5} onChange={(v) => upd({ duration: v })} />}
            {k !== "animLoop" && <Slider label="Delay" value={r.delay} min={0} max={5} onChange={(v) => upd({ delay: v })} />}
            {k !== "animLoop" && <Slider label="Stagger" value={r.stagger} min={0} max={0.5} step={0.005} onChange={(v) => upd({ stagger: v })} />}
            <Slider label="Intensity" value={r.intensity} min={0} max={3} onChange={(v) => upd({ intensity: v })} />
            {k !== "animLoop" && <Field label="Easing"><Select value={r.easing} onChange={(v) => upd({ easing: v })} options={EASINGS.filter((e) => e !== "bezier").map((e) => ({ value: e, label: e }))} /></Field>}
          </>
        )}
      </div>
    );
  };
  return (
    <>
      <Section title="Text">
        <TextField multiline value={tx.content} onCommit={(v) => setText({ content: v })} />
        <div style={{ height: "8px" }} />
        <Field label="Font"><Select value={st.fontFamily} onChange={(v) => { void loadFont(v).then(() => player?.requestRender()); setStyle({ fontFamily: v }); }} options={FONTS.map((f) => ({ value: f.family, label: `${f.family} · ${f.category}` }))} /></Field>
        <Slider label="Size" value={st.fontSize} min={8} max={600} step={1} onChange={(v) => setStyle({ fontSize: v })} />
        <Slider label="Weight" value={st.fontWeight} min={100} max={900} step={100} onChange={(v) => setStyle({ fontWeight: v })} />
        <Slider label="Letter spacing" value={st.letterSpacing} min={-20} max={80} step={0.5} onChange={(v) => setStyle({ letterSpacing: v })} />
        <Slider label="Line height" value={st.lineHeight} min={0.6} max={3} onChange={(v) => setStyle({ lineHeight: v })} />
        <Slider label="Wrap width" value={tx.boxWidth} min={0} max={store.project.settings.width} step={1} onChange={(v) => setText({ boxWidth: v })} />
        <div class="row wrap" style={{ marginBottom: "8px" }}>
          {(["left", "center", "right"] as const).map((al) => <Btn sm active={st.align === al} onClick={() => setStyle({ align: al })}>{al}</Btn>)}
          <Toggle on={st.italic} label="Italic" onChange={(v) => setStyle({ italic: v })} />
          <Toggle on={st.uppercase} label="CAPS" onChange={(v) => setStyle({ uppercase: v })} />
        </div>
      </Section>
      <Section title="Fill, stroke & glow">
        <div class="row" style={{ marginBottom: "6px" }}><span class="lbl" style={{ flex: 1 }}>Colour</span><ColorInput value={st.color} onChange={(v) => setStyle({ color: v })} /><Toggle on={st.gradient} label="Gradient" onChange={(v) => setStyle({ gradient: v })} />{st.gradient && <ColorInput value={st.gradientColor2} onChange={(v) => setStyle({ gradientColor2: v })} />}</div>
        {st.gradient && <Slider label="Gradient angle" value={st.gradientAngle} min={-180} max={180} step={1} onChange={(v) => setStyle({ gradientAngle: v })} />}
        <div class="row" style={{ marginBottom: "4px" }}><span class="lbl" style={{ flex: 1 }}>Stroke / outline</span><ColorInput value={st.strokeColor} onChange={(v) => setStyle({ strokeColor: v })} /></div>
        <Slider label="Stroke width" value={st.strokeWidth} min={0} max={30} step={0.5} onChange={(v) => setStyle({ strokeWidth: v })} />
        <div class="row" style={{ marginBottom: "4px" }}><span class="lbl" style={{ flex: 1 }}>Shadow</span><ColorInput value={st.shadowColor} onChange={(v) => setStyle({ shadowColor: v })} /></div>
        <Slider label="Shadow blur" value={st.shadowBlur} min={0} max={80} step={1} onChange={(v) => setStyle({ shadowBlur: v })} />
        <div class="cols2"><Slider label="Shadow X" value={st.shadowX} min={-50} max={50} step={1} onChange={(v) => setStyle({ shadowX: v })} /><Slider label="Shadow Y" value={st.shadowY} min={-50} max={50} step={1} onChange={(v) => setStyle({ shadowY: v })} /></div>
        <div class="row" style={{ marginBottom: "4px" }}><span class="lbl" style={{ flex: 1 }}>Glow</span><ColorInput value={st.glowColor} onChange={(v) => setStyle({ glowColor: v })} /></div>
        <Slider label="Glow size" value={st.glowSize} min={0} max={100} step={1} onChange={(v) => setStyle({ glowSize: v })} />
        <Slider label="Text blur" value={st.blur} min={0} max={40} step={0.5} onChange={(v) => setStyle({ blur: v })} />
        <div class="row" style={{ marginBottom: "4px" }}><span class="lbl" style={{ flex: 1 }}>3D extrusion</span><ColorInput value={st.depthColor} onChange={(v) => setStyle({ depthColor: v })} /></div>
        <Slider label="3D depth" value={st.depth3d} min={0} max={40} step={1} onChange={(v) => setStyle({ depth3d: v })} />
        <div class="row" style={{ marginBottom: "4px" }}><Toggle on={st.backgroundBox} label="Background box" onChange={(v) => setStyle({ backgroundBox: v })} /><div class="grow" />{st.backgroundBox && <ColorInput value={st.boxColor} onChange={(v) => setStyle({ boxColor: v })} />}</div>
        {st.backgroundBox && <><Slider label="Box padding" value={st.boxPadding} min={0} max={120} step={1} onChange={(v) => setStyle({ boxPadding: v })} /><Slider label="Box radius" value={st.boxRadius} min={0} max={80} step={1} onChange={(v) => setStyle({ boxRadius: v })} /></>}
      </Section>
      <Section title="Text animation">
        <AnimEditor k="animIn" label="In animation" />
        <AnimEditor k="animOut" label="Out animation" />
        <AnimEditor k="animLoop" label="Loop animation" />
      </Section>
      {tx.caption && (
        <Section title="Caption style">
          <Field label="Mode"><Select value={tx.caption.mode} onChange={(v) => setText({ caption: { ...tx.caption!, mode: v } })} options={[{ value: "plain", label: "Plain" }, { value: "word-highlight", label: "Word highlight" }, { value: "karaoke", label: "Karaoke" }, { value: "word-pop", label: "Word pop" }]} /></Field>
          <div class="row"><span class="lbl" style={{ flex: 1 }}>Highlight colour</span><ColorInput value={tx.caption.highlightColor} onChange={(v) => setText({ caption: { ...tx.caption!, highlightColor: v } })} /></div>
          <div class="small muted" style={{ marginTop: "6px" }}>{tx.caption.words.length} timed words</div>
        </Section>
      )}
    </>
  );
}

function EffectsTab({ clips }: { clips: Clip[] }) {
  const clip = clips[0];
  const [cat, setCat] = useState("Color");
  const [add, setAdd] = useState("");
  const setEffects = (effects: Clip["effects"]) => commitClip(clip.id, { effects });
  const addFx = (id: string) => {
    const pr = EFFECT_MAP[id];
    if (!pr) return;
    store.commit((p) => {
      let next = p;
      for (const c of clips) next = updateClip(next, c.id, (cc) => ({ ...cc, effects: [...cc.effects, { id: uid("fx"), type: id, enabled: true, mix: 1, params: defaultEffectParams(pr) }] }));
      return next;
    });
  };
  return (
    <>
      <Section title={`Effects${clips.length > 1 ? ` (adding to ${clips.length} clips)` : ""}`}>
        <div class="row" style={{ marginBottom: "6px" }}>
          <Select value={cat} onChange={setCat} options={EFFECT_CATEGORIES.map((c) => ({ value: c, label: c }))} />
          <Select value={add} onChange={setAdd} options={[{ value: "", label: "Choose…" }, ...EFFECTS.filter((e) => e.category === cat).map((e) => ({ value: e.id, label: e.name }))]} />
          <Btn sm disabled={!add} onClick={() => { addFx(add); setAdd(""); }}><Plus size={13} /></Btn>
        </div>
        {clip.effects.length === 0 && <div class="muted small">No effects yet. Pick one above or from the Effects library on the left.</div>}
      </Section>
      {clip.effects.map((fx, i) => {
        const pr = EFFECT_MAP[fx.type];
        if (!pr) return null;
        const upd = (patch: Partial<typeof fx>) => setEffects(clip.effects.map((e) => (e.id === fx.id ? { ...e, ...patch } : e)));
        return (
          <div class="plan-op">
            <div class="row" style={{ marginBottom: "6px" }}>
              <Toggle on={fx.enabled} label={pr.name} onChange={(v) => upd({ enabled: v })} />
              {pr.heavy && <span class="badge warn" title="GPU-heavy effect">GPU</span>}
              <div class="grow" />
              <Btn icon sm variant="ghost" disabled={i === 0} onClick={() => { const l = [...clip.effects]; [l[i - 1], l[i]] = [l[i], l[i - 1]]; setEffects(l); }}><ArrowUp size={12} /></Btn>
              <Btn icon sm variant="ghost" disabled={i === clip.effects.length - 1} onClick={() => { const l = [...clip.effects]; [l[i + 1], l[i]] = [l[i], l[i + 1]]; setEffects(l); }}><ArrowDown size={12} /></Btn>
              <Btn icon sm variant="ghost" onClick={() => setEffects(clip.effects.filter((e) => e.id !== fx.id))}><Trash2 size={12} /></Btn>
            </div>
            <Slider label="Mix" value={fx.mix} min={0} max={1} onChange={(v) => upd({ mix: v })} />
            {pr.params.map((d) => <Slider label={d.label} value={fx.params[d.key] ?? d.default} min={d.min} max={d.max} step={d.step} onChange={(v) => upd({ params: { ...fx.params, [d.key]: v } })} />)}
          </div>
        );
      })}
    </>
  );
}

/** Lift/gamma/gain colour wheel: drag to offset hue/saturation. */
function ColorWheel({ label, value, onChange }: { label: string; value: [number, number, number]; onChange: (v: [number, number, number]) => void }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const c = ref.current;
    if (!c) return;
    const s = 120;
    c.width = s; c.height = s;
    const ctx = c.getContext("2d")!;
    const img = ctx.createImageData(s, s);
    for (let y = 0; y < s; y++) for (let x = 0; x < s; x++) {
      const dx = (x - s / 2) / (s / 2), dy = (y - s / 2) / (s / 2);
      const r = Math.hypot(dx, dy);
      const i = (y * s + x) * 4;
      if (r > 1) { img.data[i + 3] = 0; continue; }
      const h = (Math.atan2(dy, dx) / (Math.PI * 2) + 1) % 1;
      const k = (n: number) => { const kk = (n + h * 6) % 6; return 1 - r * Math.max(0, Math.min(kk, 4 - kk, 1)); };
      img.data[i] = k(5) * 200; img.data[i + 1] = k(3) * 200; img.data[i + 2] = k(1) * 200; img.data[i + 3] = 255;
    }
    ctx.putImageData(img, 0, 0);
    // Marker from the RGB offset (project onto the hue plane).
    const [r, g, b] = value;
    const mx = r - (g + b) / 2;
    const my = (g - b) * 0.866;
    ctx.strokeStyle = "#fff"; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(s / 2 + mx * s * 1.4, s / 2 - my * s * 1.4, 5, 0, Math.PI * 2); ctx.stroke();
  }, [value[0], value[1], value[2]]);
  const pick = (e: PointerEvent) => {
    const rect = (e.currentTarget as HTMLCanvasElement).getBoundingClientRect();
    const dx = ((e.clientX - rect.left) / rect.width - 0.5) * 2;
    const dy = -((e.clientY - rect.top) / rect.height - 0.5) * 2;
    const k = 0.36;
    const r = dx * k * 0.8, g = (-dx * 0.5 + dy * 0.866) * k * 0.8, b = (-dx * 0.5 - dy * 0.866) * k * 0.8;
    onChange([Math.round(r * 1000) / 1000, Math.round(g * 1000) / 1000, Math.round(b * 1000) / 1000]);
  };
  return (
    <div style={{ textAlign: "center" }}>
      <canvas ref={ref} class="wheel" onPointerDown={(e) => { capture(e); store.beginGesture(); pick(e); }}
        onPointerMove={(e) => { if (e.buttons) pick(e); }} onPointerUp={() => store.endGesture()} onDblClick={() => onChange([0, 0, 0])} />
      <div class="tiny muted">{label}</div>
    </div>
  );
}

function CurvesEditor({ grade, onChange }: { grade: ColorGrade; onChange: (g: Partial<ColorGrade>) => void }) {
  const [ch, setCh] = useState<"curveMaster" | "curveR" | "curveG" | "curveB">("curveMaster");
  const ref = useRef<HTMLCanvasElement>(null);
  const pts = grade[ch];
  useEffect(() => {
    const c = ref.current;
    if (!c) return;
    const w = c.clientWidth || 260, h = 160;
    c.width = w; c.height = h;
    const ctx = c.getContext("2d")!;
    ctx.clearRect(0, 0, w, h);
    ctx.strokeStyle = "#2b2f38";
    for (let i = 1; i < 4; i++) { ctx.beginPath(); ctx.moveTo((w * i) / 4, 0); ctx.lineTo((w * i) / 4, h); ctx.moveTo(0, (h * i) / 4); ctx.lineTo(w, (h * i) / 4); ctx.stroke(); }
    ctx.strokeStyle = ch === "curveR" ? "#ff5a5a" : ch === "curveG" ? "#3ddc6a" : ch === "curveB" ? "#4d8cff" : "#e9ebf0";
    ctx.lineWidth = 2;
    ctx.beginPath();
    for (let i = 0; i <= 64; i++) {
      const x = i / 64;
      const seg = Math.min(3, Math.floor(x * 4));
      const f = x * 4 - seg;
      const y = pts[seg] + (pts[seg + 1] - pts[seg]) * (f * f * (3 - 2 * f));
      if (i === 0) ctx.moveTo(0, h - y * h); else ctx.lineTo(x * w, h - y * h);
    }
    ctx.stroke();
    ctx.fillStyle = "#fff";
    pts.forEach((v, i) => { ctx.beginPath(); ctx.arc((i / 4) * w, h - v * h, 4, 0, Math.PI * 2); ctx.fill(); });
  }, [pts.join(","), ch]);
  const drag = (e: PointerEvent) => {
    const rect = (e.currentTarget as HTMLCanvasElement).getBoundingClientRect();
    const x = (e.clientX - rect.left) / rect.width;
    const y = 1 - (e.clientY - rect.top) / rect.height;
    const i = Math.max(0, Math.min(4, Math.round(x * 4)));
    const next = [...pts];
    next[i] = Math.max(0, Math.min(1, y));
    onChange({ [ch]: next } as Partial<ColorGrade>);
  };
  return (
    <>
      <div class="row" style={{ marginBottom: "6px" }}>
        {(["curveMaster", "curveR", "curveG", "curveB"] as const).map((k) => <Btn sm active={ch === k} onClick={() => setCh(k)}>{k === "curveMaster" ? "RGB" : k.slice(-1)}</Btn>)}
        <div class="grow" /><Btn sm variant="ghost" onClick={() => onChange({ [ch]: [0, 0.25, 0.5, 0.75, 1] } as Partial<ColorGrade>)}>Reset</Btn>
      </div>
      <canvas ref={ref} class="graph" onPointerDown={(e) => { capture(e); store.beginGesture(); drag(e); }} onPointerMove={(e) => { if (e.buttons) drag(e); }} onPointerUp={() => store.endGesture()} />
    </>
  );
}

/** Histogram, luma waveform and vectorscope from the preview frame. */
function Scopes() {
  const hist = useRef<HTMLCanvasElement>(null);
  const wave = useRef<HTMLCanvasElement>(null);
  const vec = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const tmp = document.createElement("canvas");
    tmp.width = 160; tmp.height = 90;
    const tctx = tmp.getContext("2d", { willReadFrequently: true })!;
    const draw = () => {
      const src = renderer?.canvas as HTMLCanvasElement | undefined;
      if (!src || !src.width) return;
      tctx.drawImage(src, 0, 0, 160, 90);
      const d = tctx.getImageData(0, 0, 160, 90).data;
      const H = [new Uint32Array(64), new Uint32Array(64), new Uint32Array(64)];
      for (let i = 0; i < d.length; i += 4) { H[0][d[i] >> 2]++; H[1][d[i + 1] >> 2]++; H[2][d[i + 2] >> 2]++; }
      const hc = hist.current;
      if (hc) {
        const w = (hc.width = hc.clientWidth || 260), h = (hc.height = 110);
        const ctx = hc.getContext("2d")!;
        ctx.clearRect(0, 0, w, h);
        ctx.globalCompositeOperation = "lighter";
        const max = Math.max(...H.flatMap((a) => Array.from(a)));
        ["#ff3b3b", "#3bff6a", "#3b7bff"].forEach((col, ci) => {
          ctx.fillStyle = col; ctx.globalAlpha = 0.6;
          for (let i = 0; i < 64; i++) { const v = (H[ci][i] / max) * h; ctx.fillRect((i / 64) * w, h - v, w / 64 + 0.5, v); }
        });
        ctx.globalAlpha = 1; ctx.globalCompositeOperation = "source-over";
      }
      const wc = wave.current;
      if (wc) {
        const w = (wc.width = wc.clientWidth || 260), h = (wc.height = 110);
        const ctx = wc.getContext("2d")!;
        ctx.fillStyle = "#07080a"; ctx.fillRect(0, 0, w, h);
        ctx.fillStyle = "rgba(120,255,160,0.25)";
        for (let x = 0; x < 160; x++) for (let y = 0; y < 90; y += 1) { const i = (y * 160 + x) * 4; const l = 0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2]; ctx.fillRect((x / 160) * w, h - (l / 255) * h, 1.5, 1.5); }
      }
      const vc = vec.current;
      if (vc) {
        const s = (vc.width = vc.height = 110);
        const ctx = vc.getContext("2d")!;
        ctx.fillStyle = "#07080a"; ctx.fillRect(0, 0, s, s);
        ctx.strokeStyle = "#2b2f38"; ctx.beginPath(); ctx.arc(s / 2, s / 2, s / 2 - 4, 0, Math.PI * 2); ctx.stroke();
        ctx.fillStyle = "rgba(255,255,255,0.3)";
        for (let i = 0; i < d.length; i += 8) {
          const r = d[i] / 255, g = d[i + 1] / 255, b = d[i + 2] / 255;
          const u = -0.169 * r - 0.331 * g + 0.5 * b;
          const v = 0.5 * r - 0.419 * g - 0.081 * b;
          ctx.fillRect(s / 2 + u * s * 0.9, s / 2 - v * s * 0.9, 1.2, 1.2);
        }
      }
    };
    const id = setInterval(draw, 350);
    draw();
    return () => clearInterval(id);
  }, []);
  return (
    <>
      <div class="lbl" style={{ marginBottom: "4px" }}>Histogram</div><canvas ref={hist} class="scope" />
      <div class="cols2" style={{ marginTop: "8px" }}>
        <div><div class="lbl" style={{ marginBottom: "4px" }}>Waveform</div><canvas ref={wave} class="scope" /></div>
        <div><div class="lbl" style={{ marginBottom: "4px" }}>Vectorscope</div><canvas ref={vec} class="scope" style={{ aspectRatio: "1", height: "auto" }} /></div>
      </div>
    </>
  );
}

function ColorTab({ clip }: { clip: Clip }) {
  const g = clip.color;
  const set = (patch: Partial<ColorGrade>) => commitClip(clip.id, (c) => ({ ...c, color: { ...c.color, ...patch } }));
  const [compare, setCompare] = useState(false);
  useEffect(() => {
    if (!player) return;
    player.override = compare ? (p: Project) => ({ ...p, clips: { ...p.clips, [clip.id]: { ...p.clips[clip.id], color: defaultColorGrade() } } }) : null;
    player.requestRender();
    return () => { if (player) { player.override = null; player.requestRender(); } };
  }, [compare, clip.id]);
  const luts = Object.values(store.project.assets).filter((a) => a.type === "lut");
  const S = (label: string, k: keyof ColorGrade, min: number, max: number, step = 0.01) => <Slider label={label} value={g[k] as number} min={min} max={max} step={step} onChange={(v) => set({ [k]: v } as Partial<ColorGrade>)} />;
  return (
    <>
      <Section title="Scopes" right={<Btn sm active={compare} onClick={() => setCompare(!compare)}>{compare ? "Showing BEFORE" : "Before / After"}</Btn>}><Scopes /></Section>
      <Section title="Presets">
        <Select value="" onChange={(id) => applyColorPresetTo(id, [clip.id])} options={[{ value: "", label: "Apply a colour preset…" }, ...COLOR_PRESETS.map((c) => ({ value: c.id, label: c.name }))]} />
      </Section>
      <Section title="Basic" right={<Btn sm variant="ghost" onClick={() => set({ ...defaultColorGrade(), lutAssetId: g.lutAssetId })}>Reset</Btn>}>
        {S("Exposure", "exposure", -3, 3)}{S("Contrast", "contrast", -1, 1)}{S("Highlights", "highlights", -1, 1)}{S("Shadows", "shadows", -1, 1)}
        {S("Whites", "whites", -1, 1)}{S("Blacks", "blacks", -1, 1)}{S("Saturation", "saturation", -1, 1)}{S("Vibrance", "vibrance", -1, 1)}
        {S("Temperature", "temperature", -1, 1)}{S("Tint", "tint", -1, 1)}{S("Gamma", "gamma", 0.2, 3)}{S("Hue", "hue", -180, 180, 1)}
        {S("Sharpness", "sharpness", 0, 1.5)}{S("Vignette", "vignette", 0, 1)}
      </Section>
      <Section title="Colour wheels">
        <div class="cols3">
          <ColorWheel label="Lift (shadows)" value={g.lift} onChange={(v) => set({ lift: v })} />
          <ColorWheel label="Gamma (mids)" value={g.gammaWheel} onChange={(v) => set({ gammaWheel: v })} />
          <ColorWheel label="Gain (highs)" value={g.gain} onChange={(v) => set({ gain: v })} />
        </div>
      </Section>
      <Section title="RGB curves"><CurvesEditor grade={g} onChange={set} /></Section>
      <Section title="LUT">
        <div class="row" style={{ marginBottom: "6px" }}>
          <Select value={g.lutAssetId ?? ""} onChange={(v) => set({ lutAssetId: v || undefined })} options={[{ value: "", label: "No LUT" }, ...luts.map((l) => ({ value: l.id, label: l.name }))]} />
          <Btn sm onClick={async () => { const [a] = await importFiles(await pickFiles(".cube", false)); if (a) set({ lutAssetId: a.id }); }}>Import .cube</Btn>
        </div>
        {g.lutAssetId && S("LUT strength", "lutMix", 0, 1)}
      </Section>
    </>
  );
}

/** Keyframe graph editor: value curve with per-segment easing and draggable bezier handles. */
function GraphEditor({ clip }: { clip: Clip }) {
  const props = Object.keys(clip.keyframes).filter((k) => (clip.keyframes[k as AnimatableProp] ?? []).length > 0) as AnimatableProp[];
  const [prop, setProp] = useState<AnimatableProp>(props[0] ?? "opacity");
  const [seg, setSeg] = useState(0);
  const ref = useRef<HTMLCanvasElement>(null);
  const kfs = clip.keyframes[prop] ?? [];
  const k0 = kfs[seg];
  const k1 = kfs[seg + 1];
  const bez = k0?.bez ?? [0.42, 0, 0.58, 1];
  const time = useStore((s) => s.time);
  useEffect(() => { if (!props.includes(prop) && props[0]) setProp(props[0]); }, [props.join(",")]);
  useEffect(() => {
    const c = ref.current;
    if (!c) return;
    const w = (c.width = c.clientWidth || 260), h = (c.height = 160);
    const ctx = c.getContext("2d")!;
    ctx.clearRect(0, 0, w, h);
    if (kfs.length < 1) return;
    const vals = kfs.map((k) => k.v);
    let lo = Math.min(...vals), hi = Math.max(...vals);
    if (hi - lo < 1e-6) { hi += 1; lo -= 1; }
    const pad = 12;
    const X = (tt: number) => pad + (tt / Math.max(0.001, clip.duration)) * (w - pad * 2);
    const Y = (v: number) => h - pad - ((v - lo) / (hi - lo)) * (h - pad * 2);
    ctx.strokeStyle = "#2b2f38";
    ctx.strokeRect(pad, pad, w - pad * 2, h - pad * 2);
    ctx.strokeStyle = "#ffb020"; ctx.lineWidth = 2; ctx.beginPath();
    for (let i = 0; i <= 200; i++) { const tt = (i / 200) * clip.duration; const v = evalKeyframes(kfs, tt) ?? 0; if (i === 0) ctx.moveTo(X(tt), Y(v)); else ctx.lineTo(X(tt), Y(v)); }
    ctx.stroke();
    kfs.forEach((k, i) => { ctx.fillStyle = i === seg || i === seg + 1 ? "#ff5a1f" : "#fff"; ctx.save(); ctx.translate(X(k.t), Y(k.v)); ctx.rotate(Math.PI / 4); ctx.fillRect(-4, -4, 8, 8); ctx.restore(); });
    ctx.strokeStyle = "rgba(255,90,31,0.6)"; ctx.lineWidth = 1;
    const ph = time - clip.start;
    if (ph >= 0 && ph <= clip.duration) { ctx.beginPath(); ctx.moveTo(X(ph), pad); ctx.lineTo(X(ph), h - pad); ctx.stroke(); }
  }, [JSON.stringify(kfs), seg, time, clip.duration]);
  const setEase = (name: EasingName, b?: [number, number, number, number]) => commitClip(clip.id, (c) => ({ ...c, keyframes: { ...c.keyframes, [prop]: (c.keyframes[prop] ?? []).map((k, i) => (i === seg ? { ...k, ease: name, bez: b ?? k.bez } : k)) } }));
  const bezRef = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const c = bezRef.current;
    if (!c) return;
    const s = (c.width = c.height = 140);
    const ctx = c.getContext("2d")!;
    ctx.fillStyle = "#0f1114"; ctx.fillRect(0, 0, s, s);
    const P = (x: number, y: number): [number, number] => [10 + x * (s - 20), s - 10 - y * (s - 20)];
    ctx.strokeStyle = "#2b2f38"; ctx.strokeRect(10, 10, s - 20, s - 20);
    ctx.strokeStyle = "#ff5a1f"; ctx.lineWidth = 2; ctx.beginPath();
    for (let i = 0; i <= 50; i++) { const x = i / 50; const y = k0?.ease === "bezier" ? cubicBezier(bez[0], bez[1], bez[2], bez[3], x) : ease(k0?.ease ?? "linear", x); const [px, py] = P(x, y); if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py); }
    ctx.stroke();
    if (k0?.ease === "bezier") {
      ctx.strokeStyle = "#888"; ctx.lineWidth = 1;
      const a = P(0, 0), b = P(1, 1), h1 = P(bez[0], bez[1]), h2 = P(bez[2], bez[3]);
      ctx.beginPath(); ctx.moveTo(...a); ctx.lineTo(...h1); ctx.moveTo(...b); ctx.lineTo(...h2); ctx.stroke();
      ctx.fillStyle = "#fff"; for (const hh of [h1, h2]) { ctx.beginPath(); ctx.arc(hh[0], hh[1], 5, 0, Math.PI * 2); ctx.fill(); }
    }
  }, [k0?.ease, bez.join(",")]);
  const dragHandle = (e: PointerEvent) => {
    if (k0?.ease !== "bezier") return;
    const rect = (e.currentTarget as HTMLCanvasElement).getBoundingClientRect();
    const x = Math.max(0, Math.min(1, ((e.clientX - rect.left) / rect.width * 140 - 10) / 120));
    const y = Math.max(-0.5, Math.min(1.5, (140 - 10 - (e.clientY - rect.top) / rect.height * 140) / 120));
    const d1 = Math.hypot(x - bez[0], y - bez[1]);
    const d2 = Math.hypot(x - bez[2], y - bez[3]);
    const nb: [number, number, number, number] = d1 < d2 ? [x, y, bez[2], bez[3]] : [bez[0], bez[1], x, y];
    setEase("bezier", nb.map((v) => Math.round(v * 100) / 100) as [number, number, number, number]);
  };
  if (props.length === 0) return <div class="muted small">No keyframes yet. Click the ◆ next to any property (Video tab) to add one at the playhead.</div>;
  return (
    <>
      <div class="row" style={{ marginBottom: "6px" }}>
        <Select value={prop} onChange={(v) => { setProp(v); setSeg(0); }} options={props.map((p) => ({ value: p, label: `${p} (${clip.keyframes[p]?.length})` }))} />
        <Btn sm variant="ghost" title="Copy keyframes" onClick={() => { (window as unknown as { __fvsKf: unknown }).__fvsKf = { prop, kfs }; store.toast("Keyframes copied", "info"); }}>Copy</Btn>
        <Btn sm variant="ghost" title="Paste keyframes onto this clip" onClick={() => { const c = (window as unknown as { __fvsKf?: { prop: AnimatableProp; kfs: Keyframe[] } }).__fvsKf; if (c) commitClip(clip.id, (cc) => ({ ...cc, keyframes: { ...cc.keyframes, [c.prop]: c.kfs.filter((k) => k.t <= cc.duration) } })); }}>Paste</Btn>
      </div>
      <canvas ref={ref} class="graph" />
      <div class="row wrap" style={{ margin: "8px 0" }}>
        {kfs.slice(0, -1).map((k, i) => <Btn sm active={seg === i} onClick={() => setSeg(i)}>{k.t.toFixed(2)}→{kfs[i + 1].t.toFixed(2)}s</Btn>)}
      </div>
      {k0 && k1 && (
        <div class="cols2">
          <div>
            <Field label="Segment easing"><Select value={k0.ease} onChange={(v) => setEase(v, v === "bezier" ? (k0.bez ?? [0.42, 0, 0.58, 1]) : undefined)} options={EASINGS.map((e) => ({ value: e, label: e }))} /></Field>
            <div class="row wrap">
              <Btn sm onClick={() => setEase("easeIn")}>Ease In</Btn><Btn sm onClick={() => setEase("easeOut")}>Ease Out</Btn>
              <Btn sm onClick={() => setEase("easeInOut")}>In-Out</Btn><Btn sm onClick={() => setEase("linear")}>Linear</Btn>
            </div>
          </div>
          <div><div class="lbl">Curve (drag handles)</div><canvas ref={bezRef} style={{ width: "100%", borderRadius: "6px", touchAction: "none" }} onPointerDown={(e) => { capture(e); store.beginGesture(); dragHandle(e); }} onPointerMove={(e) => { if (e.buttons) dragHandle(e); }} onPointerUp={() => store.endGesture()} /></div>
        </div>
      )}
      <div class="small muted" style={{ marginTop: "6px" }}>Keyframes: {kfs.map((k) => `${k.t.toFixed(2)}s=${Math.round(k.v * 100) / 100}`).join(" · ")}</div>
    </>
  );
}

function AnimationTab({ clip }: { clip: Clip }) {
  const m = clip.motion;
  const set = (patch: Partial<NonNullable<Clip["motion"]>>) => commitClip(clip.id, (c) => ({ ...c, motion: { preset: c.motion?.preset ?? "", intensity: c.motion?.intensity ?? 1, speed: c.motion?.speed ?? 1, ...patch } }));
  return (
    <>
      <Section title="Motion preset">
        <Field label="Preset"><Select value={m?.preset ?? ""} onChange={(v) => set({ preset: v })} options={[{ value: "", label: "None" }, ...MOTION_PRESETS.map((p) => ({ value: p.id, label: `${p.category} · ${p.name}` }))]} /></Field>
        {m?.preset && <>
          <Slider label="Intensity" value={m.intensity} min={0} max={3} onChange={(v) => set({ intensity: v })} />
          <Slider label="Speed" value={m.speed} min={0.1} max={4} onChange={(v) => set({ speed: v })} />
          <Btn sm full onClick={() => commitClip(clip.id, (c) => ({ ...c, keyframes: { ...c.keyframes, ...bakeMotion(c, store.project.settings.height, store.project.settings.fps) }, motion: undefined }))}>Convert to editable keyframes</Btn>
        </>}
      </Section>
      <Section title="Keyframes · Graph editor"><GraphEditor clip={clip} /></Section>
    </>
  );
}

function TransitionTab({ id }: { id: string }) {
  const project = useStore((s) => s.project);
  const tr = project.transitions.find((x) => x.id === id);
  if (!tr) return <div class="empty">Transition removed.</div>;
  const preset = getTransition(tr.type);
  const set = (patch: Partial<typeof tr>) => store.commit((p) => ({ ...p, transitions: p.transitions.map((x) => (x.id === id ? { ...x, ...patch } : x)) }));
  const setParam = (patch: Partial<typeof tr.params>) => set({ params: { ...tr.params, ...patch } });
  const a = project.clips[tr.fromClipId], b = project.clips[tr.toClipId];
  const maxD = Math.min(a?.duration ?? 1, b?.duration ?? 1) * 0.9;
  return (
    <div class="pbody">
      <Section title="Transition" right={<Btn icon sm variant="ghost" title="Remove transition" onClick={() => { store.commit((p) => removeTransition(p, id)); store.set({ selectedTransition: null }); }}><Trash2 size={13} /></Btn>}>
        <Field label="Preset"><select class="input" value={tr.type} onChange={(e) => { const np = getTransition((e.currentTarget as HTMLSelectElement).value); set({ type: np.id, params: { ...tr.params, ...np.params } }); }}>
          {TRANSITION_CATEGORIES.map((cat) => <optgroup label={cat}>{TRANSITIONS.filter((x) => x.category === cat).map((x) => <option value={x.id}>{x.name}</option>)}</optgroup>)}
        </select></Field>
        <Slider label="Duration (s)" value={tr.duration} min={1 / project.settings.fps} max={Math.max(0.1, maxD)} onChange={(v) => set({ duration: Math.min(maxD, v) })} />
        {preset.controls.includes("direction") && <Slider label="Direction (°)" value={tr.params.direction} min={0} max={360} step={1} onChange={(v) => setParam({ direction: v })} />}
        {preset.controls.includes("intensity") && <Slider label="Intensity" value={tr.params.intensity} min={0} max={2} onChange={(v) => setParam({ intensity: v })} />}
        {preset.controls.includes("speed") && <Slider label="Speed curve" value={tr.params.speed} min={0.25} max={4} onChange={(v) => setParam({ speed: v })} />}
        {preset.controls.includes("blur") && <Slider label="Blur amount" value={tr.params.blur} min={0} max={1} onChange={(v) => setParam({ blur: v })} />}
        {preset.controls.includes("motion") && <Slider label="Motion strength" value={tr.params.motion} min={0} max={1} onChange={(v) => setParam({ motion: v })} />}
        {preset.controls.includes("color") && <div class="row" style={{ marginBottom: "8px" }}><span class="lbl" style={{ flex: 1 }}>Colour</span><ColorInput value={tr.params.color} onChange={(v) => setParam({ color: v })} /></div>}
        {preset.controls.includes("easing") && <Field label="Easing"><Select value={tr.params.easing} onChange={(v) => setParam({ easing: v })} options={EASINGS.filter((e) => e !== "bezier").map((e) => ({ value: e, label: e }))} /></Field>}
        <div class="small muted">Between “{a?.name}” and “{b?.name}”. Uses the clips' extra source frames (handles) when available.</div>
      </Section>
    </div>
  );
}

export function Inspector() {
  const selection = useStore((s) => s.selection);
  const project = useStore((s) => s.project);
  const tab = useStore((s) => s.inspectorTab);
  const selectedTransition = useStore((s) => s.selectedTransition);
  if (selectedTransition) return <aside class="panel right"><div class="phead"><h3>{t("Transition")}</h3></div><TransitionTab id={selectedTransition} /></aside>;
  const clips = selection.map((id) => project.clips[id]).filter(Boolean);
  const clip = clips[0];
  if (!clip) {
    return (
      <aside class="panel right">
        <div class="phead"><h3>{t("Inspector")}</h3></div>
        <div class="pbody">
          <div class="empty"><b>{t("Nothing selected")}</b>{t("Select a clip on the timeline to edit its properties.")}</div>
          <Section title="Project">
            <div class="small">{project.settings.width}×{project.settings.height} · {project.settings.fps} fps · {project.settings.aspect}</div>
            <div class="row" style={{ marginTop: "8px" }}><span class="lbl" style={{ flex: 1 }}>Background colour</span><ColorInput value={project.settings.background} onChange={(v) => store.commit((p) => ({ ...p, settings: { ...p.settings, background: v } }))} /></div>
          </Section>
        </div>
      </aside>
    );
  }
  const visual = clip.kind !== "audio";
  const tabs = [
    ...(visual ? [{ id: "video", label: clip.kind === "text" ? "Layout" : clip.kind === "adjustment" ? "Layer" : t("Video") }] : []),
    ...(clip.kind === "text" ? [{ id: "text", label: t("Text") }] : []),
    ...(clip.kind === "audio" || (clip.kind === "video" && project.assets[clip.assetId ?? ""]?.hasAudio) ? [{ id: "audio", label: t("Audio") }] : []),
    ...(visual ? [{ id: "effects", label: t("Effects") }, { id: "color", label: t("Color") }, { id: "animation", label: t("Animation") }] : [{ id: "animation", label: t("Animation") }]),
  ];
  const active = tabs.find((x) => x.id === tab)?.id ?? tabs[0].id;
  return (
    <aside class="panel right">
      <div class="phead"><h3 title={clip.name}>{clips.length > 1 ? `${clips.length} clips` : clip.name}</h3><span class="badge">{clip.kind}</span></div>
      <Tabs tabs={tabs} value={active} onChange={(id) => store.set({ inspectorTab: id })} />
      <div class="pbody">
        {active === "video" && <VideoTab clip={clip} />}
        {active === "text" && clip.text && <TextTab clip={clip} />}
        {active === "audio" && <AudioTab clip={clip} />}
        {active === "effects" && <EffectsTab clips={clips} />}
        {active === "color" && <ColorTab clip={clip} />}
        {active === "animation" && <AnimationTab clip={clip} />}
      </div>
    </aside>
  );
}
