// Editor state store with undo/redo history.
import { useEffect, useState } from "preact/hooks";
import { type Project, createProject } from "../../shared/model";

export type SaveStatus = "saved" | "dirty" | "saving" | "error";
export type CloudStatus = "local-only" | "synced" | "syncing" | "pending" | "offline" | "conflict" | "error";

export interface Toast {
  id: number;
  kind: "info" | "success" | "error" | "warning";
  text: string;
}

export interface ConflictInfo {
  serverRevision: number;
  serverUpdatedAt: string;
  serverDevice: string;
}

export interface EditorState {
  project: Project;
  selection: string[];
  selectedTransition: string | null;
  selectedKeyframe: { clipId: string; prop: string; t: number } | null;
  time: number;
  playing: boolean;
  zoom: number; // timeline px per second
  tool: "select" | "razor";
  snapping: boolean;
  magnetic: boolean;
  leftPanel: string;
  inspectorTab: string;
  mobilePane: "preview" | "assets" | "inspector";
  dialog: null | "projects" | "export" | "settings" | "conflict" | "recovery" | "shortcuts" | "new";
  saveStatus: SaveStatus;
  cloudStatus: CloudStatus;
  cloudMessage: string;
  conflict: ConflictInfo | null;
  toasts: Toast[];
  quality: "draft" | "low" | "medium" | "high" | "full";
  safeArea: boolean;
  previewZoom: number; // 0 = fit
  playbackRate: number;
  language: "en" | "id";
  canUndo: boolean;
  canRedo: boolean;
  busy: { label: string; progress: number } | null;
  uploads: Record<string, number>;
}

type Listener = () => void;

const MAX_HISTORY = 150;

class Store {
  private state: EditorState;
  private listeners = new Set<Listener>();
  private past: Project[] = [];
  private future: Project[] = [];
  private gestureBase: Project | null = null;
  private toastId = 0;
  onProjectChange: (p: Project, meta: { source: "edit" | "undo" | "load" }) => void = () => undefined;

  constructor() {
    this.state = {
      project: createProject(),
      selection: [], selectedTransition: null, selectedKeyframe: null,
      time: 0, playing: false, zoom: 80, tool: "select", snapping: true, magnetic: false,
      leftPanel: "media", inspectorTab: "video", mobilePane: "preview", dialog: null,
      saveStatus: "saved", cloudStatus: "local-only", cloudMessage: "", conflict: null, toasts: [],
      quality: "medium", safeArea: false, previewZoom: 0, playbackRate: 1, language: "en",
      canUndo: false, canRedo: false, busy: null, uploads: {},
    };
  }

  get(): EditorState {
    return this.state;
  }

  get project(): Project {
    return this.state.project;
  }

  set(patch: Partial<EditorState>): void {
    this.state = { ...this.state, ...patch };
    for (const l of this.listeners) l();
  }

  subscribe(l: Listener): () => void {
    this.listeners.add(l);
    return () => this.listeners.delete(l);
  }

  /** Applies an edit and records it in history. */
  commit(next: Project | ((p: Project) => Project)): void {
    const prev = this.state.project;
    const p = typeof next === "function" ? next(prev) : next;
    if (p === prev) return;
    if (!this.gestureBase) {
      this.past.push(prev);
      if (this.past.length > MAX_HISTORY) this.past.shift();
      this.future = [];
    }
    const sel = this.state.selection.filter((id) => p.clips[id]);
    this.set({ project: p, selection: sel, saveStatus: "dirty", canUndo: this.past.length > 0 || !!this.gestureBase, canRedo: false });
    this.onProjectChange(p, { source: "edit" });
  }

  /** Starts a continuous gesture (drag/slider); edits inside become one undo step. */
  beginGesture(): void {
    if (!this.gestureBase) this.gestureBase = this.state.project;
  }

  endGesture(): void {
    if (!this.gestureBase) return;
    if (this.gestureBase !== this.state.project) {
      this.past.push(this.gestureBase);
      if (this.past.length > MAX_HISTORY) this.past.shift();
      this.future = [];
    }
    this.gestureBase = null;
    this.set({ canUndo: this.past.length > 0, canRedo: this.future.length > 0 });
  }

  undo(): void {
    this.endGesture();
    const prev = this.past.pop();
    if (!prev) return;
    this.future.push(this.state.project);
    this.set({ project: prev, saveStatus: "dirty", canUndo: this.past.length > 0, canRedo: true, selection: this.state.selection.filter((id) => prev.clips[id]) });
    this.onProjectChange(prev, { source: "undo" });
  }

  redo(): void {
    const next = this.future.pop();
    if (!next) return;
    this.past.push(this.state.project);
    this.set({ project: next, saveStatus: "dirty", canUndo: true, canRedo: this.future.length > 0 });
    this.onProjectChange(next, { source: "undo" });
  }

  /** Replaces the project without history (open / new / template). */
  load(p: Project): void {
    this.past = [];
    this.future = [];
    this.gestureBase = null;
    this.set({ project: p, selection: [], selectedTransition: null, selectedKeyframe: null, time: 0, saveStatus: "saved", canUndo: false, canRedo: false });
    this.onProjectChange(p, { source: "load" });
  }

  toast(text: string, kind: Toast["kind"] = "info", ms = 4200): void {
    const id = ++this.toastId;
    this.set({ toasts: [...this.state.toasts, { id, kind, text }].slice(-5) });
    setTimeout(() => this.set({ toasts: this.state.toasts.filter((t) => t.id !== id) }), ms);
  }
}

export const store = new Store();

/** Subscribes a component to a slice of the store. */
export function useStore<T>(selector: (s: EditorState) => T): T {
  const [value, setValue] = useState(() => selector(store.get()));
  useEffect(() => {
    let current = selector(store.get());
    setValue(() => current);
    return store.subscribe(() => {
      const next = selector(store.get());
      if (next !== current) {
        current = next;
        setValue(() => next);
      }
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return value;
}
