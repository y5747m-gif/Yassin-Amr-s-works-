import { getMedia, putMedia } from './db';
import { addAssetToProject, addClipFromAsset, replaceAsset, uid } from './model';
import { commit, getState, toast } from './store';
import { translate } from './i18n';
import type { Asset, MediaKind } from './types';

// ---- playhead clock: lives outside React so playback does not re-render the app every frame ----

type TimeListener = (t: number) => void;
let time = 0;
const timeListeners = new Set<TimeListener>();

export const clock = {
  get(): number {
    return time;
  },
  set(t: number): void {
    time = t;
    timeListeners.forEach((f) => f(t));
  },
  subscribe(f: TimeListener): () => void {
    timeListeners.add(f);
    return () => timeListeners.delete(f);
  },
};

// ---- object URLs for stored blobs ------------------------------------------

const urlCache = new Map<string, Promise<string | null>>();

export function mediaKey(projectId: string, assetId: string): string {
  return `${projectId}/${assetId}`;
}

export function mediaUrl(projectId: string, assetId: string): Promise<string | null> {
  const key = mediaKey(projectId, assetId);
  let p = urlCache.get(key);
  if (!p) {
    p = getMedia(key).then((b) => (b ? URL.createObjectURL(b) : null));
    urlCache.set(key, p);
  }
  return p;
}

export function releaseMediaUrls(projectId?: string): void {
  for (const [key, p] of urlCache) {
    if (projectId && !key.startsWith(`${projectId}/`)) continue;
    urlCache.delete(key);
    p.then((u) => u && URL.revokeObjectURL(u));
  }
}

// ---- probing and thumbnails ------------------------------------------------

export interface Probe {
  kind: MediaKind;
  duration: number;
  width: number;
  height: number;
  thumb?: string;
}

function kindOf(file: File): MediaKind | null {
  if (file.type.startsWith('video/')) return 'video';
  if (file.type.startsWith('image/')) return 'image';
  if (file.type.startsWith('audio/')) return 'audio';
  const ext = file.name.split('.').pop()?.toLowerCase() ?? '';
  if (['mp4', 'mov', 'webm', 'mkv', '3gp'].includes(ext)) return 'video';
  if (['jpg', 'jpeg', 'png', 'webp', 'gif', 'heic'].includes(ext)) return 'image';
  if (['mp3', 'm4a', 'aac', 'wav', 'ogg', 'opus'].includes(ext)) return 'audio';
  return null;
}

function thumbFromVideo(url: string, at: number): Promise<string | undefined> {
  return new Promise((resolve) => {
    const v = document.createElement('video');
    v.muted = true;
    v.playsInline = true;
    v.preload = 'auto';
    v.src = url;
    const done = (r?: string) => {
      v.removeAttribute('src');
      v.load();
      resolve(r);
    };
    const timer = window.setTimeout(() => done(undefined), 6000);
    v.onloadeddata = () => {
      v.currentTime = Math.min(at, Math.max(0, (v.duration || 0) - 0.05));
    };
    v.onseeked = () => {
      window.clearTimeout(timer);
      try {
        done(drawThumb(v, v.videoWidth, v.videoHeight));
      } catch {
        done(undefined);
      }
    };
    v.onerror = () => {
      window.clearTimeout(timer);
      done(undefined);
    };
  });
}

function drawThumb(src: CanvasImageSource, w: number, h: number): string | undefined {
  if (!w || !h) return undefined;
  const scale = 240 / Math.max(w, h);
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(w * scale));
  c.height = Math.max(1, Math.round(h * scale));
  const ctx = c.getContext('2d');
  if (!ctx) return undefined;
  ctx.drawImage(src, 0, 0, c.width, c.height);
  return c.toDataURL('image/jpeg', 0.7);
}

export async function probeFile(file: File): Promise<Probe> {
  const kind = kindOf(file);
  if (!kind) throw new Error('unsupported');
  const url = URL.createObjectURL(file);
  try {
    if (kind === 'image') {
      const img = new Image();
      img.src = url;
      await img.decode();
      return { kind, duration: 0, width: img.naturalWidth, height: img.naturalHeight, thumb: drawThumb(img, img.naturalWidth, img.naturalHeight) };
    }
    const el = document.createElement(kind === 'video' ? 'video' : 'audio') as HTMLVideoElement;
    el.preload = 'metadata';
    el.src = url;
    const metaDuration = await new Promise<number>((resolve, reject) => {
      const timer = window.setTimeout(() => reject(new Error('timeout')), 10000);
      el.onloadedmetadata = () => {
        window.clearTimeout(timer);
        resolve(el.duration);
      };
      el.onerror = () => {
        window.clearTimeout(timer);
        reject(new Error('decode'));
      };
    });
    // Some recordings (e.g. WebM from MediaRecorder) report Infinity until the end is reached.
    // Seeking far ahead makes the browser compute the real length.
    let duration = Number.isFinite(metaDuration) ? metaDuration : 0;
    if (!Number.isFinite(metaDuration) && kind === 'video') {
      duration = await new Promise<number>((resolve) => {
        const timer = window.setTimeout(() => resolve(0), 8000);
        el.ondurationchange = () => {
          if (Number.isFinite(el.duration)) {
            window.clearTimeout(timer);
            resolve(el.duration);
          }
        };
        el.currentTime = 1e101;
      });
      el.currentTime = 0;
    }
    if (duration <= 0) throw new Error('empty');
    const thumb = kind === 'video' ? await thumbFromVideo(url, 0.5) : undefined;
    return { kind, duration, width: el.videoWidth || 0, height: el.videoHeight || 0, thumb };
  } finally {
    URL.revokeObjectURL(url);
  }
}

// ---- import ------------------------------------------------------------------

export async function importFile(file: File): Promise<boolean> {
  const project = getState().project;
  if (!project) return false;
  let probe: Probe;
  try {
    probe = await probeFile(file);
  } catch {
    toast(translate(getState().lang, 'importFail'));
    return false;
  }
  const asset: Asset = {
    id: uid(),
    name: file.name.replace(/\.[^.]+$/, '').slice(0, 60) || 'ملف',
    kind: probe.kind,
    mime: file.type,
    duration: probe.duration,
    width: probe.width,
    height: probe.height,
    size: file.size,
  };
  await putMedia(mediaKey(project.id, asset.id), file);
  const t = clock.get();
  commit((p) => {
    const withAsset = addAssetToProject(p, asset);
    const { project: next } = addClipFromAsset(withAsset, asset, t);
    return probe.thumb && !next.thumb ? { ...next, thumb: probe.thumb } : next;
  });
  return true;
}

/** Imports a file as an asset without placing it on the timeline (used for background images). */
export async function importAssetOnly(file: File): Promise<Asset | null> {
  const project = getState().project;
  if (!project) return null;
  try {
    const probe = await probeFile(file);
    const asset: Asset = {
      id: uid(),
      name: file.name.slice(0, 60),
      kind: probe.kind,
      mime: file.type,
      duration: probe.duration,
      width: probe.width,
      height: probe.height,
      size: file.size,
    };
    await putMedia(mediaKey(project.id, asset.id), file);
    commit((p) => addAssetToProject(p, asset));
    return asset;
  } catch {
    toast(translate(getState().lang, 'importFail'));
    return null;
  }
}

/** Replaces the media of an existing clip with a new file, keeping its edits. */
export async function replaceWithFile(clipId: string, file: File): Promise<boolean> {
  const project = getState().project;
  if (!project) return false;
  try {
    const probe = await probeFile(file);
    const asset: Asset = {
      id: uid(),
      name: file.name.replace(/\.[^.]+$/, '').slice(0, 60),
      kind: probe.kind,
      mime: file.type,
      duration: probe.duration,
      width: probe.width,
      height: probe.height,
      size: file.size,
    };
    await putMedia(mediaKey(project.id, asset.id), file);
    commit((p) => replaceAsset(p, clipId, asset));
    return true;
  } catch {
    toast(translate(getState().lang, 'importFail'));
    return false;
  }
}
