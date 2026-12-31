// Local storage only. Nothing here touches the network.
import type { Project, ProjectMeta } from './types';

const DB_NAME = 'kinetiq-clip';
const DB_VERSION = 1;
const PROJECTS = 'projects';
const MEDIA = 'media';

let dbPromise: Promise<IDBDatabase> | null = null;

function open(): Promise<IDBDatabase> {
  if (!dbPromise) {
    dbPromise = new Promise((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(PROJECTS)) db.createObjectStore(PROJECTS, { keyPath: 'id' });
        if (!db.objectStoreNames.contains(MEDIA)) db.createObjectStore(MEDIA);
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }
  return dbPromise;
}

function run<T>(store: string, mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  return open().then(
    (db) =>
      new Promise<T>((resolve, reject) => {
        const tx = db.transaction(store, mode);
        const req = fn(tx.objectStore(store));
        tx.oncomplete = () => resolve(req.result);
        tx.onerror = () => reject(tx.error);
        tx.onabort = () => reject(tx.error);
      }),
  );
}

export function saveProject(p: Project): Promise<unknown> {
  return run(PROJECTS, 'readwrite', (s) => s.put(p));
}

export function loadProject(id: string): Promise<Project | undefined> {
  return run<Project | undefined>(PROJECTS, 'readonly', (s) => s.get(id));
}

export async function listProjectMeta(): Promise<ProjectMeta[]> {
  const all = await run<Project[]>(PROJECTS, 'readonly', (s) => s.getAll());
  return all
    .map((p) => ({
      id: p.id,
      name: p.name,
      updatedAt: p.updatedAt,
      duration: p.clips.reduce((m, c) => Math.max(m, c.start + c.duration), 0),
      thumb: p.thumb,
    }))
    .sort((a, b) => b.updatedAt - a.updatedAt);
}

export async function deleteProject(id: string): Promise<void> {
  await run(PROJECTS, 'readwrite', (s) => s.delete(id));
  const keys = await run<IDBValidKey[]>(MEDIA, 'readonly', (s) => s.getAllKeys());
  const prefix = `${id}/`;
  await Promise.all(keys.filter((k) => String(k).startsWith(prefix)).map((k) => run(MEDIA, 'readwrite', (s) => s.delete(k))));
}

export function putMedia(key: string, blob: Blob): Promise<unknown> {
  return run(MEDIA, 'readwrite', (s) => s.put(blob, key));
}

export function getMedia(key: string): Promise<Blob | undefined> {
  return run<Blob | undefined>(MEDIA, 'readonly', (s) => s.get(key));
}

export async function copyProjectMedia(fromId: string, toId: string): Promise<void> {
  const keys = await run<IDBValidKey[]>(MEDIA, 'readonly', (s) => s.getAllKeys());
  for (const k of keys) {
    const ks = String(k);
    if (!ks.startsWith(`${fromId}/`)) continue;
    const blob = await getMedia(ks);
    if (blob) await putMedia(`${toId}/${ks.slice(fromId.length + 1)}`, blob);
  }
}

export async function bytesUsed(): Promise<number> {
  // Best effort: navigator.storage is not supported in every WebView.
  try {
    const est = await navigator.storage?.estimate();
    return est?.usage ?? 0;
  } catch {
    return 0;
  }
}
