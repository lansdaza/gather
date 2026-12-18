// Minimal IndexedDB wrapper. Collections (metadata) and blobs live in separate stores.
import type { Collection } from "./types";

const DB = "gather";
const VERSION = 1;
let dbp: Promise<IDBDatabase> | null = null;

function open(): Promise<IDBDatabase> {
  if (dbp) return dbp;
  dbp = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains("collections")) db.createObjectStore("collections", { keyPath: "id" });
      if (!db.objectStoreNames.contains("blobs")) db.createObjectStore("blobs");
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error("IndexedDB unavailable"));
  });
  return dbp;
}

function tx<T>(store: string, mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T> | void): Promise<T> {
  return open().then(
    (db) =>
      new Promise<T>((resolve, reject) => {
        const t = db.transaction(store, mode);
        const s = t.objectStore(store);
        const r = fn(s);
        let result: T;
        if (r) r.onsuccess = () => (result = r.result);
        t.oncomplete = () => resolve(result);
        t.onerror = () => reject(t.error ?? new Error("Storage error"));
        t.onabort = () =>
          reject(t.error?.name === "QuotaExceededError" ? new Error("Browser storage is full. Delete or export a collection to free space.") : (t.error ?? new Error("Storage aborted")));
      }),
  );
}

export const db = {
  listCollections: () => tx<Collection[]>("collections", "readonly", (s) => s.getAll()),
  putCollection: (c: Collection) => tx("collections", "readwrite", (s) => s.put(c)),
  deleteCollection: (id: string) => tx("collections", "readwrite", (s) => s.delete(id)),
  putBlob: (key: string, b: Blob) => tx("blobs", "readwrite", (s) => s.put(b, key)),
  getBlob: (key: string) => tx<Blob | undefined>("blobs", "readonly", (s) => s.get(key)),
  deleteBlob: (key: string) => tx("blobs", "readwrite", (s) => s.delete(key)),
};

export const blobKey = (assetId: string) => `a:${assetId}`;
export const posterKey = (assetId: string) => `p:${assetId}`;

export async function storageEstimate(): Promise<{ usage: number; quota: number } | null> {
  try {
    const e = await navigator.storage?.estimate?.();
    return e ? { usage: e.usage ?? 0, quota: e.quota ?? 0 } : null;
  } catch {
    return null;
  }
}
