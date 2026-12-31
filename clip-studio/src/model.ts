import type { Asset, AspectId, Clip, ClipKind, Project, Track, TrackKind, FilterId } from './types';

export const ASPECTS: Record<Exclude<AspectId, 'original'>, number> = {
  '9:16': 9 / 16,
  '16:9': 16 / 9,
  '1:1': 1,
  '4:5': 4 / 5,
  '3:4': 3 / 4,
};

export const RESOLUTIONS = [480, 720, 1080, 1440, 2160] as const;
export const IMAGE_DEFAULT_DURATION = 5;
export const TEXT_DEFAULT_DURATION = 3;
export const MIN_CLIP = 0.1;
export const MAX_SPEED = 100;
export const MIN_SPEED = 0.1;

let counter = 0;
export function uid(): string {
  counter += 1;
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 8) + counter.toString(36);
}

export function defaultTracks(): Track[] {
  return [
    { id: uid(), kind: 'main', name: 'الفيديو الرئيسي', locked: false, muted: false, hidden: false },
    { id: uid(), kind: 'overlay', name: 'طبقة 1', locked: false, muted: false, hidden: false },
    { id: uid(), kind: 'text', name: 'النصوص', locked: false, muted: false, hidden: false },
    { id: uid(), kind: 'audio', name: 'الصوت', locked: false, muted: false, hidden: false },
  ];
}

export function newProject(name: string, aspect: AspectId = '9:16', now = Date.now()): Project {
  return {
    id: uid(),
    name,
    createdAt: now,
    updatedAt: now,
    aspect,
    bg: { mode: 'color', color: '#000000' },
    tracks: defaultTracks(),
    clips: [],
    assets: [],
    markers: [],
  };
}

export function projectDuration(p: Project): number {
  let end = 0;
  for (const c of p.clips) end = Math.max(end, c.start + c.duration);
  return end;
}

export function clipEnd(c: Clip): number {
  return c.start + c.duration;
}

/** Canvas size for an aspect ratio, using `short` as the shorter side (in pixels, even numbers). */
export function canvasSize(aspect: AspectId, short: number, orig?: { width: number; height: number }): { w: number; h: number } {
  let ratio: number;
  if (aspect === 'original') ratio = orig && orig.width > 0 && orig.height > 0 ? orig.width / orig.height : 16 / 9;
  else ratio = ASPECTS[aspect];
  let w: number;
  let h: number;
  if (ratio < 1) {
    w = short;
    h = short / ratio;
  } else {
    h = short;
    w = short * ratio;
  }
  const even = (n: number) => Math.max(2, Math.round(n / 2) * 2);
  return { w: even(w), h: even(h) };
}

export function isMediaClip(c: Clip): boolean {
  return c.kind === 'video' || c.kind === 'audio' || c.kind === 'image';
}

export function trackAccepts(track: Track, kind: ClipKind): boolean {
  if (track.kind === 'text') return kind === 'text';
  if (track.kind === 'audio') return kind === 'audio';
  return kind === 'video' || kind === 'image';
}

export function findClip(p: Project, id: string): Clip | undefined {
  return p.clips.find((c) => c.id === id);
}

export function findAsset(p: Project, id?: string): Asset | undefined {
  return id ? p.assets.find((a) => a.id === id) : undefined;
}

/** Longest timeline duration a clip may have (media clips cannot run past their source). */
export function maxClipDuration(p: Project, c: Clip): number {
  if (c.freezeAt !== undefined || c.kind === 'text' || c.kind === 'image') return 3600;
  const a = findAsset(p, c.assetId);
  if (!a) return 3600;
  return Math.max(MIN_CLIP, (a.duration - c.srcIn) / c.speed);
}

export function snapTime(t: number, targets: number[], threshold: number): { t: number; snapped: boolean } {
  let best = t;
  let bestD = threshold;
  for (const g of targets) {
    const d = Math.abs(g - t);
    if (d <= bestD) {
      bestD = d;
      best = g;
    }
  }
  return { t: best, snapped: best !== t };
}

export function snapTargets(p: Project, exceptId: string | null, playhead: number): number[] {
  const out = [0, playhead, ...p.markers];
  for (const c of p.clips) {
    if (c.id === exceptId) continue;
    out.push(c.start, clipEnd(c));
  }
  return out;
}

export function overlaps(p: Project, trackId: string, start: number, end: number, exceptId?: string): boolean {
  return p.clips.some((c) => c.trackId === trackId && c.id !== exceptId && c.start < end - 1e-6 && clipEnd(c) > start + 1e-6);
}

export function makeClip(partial: Partial<Clip> & Pick<Clip, 'trackId' | 'kind' | 'name' | 'start' | 'duration'>): Clip {
  return {
    id: uid(),
    srcIn: 0,
    speed: 1,
    volume: 1,
    muted: false,
    opacity: 1,
    fadeIn: 0,
    fadeOut: 0,
    x: 0,
    y: 0,
    scale: 1,
    rotation: 0,
    flipH: false,
    flipV: false,
    crop: { left: 0, top: 0, right: 0, bottom: 0 },
    filter: 'none',
    filterIntensity: 100,
    adjust: { brightness: 0, contrast: 0, saturation: 0 },
    ...partial,
  };
}

export function updateClip(p: Project, id: string, fn: (c: Clip) => Clip): Project {
  return { ...p, clips: p.clips.map((c) => (c.id === id ? fn(c) : c)) };
}

export function addAssetToProject(p: Project, asset: Asset): Project {
  return { ...p, assets: [...p.assets, asset] };
}

/**
 * Adds a clip for an asset at time `t`. Video/image goes on the main track if free, otherwise on
 * the first free overlay track, creating a new overlay track when needed. Audio goes on the audio
 * track (or a new one when busy).
 */
export function addClipFromAsset(p: Project, asset: Asset, t: number): { project: Project; clipId: string } {
  const kind = asset.kind;
  const duration = kind === 'image' ? IMAGE_DEFAULT_DURATION : Math.max(MIN_CLIP, asset.duration);
  const start = Math.max(0, t);
  let tracks = [...p.tracks];
  let trackId: string | undefined;

  const candidates = tracks.filter((tr) => (kind === 'audio' ? tr.kind === 'audio' : tr.kind === 'main' || tr.kind === 'overlay'));
  for (const tr of candidates) {
    if (!overlaps(p, tr.id, start, start + duration)) {
      trackId = tr.id;
      break;
    }
  }
  if (!trackId) {
    const nt: Track = {
      id: uid(),
      kind: kind === 'audio' ? 'audio' : 'overlay',
      name: kind === 'audio' ? `الصوت ${tracks.filter((x) => x.kind === 'audio').length + 1}` : `طبقة ${tracks.filter((x) => x.kind === 'overlay').length + 1}`,
      locked: false,
      muted: false,
      hidden: false,
    };
    if (nt.kind === 'audio') tracks = [...tracks, nt];
    else {
      const lastOverlay = tracks.map((x) => x.kind).lastIndexOf('overlay');
      const at = lastOverlay >= 0 ? lastOverlay + 1 : tracks.findIndex((x) => x.kind === 'text');
      tracks.splice(at < 0 ? tracks.length : at, 0, nt);
    }
    trackId = nt.id;
  }
  const clip = makeClip({
    trackId,
    kind,
    name: asset.name,
    assetId: asset.id,
    start,
    duration,
    volume: 1,
  });
  return { project: { ...p, tracks, clips: [...p.clips, clip] }, clipId: clip.id };
}

export function addTextClip(p: Project, t: number, content = 'نص جديد'): { project: Project; clipId: string } {
  const track = p.tracks.find((x) => x.kind === 'text');
  if (!track) return { project: p, clipId: '' };
  const clip = makeClip({
    trackId: track.id,
    kind: 'text',
    name: content,
    start: Math.max(0, t),
    duration: TEXT_DEFAULT_DURATION,
    text: { content, size: 7, color: '#ffffff', bg: null, align: 'center', bold: true },
  });
  return { project: { ...p, clips: [...p.clips, clip] }, clipId: clip.id };
}

export function splitClip(p: Project, id: string, t: number): Project {
  const c = findClip(p, id);
  if (!c) return p;
  const end = clipEnd(c);
  if (t <= c.start + 0.05 || t >= end - 0.05) return p;
  const left: Clip = { ...c, duration: t - c.start };
  const right: Clip = {
    ...c,
    id: uid(),
    start: t,
    duration: end - t,
    srcIn: c.srcIn + (t - c.start) * c.speed,
  };
  const idx = p.clips.indexOf(c);
  const clips = [...p.clips];
  clips.splice(idx, 1, left, right);
  return { ...p, clips };
}

/** Moves the start or end edge of a clip to absolute timeline time `t`. */
export function trimClip(p: Project, id: string, edge: 'start' | 'end', t: number): Project {
  const c = findClip(p, id);
  if (!c) return p;
  const end = clipEnd(c);
  if (edge === 'start') {
    const minStart = isMediaClip(c) && c.freezeAt === undefined ? c.start - c.srcIn / c.speed : 0;
    const newStart = Math.min(Math.max(t, Math.max(0, minStart)), end - MIN_CLIP);
    const d = newStart - c.start;
    return updateClip(p, id, (x) => ({
      ...x,
      start: newStart,
      duration: end - newStart,
      srcIn: isMediaClip(x) ? Math.max(0, x.srcIn + d * x.speed) : x.srcIn,
    }));
  }
  const maxEnd = c.start + maxClipDuration(p, c);
  const newEnd = Math.min(Math.max(t, c.start + MIN_CLIP), maxEnd);
  return updateClip(p, id, (x) => ({ ...x, duration: newEnd - x.start }));
}

export function moveClip(p: Project, id: string, newStart: number, trackId?: string): Project {
  const c = findClip(p, id);
  if (!c) return p;
  const track = trackId ? p.tracks.find((t) => t.id === trackId) : undefined;
  const useTrack = track && trackAccepts(track, c.kind) ? track.id : c.trackId;
  return updateClip(p, id, (x) => ({ ...x, start: Math.max(0, newStart), trackId: useTrack }));
}

export function deleteClip(p: Project, id: string): Project {
  return { ...p, clips: p.clips.filter((c) => c.id !== id) };
}

export function duplicateClip(p: Project, id: string): { project: Project; clipId: string } {
  const c = findClip(p, id);
  if (!c) return { project: p, clipId: '' };
  const copy: Clip = { ...c, id: uid(), start: clipEnd(c), name: c.name };
  return { project: { ...p, clips: [...p.clips, copy] }, clipId: copy.id };
}

export function setClipSpeed(p: Project, id: string, speed: number): Project {
  const c = findClip(p, id);
  if (!c) return p;
  const s = Math.min(MAX_SPEED, Math.max(MIN_SPEED, speed));
  const duration = Math.max(MIN_CLIP, (c.duration * c.speed) / s);
  return updateClip(p, id, (x) => ({ ...x, speed: s, duration }));
}

export function extractAudio(p: Project, id: string): Project {
  const c = findClip(p, id);
  if (!c || c.kind !== 'video' || !c.assetId) return p;
  let tracks = p.tracks;
  let audioTrack = tracks.find((t) => t.kind === 'audio');
  if (!audioTrack) {
    audioTrack = { id: uid(), kind: 'audio', name: 'الصوت', locked: false, muted: false, hidden: false };
    tracks = [...tracks, audioTrack];
  }
  const start = c.start;
  const audioClip = makeClip({
    trackId: audioTrack.id,
    kind: 'audio',
    name: `${c.name} (صوت)`,
    assetId: c.assetId,
    start,
    duration: c.duration,
    srcIn: c.srcIn,
    speed: c.speed,
    volume: c.volume,
  });
  return {
    ...p,
    tracks,
    clips: [...p.clips.map((x) => (x.id === id ? { ...x, muted: true } : x)), audioClip],
  };
}

/** Splits at `t` and inserts a still frame (2s) at `t`, pushing later clips on the same track. */
export function freezeFrame(p: Project, id: string, t: number, length = 2): Project {
  const c = findClip(p, id);
  if (!c || !isMediaClip(c) || c.kind === 'audio') return p;
  if (t <= c.start + 0.05 || t >= clipEnd(c) - 0.05) return p;
  const frameTime = c.srcIn + (t - c.start) * c.speed;
  const split = splitClip(p, id, t);
  const shifted = split.clips.map((x) => (x.trackId === c.trackId && x.start >= t - 1e-6 && x.id !== id ? { ...x, start: x.start + length } : x));
  const still = makeClip({
    trackId: c.trackId,
    kind: c.kind,
    name: `${c.name} (صورة ثابتة)`,
    assetId: c.assetId,
    start: t,
    duration: length,
    srcIn: frameTime,
    freezeAt: frameTime,
    muted: true,
    volume: 0,
    x: c.x,
    y: c.y,
    scale: c.scale,
    rotation: c.rotation,
    flipH: c.flipH,
    flipV: c.flipV,
    crop: c.crop,
    filter: c.filter,
    filterIntensity: c.filterIntensity,
    adjust: c.adjust,
  });
  return { ...split, clips: [...shifted, still] };
}

export function replaceAsset(p: Project, id: string, asset: Asset): Project {
  const c = findClip(p, id);
  if (!c) return p;
  const max = asset.kind === 'image' ? 3600 : asset.duration;
  const srcIn = Math.min(c.srcIn, Math.max(0, max - MIN_CLIP));
  const dur = asset.kind === 'image' ? c.duration : Math.min(c.duration, Math.max(MIN_CLIP, (max - srcIn) / c.speed));
  return updateClip({ ...p, assets: p.assets.some((a) => a.id === asset.id) ? p.assets : [...p.assets, asset] }, id, (x) => ({
    ...x,
    kind: asset.kind === 'audio' ? 'audio' : asset.kind,
    assetId: asset.id,
    name: asset.name,
    srcIn: asset.kind === 'image' ? 0 : srcIn,
    duration: dur,
  }));
}

export function toggleMarker(p: Project, t: number): Project {
  const near = p.markers.find((m) => Math.abs(m - t) < 0.1);
  if (near !== undefined) return { ...p, markers: p.markers.filter((m) => m !== near) };
  return { ...p, markers: [...p.markers, Math.round(t * 100) / 100].sort((a, b) => a - b) };
}

export function filterCss(filter: FilterId, intensity: number): string {
  const k = Math.min(1, Math.max(0, intensity / 100));
  switch (filter) {
    case 'vivid':
      return `saturate(${(1 + 0.6 * k).toFixed(3)}) contrast(${(1 + 0.15 * k).toFixed(3)})`;
    case 'warm':
      return `sepia(${(0.35 * k).toFixed(3)}) saturate(${(1 + 0.2 * k).toFixed(3)})`;
    case 'cool':
      return `hue-rotate(${(-15 * k).toFixed(2)}deg) saturate(${(1 + 0.1 * k).toFixed(3)})`;
    case 'bw':
      return `grayscale(${k.toFixed(3)})`;
    case 'vintage':
      return `sepia(${(0.5 * k).toFixed(3)}) contrast(${(1 - 0.1 * k).toFixed(3)}) brightness(${(1 - 0.05 * k).toFixed(3)})`;
    case 'cinematic':
      return `contrast(${(1 + 0.2 * k).toFixed(3)}) saturate(${(1 - 0.2 * k).toFixed(3)}) brightness(${(1 - 0.05 * k).toFixed(3)})`;
    default:
      return '';
  }
}

export function clipFilterCss(c: Clip): string {
  const parts: string[] = [];
  const f = filterCss(c.filter, c.filterIntensity);
  if (f) parts.push(f);
  const { brightness, contrast, saturation } = c.adjust;
  if (brightness) parts.push(`brightness(${(1 + brightness / 100).toFixed(3)})`);
  if (contrast) parts.push(`contrast(${(1 + contrast / 100).toFixed(3)})`);
  if (saturation) parts.push(`saturate(${(1 + saturation / 100).toFixed(3)})`);
  return parts.join(' ');
}

export function trackOfKind(p: Project, kind: TrackKind): Track | undefined {
  return p.tracks.find((t) => t.kind === kind);
}
