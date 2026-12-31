// Frame renderer shared by the preview and the exporter. Draws the timeline at a given time
// onto any 2D canvas and keeps media elements in sync with the playhead.
import { clipEnd, clipFilterCss, findAsset } from './model';
import { mediaUrl } from './media';
import type { Clip, Project, Track } from './types';

type MediaEl = HTMLVideoElement | HTMLAudioElement;

interface Entry {
  clipId: string;
  assetId: string;
  el: MediaEl;
  node?: { src: MediaElementAudioSourceNode; gain: GainNode };
}

const FONT = '"Noto Naskh Arabic", "Noto Sans Arabic", "Segoe UI", Tahoma, Roboto, sans-serif';

export class Renderer {
  project: Project | null = null;
  onFrame: () => void = () => {};
  private entries = new Map<string, Entry>();
  private pending = new Set<string>();
  private images = new Map<string, HTMLImageElement>();
  private imagePending = new Set<string>();
  private ctx: AudioContext | null = null;
  private bus: GainNode | null = null;
  private speaker: GainNode | null = null;
  private exportDest: MediaStreamAudioDestinationNode | null = null;
  private exporting = false;

  setExporting(v: boolean): void {
    this.exporting = v;
  }

  // ---- audio graph -----------------------------------------------------------

  /** Must be called from a user gesture (play or export tap) so the browser allows audio. */
  initAudio(): void {
    if (!this.ctx) {
      const Ctor = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!Ctor) return;
      this.ctx = new Ctor();
      this.bus = this.ctx.createGain();
      this.speaker = this.ctx.createGain();
      this.bus.connect(this.speaker);
      this.speaker.connect(this.ctx.destination);
    }
    void this.ctx.resume();
  }

  private ensureNode(e: Entry): void {
    if (!this.ctx || !this.bus || e.node) return;
    try {
      const src = this.ctx.createMediaElementSource(e.el);
      const gain = this.ctx.createGain();
      src.connect(gain);
      gain.connect(this.bus);
      e.node = { src, gain };
    } catch {
      // Some WebViews refuse a second source for the same element; the clip stays silent.
    }
  }

  /** Starts routing program audio into a MediaStream for recording. Returns the audio track. */
  beginExportAudio(): MediaStreamTrack | null {
    if (!this.ctx || !this.bus || !this.speaker) return null;
    this.exportDest = this.ctx.createMediaStreamDestination();
    this.bus.connect(this.exportDest);
    this.speaker.gain.value = 0;
    return this.exportDest.stream.getAudioTracks()[0] ?? null;
  }

  endExportAudio(): void {
    if (this.bus && this.exportDest) {
      try {
        this.bus.disconnect(this.exportDest);
      } catch {
        // already disconnected
      }
    }
    this.exportDest = null;
    if (this.speaker) this.speaker.gain.value = 1;
  }

  // ---- project and media lifecycle --------------------------------------------

  setProject(p: Project | null): void {
    this.project = p;
    if (!p) {
      this.destroyAll();
      return;
    }
    const alive = new Set(p.clips.map((c) => c.id));
    for (const [id, e] of this.entries) {
      if (!alive.has(id) || (p.clips.find((c) => c.id === id)?.assetId ?? '') !== e.assetId) this.destroy(id);
    }
    for (const c of p.clips) this.ensureSource(c);
    for (const a of p.assets) if (a.kind === 'image') this.ensureImage(p.id, a.id);
    this.notify();
  }

  /** Requests a redraw of the preview unless an export is driving the renderer. */
  private notify(): void {
    if (!this.exporting) this.onFrame();
  }

  private destroyAll(): void {
    for (const id of [...this.entries.keys()]) this.destroy(id);
    this.images.clear();
  }

  private destroy(clipId: string): void {
    const e = this.entries.get(clipId);
    if (!e) return;
    e.el.pause();
    e.el.removeAttribute('src');
    e.el.load();
    try {
      e.node?.gain.disconnect();
      e.node?.src.disconnect();
    } catch {
      // ignore
    }
    this.entries.delete(clipId);
  }

  private ensureSource(c: Clip): void {
    const p = this.project;
    if (!p || c.kind === 'text' || !c.assetId) return;
    if (c.kind === 'image') return;
    const asset = findAsset(p, c.assetId);
    if (!asset) return;
    if (this.entries.has(c.id) || this.pending.has(c.id)) return;
    this.pending.add(c.id);
    const projectId = p.id;
    const assetId = c.assetId;
    mediaUrl(projectId, assetId).then((url) => {
      this.pending.delete(c.id);
      if (!url || this.project?.id !== projectId) return;
      const el = document.createElement(c.kind === 'audio' ? 'audio' : 'video') as MediaEl;
      el.preload = 'auto';
      el.setAttribute('playsinline', '');
      (el as HTMLMediaElement & { preservesPitch?: boolean }).preservesPitch = true;
      el.addEventListener('seeked', () => this.notify());
      el.addEventListener('loadeddata', () => this.notify());
      el.src = url;
      const e: Entry = { clipId: c.id, assetId, el };
      this.entries.set(c.id, e);
      this.ensureNode(e);
      this.notify();
    });
  }

  private ensureImage(projectId: string, assetId: string): void {
    if (this.images.has(assetId) || this.imagePending.has(assetId)) return;
    this.imagePending.add(assetId);
    mediaUrl(projectId, assetId).then((url) => {
      if (!url) {
        this.imagePending.delete(assetId);
        return;
      }
      const img = new Image();
      img.onload = () => {
        this.imagePending.delete(assetId);
        this.images.set(assetId, img);
        this.notify();
      };
      img.onerror = () => this.imagePending.delete(assetId);
      img.src = url;
    });
  }

  /** Waits (bounded) until the media active at `t` has decoded a frame. Used before export starts. */
  async waitReady(t: number, timeoutMs = 4000): Promise<void> {
    const p = this.project;
    if (!p) return;
    const active = p.clips.filter((c) => c.start <= t && t < clipEnd(c) && c.kind !== 'text');
    const started = performance.now();
    for (const c of active) if (c.kind === 'image') this.ensureImage(p.id, c.assetId ?? '');
    while (performance.now() - started < timeoutMs) {
      const ready = active.every((c) => {
        if (c.kind === 'image') return !c.assetId || this.images.has(c.assetId);
        const e = this.entries.get(c.id);
        return !!e && e.el.readyState >= 2;
      });
      if (ready) return;
      await new Promise((r) => setTimeout(r, 30));
    }
  }

  // ---- drawing -------------------------------------------------------------------

  /** Draws the program at time `t`. `playing` lets media run; otherwise media is held and seeked. */
  render(ctx: CanvasRenderingContext2D, W: number, H: number, t: number, playing: boolean): void {
    const p = this.project;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalAlpha = 1;
    ctx.filter = 'none';
    if (!p) {
      ctx.fillStyle = '#000';
      ctx.fillRect(0, 0, W, H);
      return;
    }
    if (this.ctx && this.bus) this.syncAudioNodes();

    const trackOf = new Map<string, Track>(p.tracks.map((tr) => [tr.id, tr]));
    const active = p.clips.filter((c) => c.start <= t && t < clipEnd(c));
    const activeIds = new Set(active.map((c) => c.id));

    // Sync every media element; keep the ones not active paused.
    for (const c of active) {
      const e = this.entries.get(c.id);
      const track = trackOf.get(c.trackId);
      if (!e || !track) continue;
      const audible = !c.muted && !track.muted && c.volume > 0;
      this.sync(c, e, t, playing, audible);
    }
    for (const [id, e] of this.entries) if (!activeIds.has(id) && !e.el.paused) e.el.pause();

    this.drawBackground(ctx, W, H, t, p, active);

    for (const track of p.tracks) {
      if (track.hidden || track.kind === 'audio') continue;
      for (const c of active) {
        if (c.trackId !== track.id) continue;
        if (c.kind === 'text') this.drawText(ctx, W, H, c, t);
        else if (c.kind !== 'audio') this.drawMedia(ctx, W, H, c, t);
      }
    }
    ctx.globalAlpha = 1;
    ctx.filter = 'none';
  }

  private sync(c: Clip, e: Entry, t: number, playing: boolean, audible: boolean): void {
    const el = e.el;
    const target = c.freezeAt !== undefined ? c.freezeAt : Math.max(0, c.srcIn + (t - c.start) * c.speed);
    el.playbackRate = Math.min(16, Math.max(0.0625, c.speed));
    const drift = Math.abs(el.currentTime - target);
    if (playing && c.freezeAt === undefined) {
      if (el.paused) void el.play().catch(() => {});
      if (drift > 0.4 && !el.seeking && el.readyState > 0) el.currentTime = target;
    } else {
      if (!el.paused) el.pause();
      if (drift > 0.02 && !el.seeking && el.readyState > 0) el.currentTime = target;
    }
    if (e.node) e.node.gain.gain.value = audible ? c.volume : 0;
  }

  private syncAudioNodes(): void {
    for (const e of this.entries.values()) this.ensureNode(e);
  }

  private fade(c: Clip, t: number): number {
    let f = 1;
    if (c.fadeIn > 0) f = Math.min(f, Math.max(0, (t - c.start) / c.fadeIn));
    if (c.fadeOut > 0) f = Math.min(f, Math.max(0, (clipEnd(c) - t) / c.fadeOut));
    return f;
  }

  private transform(ctx: CanvasRenderingContext2D, W: number, H: number, c: Clip): void {
    ctx.translate(W / 2 + (c.x / 100) * W, H / 2 + (c.y / 100) * H);
    ctx.rotate((c.rotation * Math.PI) / 180);
    ctx.scale(c.flipH ? -c.scale : c.scale, c.flipV ? -c.scale : c.scale);
  }

  private drawMedia(ctx: CanvasRenderingContext2D, W: number, H: number, c: Clip, t: number): void {
    const p = this.project;
    if (!p) return;
    let src: CanvasImageSource | null = null;
    let sw = 0;
    let sh = 0;
    if (c.kind === 'image') {
      const img = c.assetId ? this.images.get(c.assetId) : undefined;
      if (!img) return;
      src = img;
      sw = img.naturalWidth;
      sh = img.naturalHeight;
    } else {
      const e = this.entries.get(c.id);
      if (!e || e.el.readyState < 2 || !(e.el instanceof HTMLVideoElement) || !e.el.videoWidth) return;
      src = e.el;
      sw = e.el.videoWidth;
      sh = e.el.videoHeight;
    }
    if (!sw || !sh) return;
    const cr = c.crop;
    const cx = (cr.left / 100) * sw;
    const cy = (cr.top / 100) * sh;
    const cw = sw * (1 - (cr.left + cr.right) / 100);
    const ch = sh * (1 - (cr.top + cr.bottom) / 100);
    if (cw <= 0 || ch <= 0) return;
    const quarterTurn = Math.abs(Math.round(c.rotation / 90)) % 2 === 1;
    const fitW = quarterTurn ? ch : cw;
    const fitH = quarterTurn ? cw : ch;
    const fit = Math.min(W / fitW, H / fitH);
    const dw = cw * fit;
    const dh = ch * fit;

    ctx.save();
    ctx.globalAlpha = c.opacity * this.fade(c, t);
    ctx.filter = clipFilterCss(c) || 'none';
    this.transform(ctx, W, H, c);
    ctx.drawImage(src, cx, cy, cw, ch, -dw / 2, -dh / 2, dw, dh);
    ctx.restore();
  }

  private drawText(ctx: CanvasRenderingContext2D, W: number, H: number, c: Clip, t: number): void {
    const style = c.text;
    if (!style) return;
    const px = Math.max(8, (style.size / 100) * H);
    ctx.font = `${style.bold ? 'bold ' : ''}${px}px ${FONT}`;
    ctx.textBaseline = 'middle';
    const lines = (style.content || ' ').split('\n');
    const lineH = px * 1.2;
    const blockW = Math.max(...lines.map((l) => ctx.measureText(l).width), 1);
    const blockH = lineH * lines.length;
    const pad = px * 0.3;

    ctx.save();
    ctx.globalAlpha = c.opacity * this.fade(c, t);
    this.transform(ctx, W, H, c);
    if (style.bg) {
      ctx.fillStyle = style.bg;
      ctx.beginPath();
      ctx.roundRect(-blockW / 2 - pad, -blockH / 2 - pad / 2, blockW + pad * 2, blockH + pad, px * 0.25);
      ctx.fill();
    }
    ctx.fillStyle = style.color;
    ctx.textAlign = 'center';
    lines.forEach((line, i) => {
      const y = -blockH / 2 + lineH * (i + 0.5);
      const lw = ctx.measureText(line).width;
      const x = style.align === 'start' ? -blockW / 2 + lw / 2 : style.align === 'end' ? blockW / 2 - lw / 2 : 0;
      ctx.fillText(line, x, y);
    });
    ctx.restore();
  }

  private drawBackground(ctx: CanvasRenderingContext2D, W: number, H: number, t: number, p: Project, active: Clip[]): void {
    ctx.fillStyle = p.bg.color || '#000';
    ctx.fillRect(0, 0, W, H);
    if (p.bg.mode === 'image' && p.bg.assetId) {
      const img = this.images.get(p.bg.assetId);
      if (img) this.cover(ctx, img, W, H);
      return;
    }
    if (p.bg.mode === 'blur') {
      const mainTrack = p.tracks.find((tr) => tr.kind === 'main');
      const c = active.find((x) => x.trackId === mainTrack?.id && x.kind !== 'audio' && x.kind !== 'text');
      if (!c) return;
      let src: CanvasImageSource | null = null;
      if (c.kind === 'image' && c.assetId) src = this.images.get(c.assetId) ?? null;
      else {
        const e = this.entries.get(c.id);
        if (e && e.el instanceof HTMLVideoElement && e.el.readyState >= 2) src = e.el;
      }
      if (!src) return;
      ctx.save();
      ctx.filter = `blur(${Math.round(W / 18)}px)`;
      this.cover(ctx, src, W, H);
      ctx.restore();
      ctx.fillStyle = 'rgba(0,0,0,0.25)';
      ctx.fillRect(0, 0, W, H);
    }
    void t;
  }

  private cover(ctx: CanvasRenderingContext2D, src: CanvasImageSource, W: number, H: number): void {
    const { w: sw, h: sh } = dims(src);
    if (!sw || !sh) return;
    const s = Math.max(W / sw, H / sh);
    const dw = sw * s;
    const dh = sh * s;
    ctx.drawImage(src, (W - dw) / 2, (H - dh) / 2, dw, dh);
  }
}

function dims(src: CanvasImageSource): { w: number; h: number } {
  if (src instanceof HTMLVideoElement) return { w: src.videoWidth, h: src.videoHeight };
  if (src instanceof HTMLImageElement) return { w: src.naturalWidth, h: src.naturalHeight };
  return { w: 0, h: 0 };
}

export const renderer = new Renderer();
