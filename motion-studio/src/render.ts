// Frame renderer: draws a project at a given time onto a 2D canvas.
import { valueAt, clamp } from './animate';
import { shapePath } from './geometry';
import { peekMedia } from './media';
import { FONT_STACK } from './render-const';
import type { Layer, Project, TextData } from './types';

const measureCtx = document.createElement('canvas').getContext('2d')!;

/** Affine matrix of a layer for layer-local time lt (pivot aware). */
export function layerMatrix(l: Layer, lt: number): DOMMatrix {
  const x = valueAt(l, 'x', lt) + l.px;
  const y = valueAt(l, 'y', lt) + l.py;
  const s = valueAt(l, 'scale', lt);
  const r = valueAt(l, 'rotation', lt);
  return new DOMMatrix().translate(x, y).rotate(r).scale(s).translate(-l.px, -l.py);
}

export function textFont(t: TextData): string {
  return `${t.italic ? 'italic ' : ''}${t.bold ? '700 ' : '400 '}${t.size}px ${FONT_STACK}`;
}

export function measureText(t: TextData): { w: number; h: number; lines: string[] } {
  measureCtx.font = textFont(t);
  const lines = t.content.split('\n');
  let w = 0;
  for (const line of lines) w = Math.max(w, measureCtx.measureText(line).width);
  return { w: Math.max(w, 1), h: Math.max(lines.length * t.size * t.lineHeight, 1), lines };
}

/** Box size of a layer at local time lt. */
export function layerSize(l: Layer, lt: number): { w: number; h: number } {
  if (l.kind === 'text' && l.text) {
    const m = measureText(l.text);
    return { w: m.w, h: m.h };
  }
  return { w: valueAt(l, 'w', lt), h: valueAt(l, 'h', lt) };
}

function filterString(l: Layer, lt: number): string {
  const parts: string[] = [];
  const blur = valueAt(l, 'blur', lt);
  const br = valueAt(l, 'brightness', lt);
  const co = valueAt(l, 'contrast', lt);
  const sa = valueAt(l, 'saturate', lt);
  const hu = valueAt(l, 'hue', lt);
  if (blur > 0) parts.push(`blur(${blur.toFixed(2)}px)`);
  if (br !== 100) parts.push(`brightness(${br.toFixed(1)}%)`);
  if (co !== 100) parts.push(`contrast(${co.toFixed(1)}%)`);
  if (sa !== 100) parts.push(`saturate(${sa.toFixed(1)}%)`);
  if (hu !== 0) parts.push(`hue-rotate(${hu.toFixed(1)}deg)`);
  if (l.fx.grayscale) parts.push(`grayscale(${l.fx.grayscale}%)`);
  if (l.fx.sepia) parts.push(`sepia(${l.fx.sepia}%)`);
  if (l.fx.invert) parts.push(`invert(${l.fx.invert}%)`);
  return parts.length ? parts.join(' ') : 'none';
}

// Offscreen buffers for composition layers, one per nesting depth.
const temps = new Map<number, HTMLCanvasElement>();
function tempFor(depth: number, w: number, h: number): HTMLCanvasElement {
  let c = temps.get(depth);
  if (!c) { c = document.createElement('canvas'); temps.set(depth, c); }
  if (c.width !== w || c.height !== h) { c.width = w; c.height = h; }
  return c;
}

function applyShadow(ctx: CanvasRenderingContext2D, l: Layer) {
  const s = l.fx.shadow;
  if (!s.on) return;
  ctx.shadowColor = s.color;
  ctx.shadowBlur = s.blur;
  ctx.shadowOffsetX = s.x;
  ctx.shadowOffsetY = s.y;
}

function drawLayer(ctx: CanvasRenderingContext2D, l: Layer, parentT: number, depth: number) {
  if (!l.visible || l.kind === 'audio') return;
  const lt = parentT - l.start;
  if (lt < 0 || lt >= l.duration) return;
  const M = layerMatrix(l, lt);
  const op = clamp(valueAt(l, 'opacity', lt), 0, 1);
  const W = ctx.canvas.width, H = ctx.canvas.height;

  if (l.kind === 'comp') {
    // Render children into a buffer in composition space, then place it with the comp transform.
    const tmp = tempFor(depth, W, H);
    const tctx = tmp.getContext('2d')!;
    tctx.setTransform(1, 0, 0, 1, 0, 0);
    tctx.clearRect(0, 0, W, H);
    for (const child of l.children ?? []) drawLayer(tctx, child, lt, depth + 1);
    ctx.save();
    ctx.transform(M.a, M.b, M.c, M.d, M.e, M.f);
    ctx.globalAlpha *= op;
    ctx.globalCompositeOperation = (l.fx.blend || 'source-over') as GlobalCompositeOperation;
    ctx.filter = filterString(l, lt);
    applyShadow(ctx, l);
    ctx.drawImage(tmp, 0, 0);
    ctx.restore();
    return;
  }

  ctx.save();
  ctx.transform(M.a, M.b, M.c, M.d, M.e, M.f);
  ctx.globalAlpha *= op;
  ctx.globalCompositeOperation = (l.fx.blend || 'source-over') as GlobalCompositeOperation;
  ctx.filter = filterString(l, lt);
  applyShadow(ctx, l);
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';

  if (l.kind === 'shape' && l.shape) {
    const sh = l.shape;
    const { w, h } = layerSize(l, lt);
    const path = shapePath(sh.kind, w, h, sh.cornerRadius, sh.points, sh.closed);
    if (sh.fillOn && sh.kind !== 'line') {
      ctx.fillStyle = sh.fill;
      ctx.fill(path);
    }
    const sw = valueAt(l, 'strokeWidth', lt);
    if (sw > 0) {
      ctx.strokeStyle = sh.stroke;
      ctx.lineWidth = sw;
      ctx.stroke(path);
    }
  } else if (l.kind === 'text' && l.text) {
    const t = l.text;
    const m = measureText(t);
    ctx.font = textFont(t);
    ctx.direction = t.rtl ? 'rtl' : 'ltr';
    ctx.textBaseline = 'middle';
    ctx.textAlign = t.align === 'center' ? 'center' : t.align === 'left' ? 'left' : 'right';
    const sx = t.align === 'center' ? 0 : t.align === 'left' ? -m.w / 2 : m.w / 2;
    const lh = t.size * t.lineHeight;
    const sw = valueAt(l, 'strokeWidth', lt);
    m.lines.forEach((line, i) => {
      const y = -((m.lines.length - 1) * lh) / 2 + i * lh;
      if (sw > 0) {
        ctx.lineWidth = sw * 2;
        ctx.strokeStyle = t.strokeColor;
        ctx.strokeText(line, sx, y);
      }
      ctx.fillStyle = t.color;
      ctx.fillText(line, sx, y);
    });
  } else if ((l.kind === 'image' || l.kind === 'video') && l.media) {
    const entry = peekMedia(l.media.assetId);
    const { w, h } = layerSize(l, lt);
    if (entry && (entry.kind === 'image' || (entry.el as HTMLVideoElement).readyState >= 2)) {
      ctx.drawImage(entry.el as CanvasImageSource, -w / 2, -h / 2, w, h);
    } else {
      ctx.setLineDash([12, 8]);
      ctx.lineWidth = 3;
      ctx.strokeStyle = '#7c86a2';
      ctx.strokeRect(-w / 2, -h / 2, w, h);
      ctx.setLineDash([]);
    }
  }
  ctx.restore();
}

/** Draw the whole project at root time `time` (base transform must be identity). */
export function renderProject(ctx: CanvasRenderingContext2D, project: Project, time: number) {
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.globalAlpha = 1;
  ctx.globalCompositeOperation = 'source-over';
  ctx.filter = 'none';
  ctx.fillStyle = project.bg;
  ctx.fillRect(0, 0, project.width, project.height);
  for (const l of project.layers) drawLayer(ctx, l, time, 0);
}

/** Keep <video> elements in step with the timeline (play when playing, seek when scrubbing). */
export function syncMedia(layers: Layer[], parentT: number, playing: boolean, forceInactive = false) {
  for (const l of layers) {
    const lt = parentT - l.start;
    const active = !forceInactive && l.visible && lt >= 0 && lt < l.duration;
    if (l.kind === 'comp') { syncMedia(l.children ?? [], lt, playing, !active); continue; }
    if ((l.kind !== 'video' && l.kind !== 'audio') || !l.media) continue;
    const entry = peekMedia(l.media.assetId);
    if (!entry || entry.kind === 'image') continue;
    const el = entry.el as HTMLMediaElement;
    if (!active) { if (!el.paused) el.pause(); continue; }
    const target = l.media.inPoint + lt;
    el.volume = clamp(valueAt(l, 'volume', lt), 0, 1);
    el.muted = l.media.muted;
    if (playing) {
      if (el.paused) el.play().catch(() => undefined);
      if (Math.abs(el.currentTime - target) > 0.35 && !el.seeking) el.currentTime = target;
    } else {
      if (!el.paused) el.pause();
      if (Math.abs(el.currentTime - target) > 0.02 && !el.seeking) el.currentTime = target;
    }
  }
}

/** Ancestor transforms for a composition editing path (maps ctx space -> project space). */
export function ancestorMatrix(layers: Layer[], path: string[], time: number): { M: DOMMatrix; t: number } {
  let M = new DOMMatrix();
  let list = layers, t = time;
  for (const id of path) {
    const c = list.find((l) => l.id === id);
    if (!c) break;
    const lt = t - c.start;
    M = M.multiply(layerMatrix(c, lt));
    t = lt;
    list = c.children ?? [];
  }
  return { M, t };
}

/** Hit-test a point (in ctx space) against the list; returns the id of the topmost layer. */
export function hitTest(list: Layer[], px: number, py: number, parentT: number, tol = 4): string | null {
  for (let i = list.length - 1; i >= 0; i--) {
    const l = list[i];
    if (!l.visible || l.kind === 'audio') continue;
    const lt = parentT - l.start;
    if (lt < 0 || lt >= l.duration) continue;
    const q = layerMatrix(l, lt).inverse().transformPoint(new DOMPoint(px, py));
    if (l.kind === 'comp') {
      if (hitTest(l.children ?? [], q.x, q.y, lt, tol)) return l.id;
      continue;
    }
    const { w, h } = layerSize(l, lt);
    if (Math.abs(q.x) <= w / 2 + tol && Math.abs(q.y) <= h / 2 + tol) return l.id;
  }
  return null;
}
