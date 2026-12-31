// Faster-than-real-time export: frames are rendered one by one and encoded with WebCodecs,
// audio is rendered offline and encoded with AAC, then muxed into an MP4 file.
import { Muxer, ArrayBufferTarget } from 'mp4-muxer';
import { getState, setState } from './store';
import { renderProject } from './render';
import { valueAt, clamp } from './animate';
import { getAssetBlob, forEachMedia, peekMedia } from './media';
import type { Layer, Project } from './types';

const SR = 48000;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const G = globalThis as any;

export function canOfflineExport(): boolean {
  return typeof G.VideoEncoder !== 'undefined' && typeof G.AudioEncoder !== 'undefined'
    && typeof G.VideoFrame !== 'undefined' && typeof G.AudioData !== 'undefined'
    && typeof G.OfflineAudioContext !== 'undefined';
}

type AudioUse = { layer: Layer; abs: number };

/** Every audible clip (audio layers and video sound) with its absolute start on the timeline. */
function collectAudio(layers: Layer[], parentAbs: number, out: AudioUse[]) {
  for (const l of layers) {
    if (!l.visible) continue;
    const abs = parentAbs + l.start;
    if (l.kind === 'comp') { collectAudio(l.children ?? [], abs, out); continue; }
    if ((l.kind === 'audio' || l.kind === 'video') && l.media && !l.media.muted) out.push({ layer: l, abs });
  }
  return out;
}

/** Mix all audio clips into one stereo buffer (uses keyframed volume). */
async function renderAudio(project: Project): Promise<AudioBuffer | null> {
  const frames = Math.max(1, Math.ceil(project.duration * SR));
  const ctx = new G.OfflineAudioContext(2, frames, SR) as OfflineAudioContext;
  let any = false;
  for (const { layer, abs } of collectAudio(project.layers, 0, [])) {
    const m = layer.media!;
    const blob = await getAssetBlob(m.assetId);
    if (!blob) continue;
    let buf: AudioBuffer;
    try { buf = await ctx.decodeAudioData(await blob.arrayBuffer()); } catch { continue; }
    const len = Math.min(layer.duration, buf.duration - m.inPoint, project.duration - abs);
    if (len <= 0) continue;
    const src = ctx.createBufferSource();
    src.buffer = buf;
    const gain = ctx.createGain();
    src.connect(gain);
    gain.connect(ctx.destination);
    gain.gain.setValueAtTime(clamp(valueAt(layer, 'volume', 0), 0, 1), 0);
    for (const k of layer.keys.volume ?? []) {
      gain.gain.linearRampToValueAtTime(clamp(k.v, 0, 1), abs + k.t);
    }
    src.start(abs, m.inPoint, len);
    any = true;
  }
  if (!any) return null;
  return ctx.startRendering();
}

/** Make sure each <video> shows the frame for time t before it is drawn. */
async function seekVideos(layers: Layer[], parentT: number, forceInactive = false) {
  for (const l of layers) {
    const lt = parentT - l.start;
    const active = !forceInactive && l.visible && lt >= 0 && lt < l.duration;
    if (l.kind === 'comp') { await seekVideos(l.children ?? [], lt, !active); continue; }
    if (l.kind !== 'video' || !l.media || !active) continue;
    const entry = peekMedia(l.media.assetId);
    if (!entry || entry.kind !== 'video') continue;
    const el = entry.el as HTMLVideoElement;
    const target = l.media.inPoint + lt;
    if (Math.abs(el.currentTime - target) < 0.0005) continue;
    await new Promise<void>((resolve) => {
      let done = false;
      const finish = () => { if (!done) { done = true; el.removeEventListener('seeked', finish); resolve(); } };
      el.addEventListener('seeked', finish);
      setTimeout(finish, 2500);
      el.currentTime = target;
    });
  }
}

export async function exportOffline(): Promise<Blob> {
  const project = getState().project;
  if (project.width % 2 || project.height % 2) throw new Error('odd size');
  const fps = project.fps;
  const frames = Math.max(1, Math.round(project.duration * fps));

  setState({ exporting: true, playing: false, exportProgress: 0 });
  forEachMedia((_, e) => { if (e.kind !== 'image') (e.el as HTMLMediaElement).pause(); });

  const canvas = document.createElement('canvas');
  canvas.width = project.width;
  canvas.height = project.height;
  const ctx = canvas.getContext('2d')!;

  const target = new ArrayBufferTarget();
  const muxer = new Muxer({
    target,
    video: { codec: 'avc', width: project.width, height: project.height },
    audio: { codec: 'aac', numberOfChannels: 2, sampleRate: SR },
    fastStart: 'in-memory',
  });

  let encErr: Error | null = null;
  const vcfg = { codec: 'avc1.640028', width: project.width, height: project.height, bitrate: 8_000_000, framerate: fps };
  const vsup = await G.VideoEncoder.isConfigSupported(vcfg);
  if (!vsup.supported) { setState({ exporting: false }); throw new Error('video codec unsupported'); }
  const ve = new G.VideoEncoder({
    output: (c: unknown, m: unknown) => muxer.addVideoChunk(c as never, m as never),
    error: (e: Error) => { encErr = e; },
  });
  ve.configure(vcfg);

  try {
    for (let i = 0; i < frames; i++) {
      const t = i / fps;
      await seekVideos(project.layers, t);
      renderProject(ctx, project, t);
      const frame = new G.VideoFrame(canvas, { timestamp: Math.round((i * 1e6) / fps), duration: Math.round(1e6 / fps) });
      ve.encode(frame, { keyFrame: i % (fps * 2) === 0 });
      frame.close();
      while (ve.encodeQueueSize > 8) await new Promise((r) => setTimeout(r, 4));
      if (encErr) throw encErr;
      if (i % 4 === 0) setState({ exportProgress: (i / frames) * 0.9 });
    }
    await ve.flush();

    const audio = await renderAudio(project);
    if (audio) {
      const aenc = new G.AudioEncoder({
        output: (c: unknown, m: unknown) => muxer.addAudioChunk(c as never, m as never),
        error: (e: Error) => { encErr = e; },
      });
      aenc.configure({ codec: 'mp4a.40.2', sampleRate: SR, numberOfChannels: 2, bitrate: 192_000 });
      const L = audio.getChannelData(0), R = audio.getChannelData(1);
      const chunk = 4096;
      for (let off = 0; off < L.length; off += chunk) {
        const n = Math.min(chunk, L.length - off);
        const data = new Float32Array(n * 2);
        data.set(L.subarray(off, off + n), 0);
        data.set(R.subarray(off, off + n), n);
        const ad = new G.AudioData({ format: 'f32-planar', sampleRate: SR, numberOfFrames: n, numberOfChannels: 2, timestamp: Math.round((off * 1e6) / SR), data });
        aenc.encode(ad);
        ad.close();
        while (aenc.encodeQueueSize > 8) await new Promise((r) => setTimeout(r, 4));
        if (encErr) throw encErr;
      }
      await aenc.flush();
      aenc.close();
    }
    setState({ exportProgress: 0.97 });
    muxer.finalize();
    return new Blob([target.buffer], { type: 'video/mp4' });
  } finally {
    if (ve.state !== 'closed') ve.close();
    setState({ exporting: false, exportProgress: 1 });
  }
}
