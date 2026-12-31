// Asset storage (IndexedDB) and decoded media cache (video / image elements).
import { getState, setState } from './store';
import { uid } from './model';

export interface MediaEntry {
  kind: 'image' | 'video' | 'audio';
  el: HTMLImageElement | HTMLMediaElement;
  w: number;
  h: number;
  duration: number;
}

const DB_NAME = 'kinetiq-assets';
const STORE = 'assets';
const cache = new Map<string, MediaEntry>();
const pending = new Map<string, Promise<MediaEntry | null>>();

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const r = indexedDB.open(DB_NAME, 1);
    r.onupgradeneeded = () => r.result.createObjectStore(STORE);
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });
}

async function idbPut(id: string, blob: Blob): Promise<void> {
  const db = await openDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE, 'readwrite');
    tx.objectStore(STORE).put(blob, id);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
  db.close();
}

async function idbGet(id: string): Promise<Blob | undefined> {
  const db = await openDb();
  const blob = await new Promise<Blob | undefined>((resolve, reject) => {
    const req = db.transaction(STORE).objectStore(STORE).get(id);
    req.onsuccess = () => resolve(req.result as Blob | undefined);
    req.onerror = () => reject(req.error);
  });
  db.close();
  return blob;
}

export const putAsset = idbPut;
export const getAssetBlob = idbGet;

function waitFor(el: HTMLMediaElement, ev: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const ok = () => { cleanup(); resolve(); };
    const bad = () => { cleanup(); reject(new Error('media load failed')); };
    const cleanup = () => { el.removeEventListener(ev, ok); el.removeEventListener('error', bad); };
    el.addEventListener(ev, ok);
    el.addEventListener('error', bad);
  });
}

async function decode(blob: Blob, kind: 'image' | 'video' | 'audio'): Promise<MediaEntry> {
  const url = URL.createObjectURL(blob);
  if (kind === 'audio') {
    const el = document.createElement('audio');
    el.src = url;
    el.preload = 'auto';
    await waitFor(el, 'loadedmetadata');
    return { kind, el, w: 0, h: 0, duration: el.duration };
  }
  if (kind === 'video') {
    const el = document.createElement('video');
    el.src = url;
    el.preload = 'auto';
    el.playsInline = true;
    el.crossOrigin = 'anonymous';
    await waitFor(el, 'loadeddata');
    return { kind, el, w: el.videoWidth, h: el.videoHeight, duration: el.duration };
  }
  const img = new Image();
  img.src = url;
  await img.decode();
  return { kind, el: img, w: img.naturalWidth, h: img.naturalHeight, duration: 0 };
}

/** Store a file as a new asset and decode it. */
export async function importAsset(file: File): Promise<{ id: string; kind: 'image' | 'video' | 'audio'; w: number; h: number; duration: number }> {
  const kind: 'image' | 'video' | 'audio' = file.type.startsWith('audio') ? 'audio' : file.type.startsWith('video') ? 'video' : 'image';
  const id = uid();
  await idbPut(id, file);
  const entry = await decode(file, kind);
  cache.set(id, entry);
  attachAudio(entry);
  setState({ mediaTick: getState().mediaTick + 1 });
  return { id, kind, w: entry.w, h: entry.h, duration: entry.duration };
}

/** Load an asset already in storage into the cache. */
export function ensureMedia(id: string, kind: 'image' | 'video' | 'audio'): Promise<MediaEntry | null> {
  const hit = cache.get(id);
  if (hit) return Promise.resolve(hit);
  let p = pending.get(id);
  if (!p) {
    p = (async () => {
      const blob = await idbGet(id);
      if (!blob) return null;
      const entry = await decode(blob, kind);
      cache.set(id, entry);
      attachAudio(entry);
      setState({ mediaTick: getState().mediaTick + 1 });
      return entry;
    })().catch(() => null).finally(() => pending.delete(id));
    pending.set(id, p);
  }
  return p;
}

export function peekMedia(id: string): MediaEntry | undefined {
  return cache.get(id);
}

export function forgetMedia(id: string) {
  cache.delete(id);
}

// ---- audio routing: video sound goes to the speakers and to the export mixer ----
let audioCtx: AudioContext | null = null;
let mixDest: MediaStreamAudioDestinationNode | null = null;
const sources = new WeakMap<HTMLMediaElement, MediaElementAudioSourceNode>();

function attachAudio(entry: MediaEntry) {
  if (!audioCtx || !mixDest || entry.kind === 'image') return;
  const el = entry.el as HTMLMediaElement;
  if (sources.has(el)) return;
  const src = audioCtx.createMediaElementSource(el);
  src.connect(audioCtx.destination);
  src.connect(mixDest);
  sources.set(el, src);
}

/** Must be called from a user gesture (play / export). */
export function ensureAudio(): AudioContext | null {
  try {
    if (!audioCtx) {
      audioCtx = new AudioContext();
      mixDest = audioCtx.createMediaStreamDestination();
      cache.forEach(attachAudio);
    }
    if (audioCtx.state === 'suspended') void audioCtx.resume();
    return audioCtx;
  } catch {
    return null;
  }
}

export function mixStream(): MediaStream | null {
  return mixDest ? mixDest.stream : null;
}

/** Iterate every decoded media entry (used by export and to pause playback). */
export function forEachMedia(fn: (id: string, e: MediaEntry) => void) {
  cache.forEach((e, id) => fn(id, e));
}
