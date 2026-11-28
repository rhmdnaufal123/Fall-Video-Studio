// Local project persistence: debounced autosave to IndexedDB, project index,
// crash recovery backups, JSON import/export.
import { type Project, deepClone, projectDuration, resolutionLabel, uid } from "../../shared/model";
import { validateProject } from "../../shared/validate";
import { idb } from "../storage/idb";

export interface LocalProjectMeta {
  id: string;
  name: string;
  updatedAt: string;
  thumb?: string;
  duration: number;
  aspect: string;
  resolution: string;
  cloudId?: string;
  cloudRevision?: number;
  /** Local edits not yet in the cloud. */
  pendingSync?: boolean;
}

const INDEX_KEY = "project-index";
const LAST_KEY = "last-project";
const SESSION_KEY = "session-open";

export async function listLocalProjects(): Promise<LocalProjectMeta[]> {
  const idx = (await idb.get<LocalProjectMeta[]>("kv", INDEX_KEY)) ?? [];
  return idx.sort((a, b) => (a.updatedAt < b.updatedAt ? 1 : -1));
}

async function writeIndex(list: LocalProjectMeta[]) {
  await idb.put("kv", INDEX_KEY, list);
}

export async function getMeta(id: string): Promise<LocalProjectMeta | undefined> {
  return (await listLocalProjects()).find((m) => m.id === id);
}

export async function updateMeta(id: string, patch: Partial<LocalProjectMeta>): Promise<void> {
  const list = await listLocalProjects();
  const i = list.findIndex((m) => m.id === id);
  if (i >= 0) list[i] = { ...list[i], ...patch };
  await writeIndex(list);
}

export async function saveLocal(p: Project, thumb?: string): Promise<void> {
  await idb.put("projects", p.id, p);
  const list = await listLocalProjects();
  const existing = list.find((m) => m.id === p.id);
  const meta: LocalProjectMeta = {
    ...existing,
    id: p.id, name: p.name, updatedAt: p.updatedAt, thumb: thumb ?? existing?.thumb,
    duration: projectDuration(p), aspect: p.settings.aspect, resolution: resolutionLabel(p.settings.width, p.settings.height),
  };
  await writeIndex([meta, ...list.filter((m) => m.id !== p.id)]);
  await idb.put("kv", LAST_KEY, p.id);
}

export async function loadLocal(id: string): Promise<Project | null> {
  const raw = await idb.get<unknown>("projects", id);
  if (!raw) return null;
  try {
    return validateProject(raw);
  } catch {
    // Main copy is damaged: try the recovery backup.
    const backup = await idb.get<unknown>("projects", `backup:${id}`);
    return backup ? validateProject(backup) : null;
  }
}

export async function deleteLocal(id: string): Promise<void> {
  await idb.del("projects", id);
  await idb.del("projects", `backup:${id}`);
  await writeIndex((await listLocalProjects()).filter((m) => m.id !== id));
}

export async function lastProjectId(): Promise<string | undefined> {
  return idb.get<string>("kv", LAST_KEY);
}

/** Periodic backup used for crash recovery. */
export async function backup(p: Project): Promise<void> {
  await idb.put("projects", `backup:${p.id}`, p);
}

/** Session flag: if still set at startup, the previous session ended abnormally. */
export async function markSessionOpen(): Promise<boolean> {
  const wasOpen = (await idb.get<boolean>("kv", SESSION_KEY)) === true;
  await idb.put("kv", SESSION_KEY, true);
  return wasOpen;
}

export async function markSessionClosed(): Promise<void> {
  await idb.put("kv", SESSION_KEY, false);
}

export function exportProjectJson(p: Project): Blob {
  const copy = deepClone(p);
  return new Blob([JSON.stringify({ ...copy, exportedBy: "FALL VIDEO STUDIO", exportedAt: new Date().toISOString() }, null, 2)], { type: "application/json" });
}

/** Imports a .json project; gives it a new id so it never overwrites an existing project. */
export async function importProjectJson(file: File): Promise<Project> {
  if (file.size > 20 * 1024 * 1024) throw new Error("Project file is too large (max 20 MB).");
  let raw: unknown;
  try {
    raw = JSON.parse(await file.text());
  } catch {
    throw new Error("The file is not valid JSON.");
  }
  const p = validateProject(raw);
  return { ...p, id: uid("prj"), name: `${p.name} (imported)`, updatedAt: new Date().toISOString() };
}

export function duplicateProject(p: Project): Project {
  const copy = deepClone(p);
  return { ...copy, id: uid("prj"), name: `${p.name} copy`, createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() };
}

let timer: ReturnType<typeof setTimeout> | null = null;
let backupAt = 0;

/** Debounced autosave (no write on every frame/drag step). */
export function scheduleAutosave(getProject: () => Project, onSaved: () => void, onError: (e: unknown) => void, delay = 900): void {
  if (timer) clearTimeout(timer);
  timer = setTimeout(async () => {
    timer = null;
    const p = getProject();
    try {
      await saveLocal(p);
      if (Date.now() - backupAt > 60_000) { backupAt = Date.now(); await backup(p); }
      onSaved();
    } catch (e) {
      onError(e);
    }
  }, delay);
}

export async function flushAutosave(getProject: () => Project): Promise<void> {
  if (timer) { clearTimeout(timer); timer = null; }
  await saveLocal(getProject());
}
