import { Cloud, CloudOff, Download, FilePlus2, FolderOpen, Keyboard, Redo2, Save, Settings, Undo2, User } from "lucide-preact";
import { SignInWithSpacefast, signOut, useAuth } from "@spacefast/zero/client";
import { flushAutosave } from "../state/persist";
import { player, syncNow } from "../state/editor";
import { store, useStore } from "../state/store";
import { t } from "./i18n";
import { Btn, Select, TextField } from "./primitives";

function LogoMark() {
  return (
    <div class="logo-mark" aria-hidden="true">
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none"><path d="M12 2c3 4 6 6.5 6 11a6 6 0 1 1-12 0c0-2.4 1-4.2 2.6-5.8.2 2 1.2 3.3 2.6 3.8C10.6 8 11 5 12 2Z" fill="#fff" /></svg>
    </div>
  );
}

export function TopBar() {
  const name = useStore((s) => s.project.name);
  const saveStatus = useStore((s) => s.saveStatus);
  const cloudStatus = useStore((s) => s.cloudStatus);
  const cloudMessage = useStore((s) => s.cloudMessage);
  const canUndo = useStore((s) => s.canUndo);
  const canRedo = useStore((s) => s.canRedo);
  const quality = useStore((s) => s.quality);
  const auth = useAuth();
  const saveDot = saveStatus === "saved" ? "ok" : saveStatus === "error" ? "err" : saveStatus === "saving" ? "busy" : "warn";
  const saveText = saveStatus === "saved" ? t("Saved") : saveStatus === "saving" ? t("Saving…") : saveStatus === "error" ? "Save error" : t("Unsaved");
  const cloudDot = cloudStatus === "synced" ? "ok" : cloudStatus === "syncing" ? "busy" : cloudStatus === "conflict" || cloudStatus === "error" ? "err" : cloudStatus === "local-only" ? "" : "warn";
  const cloudText = { "local-only": t("Local only"), synced: t("Synced"), syncing: t("Syncing…"), pending: t("Pending"), offline: t("Offline"), conflict: t("Conflict"), error: "Error" }[cloudStatus];
  return (
    <header class="top">
      <div class="logo"><LogoMark /><span>FALL <small>VIDEO STUDIO</small></span></div>
      <div style={{ minWidth: 0, flexShrink: 1 }}>
        <TextField value={name} onCommit={(v) => store.commit((p) => ({ ...p, name: v.trim() || "Untitled Project", updatedAt: new Date().toISOString() }))} />
      </div>
      <div class="sep hide-sm" />
      <Btn icon variant="ghost" title={`${t("New")} (project)`} class="hide-sm" onClick={() => store.set({ dialog: "new" })}><FilePlus2 size={16} /></Btn>
      <Btn icon variant="ghost" title={`${t("Open")} / ${t("Projects")}`} onClick={() => store.set({ dialog: "projects" })}><FolderOpen size={16} /></Btn>
      <Btn icon variant="ghost" title={`${t("Undo")} (Ctrl+Z)`} disabled={!canUndo} onClick={() => store.undo()}><Undo2 size={16} /></Btn>
      <Btn icon variant="ghost" title={`${t("Redo")} (Ctrl+Shift+Z)`} disabled={!canRedo} onClick={() => store.redo()}><Redo2 size={16} /></Btn>
      <Btn icon variant="ghost" title={`${t("Save")} (Ctrl+S) — saves locally and to the cloud`} onClick={async () => { await flushAutosave(() => store.project); store.set({ saveStatus: "saved" }); await syncNow({ label: "Manual save" }); }}><Save size={16} /></Btn>
      <span class="status hide-sm" title="Autosave status (local)"><i class={`dot ${saveDot}`} />{saveText}</span>
      <span class="status hide-sm" title={cloudMessage || "Spacefast cloud sync"}>{cloudStatus === "offline" ? <CloudOff size={14} /> : <Cloud size={14} />}<i class={`dot ${cloudDot}`} />{cloudText}</span>
      <div class="grow" />
      <div class="hide-sm" style={{ width: 120 }}>
        <Select title={t("Preview quality")} value={quality} onChange={(q) => { store.set({ quality: q }); if (player) { player.quality = q; player.requestRender(); } }}
          options={[{ value: "draft", label: "Draft" }, { value: "low", label: "Low" }, { value: "medium", label: "Medium" }, { value: "high", label: "High" }, { value: "full", label: "Full Res" }]} />
      </div>
      <Btn icon variant="ghost" class="hide-sm" title="Keyboard shortcuts" onClick={() => store.set({ dialog: "shortcuts" })}><Keyboard size={16} /></Btn>
      <Btn icon variant="ghost" title={t("Settings")} onClick={() => store.set({ dialog: "settings" })}><Settings size={16} /></Btn>
      {auth.isLoading ? null : auth.isSignedIn ? (
        <Btn sm variant="ghost" class="hide-sm" title={`Signed in as ${auth.displayName}. Click to sign out.`} onClick={() => void signOut()}><User size={14} />{auth.displayName}</Btn>
      ) : (
        <span class="hide-sm" title="Guest work is saved to the cloud and kept when you sign in"><SignInWithSpacefast /></span>
      )}
      <Btn variant="primary" onClick={() => store.set({ dialog: "export" })}><Download size={15} />{t("Export")}</Btn>
    </header>
  );
}
