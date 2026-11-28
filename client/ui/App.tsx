import { useEffect, useRef, useState } from "preact/hooks";
import { createClient, storage, useAuth } from "@spacefast/zero/client";
import type app from "../../server/index";
import { closeGaps, duplicateClips, groupClips, removeClips, rippleDelete, splitAt, ungroupClips } from "../../shared/edits";
import { uid } from "../../shared/model";
import { cloudApi, loadFromCloud } from "../state/cloud";
import { lastProjectId, markSessionClosed, markSessionOpen, flushAutosave } from "../state/persist";
import { newProject, openLocalProject, openProject, player, scheduleCloudSync, syncNow } from "../state/editor";
import { store, useStore } from "../state/store";
import { ConflictDialog, ExportDialog, HeadResolver, NewProjectDialog, ProjectsDialog, RecoveryDialog, SettingsDialog, ShortcutsDialog } from "./Dialogs";
import { Inspector } from "./Inspector";
import { AssetPanel } from "./panels/AssetPanel";
import { Preview } from "./Preview";
import { Timeline } from "./Timeline";
import { TopBar } from "./TopBar";
import { t } from "./i18n";
import { Progress, capture } from "./primitives";
import { injectStyles } from "./styles";

const api = createClient<typeof app>();

/** Hooks must run in a component: this one publishes the Zero mutations to the cloud layer. */
function ApiBridge() {
  const auth = useAuth();
  const m = {
    createProject: api.useMutation("createProject"),
    updateProjectMeta: api.useMutation("updateProjectMeta"),
    putSnapshotChunks: api.useMutation("putSnapshotChunks"),
    commitSnapshot: api.useMutation("commitSnapshot"),
    fetchSnapshot: api.useMutation("fetchSnapshot"),
    restoreVersion: api.useMutation("restoreVersion"),
    deleteProject: api.useMutation("deleteProject"),
    purgeProjectRows: api.useMutation("purgeProjectRows"),
    setShare: api.useMutation("setShare"),
    syncIndex: api.useMutation("syncIndex"),
    upsertProjectAsset: api.useMutation("upsertProjectAsset"),
    toggleFavorite: api.useMutation("toggleFavorite"),
    recordLicense: api.useMutation("recordLicense"),
    createRenderJob: api.useMutation("createRenderJob"),
    updateRenderJob: api.useMutation("updateRenderJob"),
    savePreferences: api.useMutation("savePreferences"),
  };
  const me = api.useQuery("me");
  cloudApi.current = { ...(m as unknown as NonNullable<typeof cloudApi.current>), storage: storage as unknown as NonNullable<typeof cloudApi.current>["storage"] };
  useEffect(() => {
    if (auth.isLoading) return;
    const ready = !!auth.userId;
    const was = cloudApi.ready;
    cloudApi.ready = ready;
    if (ready && !was) { store.set({ cloudStatus: "pending", cloudMessage: auth.isGuest ? "Guest cloud space (sign in to keep it across devices)" : "" }); scheduleCloudSync(1500); }
  }, [auth.isLoading, auth.userId]);
  useEffect(() => { if (me?.preferences?.language === "id" || me?.preferences?.language === "en") store.set({ language: me.preferences.language }); }, [me?.preferences?.language]);
  return null;
}

function useShortcuts() {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement;
      if (target && (target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.tagName === "SELECT" || target.isContentEditable)) return;
      if (store.get().dialog) return;
      const mod = e.ctrlKey || e.metaKey;
      const s = store.get();
      const p = store.project;
      const k = e.key.toLowerCase();
      if (k === " ") { e.preventDefault(); player?.toggle(); }
      else if (mod && k === "z") { e.preventDefault(); if (e.shiftKey) store.redo(); else store.undo(); }
      else if (mod && k === "y") { e.preventDefault(); store.redo(); }
      else if (mod && k === "s") { e.preventDefault(); void flushAutosave(() => store.project).then(() => { store.set({ saveStatus: "saved" }); void syncNow({ label: "Manual save" }); }); }
      else if (mod && k === "d") { e.preventDefault(); if (s.selection.length) { const r = duplicateClips(p, s.selection); store.commit(r.project); store.set({ selection: r.newIds }); } }
      else if (mod && k === "g") { e.preventDefault(); store.commit(e.shiftKey ? ungroupClips(p, s.selection) : groupClips(p, s.selection)); }
      else if (mod && k === "a") { e.preventDefault(); store.set({ selection: Object.keys(p.clips) }); }
      else if (k === "delete" || k === "backspace") {
        e.preventDefault();
        if (s.selectedTransition) { store.commit((pp) => ({ ...pp, transitions: pp.transitions.filter((x) => x.id !== s.selectedTransition) })); store.set({ selectedTransition: null }); }
        else if (s.selection.length) { store.commit(e.shiftKey ? rippleDelete(p, s.selection) : removeClips(p, s.selection)); store.set({ selection: [] }); if (s.magnetic) { const main = store.project.tracks.find((tr) => tr.type === "video"); if (main) store.commit(closeGaps(store.project, main.id)); } }
      }
      else if (k === "s" && !mod) store.commit(splitAt(p, s.time, s.selection.length ? s.selection : undefined));
      else if (k === "arrowleft") { e.preventDefault(); if (e.shiftKey) player?.seek(s.time - 1); else player?.step(-1); }
      else if (k === "arrowright") { e.preventDefault(); if (e.shiftKey) player?.seek(s.time + 1); else player?.step(1); }
      else if (k === "home") player?.seek(0);
      else if (k === "end") player?.seek(player.duration());
      else if (k === "v" && !mod) store.set({ tool: "select" });
      else if (k === "c" && !mod) store.set({ tool: "razor" });
      else if (k === "m" && !mod) store.commit((pp) => ({ ...pp, markers: [...pp.markers, { id: uid("mk"), t: s.time, label: `Marker ${pp.markers.length + 1}`, color: "#ffb000" }] }));
      else if (k === "+" || k === "=") store.set({ zoom: Math.min(1200, s.zoom * 1.25) });
      else if (k === "-") store.set({ zoom: Math.max(4, s.zoom / 1.25) });
      else if (k === "escape") store.set({ selection: [], selectedTransition: null });
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
}

async function startup(setRecovery: (v: boolean) => void) {
  const params = new URLSearchParams(location.search);
  const share = params.get("share");
  const shared = params.get("project");
  const crashed = await markSessionOpen().catch(() => false);
  const last = await lastProjectId().catch(() => undefined);
  if (share && shared) {
    // Read-only share link: wait until the cloud bridge is ready, then load a copy.
    for (let i = 0; i < 60 && !cloudApi.ready; i++) await new Promise((r) => setTimeout(r, 250));
    try {
      const head = await new Promise<{ headSnapshotId: string }>((resolve, reject) => { sharedResolver = { token: share, resolve, reject }; store.set({ shareRequest: share }); });
      const p = await loadFromCloud(shared, head.headSnapshotId, share);
      await openProject({ ...p, id: uid("prj"), name: `${p.name} (shared copy)` });
      store.toast("Opened a copy of a shared project.", "success");
      return;
    } catch (e) {
      store.toast(`Shared project could not be opened: ${e instanceof Error ? e.message : String(e)}`, "error", 8000);
    }
  }
  if (last) {
    await openLocalProject(last);
    if (crashed) setRecovery(true);
  } else {
    await newProject({ name: "My First Project" });
    store.set({ leftPanel: "templates" });
  }
}

let sharedResolver: { token: string; resolve: (h: { headSnapshotId: string }) => void; reject: (e: Error) => void } | null = null;

function ShareResolver() {
  const token = useStore((s) => s.shareRequest);
  const head = api.useQuery("sharedProject", token ?? "");
  useEffect(() => {
    if (!token || head === undefined || !sharedResolver) return;
    if (head) sharedResolver.resolve({ headSnapshotId: head.headSnapshotId }); else sharedResolver.reject(new Error("The link is invalid or sharing was turned off."));
    sharedResolver = null;
    store.set({ shareRequest: null });
  }, [token, head]);
  return null;
}

// Exposed for automated tests and debugging from the browser console.
(window as unknown as { __fvs: unknown }).__fvs = { store };

export function App() {
  injectStyles();
  const dialog = useStore((s) => s.dialog);
  const toasts = useStore((s) => s.toasts);
  const busy = useStore((s) => s.busy);
  const pane = useStore((s) => s.mobilePane);
  useStore((s) => s.language);
  const [recovery, setRecovery] = useState(false);
  const [tlH, setTlH] = useState(() => Math.round(Math.min(360, window.innerHeight * 0.36)));
  const started = useRef(false);
  useShortcuts();
  useEffect(() => {
    if (started.current) return;
    started.current = true;
    void startup(setRecovery);
    const bye = () => { void flushAutosave(() => store.project); void markSessionClosed(); };
    window.addEventListener("pagehide", bye);
    window.addEventListener("beforeunload", bye);
    window.addEventListener("error", (e) => store.toast(`Unexpected error: ${e.message}`, "error", 8000));
    window.addEventListener("unhandledrejection", (e) => { const msg = String((e.reason as Error)?.message ?? e.reason); if (!/AbortError|cancel/i.test(msg)) store.toast(msg, "error", 8000); });
  }, []);
  const startResize = (e: PointerEvent) => {
    capture(e);
    const y0 = e.clientY, h0 = tlH;
    const move = (ev: PointerEvent) => setTlH(Math.max(140, Math.min(window.innerHeight - 220, h0 - (ev.clientY - y0))));
    const up = () => { window.removeEventListener("pointermove", move); window.removeEventListener("pointerup", up); };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  };
  return (
    <div class="fvs" style={{ "--tl-h": `${tlH}px` } as Record<string, string>}>
      <ApiBridge />
      <HeadResolver />
      <ShareResolver />
      <TopBar />
      <div class="fvs-main" data-pane={pane}>
        <AssetPanel />
        <Preview />
        <Inspector />
      </div>
      <nav class="mobile-tabs" aria-label="Panels">
        {(["assets", "preview", "inspector"] as const).map((p) => <button type="button" class={pane === p ? "on" : ""} onClick={() => store.set({ mobilePane: p })}>{t(p === "assets" ? "Assets" : p === "preview" ? "Preview" : "Inspector")}</button>)}
      </nav>
      <div style={{ position: "relative", minHeight: 0, display: "flex", flexDirection: "column" }}>
        <div class="resizer" onPointerDown={startResize} title="Drag to resize the timeline" />
        <Timeline />
      </div>
      {dialog === "projects" && <ProjectsDialog />}
      {dialog === "new" && <NewProjectDialog />}
      {dialog === "export" && <ExportDialog />}
      {dialog === "settings" && <SettingsDialog />}
      {dialog === "conflict" && <ConflictDialog />}
      {dialog === "shortcuts" && <ShortcutsDialog />}
      {recovery && <RecoveryDialog onRecover={() => setRecovery(false)} />}
      {busy && <div class="busy"><span>{busy.label}</span><div style={{ width: "90px" }}><Progress value={busy.progress} /></div></div>}
      <div class="toasts" role="status" aria-live="polite">{toasts.map((x) => <div class={`toast ${x.kind}`}>{x.text}</div>)}</div>
    </div>
  );
}

declare module "../state/store" {
  interface EditorState { shareRequest?: string | null }
}
