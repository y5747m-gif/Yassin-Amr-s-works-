// Video export (real-time capture of the preview canvas + mixed audio) and still frames.
import { getState, setState, subscribe } from './store';
import { mixStream, ensureAudio } from './media';
import { renderProject } from './render';
import type { Project } from './types';

let previewCanvas: HTMLCanvasElement | null = null;
export function registerPreviewCanvas(c: HTMLCanvasElement | null) { previewCanvas = c; }

function pickMime(): string {
  const options = [
    'video/mp4;codecs=avc1.42E01E,mp4a.40.2',
    'video/mp4',
    'video/webm;codecs=vp9,opus',
    'video/webm;codecs=vp8,opus',
    'video/webm',
  ];
  return options.find((m) => typeof MediaRecorder !== 'undefined' && MediaRecorder.isTypeSupported(m)) ?? '';
}

export function exportMimeLabel(): string {
  const m = pickMime();
  return m.startsWith('video/mp4') ? 'MP4' : m ? 'WebM' : '—';
}

/** Records the playback from 0 to the end. Resolves with the video file. */
export async function exportVideo(): Promise<Blob> {
  const canvas = previewCanvas;
  if (!canvas) throw new Error('no canvas');
  const ac = ensureAudio();
  if (ac) await ac.resume().catch(() => undefined);
  const project = getState().project;
  const stream = canvas.captureStream(project.fps);
  const tracks: MediaStreamTrack[] = [...stream.getVideoTracks()];
  const mix = mixStream();
  if (mix) tracks.push(...mix.getAudioTracks());
  const mime = pickMime();
  const rec = new MediaRecorder(new MediaStream(tracks), {
    mimeType: mime || undefined,
    videoBitsPerSecond: 8_000_000,
  });
  const chunks: Blob[] = [];
  rec.ondataavailable = (e) => { if (e.data.size) chunks.push(e.data); };
  const stopped = new Promise<void>((res) => { rec.onstop = () => res(); });

  const prev = { loop: getState().loop };
  setState({ exporting: true, time: 0, playing: true, loop: false, selection: [] });
  rec.start(500);

  await new Promise<void>((resolve) => {
    const check = () => {
      if (!getState().playing) { unsub(); resolve(); }
    };
    const unsub = subscribe(check);
    check();
  });
  await new Promise((r) => setTimeout(r, 250));
  rec.stop();
  await stopped;
  stream.getTracks().forEach((t) => { if (t.kind === 'video') t.stop(); });
  setState({ exporting: false, loop: prev.loop, playing: false });
  return new Blob(chunks, { type: (mime.split(';')[0] || 'video/webm') });
}

/** Render one frame at time t as a PNG. */
export function renderStill(project: Project, t: number): Promise<Blob> {
  const c = document.createElement('canvas');
  c.width = project.width;
  c.height = project.height;
  renderProject(c.getContext('2d')!, project, t);
  return new Promise((res, rej) => c.toBlob((b) => (b ? res(b) : rej(new Error('png'))), 'image/png'));
}
