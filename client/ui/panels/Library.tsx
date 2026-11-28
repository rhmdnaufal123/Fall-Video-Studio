import { useEffect, useRef, useState } from "preact/hooks";
import { Plus, Sparkles } from "lucide-preact";
import { BACKGROUNDS, COLOR_PRESETS } from "../../../shared/presets/color-backgrounds";
import { EFFECTS, EFFECT_CATEGORIES } from "../../../shared/presets/effects";
import { MOTION_PRESETS } from "../../../shared/presets/motion";
import { TEXT_ANIMATIONS, TEXT_ANIM_CATEGORIES } from "../../../shared/presets/text-animations";
import { TEXT_TEMPLATES, TEXT_TEMPLATE_CATEGORIES } from "../../../shared/presets/text-templates";
import { TRANSITIONS, TRANSITION_CATEGORIES } from "../../../shared/presets/transitions";
import { VIDEO_TEMPLATES, VIDEO_TEMPLATE_CATEGORIES } from "../../../shared/presets/video-templates";
import { updateClips } from "../../../shared/edits";
import {
  addAdjustmentLayer, addBackground, addPlainText, addShape, addTextTemplate, applyColorPresetTo, applyEffect, applyMotion, applyTransition,
  importFiles, newFromTemplate, selectedVisualClips,
} from "../../state/editor";
import { store, useStore } from "../../state/store";
import { t } from "../i18n";
import { Btn, Chips, pickFiles } from "../primitives";
import { playPreview, thumb } from "../thumbs";

function PresetCard({ kind, id, name, meta, onApply, actions, dragType }: {
  kind: string; id: string; name: string; meta?: string; onApply: () => void; actions?: preact.ComponentChildren; dragType?: string;
}) {
  const [url, setUrl] = useState("");
  const [hover, setHover] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const io = new IntersectionObserver((entries) => {
      if (entries.some((e) => e.isIntersecting)) { io.disconnect(); void thumb(kind, id).then(setUrl); }
    }, { rootMargin: "120px" });
    io.observe(el);
    return () => io.disconnect();
  }, [kind, id]);
  useEffect(() => {
    if (!hover || !canvasRef.current) return;
    return playPreview(kind, id, canvasRef.current);
  }, [hover]);
  return (
    <div class="card" ref={ref} tabIndex={0} title={`${name} — click to apply, hover to preview`}
      draggable={!!dragType} onDragStart={(e) => { if (dragType) { e.dataTransfer?.setData(dragType, id); e.dataTransfer!.effectAllowed = "copy"; } }}
      onPointerEnter={(e) => { if (e.pointerType === "mouse") setHover(true); }} onPointerLeave={() => setHover(false)}
      onClick={onApply} onKeyDown={(e) => { if (e.key === "Enter") onApply(); }}>
      <div class="th" style={url && !hover ? { backgroundImage: `url(${url})` } : undefined}>
        {hover && <canvas ref={canvasRef} />}
        {!url && !hover && <Sparkles size={16} />}
      </div>
      <div class="nm">{name}</div>
      {meta && <div class="meta">{meta}</div>}
      {actions && <div class="acts" onClick={(e) => e.stopPropagation()}>{actions}</div>}
    </div>
  );
}

function useFilter<T extends { name: string }>(items: T[], cat: string, getCat: (x: T) => string, q: string): T[] {
  const ql = q.trim().toLowerCase();
  return items.filter((x) => (cat === "All" || getCat(x) === cat) && (!ql || x.name.toLowerCase().includes(ql)));
}

function SearchBox({ q, setQ, placeholder }: { q: string; setQ: (v: string) => void; placeholder?: string }) {
  return <input class="input" style={{ marginBottom: "8px" }} placeholder={placeholder ?? t("Search")} value={q} onInput={(e) => setQ((e.currentTarget as HTMLInputElement).value)} />;
}

export function TransitionsPanel() {
  const [cat, setCat] = useState("All");
  const [q, setQ] = useState("");
  const list = useFilter(TRANSITIONS, cat, (x) => x.category, q);
  return (
    <>
      <div class="small muted" style={{ marginBottom: "8px" }}>{TRANSITIONS.length} transitions. Click to add after the selected clip, drag onto a cut, or apply to every cut.</div>
      <SearchBox q={q} setQ={setQ} />
      <Chips items={["All", ...TRANSITION_CATEGORIES].map((c) => ({ id: c, label: c }))} value={cat} onChange={setCat} />
      <div class="grid">
        {list.map((tr) => (
          <PresetCard kind="transition" id={tr.id} name={tr.name} meta={`${tr.category} · ${tr.duration}s`} dragType="application/x-fvs-transition" onApply={() => applyTransition(tr.id, "selected")}
            actions={<Btn sm title={t("Apply to all cuts")} onClick={() => applyTransition(tr.id, "all")}>All</Btn>} />
        ))}
      </div>
    </>
  );
}

export function EffectsPanel() {
  const [cat, setCat] = useState("All");
  const [q, setQ] = useState("");
  const list = useFilter(EFFECTS, cat, (x) => x.category, q);
  return (
    <>
      <div class="small muted" style={{ marginBottom: "8px" }}>{EFFECTS.length} GPU effects. Click to add to the selected clips (or a new adjustment layer when nothing is selected).</div>
      <div class="row" style={{ marginBottom: "8px" }}><Btn sm full onClick={() => addAdjustmentLayer()}><Plus size={13} />New adjustment layer</Btn></div>
      <SearchBox q={q} setQ={setQ} />
      <Chips items={["All", ...EFFECT_CATEGORIES].map((c) => ({ id: c, label: c }))} value={cat} onChange={setCat} />
      <div class="grid">
        {list.map((fx) => (
          <PresetCard kind="effect" id={fx.id} name={fx.name} meta={fx.heavy ? `${fx.category} · GPU heavy` : fx.category} onApply={() => applyEffect(fx.id)}
            actions={<><Btn sm title="Apply to all clips" onClick={() => applyEffect(fx.id, "all")}>All</Btn><Btn sm title="Add on adjustment layer" onClick={() => applyEffect(fx.id, "adjustment")}>Adj</Btn></>} />
        ))}
      </div>
    </>
  );
}

export function TextPanel() {
  const [mode, setMode] = useState<"templates" | "animations">("templates");
  const [cat, setCat] = useState("All");
  const [q, setQ] = useState("");
  const selection = useStore((s) => s.selection);
  const project = useStore((s) => s.project);
  const textClips = selection.map((id) => project.clips[id]).filter((c) => c?.text);
  const tpl = useFilter(TEXT_TEMPLATES, cat, (x) => x.category, q);
  const anims = useFilter(TEXT_ANIMATIONS, cat, (x) => x.category, q);
  const applyAnim = (id: string) => {
    const a = TEXT_ANIMATIONS.find((x) => x.id === id)!;
    if (!textClips.length) { store.toast("Select a text clip to apply the animation.", "warning"); return; }
    const key = a.kind === "loop" ? "animLoop" : a.kind === "out" ? "animOut" : "animIn";
    store.commit(updateClips(project, textClips.map((c) => c.id), (c) => ({ ...c, text: { ...c.text!, [key]: { ...c.text![key], preset: id } } })));
    store.set({ inspectorTab: "text" });
  };
  return (
    <>
      <div class="row" style={{ marginBottom: "8px" }}>
        <Btn sm active={mode === "templates"} onClick={() => { setMode("templates"); setCat("All"); }}>Templates ({TEXT_TEMPLATES.length})</Btn>
        <Btn sm active={mode === "animations"} onClick={() => { setMode("animations"); setCat("All"); }}>Animations ({TEXT_ANIMATIONS.length})</Btn>
        <div class="grow" /><Btn sm variant="primary" onClick={() => addPlainText()}><Plus size={13} />Text</Btn>
      </div>
      <SearchBox q={q} setQ={setQ} />
      {mode === "templates" ? (
        <>
          <Chips items={["All", ...TEXT_TEMPLATE_CATEGORIES].map((c) => ({ id: c, label: c }))} value={cat} onChange={setCat} />
          <div class="grid wide">{tpl.map((x) => <PresetCard kind="text" id={x.id} name={x.name} meta={`${x.category} · ${x.font}`} onApply={() => addTextTemplate(x.id)} />)}</div>
        </>
      ) : (
        <>
          <Chips items={["All", ...TEXT_ANIM_CATEGORIES].map((c) => ({ id: c, label: c }))} value={cat} onChange={setCat} />
          <div class="grid">{anims.map((x) => <PresetCard kind="textanim" id={x.id} name={x.name} meta={`${x.kind} · per ${x.unit}`} onApply={() => applyAnim(x.id)} />)}</div>
        </>
      )}
    </>
  );
}

export function MotionPanel() {
  const [cat, setCat] = useState("All");
  const list = MOTION_PRESETS.filter((m) => cat === "All" || m.category === cat);
  return (
    <>
      <div class="small muted" style={{ marginBottom: "8px" }}>{MOTION_PRESETS.length} motion presets for any visual clip. Convert to keyframes in the Animation tab to fine-tune.</div>
      <Chips items={["All", "In", "Out", "Loop", "Camera", "Emphasis"].map((c) => ({ id: c, label: c }))} value={cat} onChange={setCat} />
      <div class="grid">
        {list.map((m) => (
          <div class="card" onClick={() => applyMotion(m.id)} tabIndex={0} title={`Apply ${m.name} to the selected clips`}>
            <div class="th" style={{ aspectRatio: "3/1" }}><span class="badge acc">{m.category}</span></div>
            <div class="nm">{m.name}</div>
          </div>
        ))}
      </div>
      <Btn sm full variant="ghost" onClick={() => { const ids = selectedVisualClips().map((c) => c.id); if (ids.length) store.commit(updateClips(store.project, ids, (c) => ({ ...c, motion: undefined }))); }}>Remove motion from selection</Btn>
    </>
  );
}

const EMOJI = ["🔥", "⭐", "❤️", "😂", "😍", "👍", "👏", "🎉", "💯", "⚡", "🚀", "🎬", "📍", "✅", "❌", "⚠️", "💡", "🎵", "👀", "😱", "🤯", "😎", "🙌", "💥", "🌙", "☀️", "🌊", "🍿", "🏆", "📈", "🩺", "🫀", "🧠", "💊", "🎮", "👻", "🩸", "🔪"];
const ICONS: [string, string][] = [
  ["Arrow", "M4 11h12.2l-5.6-5.6L12 4l8 8-8 8-1.4-1.4 5.6-5.6H4z"],
  ["Check", "M9 16.2 4.8 12l-1.4 1.4L9 19 21 7l-1.4-1.4z"],
  ["Play", "M8 5v14l11-7z"],
  ["Heart", "M12 21.4 10.6 20C5.4 15.4 2 12.3 2 8.5 2 5.4 4.4 3 7.5 3c1.7 0 3.4.8 4.5 2.1C13.1 3.8 14.8 3 16.5 3 19.6 3 22 5.4 22 8.5c0 3.8-3.4 6.9-8.6 11.5z"],
  ["Pin", "M12 2a7 7 0 0 0-7 7c0 5.2 7 13 7 13s7-7.8 7-13a7 7 0 0 0-7-7zm0 9.5A2.5 2.5 0 1 1 12 6.5a2.5 2.5 0 0 1 0 5z"],
  ["Bell", "M12 22a2 2 0 0 0 2-2h-4a2 2 0 0 0 2 2zm6-6V11c0-3.1-1.6-5.6-4.5-6.3V4a1.5 1.5 0 0 0-3 0v.7C7.6 5.4 6 7.9 6 11v5l-2 2v1h16v-1z"],
  ["Star", "M12 17.3 18.2 21l-1.6-7L22 9.2l-7.2-.6L12 2 9.2 8.6 2 9.2 7.4 14l-1.6 7z"],
  ["Cross", "M19 6.4 17.6 5 12 10.6 6.4 5 5 6.4 10.6 12 5 17.6 6.4 19 12 13.4 17.6 19 19 17.6 13.4 12z"],
];

export function StickersPanel() {
  return (
    <>
      <div class="small muted" style={{ marginBottom: "8px" }}>Emoji and vector icon stickers (rendered locally; no external scripts).</div>
      <div class="grid" style={{ gridTemplateColumns: "repeat(auto-fill, minmax(48px, 1fr))" }}>
        {EMOJI.map((e) => <button type="button" class="card" style={{ fontSize: "26px", padding: "8px 0" }} title={`Add ${e}`} onClick={() => addShape("emoji", e)}>{e}</button>)}
      </div>
      <h4 class="small muted" style={{ margin: "12px 0 6px" }}>Vector icons</h4>
      <div class="grid" style={{ gridTemplateColumns: "repeat(auto-fill, minmax(56px, 1fr))" }}>
        {ICONS.map(([n, d]) => (
          <button type="button" class="card" style={{ padding: "8px 0", alignItems: "center" }} title={`Add ${n} icon`} onClick={() => addShape("svg", `path:${d}`, "#ffffff")}>
            <svg width="28" height="28" viewBox="0 0 24 24" fill="#e9ebf0"><path d={d} /></svg><span class="tiny muted">{n}</span>
          </button>
        ))}
      </div>
      <div class="small muted" style={{ marginTop: "10px" }}>More icons: <a href="https://www.svgrepo.com/" target="_blank" rel="noopener noreferrer" style={{ color: "#ffb08a" }}>SVG Repo</a> (download an SVG, then import it in Media — scripts inside SVG files are rejected).</div>
    </>
  );
}

export function ShapesPanel() {
  const shapes = [["rectangle", "▭"], ["ellipse", "◯"], ["triangle", "△"], ["star", "☆"], ["heart", "♡"], ["polygon", "⬡"], ["line", "─"], ["arrow", "➜"]] as const;
  const colors = ["#ff5a1f", "#ffffff", "#000000", "#ffd400", "#3d7aff", "#3ddc97", "#ff4fa3", "#7b5cff"];
  const [color, setColor] = useState(colors[0]);
  return (
    <>
      <div class="chips">{colors.map((c) => <button type="button" class={`chip ${c === color ? "on" : ""}`} style={{ background: c, width: "24px", padding: 0 }} aria-label={c} onClick={() => setColor(c)} />)}</div>
      <div class="grid" style={{ gridTemplateColumns: "repeat(auto-fill, minmax(72px, 1fr))" }}>
        {shapes.map(([k, g]) => <button type="button" class="card" style={{ padding: "12px 0", fontSize: "26px", alignItems: "center", color }} onClick={() => addShape(k, "", color)}>{g}<span class="tiny muted" style={{ color: "var(--ink3)" }}>{k}</span></button>)}
      </div>
    </>
  );
}

export function BackgroundsPanel() {
  return (
    <>
      <div class="small muted" style={{ marginBottom: "8px" }}>{BACKGROUNDS.length} procedural backgrounds (animated ones render live on the GPU). Selecting a background clip first replaces it.</div>
      <div class="grid">{BACKGROUNDS.map((b) => <PresetCard kind="bg" id={b.id} name={b.name} onApply={() => addBackground(b.id)} />)}</div>
    </>
  );
}

export function FiltersPanel() {
  const project = useStore((s) => s.project);
  const luts = Object.values(project.assets).filter((a) => a.type === "lut");
  return (
    <>
      <div class="row" style={{ marginBottom: "8px" }}>
        <Btn sm full onClick={async () => { const files = await pickFiles(".cube"); await importFiles(files); }}>Import LUT (.cube)</Btn>
      </div>
      {luts.length > 0 && (
        <div style={{ marginBottom: "10px" }}>
          <div class="small muted" style={{ marginBottom: "4px" }}>Imported LUTs — select clips, then click to apply</div>
          {luts.map((l) => <Btn sm full variant="ghost" onClick={() => { const ids = selectedVisualClips().map((c) => c.id); if (!ids.length) { store.toast("Select clips first.", "warning"); return; } store.commit(updateClips(store.project, ids, (c) => ({ ...c, color: { ...c.color, lutAssetId: l.id, lutMix: 1 } }))); }}>{l.name}</Btn>)}
        </div>
      )}
      <div class="small muted" style={{ marginBottom: "8px" }}>{COLOR_PRESETS.length} colour grading presets.</div>
      <div class="grid">{COLOR_PRESETS.map((c) => <PresetCard kind="color" id={c.id} name={c.name} onApply={() => applyColorPresetTo(c.id)} />)}</div>
    </>
  );
}

export function TemplatesPanel() {
  const [cat, setCat] = useState("All");
  const [res, setRes] = useState("1080p");
  const list = VIDEO_TEMPLATES.filter((x) => cat === "All" || x.category === cat);
  return (
    <>
      <div class="small muted" style={{ marginBottom: "8px" }}>{VIDEO_TEMPLATES.length} video templates. Each opens as a new, fully editable project (your current project stays saved).</div>
      <div class="row" style={{ marginBottom: "8px" }}><span class="lbl">Resolution</span><select class="input" value={res} onChange={(e) => setRes((e.currentTarget as HTMLSelectElement).value)}>{["720p", "1080p", "1440p", "4K"].map((r) => <option>{r}</option>)}</select></div>
      <Chips items={["All", ...VIDEO_TEMPLATE_CATEGORIES].map((c) => ({ id: c, label: c }))} value={cat} onChange={setCat} />
      <div class="grid wide">
        {list.map((tpl) => {
          const dur = tpl.scenes.reduce((a, s) => a + s.duration, 0);
          return <PresetCard kind="template" id={tpl.id} name={tpl.name} meta={`${tpl.category} · ${tpl.aspect} · ${dur.toFixed(1)}s · ${tpl.fps}fps · ${tpl.scenes.length} scenes`}
            onApply={() => { if (confirm(`Create a new project from "${tpl.name}"?`)) void newFromTemplate(tpl.id, res); }} />;
        })}
      </div>
    </>
  );
}
