import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "preact/hooks";
import {
  Bookmark, Boxes, Copy, Eye, EyeOff, Group, Lock, Magnet, MousePointer2, Plus, Scissors, Snowflake, Trash2, Ungroup, Unlock,
  Volume2, VolumeX, ZoomIn, ZoomOut, Headphones, Layers,
} from "lucide-preact";
import {
  type Clip, type Project, type Track, type TrackType, TRACK_TYPES, clipEnd, clipsOnTrack, createTrack, formatTimecode, projectDuration, snapToFrame, uid,
} from "../../shared/model";
import {
  addTrack, closeGaps, duplicateClips, expandGroups, freezeFrame, groupClips, makeCompound, breakCompound, moveClips, removeClips, removeTrack,
  moveTrack, rippleDelete, setTransition, snapTime, splitAt, trimClip, ungroupClips, updateTrack,
} from "../../shared/edits";
import { getTransition } from "../../shared/presets/transitions";
import { peaks } from "../engine/audio/analysis";
import { addAssetToTimeline, audio, importFiles, player } from "../state/editor";
import { store, useStore } from "../state/store";
import { t } from "./i18n";
import { Btn } from "./primitives";

const RULER_H = 26;
const TRACK_COLORS: Record<TrackType, string> = { layer: "var(--accent)", video: "var(--v)", overlay: "var(--vi)", image: "var(--vi)", text: "var(--tx)", animation: "var(--anim)", adjustment: "var(--adj)", music: "var(--au)", sfx: "var(--sfx)", voice: "var(--vo)" };

const defaultName = (ty: TrackType) => createTrack(ty).name;

function kindClass(c: Clip, track?: Track): string {
  if (c.kind === "audio") return track?.type === "sfx" ? "k-sfx" : track?.type === "voice" ? "k-voice" : "k-audio";
  return `k-${c.kind}`;
}

function Waveform({ clip, width, height }: { clip: Clip; width: number; height: number }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const [ver, setVer] = useState(0);
  const p = store.project;
  const asset = clip.assetId ? p.assets[clip.assetId] : undefined;
  useEffect(() => {
    if (!asset || audio.buffer(asset.id)) return;
    let alive = true;
    void audio.load(asset).then(() => { if (alive) setVer((v) => v + 1); });
    return () => { alive = false; };
  }, [asset?.id]);
  useLayoutEffect(() => {
    const c = ref.current;
    const buf = asset ? audio.buffer(asset.id) : undefined;
    if (!c || !buf) return;
    const w = Math.max(1, Math.min(4096, Math.round(width)));
    const h = Math.max(1, Math.round(height));
    c.width = w;
    c.height = h;
    const ctx = c.getContext("2d")!;
    ctx.clearRect(0, 0, w, h);
    ctx.fillStyle = "rgba(255,255,255,0.55)";
    const span = clip.duration * clip.speed;
    const total = Math.max(1, Math.round((buf.duration / Math.max(0.01, span)) * w));
    const pk = peaks(buf, Math.min(200000, total));
    const startIdx = Math.floor((clip.sourceIn / buf.duration) * pk.length / 2);
    const vol = Math.min(2, clip.audio.volume);
    for (let x = 0; x < w; x++) {
      const i = clip.reverse ? startIdx + (w - 1 - x) : startIdx + x;
      const lo = pk[i * 2] ?? 0;
      const hi = pk[i * 2 + 1] ?? 0;
      const y0 = h / 2 - hi * vol * h * 0.48;
      const y1 = h / 2 - lo * vol * h * 0.48;
      ctx.fillRect(x, y0, 1, Math.max(1, y1 - y0));
    }
  }, [width, height, clip.sourceIn, clip.duration, clip.speed, clip.reverse, clip.audio.volume, ver, asset?.id]);
  return <canvas class="wave" ref={ref} style={{ width: `${width}px` }} />;
}

interface Drag {
  kind: "move" | "trim-l" | "trim-r" | "marquee" | "scrub";
  base: Project;
  startX: number;
  startY: number;
  ids: string[];
  clipId?: string;
  originT: number;
  trackId?: string;
}

export function Timeline() {
  const project = useStore((s) => s.project);
  const selection = useStore((s) => s.selection);
  const selectedTransition = useStore((s) => s.selectedTransition);
  const time = useStore((s) => s.time);
  const zoom = useStore((s) => s.zoom);
  const tool = useStore((s) => s.tool);
  const snapping = useStore((s) => s.snapping);
  const magnetic = useStore((s) => s.magnetic);
  const scrollRef = useRef<HTMLDivElement>(null);
  const headsRef = useRef<HTMLDivElement>(null);
  const [view, setView] = useState({ left: 0, width: 1000, top: 0 });
  const [marquee, setMarquee] = useState<{ x0: number; y0: number; x1: number; y1: number } | null>(null);
  const [snapLine, setSnapLine] = useState<number | null>(null);
  const [dropTrack, setDropTrack] = useState<string | null>(null);
  const [menu, setMenu] = useState<{ id: string; x: number; y: number } | null>(null);
  const typeMenu = menu?.id ?? null;
  const setTypeMenu = (v: null) => setMenu(v);
  useEffect(() => {
    if (!typeMenu) return;
    const close = () => setTypeMenu(null);
    window.addEventListener("pointerdown", close);
    return () => window.removeEventListener("pointerdown", close);
  }, [typeMenu]);
  const drag = useRef<Drag | null>(null);
  const fps = project.settings.fps;
  const duration = projectDuration(project);
  const contentW = Math.max(view.width, (duration + 30) * zoom);

  const rows = useMemo(() => {
    let y = RULER_H;
    return project.tracks.map((tr) => { const r = { track: tr, y, h: tr.height }; y += tr.height; return r; });
  }, [project.tracks]);
  const totalH = rows.length ? rows[rows.length - 1].y + rows[rows.length - 1].h : RULER_H;

  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const upd = () => setView({ left: el.scrollLeft, width: el.clientWidth, top: el.scrollTop });
    upd();
    el.addEventListener("scroll", upd, { passive: true });
    const ro = new ResizeObserver(upd);
    ro.observe(el);
    return () => { el.removeEventListener("scroll", upd); ro.disconnect(); };
  }, []);

  useEffect(() => { if (headsRef.current) headsRef.current.scrollTop = view.top; }, [view.top]);

  // Keep the playhead visible while playing.
  useEffect(() => {
    const el = scrollRef.current;
    if (!el || !store.get().playing) return;
    const x = time * zoom;
    if (x > el.scrollLeft + el.clientWidth - 40 || x < el.scrollLeft) el.scrollLeft = Math.max(0, x - 60);
  }, [time]);

  // Ctrl/Cmd + wheel zoom, and two-finger pinch zoom on touch screens.
  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const wheel = (e: WheelEvent) => {
      if (!e.ctrlKey && !e.metaKey) return;
      e.preventDefault();
      const rect = el.getBoundingClientRect();
      const at = (e.clientX - rect.left + el.scrollLeft) / store.get().zoom;
      const z = Math.max(4, Math.min(1200, store.get().zoom * (e.deltaY < 0 ? 1.15 : 1 / 1.15)));
      store.set({ zoom: z });
      requestAnimationFrame(() => { el.scrollLeft = at * z - (e.clientX - rect.left); });
    };
    let pinch: { d: number; z: number; at: number; cx: number } | null = null;
    const dist = (t: TouchList) => Math.hypot(t[0].clientX - t[1].clientX, t[0].clientY - t[1].clientY);
    const ts = (e: TouchEvent) => {
      if (e.touches.length === 2) {
        const rect = el.getBoundingClientRect();
        const cx = (e.touches[0].clientX + e.touches[1].clientX) / 2 - rect.left;
        pinch = { d: dist(e.touches), z: store.get().zoom, at: (cx + el.scrollLeft) / store.get().zoom, cx };
      }
    };
    const tm = (e: TouchEvent) => {
      if (!pinch || e.touches.length !== 2) return;
      e.preventDefault();
      const z = Math.max(4, Math.min(1200, pinch.z * (dist(e.touches) / pinch.d)));
      store.set({ zoom: z });
      el.scrollLeft = pinch.at * z - pinch.cx;
    };
    const te = () => { pinch = null; };
    el.addEventListener("wheel", wheel, { passive: false });
    el.addEventListener("touchstart", ts, { passive: true });
    el.addEventListener("touchmove", tm, { passive: false });
    el.addEventListener("touchend", te);
    return () => { el.removeEventListener("wheel", wheel); el.removeEventListener("touchstart", ts); el.removeEventListener("touchmove", tm); el.removeEventListener("touchend", te); };
  }, []);

  const xToT = (clientX: number) => {
    const el = scrollRef.current!;
    const rect = el.getBoundingClientRect();
    return Math.max(0, (clientX - rect.left + el.scrollLeft) / zoom);
  };
  const yToTrack = (clientY: number): Track | undefined => {
    const el = scrollRef.current!;
    const rect = el.getBoundingClientRect();
    const y = clientY - rect.top + el.scrollTop;
    return rows.find((r) => y >= r.y && y < r.y + r.h)?.track;
  };
  const snapT = (tt: number, ignore: Set<string>) => {
    const fr = snapToFrame(tt, fps);
    if (!snapping) { setSnapLine(null); return fr; }
    const s = snapTime(store.project, fr, store.get().time, 8 / zoom, ignore);
    setSnapLine(s !== fr ? s : null);
    return snapToFrame(s, fps);
  };

  const seek = (tt: number) => player?.seek(snapToFrame(tt, fps));

  const startDrag = (e: PointerEvent, d: Omit<Drag, "base" | "startX" | "startY">) => {
    try { (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId); } catch { /* synthetic or already released pointer */ }
    drag.current = { ...d, base: store.project, startX: e.clientX, startY: e.clientY };
    if (d.kind === "move" || d.kind === "trim-l" || d.kind === "trim-r") store.beginGesture();
  };

  const onMove = (e: PointerEvent) => {
    const d = drag.current;
    if (!d) return;
    if (d.kind === "scrub") { seek(xToT(e.clientX)); return; }
    if (d.kind === "marquee") {
      const el = scrollRef.current!;
      const rect = el.getBoundingClientRect();
      setMarquee({ x0: d.startX - rect.left + el.scrollLeft, y0: d.startY - rect.top + el.scrollTop, x1: e.clientX - rect.left + el.scrollLeft, y1: e.clientY - rect.top + el.scrollTop });
      return;
    }
    const dt = (e.clientX - d.startX) / zoom;
    if (d.kind === "move") {
      const lead = d.base.clips[d.clipId!];
      const ignore = new Set(d.ids);
      let ns = snapT(lead.start + dt, ignore);
      // Snap the clip end as well.
      if (snapping && snapLine === null) {
        const endSnap = snapTime(d.base, lead.start + dt + lead.duration, store.get().time, 8 / zoom, ignore);
        if (endSnap !== lead.start + dt + lead.duration) { ns = snapToFrame(endSnap - lead.duration, fps); setSnapLine(endSnap); }
      }
      let target: string | undefined;
      if (d.ids.length === 1) {
        const tr = yToTrack(e.clientY);
        const cur = d.base.tracks.find((x) => x.id === lead.trackId)!;
        // Any unlocked track accepts any clip: track type is only a label.
        if (tr && !tr.locked && tr.id !== cur.id) target = tr.id;
      }
      const next = moveClips(d.base, d.ids, ns - lead.start, target);
      if (next !== d.base || Math.abs(ns - lead.start) < 1e-9) store.commit(next);
    } else {
      const c = d.base.clips[d.clipId!];
      const asset = c.assetId ? d.base.assets[c.assetId] : undefined;
      const ad = c.kind === "video" || c.kind === "audio" ? asset?.duration ?? 0 : 0;
      const ignore = new Set([c.id]);
      if (d.kind === "trim-l") store.commit(trimClip(d.base, c.id, "start", snapT(c.start + dt, ignore), ad));
      else store.commit(trimClip(d.base, c.id, "end", snapT(clipEnd(c) + dt, ignore), ad));
    }
  };

  const onUp = (e: PointerEvent) => {
    const d = drag.current;
    drag.current = null;
    setSnapLine(null);
    if (!d) return;
    if (d.kind === "marquee") {
      const m = marquee;
      setMarquee(null);
      if (m && (Math.abs(m.x1 - m.x0) > 4 || Math.abs(m.y1 - m.y0) > 4)) {
        const [x0, x1] = [Math.min(m.x0, m.x1), Math.max(m.x0, m.x1)];
        const [y0, y1] = [Math.min(m.y0, m.y1), Math.max(m.y0, m.y1)];
        const ids = Object.values(project.clips).filter((c) => {
          const r = rows.find((rr) => rr.track.id === c.trackId);
          if (!r) return false;
          return c.start * zoom < x1 && clipEnd(c) * zoom > x0 && r.y < y1 && r.y + r.h > y0;
        }).map((c) => c.id);
        store.set({ selection: e.shiftKey ? [...new Set([...store.get().selection, ...ids])] : ids, selectedTransition: null });
      } else {
        store.set({ selection: [], selectedTransition: null });
        seek(xToT(e.clientX));
      }
      return;
    }
    if (d.kind === "move" && store.get().magnetic) {
      const p = store.project;
      const main = p.tracks.find((t) => t.type === "video");
      if (main) store.commit(closeGaps(p, main.id));
    }
    store.endGesture();
  };

  const onClipDown = (e: PointerEvent, c: Clip) => {
    e.stopPropagation();
    const track = project.tracks.find((x) => x.id === c.trackId);
    if (tool === "razor") {
      const tt = snapToFrame(xToT(e.clientX), fps);
      store.commit(splitAt(project, tt, [c.id]));
      return;
    }
    let sel = store.get().selection;
    if (e.shiftKey || e.ctrlKey || e.metaKey) sel = sel.includes(c.id) ? sel.filter((x) => x !== c.id) : [...sel, c.id];
    else if (!sel.includes(c.id)) sel = [c.id];
    sel = expandGroups(project, sel);
    store.set({ selection: sel, selectedTransition: null, inspectorTab: c.kind === "audio" ? "audio" : c.kind === "text" ? "text" : store.get().inspectorTab === "transition" ? "video" : store.get().inspectorTab });
    if (track?.locked) return;
    const movable = sel.filter((id) => !project.tracks.find((tt) => tt.id === project.clips[id]?.trackId)?.locked);
    startDrag(e, { kind: "move", ids: movable, clipId: c.id, originT: c.start });
  };

  // Drag & drop from the asset panel / transition library.
  const onDragOver = (e: DragEvent) => {
    const types = e.dataTransfer?.types ?? [];
    if (types.includes("application/x-fvs-asset") || types.includes("application/x-fvs-transition") || types.includes("Files")) {
      e.preventDefault();
      setDropTrack(yToTrack(e.clientY)?.id ?? null);
    }
  };
  const onDrop = (e: DragEvent) => {
    e.preventDefault();
    setDropTrack(null);
    const dt = e.dataTransfer;
    if (!dt) return;
    const at = snapToFrame(xToT(e.clientX), fps);
    const track = yToTrack(e.clientY);
    const assetId = dt.getData("application/x-fvs-asset");
    if (assetId) { addAssetToTimeline(assetId, { at, trackId: track && !track.locked ? track.id : undefined }); return; }
    const trId = dt.getData("application/x-fvs-transition");
    if (trId && track) {
      // Find the cut nearest the drop point on that track.
      const list = clipsOnTrack(project, track.id);
      let best: [Clip, Clip] | null = null;
      let bestD = Infinity;
      for (let i = 0; i < list.length - 1; i++) {
        if (Math.abs(list[i + 1].start - clipEnd(list[i])) > 0.05) continue;
        const dd = Math.abs(clipEnd(list[i]) - at);
        if (dd < bestD) { bestD = dd; best = [list[i], list[i + 1]]; }
      }
      if (best) { const pr = getTransition(trId); store.commit(setTransition(project, best[0].id, best[1].id, pr.id, pr.duration, pr.params)); }
      else store.toast("Drop the transition on a cut between two touching clips.", "warning");
      return;
    }
    if (dt.files?.length) void importFiles(Array.from(dt.files)).then((assets) => { for (const a of assets) addAssetToTimeline(a.id, { at }); });
  };

  const sel = new Set(selection);
  const visT0 = view.left / zoom - 2;
  const visT1 = (view.left + view.width) / zoom + 2;

  // Ruler ticks.
  const ticks: preact.JSX.Element[] = [];
  const steps = [1 / fps, 0.1, 0.25, 0.5, 1, 2, 5, 10, 15, 30, 60, 120, 300, 600];
  const step = steps.find((s) => s * zoom >= 70) ?? 600;
  const minor = step / 5;
  for (let tt = Math.max(0, Math.floor(visT0 / minor) * minor); tt < visT1; tt += minor) {
    const major = Math.abs(tt / step - Math.round(tt / step)) < 1e-6;
    ticks.push(<div class="tick" style={{ left: `${tt * zoom}px`, height: major ? "12px" : "5px" }} />);
    if (major) ticks.push(<div class="lab" style={{ left: `${tt * zoom}px` }}>{step < 1 ? formatTimecode(tt, fps).slice(3) : formatTimecode(tt, fps).slice(0, 8)}</div>);
  }

  const doSplit = () => store.commit(splitAt(project, time, selection.length ? selection : undefined));
  const doDelete = (ripple: boolean) => {
    if (selectedTransition) { store.commit((p) => ({ ...p, transitions: p.transitions.filter((x) => x.id !== selectedTransition) })); store.set({ selectedTransition: null }); return; }
    if (!selection.length) return;
    store.commit(ripple ? rippleDelete(project, selection) : removeClips(project, selection));
    store.set({ selection: [] });
  };
  const addTrackOf = (type: TrackType) => store.commit(addTrack(project, type).project);

  return (
    <section class="timeline" aria-label="Timeline" onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={onUp}>
      <div class="tl-tools">
        <Btn icon sm active={tool === "select"} title="Select tool (V)" onClick={() => store.set({ tool: "select" })}><MousePointer2 size={14} /></Btn>
        <Btn icon sm active={tool === "razor"} title="Razor tool (C)" onClick={() => store.set({ tool: "razor" })}><Scissors size={14} /></Btn>
        <div class="sep" />
        <Btn sm title={`${t("Split")} at playhead (S)`} onClick={doSplit}><Scissors size={13} /><span class="hide-sm">{t("Split")}</span></Btn>
        <Btn icon sm title={`${t("Delete")} (Del)`} disabled={!selection.length && !selectedTransition} onClick={() => doDelete(false)}><Trash2 size={14} /></Btn>
        <Btn sm title={`${t("Ripple delete")} (Shift+Del)`} disabled={!selection.length} onClick={() => doDelete(true)}><span class="hide-sm">{t("Ripple delete")}</span><span style={{ display: "none" }} /><Trash2 size={13} /></Btn>
        <Btn icon sm title={`${t("Duplicate")} (Ctrl+D)`} disabled={!selection.length} onClick={() => { const r = duplicateClips(project, selection); store.commit(r.project); store.set({ selection: r.newIds }); }}><Copy size={14} /></Btn>
        <Btn icon sm title={`${t("Group")} (Ctrl+G)`} disabled={selection.length < 2} onClick={() => store.commit(groupClips(project, selection))}><Group size={14} /></Btn>
        <Btn icon sm title={`${t("Ungroup")} (Ctrl+Shift+G)`} disabled={!selection.length} onClick={() => store.commit(ungroupClips(project, selection))}><Ungroup size={14} /></Btn>
        <Btn icon sm title="Make compound clip / break compound" disabled={!selection.length} onClick={() => {
          const one = selection.length === 1 ? project.clips[selection[0]] : undefined;
          if (one?.compound) { store.commit(breakCompound(project, one.id)); store.set({ selection: [] }); return; }
          const r = makeCompound(project, selection);
          if (r.compoundId) { store.commit(r.project); store.set({ selection: [r.compoundId] }); } else store.toast("Select at least two clips.", "warning");
        }}><Boxes size={14} /></Btn>
        <Btn icon sm title="Freeze frame (2 s) at playhead" disabled={selection.length !== 1 || project.clips[selection[0]]?.kind !== "video"} onClick={() => {
          const c = project.clips[selection[0]];
          const r = freezeFrame(project, c.id, time, 2, project.assets[c.assetId ?? ""]?.duration ?? 0);
          if (r.freezeId) { store.commit(r.project); store.set({ selection: [r.freezeId] }); }
        }}><Snowflake size={14} /></Btn>
        <Btn icon sm title="Add marker (M)" onClick={() => store.commit((p) => ({ ...p, markers: [...p.markers, { id: uid("mk"), t: time, label: `Marker ${p.markers.length + 1}`, color: "#ffb000" }] }))}><Bookmark size={14} /></Btn>
        <div class="sep" />
        <Btn sm active={snapping} title="Snapping" onClick={() => store.set({ snapping: !snapping })}><Magnet size={13} /><span class="hide-sm">{t("Snap")}</span></Btn>
        <Btn sm active={magnetic} title="Magnetic main track (closes gaps on the video track)" onClick={() => { store.set({ magnetic: !magnetic }); if (!magnetic) { const main = project.tracks.find((x) => x.type === "video"); if (main) store.commit(closeGaps(project, main.id)); } }}><Layers size={13} /><span class="hide-sm">{t("Magnetic")}</span></Btn>
        <div class="grow" />
        <Btn icon sm title="Zoom out (-)" onClick={() => store.set({ zoom: Math.max(4, zoom / 1.4) })}><ZoomOut size={14} /></Btn>
        <input type="range" class="hide-sm" min={4} max={600} value={zoom} style={{ width: "100px", accentColor: "var(--accent)" }} onInput={(e) => store.set({ zoom: Number((e.currentTarget as HTMLInputElement).value) })} aria-label="Timeline zoom" />
        <Btn icon sm title="Zoom in (+)" onClick={() => store.set({ zoom: Math.min(1200, zoom * 1.4) })}><ZoomIn size={14} /></Btn>
        <Btn sm title="Zoom to fit" onClick={() => store.set({ zoom: Math.max(4, Math.min(600, (view.width - 40) / Math.max(1, duration))) })}>Fit</Btn>
        <select class="input" style={{ width: "112px", height: "26px" }} value="" onChange={(e) => { const v = (e.currentTarget as HTMLSelectElement).value as TrackType; if (v) addTrackOf(v); (e.currentTarget as HTMLSelectElement).value = ""; }} aria-label={t("Add track")}>
          <option value="">+ {t("Add track")}</option>
          {TRACK_TYPES.map((ty) => <option value={ty}>{defaultName(ty)}</option>)}
        </select>
      </div>
      <div class="tl-body">
        <div class="tl-heads" ref={headsRef}>
          <div class="ruler-pad"><span class="small muted">{project.tracks.length} tracks</span></div>
          {project.tracks.map((tr, i) => (
            <div class="th-row" style={{ height: `${tr.height}px` }}>
              <button type="button" class="swatch" style={{ background: TRACK_COLORS[tr.type] }} title={`Track type: ${tr.type} — click to change label/colour or reorder`} aria-label="Track options" onClick={(e) => { e.stopPropagation(); const r = (e.currentTarget as HTMLElement).getBoundingClientRect(); setMenu(typeMenu === tr.id ? null : { id: tr.id, x: r.right + 4, y: Math.min(r.top, window.innerHeight - 380) }); }} />
              {typeMenu === tr.id && (
                <div class="track-menu" role="menu" style={{ left: `${menu!.x}px`, top: `${Math.max(8, menu!.y)}px` }} onPointerDown={(e) => e.stopPropagation()}>
                  <div class="tiny muted" style={{ padding: "4px 8px" }}>Label / colour (any clip can go on any track)</div>
                  {TRACK_TYPES.map((ty) => (
                    <button type="button" role="menuitem" class={ty === tr.type ? "on" : ""} onClick={() => { store.commit(updateTrack(project, tr.id, { type: ty, name: tr.name === defaultName(tr.type) ? defaultName(ty) : tr.name })); setTypeMenu(null); }}>
                      <i style={{ background: TRACK_COLORS[ty] }} />{defaultName(ty)}
                    </button>
                  ))}
                  <hr />
                  <button type="button" role="menuitem" disabled={i === 0} onClick={() => { store.commit(moveTrack(project, tr.id, i - 1)); setTypeMenu(null); }}>↑ Move layer up</button>
                  <button type="button" role="menuitem" disabled={i === project.tracks.length - 1} onClick={() => { store.commit(moveTrack(project, tr.id, i + 1)); setTypeMenu(null); }}>↓ Move layer down</button>
                </div>
              )}
              <input class="tname" value={tr.name} aria-label="Track name" onChange={(e) => store.commit(updateTrack(project, tr.id, { name: (e.currentTarget as HTMLInputElement).value.slice(0, 40) }))} />
              <Btn icon sm variant="ghost" title={tr.locked ? "Unlock track" : "Lock track"} onClick={() => store.commit(updateTrack(project, tr.id, { locked: !tr.locked }))}>{tr.locked ? <Lock size={12} /> : <Unlock size={12} />}</Btn>
              <Btn icon sm variant="ghost" title={tr.hidden ? "Show track (visuals)" : "Hide track (visuals)"} onClick={() => store.commit(updateTrack(project, tr.id, { hidden: !tr.hidden }))}>{tr.hidden ? <EyeOff size={12} /> : <Eye size={12} />}</Btn>
              <Btn icon sm variant="ghost" title={tr.muted ? "Unmute track (audio)" : "Mute track (audio)"} onClick={() => store.commit(updateTrack(project, tr.id, { muted: !tr.muted }))}>{tr.muted ? <VolumeX size={12} /> : <Volume2 size={12} />}</Btn>
              <Btn icon sm variant="ghost" active={tr.solo} title="Solo audio" class="hide-sm" onClick={() => store.commit(updateTrack(project, tr.id, { solo: !tr.solo }))}><Headphones size={12} /></Btn>
              <Btn icon sm variant="ghost" class="hide-sm" title="Delete track" onClick={() => { if (clipsOnTrack(project, tr.id).length === 0 || confirm(`Delete track "${tr.name}" and its clips?`)) store.commit(removeTrack(project, tr.id)); }}><Trash2 size={11} /></Btn>
            </div>
          ))}
          <div style={{ padding: "6px" }}><Btn sm full variant="ghost" onClick={() => store.commit(addTrack(project, "layer", 0).project)}><Plus size={12} />{t("Add track")}</Btn></div>
        </div>
        <div class="tl-scroll" ref={scrollRef} onDragOver={onDragOver} onDragLeave={() => setDropTrack(null)} onDrop={onDrop}
          onPointerDown={(e) => { if (e.button !== 0) return; if (e.pointerType === "mouse") startDrag(e, { kind: "marquee", ids: [], originT: 0 }); else { store.set({ selection: [] }); seek(xToT(e.clientX)); } }}
          style={{ touchAction: "pan-x pan-y" }}>
          <div style={{ width: `${contentW}px`, height: `${totalH + 30}px`, position: "relative" }}>
            <div class="ruler" style={{ width: `${contentW}px` }} onPointerDown={(e) => { e.stopPropagation(); startDrag(e, { kind: "scrub", ids: [], originT: 0 }); seek(xToT(e.clientX)); }}>
              {ticks}
              {project.markers.map((m) => <div class="marker" title={`${m.label} — click to jump, double-click to delete`} style={{ left: `${m.t * zoom}px`, background: m.color, borderTopColor: m.color, color: m.color }}
                onPointerDown={(e) => { e.stopPropagation(); seek(m.t); }} onDblClick={() => store.commit((p) => ({ ...p, markers: p.markers.filter((x) => x.id !== m.id) }))} />)}
            </div>
            {rows.map(({ track, y, h }) => {
              const clips = clipsOnTrack(project, track.id).filter((c) => clipEnd(c) >= visT0 && c.start <= visT1);
              return (
                <div class={`lane ${track.locked ? "locked" : ""} ${dropTrack === track.id ? "drop" : ""}`} style={{ position: "absolute", top: `${y}px`, height: `${h}px`, width: `${contentW}px`, opacity: track.hidden ? 0.45 : 1 }}>
                  {clips.map((c) => {
                    const left = c.start * zoom;
                    const w = Math.max(2, c.duration * zoom);
                    const asset = c.assetId ? project.assets[c.assetId] : undefined;
                    const kfTimes = [...new Set(Object.values(c.keyframes).flatMap((l) => (l ?? []).map((k) => k.t)))];
                    return (
                      <div class={`clip ${kindClass(c, track)} ${sel.has(c.id) ? "sel" : ""}`} style={{ left: `${left}px`, width: `${w}px`, cursor: tool === "razor" ? "crosshair" : track.locked ? "not-allowed" : undefined, borderColor: c.label }}
                        onPointerDown={(e) => onClipDown(e, c)} title={`${c.name} · ${formatTimecode(c.duration, fps)}`}>
                        {asset?.thumb && (c.kind === "video" || c.kind === "image") && w > 30 && (
                          <div class="strip">{Array.from({ length: Math.min(40, Math.ceil(w / ((h - 6) * 16 / 9))) }, () => <img src={asset.thumb} style={{ width: `${(h - 6) * 16 / 9}px` }} alt="" draggable={false} />)}</div>
                        )}
                        {(c.kind === "audio" || (c.kind === "video" && asset?.hasAudio && w > 40)) && <Waveform clip={c} width={w} height={c.kind === "audio" ? h - 8 : (h - 8) / 2} />}
                        <div class="cl">
                          {c.groupId && <span class="fx">G</span>}
                          {c.effects.length > 0 && <span class="fx">fx {c.effects.length}</span>}
                          {c.speed !== 1 && <span class="fx">{c.speed}×</span>}
                          {c.reverse && <span class="fx">REV</span>}
                          <span style={{ overflow: "hidden", textOverflow: "ellipsis" }}>{c.text ? c.text.content.split("\n")[0] : c.name}</span>
                        </div>
                        {kfTimes.map((kt) => <div class="kf" style={{ left: `${kt * zoom}px` }} title={`Keyframe at ${formatTimecode(c.start + kt, fps)}`} onPointerDown={(e) => { e.stopPropagation(); seek(c.start + kt); store.set({ selection: [c.id], inspectorTab: "animation" }); }} />)}
                        {!track.locked && tool === "select" && <div class="trim l" onPointerDown={(e) => { e.stopPropagation(); store.set({ selection: [c.id] }); startDrag(e, { kind: "trim-l", ids: [c.id], clipId: c.id, originT: c.start }); }} />}
                        {!track.locked && tool === "select" && <div class="trim r" onPointerDown={(e) => { e.stopPropagation(); store.set({ selection: [c.id] }); startDrag(e, { kind: "trim-r", ids: [c.id], clipId: c.id, originT: clipEnd(c) }); }} />}
                      </div>
                    );
                  })}
                  {project.transitions.filter((tr) => project.clips[tr.fromClipId]?.trackId === track.id).map((tr) => {
                    const a = project.clips[tr.fromClipId];
                    if (!a) return null;
                    const cut = clipEnd(a);
                    const w = Math.max(14, tr.duration * zoom);
                    return (
                      <div class={`trans ${selectedTransition === tr.id ? "sel" : ""}`} style={{ left: `${cut * zoom - w / 2}px`, width: `${w}px` }} title={`${getTransition(tr.type).name} · ${tr.duration.toFixed(2)}s`}
                        onPointerDown={(e) => { e.stopPropagation(); store.set({ selectedTransition: tr.id, selection: [], inspectorTab: "transition" }); }}>
                        {w > 40 ? getTransition(tr.type).name.slice(0, 12) : "⟷"}
                      </div>
                    );
                  })}
                </div>
              );
            })}
            <div class="playhead" style={{ left: `${time * zoom}px` }} />
            {snapLine !== null && <div class="snapline" style={{ left: `${snapLine * zoom}px` }} />}
            {marquee && <div class="marquee" style={{ left: `${Math.min(marquee.x0, marquee.x1)}px`, top: `${Math.min(marquee.y0, marquee.y1)}px`, width: `${Math.abs(marquee.x1 - marquee.x0)}px`, height: `${Math.abs(marquee.y1 - marquee.y0)}px` }} />}
          </div>
        </div>
      </div>
    </section>
  );
}
