import { useEffect, useRef, useState } from "preact/hooks";
import { Camera, Expand, Pause, Play, Repeat, SkipBack, SkipForward, Square, StepBack, StepForward } from "lucide-preact";
import { propAt, upsertKeyframe } from "../../shared/animation";
import { ASPECT_RATIOS, type Clip, type Project, clipEnd, formatTimecode, frameSize, projectDuration, resolutionLabel } from "../../shared/model";
import { updateClip } from "../../shared/edits";
import { measureTextBox } from "../engine/text";
import { initEngine, audio, player } from "../state/editor";
import { store, useStore } from "../state/store";
import { Btn, Select, capture, download } from "./primitives";

function layerSize(p: Project, c: Clip): { w: number; h: number } {
  const W = p.settings.width, H = p.settings.height;
  if (c.kind === "text") { const m = measureTextBox(c); return { w: m.w + 20, h: m.h + 20 }; }
  if (c.kind === "shape" && c.shape) return { w: c.shape.width, h: c.shape.height };
  if ((c.kind === "video" || c.kind === "image") && c.assetId && p.assets[c.assetId]) {
    const a = p.assets[c.assetId];
    const f = Math.min(W / Math.max(1, a.width), H / Math.max(1, a.height));
    return { w: a.width * f * (1 - c.transform.cropL - c.transform.cropR), h: a.height * f * (1 - c.transform.cropT - c.transform.cropB) };
  }
  return { w: W, h: H };
}

/** Sets a transform property; writes a keyframe when the property is already animated. */
export function setProp(p: Project, clipId: string, prop: "x" | "y" | "scale" | "rotation" | "opacity", value: number, time: number): Project {
  return updateClip(p, clipId, (c) => {
    const kfs = c.keyframes[prop];
    if (kfs && kfs.length) return { ...c, keyframes: { ...c.keyframes, [prop]: upsertKeyframe(kfs, time - c.start, value, p.settings.fps) } };
    return { ...c, transform: { ...c.transform, [prop]: value } };
  });
}

export function Preview() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const [box, setBox] = useState<{ w: number; h: number; left: number; top: number } | null>(null);
  const [level, setLevel] = useState(0);
  const time = useStore((s) => s.time);
  const playing = useStore((s) => s.playing);
  const project = useStore((s) => s.project);
  const selection = useStore((s) => s.selection);
  const safe = useStore((s) => s.safeArea);
  const zoom = useStore((s) => s.previewZoom);
  const rate = useStore((s) => s.playbackRate);
  const [loop, setLoop] = useState(false);

  useEffect(() => {
    if (!canvasRef.current) return;
    try { initEngine(canvasRef.current); } catch (e) { store.toast(String(e instanceof Error ? e.message : e), "error", 15000); }
  }, []);

  // Fit canvas display size to the stage.
  useEffect(() => {
    const stage = stageRef.current;
    const canvas = canvasRef.current;
    if (!stage || !canvas) return;
    const fit = () => {
      const r = stage.getBoundingClientRect();
      const ar = project.settings.width / project.settings.height;
      let w: number, h: number;
      if (zoom > 0) { w = project.settings.width * zoom / (window.devicePixelRatio || 1); h = w / ar; }
      else { w = Math.max(10, r.width - 24); h = w / ar; if (h > r.height - 24) { h = Math.max(10, r.height - 24); w = h * ar; } }
      canvas.style.width = `${w}px`;
      canvas.style.height = `${h}px`;
      setBox({ w, h, left: (r.width - w) / 2, top: (r.height - h) / 2 });
    };
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(stage);
    return () => ro.disconnect();
  }, [project.settings.width, project.settings.height, zoom]);

  useEffect(() => {
    if (!playing) { setLevel(0); return; }
    const id = setInterval(() => setLevel(audio.level()), 80);
    return () => clearInterval(id);
  }, [playing]);

  const dur = projectDuration(project);
  const fps = project.settings.fps;
  const sel = selection.length === 1 ? project.clips[selection[0]] : undefined;
  const showHandles = sel && box && time >= sel.start && time < clipEnd(sel) && sel.kind !== "audio" && sel.kind !== "adjustment";

  let handle: preact.JSX.Element | null = null;
  if (showHandles && sel && box) {
    const k = box.w / project.settings.width;
    const lt = time - sel.start;
    const size = layerSize(project, sel);
    const s = propAt(sel, "scale", lt);
    const w = size.w * s * Math.abs(propAt(sel, "scaleX", lt)) * k;
    const h = size.h * s * Math.abs(propAt(sel, "scaleY", lt)) * k;
    const cx = box.left + box.w / 2 + propAt(sel, "x", lt) * k;
    const cy = box.top + box.h / 2 + propAt(sel, "y", lt) * k;
    const rot = propAt(sel, "rotation", lt);
    const onDown = (mode: "move" | "scale" | "rotate") => (e: PointerEvent) => {
      e.stopPropagation();
      e.preventDefault();
      const el = e.currentTarget as HTMLElement;
      capture(e);
      store.beginGesture();
      const start = { x: e.clientX, y: e.clientY, px: propAt(sel, "x", lt), py: propAt(sel, "y", lt), s, r: rot };
      const move = (ev: PointerEvent) => {
        let p = store.project;
        if (mode === "move") {
          p = setProp(p, sel.id, "x", Math.round(start.px + (ev.clientX - start.x) / k), store.get().time);
          p = setProp(p, sel.id, "y", Math.round(start.py + (ev.clientY - start.y) / k), store.get().time);
        } else if (mode === "scale") {
          const d0 = Math.hypot(start.x - cx, start.y - cy);
          const d1 = Math.hypot(ev.clientX - cx, ev.clientY - cy);
          p = setProp(p, sel.id, "scale", Math.max(0.02, Math.round(start.s * (d1 / Math.max(1, d0)) * 1000) / 1000), store.get().time);
        } else {
          const a = (Math.atan2(ev.clientY - cy, ev.clientX - cx) * 180) / Math.PI + 90;
          p = setProp(p, sel.id, "rotation", Math.round(ev.shiftKey ? Math.round(a / 15) * 15 : a), store.get().time);
        }
        store.commit(p);
      };
      const up = () => { el.removeEventListener("pointermove", move); el.removeEventListener("pointerup", up); el.removeEventListener("pointercancel", up); store.endGesture(); };
      el.addEventListener("pointermove", move);
      el.addEventListener("pointerup", up);
      el.addEventListener("pointercancel", up);
    };
    handle = (
      <div class="selbox" style={{ left: `${cx - w / 2}px`, top: `${cy - h / 2}px`, width: `${w}px`, height: `${h}px`, transform: `rotate(${rot}deg)` }} onPointerDown={onDown("move")}>
        {[[-6, -6], [w - 6, -6], [-6, h - 6], [w - 6, h - 6]].map(([l, t]) => <div class="hd" style={{ left: `${l}px`, top: `${t}px`, cursor: "nwse-resize" }} onPointerDown={onDown("scale")} />)}
        <div class="hd" style={{ left: `${w / 2 - 6}px`, top: "-28px", borderRadius: "50%", cursor: "grab" }} title="Rotate" onPointerDown={onDown("rotate")} />
      </div>
    );
  }

  const onWheel = (e: WheelEvent) => {
    if (!sel || !showHandles) return;
    e.preventDefault();
    const lt = time - sel.start;
    store.commit(setProp(store.project, sel.id, "scale", Math.max(0.02, propAt(sel, "scale", lt) * (e.deltaY < 0 ? 1.05 : 0.95)), time));
  };

  const snapshot = () => {
    const c = canvasRef.current;
    if (!c) return;
    player?.requestRender();
    requestAnimationFrame(() => c.toBlob((b) => b && download(b, `${project.name}-${formatTimecode(time, fps).replace(/:/g, "-")}.png`), "image/png"));
  };

  const fullscreen = () => {
    const el = stageRef.current?.parentElement;
    if (!el) return;
    if (document.fullscreenElement) void document.exitFullscreen(); else void el.requestFullscreen?.();
  };

  const setAspect = (aspect: string) => {
    if (!ASPECT_RATIOS[aspect]) return;
    const res = resolutionLabel(project.settings.width, project.settings.height);
    const { width, height } = frameSize(res, aspect);
    store.commit((p) => ({ ...p, settings: { ...p.settings, aspect, width, height } }));
  };

  return (
    <section class="preview" aria-label="Preview monitor">
      <div class="stage" ref={stageRef} onWheel={onWheel} onPointerDown={(e) => { if (e.target === e.currentTarget || (e.target as HTMLElement).tagName === "CANVAS") store.set({ selection: [] }); }}>
        <canvas ref={canvasRef} class="out" />
        {box && safe && <div class="overlay" style={{ left: `${box.left}px`, top: `${box.top}px`, width: `${box.w}px`, height: `${box.h}px` }}><div class="safe" /></div>}
        {handle}
        {player?.lastError && <div class="overlay" style={{ left: "10px", top: "10px", color: "#ff8a95", fontSize: "11px" }}>Render error: {player.lastError}</div>}
      </div>
      <div class="transport">
        <Btn icon sm variant="ghost" title="Go to start (Home)" onClick={() => player?.seek(0)}><SkipBack size={15} /></Btn>
        <Btn icon sm variant="ghost" title="Previous frame (←)" onClick={() => player?.step(-1)}><StepBack size={15} /></Btn>
        <Btn icon variant="primary" title="Play / Pause (Space)" onClick={() => player?.toggle()}>{playing ? <Pause size={16} /> : <Play size={16} />}</Btn>
        <Btn icon sm variant="ghost" title="Stop" onClick={() => player?.stop()}><Square size={14} /></Btn>
        <Btn icon sm variant="ghost" title="Next frame (→)" onClick={() => player?.step(1)}><StepForward size={15} /></Btn>
        <Btn icon sm variant="ghost" title="Go to end (End)" onClick={() => player?.seek(dur)}><SkipForward size={15} /></Btn>
        <Btn icon sm variant="ghost" active={loop} title="Loop playback" onClick={() => { setLoop(!loop); if (player) player.loop = !loop; }}><Repeat size={14} /></Btn>
        <span class="tc">{formatTimecode(time, fps)}</span><span class="tc dim hide-sm">/ {formatTimecode(dur, fps)}</span>
        <div class="meter" title="Audio level"><i style={{ height: `${Math.min(100, level * 100)}%` }} /></div>
        <div class="grow" />
        <div class="hide-sm" style={{ width: 64 }}>
          <Select title="Playback speed" value={rate} onChange={(r) => { store.set({ playbackRate: r }); player?.setRate(r); }}
            options={[0.25, 0.5, 1, 1.5, 2].map((r) => ({ value: r, label: `${r}×` }))} />
        </div>
        <div class="hide-sm" style={{ width: 70 }}>
          <Select title="Aspect ratio" value={project.settings.aspect} onChange={setAspect} options={Object.keys(ASPECT_RATIOS).map((a) => ({ value: a, label: a })).concat(project.settings.aspect === "custom" ? [{ value: "custom", label: "Custom" }] : [])} />
        </div>
        <div class="hide-sm" style={{ width: 68 }}>
          <Select title="Zoom preview" value={zoom} onChange={(z) => store.set({ previewZoom: z })} options={[{ value: 0, label: "Fit" }, { value: 0.25, label: "25%" }, { value: 0.5, label: "50%" }, { value: 1, label: "100%" }, { value: 2, label: "200%" }]} />
        </div>
        <Btn icon sm variant="ghost" active={safe} title="Safe area guides" onClick={() => store.set({ safeArea: !safe })}><span style={{ fontSize: "10px", fontWeight: 800 }}>SA</span></Btn>
        <Btn icon sm variant="ghost" title="Snapshot (PNG)" onClick={snapshot}><Camera size={15} /></Btn>
        <Btn icon sm variant="ghost" title="Fullscreen" onClick={fullscreen}><Expand size={15} /></Btn>
      </div>
    </section>
  );
}
