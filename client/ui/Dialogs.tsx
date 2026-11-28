import { useEffect, useRef, useState } from "preact/hooks";
import { Cloud, Copy, Download, FileUp, History, Link2, Pause, Play, Trash2, X } from "lucide-preact";
import { createClient } from "@spacefast/zero/client";
import type app from "../../server/index";
import { FRAME_RATES, RESOLUTIONS, frameSize, projectDuration, resolutionLabel } from "../../shared/model";
import { EFFECT_MAP } from "../../shared/presets/effects";
import { type ExportFormat, ExportCancelled, Exporter, detectCodecs, hardwareReport } from "../engine/export";
import { audio, newProject, openCloudProject, openLocalProject, openProject, resolveConflict, syncNow } from "../state/editor";
import { cloudApi, loadFromCloud } from "../state/cloud";
import { type LocalProjectMeta, deleteLocal, duplicateProject, exportProjectJson, importProjectJson, listLocalProjects, loadLocal, saveLocal, updateMeta } from "../state/persist";
import { store, useStore } from "../state/store";
import { Btn, Field, Modal, Progress, Select, Toggle, download, fmtBytes, fmtDur, pickFiles } from "./primitives";

const api = createClient<typeof app>();

export function ProjectsDialog() {
  const [local, setLocal] = useState<LocalProjectMeta[]>([]);
  const cloud = api.useQuery("myProjects");
  const current = useStore((s) => s.project.id);
  const [tab, setTab] = useState<"local" | "cloud">("local");
  const [versionsOf, setVersionsOf] = useState<string | null>(null);
  const refresh = () => void listLocalProjects().then(setLocal);
  useEffect(refresh, []);
  const close = () => store.set({ dialog: null });
  const cloudIds = new Set(local.map((l) => l.cloudId).filter(Boolean));
  return (
    <Modal title="Projects" onClose={close} footer={
      <>
        <Btn onClick={async () => { const [f] = await pickFiles(".json,application/json", false); if (!f) return; try { const p = await importProjectJson(f); await openProject(p); close(); store.toast("Project imported", "success"); } catch (e) { store.toast(String(e instanceof Error ? e.message : e), "error"); } }}><FileUp size={14} />Import JSON</Btn>
        <Btn onClick={() => download(exportProjectJson(store.project), `${store.project.name}.fvs.json`)}><Download size={14} />Export current (JSON)</Btn>
        <Btn variant="primary" onClick={() => store.set({ dialog: "new" })}>New project</Btn>
      </>
    }>
      <div class="row" style={{ marginBottom: "10px" }}>
        <Btn active={tab === "local"} onClick={() => setTab("local")}>On this device ({local.length})</Btn>
        <Btn active={tab === "cloud"} onClick={() => setTab("cloud")}><Cloud size={14} />Cloud library ({cloud?.length ?? "…"})</Btn>
      </div>
      {tab === "local" && (
        <div class="grid wide">
          {local.map((m) => (
            <div class={`card ${m.id === current ? "sel" : ""}`} onClick={() => { void openLocalProject(m.id); close(); }}>
              <div class="th" style={m.thumb ? { backgroundImage: `url(${m.thumb})` } : undefined} />
              <div class="nm">{m.name}</div>
              <div class="meta"><span>{m.resolution} · {m.aspect}</span><span>{fmtDur(m.duration)}</span><span>{new Date(m.updatedAt).toLocaleString()}</span>{m.cloudId ? <span class={`badge ${m.pendingSync ? "warn" : "ok"}`}>{m.pendingSync ? "sync pending" : "in cloud"}</span> : <span class="badge">local</span>}</div>
              <div class="acts">
                <Btn icon sm title="Rename" onClick={async () => { const name = prompt("Rename project", m.name); if (!name) return; const p = await loadLocal(m.id); if (p) { await saveLocal({ ...p, name, updatedAt: new Date().toISOString() }); if (p.id === current) store.commit({ ...store.project, name }); refresh(); } }}>✎</Btn>
                <Btn icon sm title="Duplicate" onClick={async () => { const p = await loadLocal(m.id); if (p) { await saveLocal(duplicateProject(p)); refresh(); } }}><Copy size={12} /></Btn>
                <Btn icon sm title="Delete from this device (cloud copy is kept)" onClick={async () => { if (m.id === current) { store.toast("Open another project before deleting this one.", "warning"); return; } if (confirm(`Delete "${m.name}" from this device?`)) { await deleteLocal(m.id); refresh(); } }}><Trash2 size={12} /></Btn>
              </div>
            </div>
          ))}
        </div>
      )}
      {tab === "cloud" && (
        <>
          {!cloud && <div class="empty">Connecting to Spacefast…</div>}
          {cloud && cloud.length === 0 && <div class="empty"><b>No cloud projects yet</b>Projects sync automatically while you edit (sign in to keep them across devices).</div>}
          <div class="grid wide">
            {(cloud ?? []).map((c) => (
              <div class="card" onClick={() => { store.set({ cloudHeads: { ...store.get().cloudHeads } }); void (async () => { close(); await openCloudById(c.id); })(); }}>
                <div class="th" style={c.thumbnail ? { backgroundImage: `url(${c.thumbnail})` } : undefined} />
                <div class="nm">{c.projectName}</div>
                <div class="meta"><span>{c.resolution} · {c.aspectRatio} · {c.frameRate}fps</span><span>rev {c.revision}</span><span>{fmtBytes(c.sizeBytes)}</span>{cloudIds.has(c.id) && <span class="badge ok">on device</span>}{c.shared && <span class="badge acc">shared</span>}</div>
                <div class="meta"><span>{new Date(c.updatedAt).toLocaleString()}{c.lastDevice ? ` · ${c.lastDevice}` : ""}</span></div>
                <div class="acts">
                  <Btn icon sm title="Version history" onClick={() => setVersionsOf(c.id)}><History size={12} /></Btn>
                  <Btn icon sm title="Share read-only link" onClick={async () => { const r = await cloudApi.current?.setShare(c.id, !c.shared); if (r?.shareToken) { const url = `${location.origin}/?share=${r.shareToken}&project=${c.id}`; await navigator.clipboard?.writeText(url).catch(() => undefined); store.toast(`Share link copied: ${url}`, "success", 9000); } else store.toast("Sharing disabled", "info"); }}><Link2 size={12} /></Btn>
                  <Btn icon sm title="Delete from cloud" onClick={async () => { if (!confirm(`Delete "${c.projectName}" from the cloud? Local copies are kept.`)) return; await cloudApi.current?.deleteProject(c.id); for (let i = 0; i < 50; i++) { const r = await cloudApi.current?.purgeProjectRows(c.id); if (!r || r.done) break; } const m = local.find((l) => l.cloudId === c.id); if (m) await updateMeta(m.id, { cloudId: undefined, cloudRevision: undefined }); refresh(); }}><Trash2 size={12} /></Btn>
                </div>
              </div>
            ))}
          </div>
        </>
      )}
      {versionsOf && <VersionHistory cloudId={versionsOf} onClose={() => setVersionsOf(null)} />}
    </Modal>
  );
}

async function openCloudById(cloudId: string): Promise<void> {
  // Head (snapshot id + revision) comes from the projectHead query via a short-lived subscription.
  const head = await waitForHead(cloudId);
  store.set({ cloudHeads: { ...(store.get().cloudHeads ?? {}), [cloudId]: { headSnapshotId: head.headSnapshotId, revision: head.revision } } });
  await openCloudProject(cloudId, head.clientId, head.headSnapshotId);
}

const headWaiters = new Map<string, (h: { headSnapshotId: string; revision: number; clientId: string }) => void>();
function waitForHead(cloudId: string): Promise<{ headSnapshotId: string; revision: number; clientId: string }> {
  return new Promise((resolve) => { headWaiters.set(cloudId, resolve); store.set({ headRequest: cloudId }); });
}

/** Invisible component that resolves projectHead lookups (queries are hooks). */
export function HeadResolver() {
  const req = useStore((s) => s.headRequest);
  const head = api.useQuery("projectHead", req ?? "");
  useEffect(() => {
    if (!req || head === undefined) return;
    const w = headWaiters.get(req);
    if (w && head) { headWaiters.delete(req); w({ headSnapshotId: head.headSnapshotId, revision: head.revision, clientId: head.clientId }); store.set({ headRequest: null }); }
    if (head === null) { headWaiters.delete(req); store.set({ headRequest: null }); store.toast("That cloud project is not available.", "error"); }
  }, [req, head]);
  return null;
}

function VersionHistory({ cloudId, onClose }: { cloudId: string; onClose: () => void }) {
  const versions = api.useQuery("projectVersions", cloudId);
  return (
    <Modal small title="Version history" onClose={onClose}>
      {!versions && <div class="empty">Loading…</div>}
      <table class="table"><tbody>
        {(versions ?? []).map((v) => (
          <tr>
            <td><b>rev {v.revision}</b> {v.label && <span class="badge">{v.label}</span>}<div class="tiny muted">{new Date(v.createdAt).toLocaleString()} · {v.device} · {fmtBytes(v.sizeBytes)}</div></td>
            <td style={{ textAlign: "right" }}>
              <Btn sm onClick={async () => { try { const p = await loadFromCloud(cloudId, v.snapshotId); await openProject({ ...p, id: p.id }); await updateMeta(p.id, { cloudId, cloudRevision: undefined }); store.toast(`Opened revision ${v.revision} (save to make it current)`, "success"); onClose(); store.set({ dialog: null }); } catch (e) { store.toast(String(e instanceof Error ? e.message : e), "error"); } }}>Open</Btn>
              <Btn sm onClick={async () => { await cloudApi.current?.restoreVersion(cloudId, v.snapshotId); store.toast(`Revision ${v.revision} restored as the latest version`, "success"); }}>Restore</Btn>
            </td>
          </tr>
        ))}
      </tbody></table>
    </Modal>
  );
}

export function NewProjectDialog() {
  const [name, setName] = useState("Untitled Project");
  const [res, setRes] = useState("1080p");
  const [aspect, setAspect] = useState("16:9");
  const [fps, setFps] = useState(30);
  const [cw, setCw] = useState(1920);
  const [ch, setCh] = useState(1080);
  const size = aspect === "custom" ? { width: Math.round(cw / 2) * 2, height: Math.round(ch / 2) * 2 } : frameSize(res, aspect);
  const close = () => store.set({ dialog: null });
  return (
    <Modal small title="New project" onClose={close} footer={<><Btn onClick={close}>Cancel</Btn><Btn variant="primary" onClick={async () => { await newProject({ name, resolution: res, aspect: aspect === "custom" ? "16:9" : aspect, fps }); if (aspect === "custom") store.commit((p) => ({ ...p, settings: { ...p.settings, aspect: "custom", width: size.width, height: size.height } })); close(); }}>Create</Btn></>}>
      <Field label="Name"><input class="input" value={name} onInput={(e) => setName((e.currentTarget as HTMLInputElement).value)} /></Field>
      <div class="cols2">
        <Field label="Resolution"><Select value={res} onChange={setRes} options={Object.keys(RESOLUTIONS).map((r) => ({ value: r, label: r }))} /></Field>
        <Field label="Frame rate"><Select value={fps} onChange={setFps} options={FRAME_RATES.map((f) => ({ value: f, label: `${f} fps` }))} /></Field>
      </div>
      <Field label="Aspect ratio"><Select value={aspect} onChange={setAspect} options={["16:9", "9:16", "1:1", "4:5", "3:4", "custom"].map((a) => ({ value: a, label: a === "custom" ? "Custom" : a }))} /></Field>
      {aspect === "custom" && <div class="cols2"><Field label="Width"><input class="input" type="number" value={cw} onInput={(e) => setCw(Number((e.currentTarget as HTMLInputElement).value))} /></Field><Field label="Height"><input class="input" type="number" value={ch} onInput={(e) => setCh(Number((e.currentTarget as HTMLInputElement).value))} /></Field></div>}
      <div class="small muted">Frame size: {size.width}×{size.height}</div>
    </Modal>
  );
}

interface Job {
  id: string;
  cloudJobId?: string;
  name: string;
  format: ExportFormat;
  status: "queued" | "rendering" | "paused" | "completed" | "failed" | "cancelled";
  progress: number;
  eta: number;
  message: string;
  blob?: Blob;
  filename: string;
  error?: string;
  controller: AbortController;
  paused: { value: boolean; resume?: () => void };
  settings: Parameters<Exporter["run"]>[1];
}

const jobs: Job[] = [];
let jobListeners: (() => void)[] = [];
const notify = () => jobListeners.forEach((l) => l());
let runningJob = false;

async function pumpQueue() {
  if (runningJob) return;
  const job = jobs.find((j) => j.status === "queued");
  if (!job) return;
  runningJob = true;
  job.status = "rendering";
  notify();
  const exporter = new Exporter(audio);
  const project = store.project;
  try {
    const created = await cloudApi.current?.createRenderJob({ projectId: project.id, outputFormat: job.format, outputResolution: `${job.settings.width}x${job.settings.height}` }).catch(() => undefined);
    job.cloudJobId = created?.id;
    void cloudApi.current?.updateRenderJob(job.cloudJobId ?? "", { status: "rendering" }).catch(() => undefined);
    const blob = await exporter.run(project, job.settings, {
      signal: job.controller.signal,
      waitIfPaused: () => (job.paused.value ? new Promise<void>((r) => { job.paused.resume = r; }) : Promise.resolve()),
    }, (pr) => { job.progress = pr.progress; job.eta = pr.etaSeconds; job.message = pr.message; notify(); });
    job.blob = blob;
    job.status = "completed";
    job.progress = 1;
    if (job.cloudJobId) void cloudApi.current?.updateRenderJob(job.cloudJobId, { status: "completed", progress: 1 }).catch(() => undefined);
    download(blob, job.filename);
  } catch (e) {
    if (e instanceof ExportCancelled) job.status = "cancelled";
    else { job.status = "failed"; job.error = e instanceof Error ? e.message : String(e); }
    if (job.cloudJobId) void cloudApi.current?.updateRenderJob(job.cloudJobId, { status: job.status, errorMessage: job.error ?? "" }).catch(() => undefined);
  } finally {
    runningJob = false;
    notify();
    void pumpQueue();
  }
}

export function ExportDialog() {
  const project = useStore((s) => s.project);
  const [, force] = useState(0);
  useEffect(() => { const l = () => force((n) => n + 1); jobListeners.push(l); return () => { jobListeners = jobListeners.filter((x) => x !== l); }; }, []);
  const [format, setFormat] = useState<ExportFormat>("mp4");
  const [res, setRes] = useState(resolutionLabel(project.settings.width, project.settings.height));
  const [fps, setFps] = useState(project.settings.fps);
  const [quality, setQuality] = useState<"draft" | "standard" | "high">("standard");
  const [kbps, setKbps] = useState(0);
  const [abr, setAbr] = useState(192);
  const [name, setName] = useState(project.name.replace(/[^\w\- ]+/g, "").trim() || "fall-video");
  const [useRange, setUseRange] = useState(false);
  const [range, setRange] = useState({ start: 0, end: projectDuration(project) });
  const [codecs, setCodecs] = useState<Awaited<ReturnType<typeof detectCodecs>> | null>(null);
  const size = frameSize(res, project.settings.aspect === "custom" ? "16:9" : project.settings.aspect);
  const custom = project.settings.aspect === "custom";
  const W = custom ? Math.round((project.settings.width * (RESOLUTIONS[res] ?? 1080)) / Math.min(project.settings.width, project.settings.height) / 2) * 2 : size.width;
  const H = custom ? Math.round((project.settings.height * (RESOLUTIONS[res] ?? 1080)) / Math.min(project.settings.width, project.settings.height) / 2) * 2 : size.height;
  const autoKbps = Math.round(((W * H * fps) / (1920 * 1080 * 30)) * (quality === "high" ? 16000 : quality === "draft" ? 4000 : 9000));
  useEffect(() => { void detectCodecs(W, H).then(setCodecs); }, [W, H]);
  const heavy = Object.values(project.clips).reduce((n, c) => n + c.effects.filter((e) => EFFECT_MAP[e.type]?.heavy).length, 0);
  const hw = hardwareReport(W, H, heavy);
  const dur = projectDuration(project);
  const ext = format;
  const enqueue = () => {
    const job: Job = {
      id: Math.random().toString(36).slice(2), name: project.name, format, status: "queued", progress: 0, eta: 0, message: "Queued",
      filename: `${name || "fall-video"}.${ext}`, controller: new AbortController(), paused: { value: false },
      settings: { format, width: W, height: H, fps, bitrate: (kbps || autoKbps) * 1000, audioBitrate: abr * 1000, filename: `${name}.${ext}`, quality, range: useRange ? range : undefined },
    };
    jobs.unshift(job);
    notify();
    void pumpQueue();
  };
  const close = () => store.set({ dialog: null });
  const video = format === "mp4" || format === "webm" || format === "gif";
  return (
    <Modal title="Export video" onClose={close} footer={<><span class="small muted" style={{ flex: 1 }}>Rendering runs in this tab with WebCodecs and keeps the editor responsive. Keep the tab open until it finishes.</span><Btn onClick={close}>Close</Btn><Btn variant="primary" disabled={dur <= 0} onClick={enqueue}>Add to render queue</Btn></>}>
      <div class="cols2">
        <div>
          <Field label="Format"><Select value={format} onChange={setFormat} options={[{ value: "mp4", label: "MP4 (H.264)" }, { value: "webm", label: "WebM (VP9 + Opus)" }, { value: "gif", label: "GIF" }, { value: "mp3", label: "MP3 (audio)" }, { value: "wav", label: "WAV (audio)" }]} /></Field>
          {video && <div class="cols2">
            <Field label="Resolution"><Select value={res} onChange={setRes} options={Object.keys(RESOLUTIONS).map((r) => ({ value: r, label: r }))} /></Field>
            <Field label="Frame rate"><Select value={fps} onChange={setFps} options={FRAME_RATES.map((f) => ({ value: f, label: `${f} fps` }))} /></Field>
          </div>}
          {video && <Field label="Quality"><Select value={quality} onChange={setQuality} options={[{ value: "draft", label: "Draft (small file)" }, { value: "standard", label: "Standard" }, { value: "high", label: "High" }]} /></Field>}
          {(format === "mp4" || format === "webm") && <Field label="Video bitrate (kbps)" hint={`auto ≈ ${autoKbps}`}><input class="input" type="number" min={0} value={kbps} placeholder={String(autoKbps)} onInput={(e) => setKbps(Number((e.currentTarget as HTMLInputElement).value))} /></Field>}
          {format !== "gif" && <Field label="Audio bitrate"><Select value={abr} onChange={setAbr} options={[96, 128, 160, 192, 256, 320].map((b) => ({ value: b, label: `${b} kbps` }))} /></Field>}
          <Field label="Filename"><input class="input" value={name} onInput={(e) => setName((e.currentTarget as HTMLInputElement).value)} /></Field>
          <Toggle on={useRange} label="Export a range only" onChange={setUseRange} />
          {useRange && <div class="cols2" style={{ marginTop: "6px" }}><Field label="Start (s)"><input class="input" type="number" step={0.1} value={range.start} onInput={(e) => setRange({ ...range, start: Number((e.currentTarget as HTMLInputElement).value) })} /></Field><Field label="End (s)"><input class="input" type="number" step={0.1} value={range.end} onInput={(e) => setRange({ ...range, end: Number((e.currentTarget as HTMLInputElement).value) })} /></Field></div>}
        </div>
        <div>
          <div class="plan-op small">
            <div><b>Output:</b> {video ? `${W}×${H} · ${format === "gif" ? Math.min(15, fps) : fps} fps · ` : ""}{fmtDur(useRange ? range.end - range.start : dur)} · aspect {project.settings.aspect}</div>
            {codecs && <div style={{ marginTop: "6px" }}>Encoder support: <span class={`badge ${codecs.h264 ? "ok" : "err"}`}>H.264</span> <span class={`badge ${codecs.vp9 ? "ok" : "err"}`}>VP9</span> <span class={`badge ${codecs.aac ? "ok" : "warn"}`}>AAC</span> <span class={`badge ${codecs.opus ? "ok" : "err"}`}>Opus</span></div>}
            {format === "mp4" && codecs && !codecs.aac && <div class="tiny muted" style={{ marginTop: "4px" }}>This browser has no AAC encoder; MP4 audio will be Opus (plays in browsers and VLC; some legacy players need AAC — export WebM or use Chrome on Windows/macOS for AAC).</div>}
            {hw.warnings.map((w) => <div class="tiny" style={{ color: "#ffc960", marginTop: "4px" }}>⚠ {w}</div>)}
          </div>
          <h4 class="small muted" style={{ margin: "12px 0 6px" }}>Render queue</h4>
          {jobs.length === 0 && <div class="muted small">No renders yet.</div>}
          {jobs.map((j) => (
            <div class="plan-op">
              <div class="row"><b style={{ flex: 1, overflow: "hidden", textOverflow: "ellipsis" }}>{j.filename}</b><span class={`badge ${j.status === "completed" ? "ok" : j.status === "failed" ? "err" : j.status === "rendering" ? "acc" : ""}`}>{j.status}</span></div>
              <Progress value={j.progress} />
              <div class="row tiny muted" style={{ marginTop: "4px" }}><span style={{ flex: 1 }}>{j.error ?? j.message}{j.status === "rendering" && j.eta > 0 ? ` · ~${fmtDur(j.eta)} left` : ""}</span>
                {j.status === "rendering" && <Btn icon sm title={j.paused.value ? "Resume" : "Pause"} onClick={() => { j.paused.value = !j.paused.value; if (!j.paused.value) j.paused.resume?.(); j.status = j.paused.value ? "paused" : "rendering"; notify(); }}>{j.paused.value ? <Play size={12} /> : <Pause size={12} />}</Btn>}
                {j.status === "paused" && <Btn icon sm title="Resume" onClick={() => { j.paused.value = false; j.paused.resume?.(); j.status = "rendering"; notify(); }}><Play size={12} /></Btn>}
                {(j.status === "rendering" || j.status === "queued" || j.status === "paused") && <Btn icon sm title="Cancel" onClick={() => { j.controller.abort(); if (j.paused.value) { j.paused.value = false; j.paused.resume?.(); } if (j.status === "queued") j.status = "cancelled"; notify(); }}><X size={12} /></Btn>}
                {j.blob && <Btn sm onClick={() => download(j.blob!, j.filename)}><Download size={12} />{fmtBytes(j.blob.size)}</Btn>}
              </div>
            </div>
          ))}
        </div>
      </div>
    </Modal>
  );
}

export function SettingsDialog() {
  const caps = api.useQuery("capabilities");
  const lang = useStore((s) => s.language);
  const quality = useStore((s) => s.quality);
  const [usage, setUsage] = useState<{ used: number; quota: number } | null>(null);
  useEffect(() => { void navigator.storage?.estimate?.().then((e) => setUsage({ used: e.usage ?? 0, quota: e.quota ?? 0 })); }, []);
  const close = () => store.set({ dialog: null });
  const gl = useRef<string>("");
  if (!gl.current) {
    try { const c = document.createElement("canvas").getContext("webgl2"); gl.current = c ? `WebGL2 · max texture ${c.getParameter(c.MAX_TEXTURE_SIZE)}px` : "WebGL2 unavailable"; } catch { gl.current = "WebGL2 unavailable"; }
  }
  const nav = navigator as Navigator & { deviceMemory?: number };
  const row = (name: string, on: boolean | undefined, how: string) => (
    <tr><td>{name}</td><td><span class={`badge ${on ? "ok" : "warn"}`}>{on === undefined ? "…" : on ? "configured" : "not configured"}</span></td><td class="tiny muted">{how}</td></tr>
  );
  return (
    <Modal title="Settings" onClose={close}>
      <div class="cols2">
        <div>
          <h4 class="small muted" style={{ marginTop: 0 }}>Editor</h4>
          <Field label="Language / Bahasa"><Select value={lang} onChange={(v) => { store.set({ language: v }); void cloudApi.current?.savePreferences({ language: v, defaultFrameRate: store.project.settings.fps, defaultResolution: resolutionLabel(store.project.settings.width, store.project.settings.height) }).catch(() => undefined); }} options={[{ value: "en", label: "English" }, { value: "id", label: "Bahasa Indonesia" }]} /></Field>
          <Field label="Default preview quality"><Select value={quality} onChange={(q) => store.set({ quality: q })} options={[{ value: "draft", label: "Draft" }, { value: "low", label: "Low" }, { value: "medium", label: "Medium" }, { value: "high", label: "High" }, { value: "full", label: "Full resolution" }]} /></Field>
          <h4 class="small muted">Device</h4>
          <div class="small">{gl.current}<br />{nav.deviceMemory ? `${nav.deviceMemory} GB memory · ` : ""}{navigator.hardwareConcurrency} CPU threads<br />Local storage used: {usage ? `${fmtBytes(usage.used)} of ${fmtBytes(usage.quota)}` : "…"}</div>
          <div style={{ marginTop: "8px" }}><Btn sm onClick={() => void syncNow({ label: "Manual sync" })}>Sync to cloud now</Btn></div>
        </div>
        <div>
          <h4 class="small muted" style={{ marginTop: 0 }}>API configuration (server-side)</h4>
          <div class="small muted" style={{ marginBottom: "8px" }}>Keys live only in the Spacefast server environment and are never sent to the browser. Set them with the CLI, e.g. <code>sf env set PEXELS_API_KEY --value-from-stdin</code>, then publish.</div>
          <table class="table"><tbody>
            {row("Claude AI assistant", caps?.ai, "ANTHROPIC_API_KEY (optional FVS_AI_MODEL, FVS_AI_EFFORT)")}
            {row("Speech-to-text", caps?.stt, "STT_PROVIDER=deepgram|openai + DEEPGRAM_API_KEY or OPENAI_API_KEY")}
            {row("Pexels", caps?.providers?.pexels, "PEXELS_API_KEY")}
            {row("Pixabay", caps?.providers?.pixabay, "PIXABAY_API_KEY")}
            {row("Freesound", caps?.providers?.freesound, "FREESOUND_API_KEY")}
            {row("Unsplash", caps?.providers?.unsplash, "UNSPLASH_ACCESS_KEY")}
          </tbody></table>
          <div class="tiny muted" style={{ marginTop: "6px" }}>Google Fonts needs no key. Mixkit, Videvo, Coverr, LottieFiles and SVG Repo are linked as directories because they have no public search API.</div>
        </div>
      </div>
    </Modal>
  );
}

export function ConflictDialog() {
  const c = useStore((s) => s.conflict);
  return (
    <Modal small title="Sync conflict" onClose={() => store.set({ dialog: null })} footer={
      <><Btn onClick={() => void resolveConflict("copy")}>Save mine as a copy</Btn><Btn onClick={() => void resolveConflict("cloud")}>Use cloud version</Btn><Btn variant="primary" onClick={() => void resolveConflict("mine")}>Keep my version</Btn></>
    }>
      <p>This project was changed on another device{c?.serverDevice ? ` (${c.serverDevice})` : ""} at {c ? new Date(c.serverUpdatedAt).toLocaleString() : "?"} (cloud revision {c?.serverRevision}) while you were editing here.</p>
      <p class="small muted">Keep my version overwrites the cloud. Use cloud version replaces your local changes. Save mine as a copy keeps both.</p>
    </Modal>
  );
}

export function RecoveryDialog({ onRecover }: { onRecover: () => void }) {
  return (
    <Modal small title="Recover your work" onClose={() => store.set({ dialog: null })} footer={<><Btn onClick={() => store.set({ dialog: null })}>Dismiss</Btn><Btn variant="primary" onClick={onRecover}>Continue editing</Btn></>}>
      <p>FALL VIDEO STUDIO did not close normally last time. Your last autosaved project has been reopened (a backup is kept every minute), so you can continue where you left off.</p>
    </Modal>
  );
}

export function ShortcutsDialog() {
  const rows: [string, string][] = [
    ["Space", "Play / pause"], ["← / →", "Previous / next frame"], ["Shift + ← / →", "Back / forward 1 second"], ["Home / End", "Start / end"],
    ["S", "Split at playhead"], ["Delete / Backspace", "Delete selection"], ["Shift + Delete", "Ripple delete"], ["Ctrl/⌘ + D", "Duplicate"],
    ["Ctrl/⌘ + G", "Group"], ["Ctrl/⌘ + Shift + G", "Ungroup"], ["Ctrl/⌘ + Z / Shift+Z", "Undo / redo"], ["Ctrl/⌘ + S", "Save (local + cloud)"],
    ["Ctrl/⌘ + A", "Select all clips"], ["V / C", "Select / razor tool"], ["M", "Add marker"], ["+ / -", "Zoom timeline"], ["Ctrl/⌘ + wheel or pinch", "Zoom timeline"],
  ];
  return <Modal small title="Keyboard shortcuts" onClose={() => store.set({ dialog: null })}><table class="table"><tbody>{rows.map(([k, v]) => <tr><td><span class="kbd">{k}</span></td><td>{v}</td></tr>)}</tbody></table></Modal>;
}

declare module "../state/store" {
  interface EditorState { headRequest?: string | null }
}
