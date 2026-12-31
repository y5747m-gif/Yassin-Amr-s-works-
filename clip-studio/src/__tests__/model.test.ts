import { describe, expect, it } from 'vitest';
import {
  addClipFromAsset,
  addTextClip,
  canvasSize,
  clipFilterCss,
  deleteClip,
  duplicateClip,
  extractAudio,
  filterCss,
  freezeFrame,
  makeClip,
  moveClip,
  newProject,
  projectDuration,
  replaceAsset,
  setClipSpeed,
  snapTime,
  splitClip,
  toggleMarker,
  trimClip,
} from '../model';
import type { Asset, Project } from '../types';

const video = (id = 'v1', duration = 10): Asset => ({ id, name: 'a.mp4', kind: 'video', mime: 'video/mp4', duration, width: 1920, height: 1080, size: 1 });

function withVideo(t = 2): { p: Project; clipId: string } {
  const p0 = newProject('t');
  const { project, clipId } = addClipFromAsset({ ...p0, assets: [video()] }, video(), t);
  return { p: project, clipId };
}

describe('canvasSize', () => {
  it('gives 9:16 portrait with the short side as width', () => {
    expect(canvasSize('9:16', 1080)).toEqual({ w: 1080, h: 1920 });
  });
  it('gives 16:9 landscape with the short side as height', () => {
    expect(canvasSize('16:9', 720)).toEqual({ w: 1280, h: 720 });
  });
  it('uses the source ratio for original', () => {
    expect(canvasSize('original', 480, { width: 1000, height: 500 })).toEqual({ w: 960, h: 480 });
  });
  it('always returns even sizes', () => {
    const s = canvasSize('4:5', 481);
    expect(s.w % 2).toBe(0);
    expect(s.h % 2).toBe(0);
  });
});

describe('clip editing', () => {
  it('puts the first video on the main track at the playhead', () => {
    const { p, clipId } = withVideo(2);
    const c = p.clips.find((x) => x.id === clipId)!;
    expect(p.tracks.find((t) => t.id === c.trackId)!.kind).toBe('main');
    expect(c.start).toBe(2);
    expect(projectDuration(p)).toBe(12);
  });

  it('puts an overlapping video on a new overlay track', () => {
    const { p } = withVideo(0);
    const r = addClipFromAsset(p, video('v2', 4), 1);
    const kinds = r.project.clips.map((c) => r.project.tracks.find((t) => t.id === c.trackId)!.kind);
    expect(kinds).toEqual(['main', 'overlay']);
  });

  it('splits a clip and keeps source timing', () => {
    const { p, clipId } = withVideo(0);
    const s = splitClip(p, clipId, 4);
    expect(s.clips).toHaveLength(2);
    const [a, b] = s.clips;
    expect(a.duration).toBe(4);
    expect(b.start).toBe(4);
    expect(b.srcIn).toBe(4);
    expect(b.duration).toBeCloseTo(6);
  });

  it('ignores splits too close to an edge', () => {
    const { p, clipId } = withVideo(0);
    expect(splitClip(p, clipId, 0.01)).toBe(p);
  });

  it('trims the start edge and moves srcIn with it', () => {
    const { p, clipId } = withVideo(0);
    const t = trimClip(p, clipId, 'start', 1.5);
    const c = t.clips[0];
    expect(c.start).toBe(1.5);
    expect(c.srcIn).toBeCloseTo(1.5);
    expect(c.duration).toBeCloseTo(8.5);
  });

  it('cannot extend the end past the source length', () => {
    const { p, clipId } = withVideo(0);
    const t = trimClip(p, clipId, 'end', 99);
    expect(t.clips[0].duration).toBeCloseTo(10);
  });

  it('cannot extend the start before the source beginning', () => {
    const { p, clipId } = withVideo(5);
    const t = trimClip(p, clipId, 'start', 0);
    expect(t.clips[0].srcIn).toBeGreaterThanOrEqual(0);
    expect(t.clips[0].start).toBeCloseTo(5);
  });

  it('moves clips and refuses wrong track kinds', () => {
    const { p, clipId } = withVideo(0);
    const audioTrack = p.tracks.find((t) => t.kind === 'audio')!;
    const m = moveClip(p, clipId, 3, audioTrack.id);
    expect(m.clips[0].start).toBe(3);
    expect(m.clips[0].trackId).toBe(p.clips[0].trackId);
  });

  it('deletes and duplicates clips', () => {
    const { p, clipId } = withVideo(0);
    const d = duplicateClip(p, clipId);
    expect(d.project.clips).toHaveLength(2);
    expect(d.project.clips[1].start).toBe(10);
    expect(deleteClip(d.project, clipId).clips).toHaveLength(1);
  });

  it('changes speed and keeps the source span', () => {
    const { p, clipId } = withVideo(0);
    const s = setClipSpeed(p, clipId, 2);
    expect(s.clips[0].duration).toBeCloseTo(5);
    expect(s.clips[0].speed).toBe(2);
    expect(setClipSpeed(p, clipId, 1000).clips[0].speed).toBe(100);
  });

  it('extracts audio into an audio clip and mutes the video', () => {
    const { p, clipId } = withVideo(0);
    const e = extractAudio(p, clipId);
    expect(e.clips.find((c) => c.id === clipId)!.muted).toBe(true);
    const audio = e.clips.find((c) => c.kind === 'audio')!;
    expect(audio.assetId).toBe(p.clips[0].assetId);
    expect(e.tracks.find((t) => t.id === audio.trackId)!.kind).toBe('audio');
  });

  it('inserts a freeze frame and ripples later clips', () => {
    const { p, clipId } = withVideo(0);
    const after = addTextClip(p, 6).project;
    const f = freezeFrame(after, clipId, 3, 2);
    const still = f.clips.find((c) => c.freezeAt !== undefined)!;
    expect(still.start).toBe(3);
    expect(still.duration).toBe(2);
    expect(still.srcIn).toBeCloseTo(3);
    const text = f.clips.find((c) => c.kind === 'text')!;
    expect(text.start).toBe(6);
    // a later clip on the same track ripples by the still's length
    const withNext = { ...p, clips: [...p.clips, makeClip({ trackId: p.clips[0].trackId, kind: 'video', name: 'n', start: 6, duration: 2, assetId: 'v1' })] };
    const g = freezeFrame(withNext, clipId, 3, 2);
    const next = g.clips.find((c) => c.name === 'n')!;
    expect(next.start).toBe(8);
  });

  it('replaces the asset and keeps transforms', () => {
    const { p, clipId } = withVideo(0);
    const with2 = { ...p, clips: p.clips.map((c) => ({ ...c, scale: 1.5 })) };
    const r = replaceAsset(with2, clipId, video('v9', 3));
    expect(r.clips[0].assetId).toBe('v9');
    expect(r.clips[0].duration).toBeCloseTo(3);
    expect(r.clips[0].scale).toBe(1.5);
  });

  it('adds a text clip on the text track', () => {
    const p = newProject('x');
    const r = addTextClip(p, 1);
    expect(r.project.clips[0].kind).toBe('text');
    expect(r.project.tracks.find((t) => t.id === r.project.clips[0].trackId)!.kind).toBe('text');
  });
});

describe('snapping and markers', () => {
  it('snaps to the nearest target within the threshold', () => {
    expect(snapTime(4.95, [0, 5, 9], 0.1)).toEqual({ t: 5, snapped: true });
    expect(snapTime(4.5, [0, 5, 9], 0.1)).toEqual({ t: 4.5, snapped: false });
  });
  it('toggles a marker on and off', () => {
    const p = newProject('x');
    const on = toggleMarker(p, 2);
    expect(on.markers).toEqual([2]);
    expect(toggleMarker(on, 2.05).markers).toEqual([]);
  });
});

describe('filters', () => {
  it('returns no css for none and scales with intensity', () => {
    expect(filterCss('none', 100)).toBe('');
    expect(filterCss('bw', 100)).toBe('grayscale(1.000)');
    expect(filterCss('bw', 0)).toBe('grayscale(0.000)');
  });
  it('combines filter and adjustments', () => {
    const c = makeClip({ trackId: 't', kind: 'video', name: 'v', start: 0, duration: 1, filter: 'bw', adjust: { brightness: 10, contrast: 0, saturation: -50 } });
    const css = clipFilterCss(c);
    expect(css).toContain('grayscale(1.000)');
    expect(css).toContain('brightness(1.100)');
    expect(css).toContain('saturate(0.500)');
  });
});
