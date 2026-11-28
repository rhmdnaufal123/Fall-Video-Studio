// Local persistence: IndexedDB for projects, sync queue and settings; OPFS
// (Origin Private File System) for media blobs when available, IndexedDB otherwise.
const DB_NAME = "fall-video-studio";
const DB_VERSION = 1;
export type StoreName = "projects" | "media" | "kv" | "queue";

let dbPromise: Promise<IDBDatabase> | null = null;

function open(): Promise<IDBDatabase> {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      for (const s of ["projects", "media", "kv", "queue"]) if (!db.objectStoreNames.contains(s)) db.createObjectStore(s);
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error("IndexedDB is unavailable (private browsing?)."));
  });
  return dbPromise;
}

function tx<T>(store: StoreName, mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  return open().then((db) => new Promise<T>((resolve, reject) => {
    const t = db.transaction(store, mode);
    const req = fn(t.objectStore(store));
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  }));
}

export const idb = {
  get: <T>(store: StoreName, key: string) => tx<T | undefined>(store, "readonly", (s) => s.get(key) as IDBRequest<T | undefined>),
  put: (store: StoreName, key: string, value: unknown) => tx(store, "readwrite", (s) => s.put(value, key)),
  del: (store: StoreName, key: string) => tx(store, "readwrite", (s) => s.delete(key)),
  keys: (store: StoreName) => tx<IDBValidKey[]>(store, "readonly", (s) => s.getAllKeys()).then((k) => k.map(String)),
  all: <T>(store: StoreName) => tx<T[]>(store, "readonly", (s) => s.getAll() as IDBRequest<T[]>),
};

async function opfsDir(): Promise<FileSystemDirectoryHandle | null> {
  try {
    if (!navigator.storage?.getDirectory) return null;
    const root = await navigator.storage.getDirectory();
    return await root.getDirectoryHandle("media", { create: true });
  } catch {
    return null;
  }
}

/** Media blob store (OPFS preferred for large files). */
export const mediaStore = {
  async put(assetId: string, blob: Blob): Promise<void> {
    const dir = await opfsDir();
    if (dir) {
      try {
        const fh = await dir.getFileHandle(assetId, { create: true });
        const w = await (fh as FileSystemFileHandle & { createWritable(): Promise<FileSystemWritableFileStream> }).createWritable();
        await w.write(blob);
        await w.close();
        await idb.put("kv", `media-type:${assetId}`, blob.type);
        return;
      } catch {
        /* fall back to IndexedDB */
      }
    }
    await idb.put("media", assetId, blob);
  },
  async get(assetId: string): Promise<Blob | undefined> {
    const dir = await opfsDir();
    if (dir) {
      try {
        const fh = await dir.getFileHandle(assetId);
        const file = await fh.getFile();
        const type = (await idb.get<string>("kv", `media-type:${assetId}`)) ?? file.type;
        return type && type !== file.type ? new Blob([file], { type }) : file;
      } catch {
        /* not in OPFS */
      }
    }
    return idb.get<Blob>("media", assetId);
  },
  async has(assetId: string): Promise<boolean> {
    return (await this.get(assetId)) !== undefined;
  },
  async delete(assetId: string): Promise<void> {
    const dir = await opfsDir();
    if (dir) await dir.removeEntry(assetId).catch(() => undefined);
    await idb.del("media", assetId).catch(() => undefined);
  },
  async usage(): Promise<{ used: number; quota: number }> {
    const e = await navigator.storage?.estimate?.();
    return { used: e?.usage ?? 0, quota: e?.quota ?? 0 };
  },
};
