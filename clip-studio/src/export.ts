// Real-time export: the program is played once through the shared renderer while MediaRecorder
// captures the canvas and the mixed audio. Output has no watermark. Runs in the foreground.
import { canvasSize, projectDuration } from './model';
import { renderer } from './player';
import type { Project } from './types';

export type Quality = 'low' | 'medium' | 'high';

export interface ExportOptions {
  resolution: number; // short side in px
  fps: 24 | 30 | 60;
  quality: Quality;
}

export interface ExportResult {
  blob: Blob;
  mime: string;
  ext: 'mp4' | 'webm';
  width: number;
  height: number;
  seconds: number;
}

const BITS_PER_PIXEL: Record<Quality, number> = { low: 0.07, medium: 0.12, high: 0.2 };

export function pickRecorderMime(): string | null {
  if (typeof MediaRecorder === 'undefined') return null;
  const candidates = [
    'video/mp4;codecs=avc1.42E01E,mp4a.40.2',
    'video/mp4',
    'video/webm;codecs=vp9,opus',
    'video/webm;codecs=vp8,opus',
    'video/webm',
  ];
  return candidates.find((m) => MediaRecorder.isTypeSupported(m)) ?? null;
}

export function exportSupported(): boolean {
  return pickRecorderMime() !== null && typeof HTMLCanvasElement.prototype.captureStream === 'function';
}

export function exportSize(p: Project, resolution: number): { w: number; h: number } {
  const mainTrack = p.tracks.find((t) => t.kind === 'main');
  const first = p.clips.find((c) => c.trackId === mainTrack?.id && c.assetId);
  const asset = p.assets.find((a) => a.id === first?.assetId);
  return canvasSize(p.aspect, resolution, asset ? { width: asset.width, height: asset.height } : undefined);
}

/**
 * Must be called directly from a click handler: it starts audio, which browsers only allow after a
 * user gesture. `cancel` is checked every frame; stopping early still returns the recorded part.
 */
export async function runExport(
  project: Project,
  opts: ExportOptions,
  control: { cancelled: boolean },
  onProgress: (fraction: number) => void,
): Promise<ExportResult> {
  const duration = projectDuration(project);
  if (duration <= 0) throw new Error('empty');
  const mime = pickRecorderMime();
  if (!mime) throw new Error('unsupported');

  const { w, h } = exportSize(project, opts.resolution);
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('canvas');

  renderer.initAudio();
  renderer.setExporting(true);
  const stream = canvas.captureStream(opts.fps);
  const audioTrack = renderer.beginExportAudio();
  if (audioTrack) stream.addTrack(audioTrack);

  const chunks: Blob[] = [];
  const bitrate = Math.round(w * h * opts.fps * BITS_PER_PIXEL[opts.quality]);
  const rec = new MediaRecorder(stream, { mimeType: mime, videoBitsPerSecond: bitrate, audioBitsPerSecond: 128000 });
  rec.ondataavailable = (e) => {
    if (e.data && e.data.size > 0) chunks.push(e.data);
  };
  const stopped = new Promise<void>((resolve, reject) => {
    rec.onstop = () => resolve();
    rec.onerror = () => reject(new Error('recorder'));
  });

  try {
    renderer.setProject(project);
    renderer.render(ctx, w, h, 0, false);
    await renderer.waitReady(0);

    rec.start(1000);
    const start = performance.now();
    const frameMs = 1000 / opts.fps;
    let lastDrawn = -Infinity;
    await new Promise<void>((resolve) => {
      const step = () => {
        if (control.cancelled) return resolve();
        const elapsed = (performance.now() - start) / 1000;
        if (elapsed >= duration) return resolve();
        if (elapsed * 1000 - lastDrawn >= frameMs) {
          lastDrawn = elapsed * 1000;
          renderer.render(ctx, w, h, elapsed, true);
          onProgress(Math.min(1, elapsed / duration));
        }
        requestAnimationFrame(step);
      };
      step();
    });
    if (rec.state !== 'inactive') rec.stop();
    await stopped;
  } finally {
    renderer.setExporting(false);
    renderer.endExportAudio();
    stream.getTracks().forEach((t) => t.stop());
    renderer.render(ctx, w, h, 0, false);
  }

  const blob = new Blob(chunks, { type: mime.split(';')[0] });
  if (blob.size === 0) throw new Error('empty-output');
  return {
    blob,
    mime: mime.split(';')[0],
    ext: mime.startsWith('video/mp4') ? 'mp4' : 'webm',
    width: w,
    height: h,
    seconds: duration,
  };
}

export function downloadBlob(blob: Blob, name: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 4000);
}

/** Opens the system share sheet (lets the user pick TikTok, Instagram, WhatsApp, etc.). */
export async function shareBlob(blob: Blob, name: string, mime: string): Promise<boolean> {
  const file = new File([blob], name, { type: mime });
  const nav = navigator as Navigator & { canShare?: (d: ShareData) => boolean };
  if (nav.share && nav.canShare && nav.canShare({ files: [file] })) {
    try {
      await nav.share({ files: [file], title: name });
      return true;
    } catch {
      return false;
    }
  }
  return false;
}
