// Factories and tree helpers for layers / projects.
import type { Fx, Layer, LayerKind, Project, ShapeKind, PathPoint, Keyframe, AnimProp } from './types';
import { FONT_STACK } from './render-const';

export const uid = (): string =>
  Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-5);

export function defaultFx(): Fx {
  return {
    blur: 0, brightness: 100, contrast: 100, saturate: 100, hue: 0,
    grayscale: 0, sepia: 0, invert: 0, blend: 'source-over',
    shadow: { on: false, x: 12, y: 12, blur: 24, color: '#000000' },
  };
}

export function makeLayer(kind: LayerKind, name: string, over: Partial<Layer> = {}): Layer {
  return {
    id: uid(), name, kind, visible: true, locked: false,
    start: 0, duration: 5,
    x: 960, y: 540, w: 400, h: 400, scale: 1, rotation: 0, opacity: 1,
    px: 0, py: 0, keys: {}, fx: defaultFx(),
    ...over,
  };
}

export function makeProject(name: string, width = 1920, height = 1080): Project {
  return {
    id: uid(), name, width, height, fps: 30, duration: 10, bg: '#0e1117',
    layers: [], updatedAt: Date.now(),
  };
}

export function makeShape(p: Project, kind: ShapeKind, fill = '#6c5cff'): Layer {
  const s = Math.round(Math.min(p.width, p.height) * 0.35);
  const isLine = kind === 'line';
  return makeLayer('shape', kind, {
    x: p.width / 2, y: p.height / 2,
    w: isLine ? Math.round(p.width * 0.4) : s,
    h: isLine ? 12 : s,
    shape: {
      kind, fill, fillOn: !isLine, stroke: '#ffffff', strokeWidth: isLine ? 12 : 0,
      closed: true, cornerRadius: 0, points: [],
    },
  });
}

export function makeText(p: Project, content: string): Layer {
  const rtl = /[\u0600-\u06FF]/.test(content);
  return makeLayer('text', content.split('\n')[0].slice(0, 24) || 'Text', {
    x: p.width / 2, y: p.height / 2, w: 0, h: 0,
    text: {
      content, font: FONT_STACK, size: Math.round(p.height * 0.1), color: '#ffffff',
      bold: true, italic: false, align: 'center', strokeColor: '#000000', strokeWidth: 0,
      rtl, lineHeight: 1.2,
    },
  });
}

export function makeAudio(p: Project, assetId: string, duration: number, name: string): Layer {
  return makeLayer('audio', name, {
    x: p.width / 2, y: p.height / 2, w: 0, h: 0,
    duration: Math.max(0.5, Math.min(duration || 5, 3600)),
    media: { assetId, inPoint: 0, natW: 0, natH: 0, muted: false, volume: 1 },
  });
}

export function makeMedia(
  p: Project, kind: 'image' | 'video', assetId: string,
  natW: number, natH: number, duration: number, name: string,
): Layer {
  const k = Math.min((p.width * 0.8) / natW, (p.height * 0.8) / natH, 1);
  return makeLayer(kind, name, {
    x: p.width / 2, y: p.height / 2,
    w: Math.round(natW * k), h: Math.round(natH * k),
    duration: kind === 'video' ? Math.max(0.5, Math.min(duration || 5, 600)) : 5,
    media: { assetId, inPoint: 0, natW, natH, muted: false, volume: 1 },
  });
}

/** Deep copy with fresh ids (used by duplicate / templates / paste). */
export function cloneTree(l: Layer): Layer {
  const keys: Layer['keys'] = {};
  (Object.keys(l.keys) as AnimProp[]).forEach((k) => {
    keys[k] = (l.keys[k] ?? []).map((kf: Keyframe) => ({ ...kf }));
  });
  return {
    ...l,
    id: uid(),
    keys,
    fx: { ...l.fx, shadow: { ...l.fx.shadow } },
    shape: l.shape ? { ...l.shape, points: l.shape.points.map((p: PathPoint) => ({ ...p })) } : undefined,
    text: l.text ? { ...l.text } : undefined,
    media: l.media ? { ...l.media } : undefined,
    children: l.children?.map(cloneTree),
  };
}

export function findLayer(layers: Layer[], id: string): Layer | undefined {
  for (const l of layers) {
    if (l.id === id) return l;
    if (l.children) {
      const f = findLayer(l.children, id);
      if (f) return f;
    }
  }
  return undefined;
}

/** Immutably update one layer anywhere in the tree. */
export function updateTree(layers: Layer[], id: string, fn: (l: Layer) => Layer): Layer[] {
  let changed = false;
  const out = layers.map((l) => {
    if (l.id === id) { changed = true; return fn(l); }
    if (l.children) {
      const ch = updateTree(l.children, id, fn);
      if (ch !== l.children) { changed = true; return { ...l, children: ch }; }
    }
    return l;
  });
  return changed ? out : layers;
}

/** Replace the list found at `path` (a chain of composition ids). */
export function mapCtx(layers: Layer[], path: string[], fn: (list: Layer[]) => Layer[]): Layer[] {
  if (path.length === 0) return fn(layers);
  const [head, ...rest] = path;
  return layers.map((l) =>
    l.id === head && l.children ? { ...l, children: mapCtx(l.children, rest, fn) } : l,
  );
}

export function ctxList(layers: Layer[], path: string[]): Layer[] {
  let list = layers;
  for (const id of path) {
    const c = list.find((l) => l.id === id);
    if (!c || !c.children) return [];
    list = c.children;
  }
  return list;
}

/** Sum of composition start offsets along the path: ctx time = root time - offset. */
export function ctxOffset(layers: Layer[], path: string[]): number {
  let list = layers, off = 0;
  for (const id of path) {
    const c = list.find((l) => l.id === id);
    if (!c || !c.children) break;
    off += c.start;
    list = c.children;
  }
  return off;
}

export function collectAssets(layers: Layer[], out: Set<string> = new Set()): Set<string> {
  for (const l of layers) {
    if (l.media) out.add(l.media.assetId);
    if (l.children) collectAssets(l.children, out);
  }
  return out;
}

export function starterProject(): Project {
  const p = makeProject('Kinetiq intro', 1920, 1080);
  p.duration = 8;
  const ring = makeShape(p, 'ring', '#6c5cff');
  ring.name = 'Ring';
  ring.w = ring.h = 620;
  ring.shape!.strokeWidth = 0;
  ring.keys.scale = [{ t: 0, v: 0, e: 'easeOutBack' }, { t: 1, v: 1, e: 'linear' }];
  ring.keys.rotation = [{ t: 0, v: 0, e: 'linear' }, { t: 8, v: 360, e: 'linear' }];
  ring.keys.opacity = [{ t: 0, v: 0, e: 'easeOut' }, { t: 0.8, v: 1, e: 'linear' }];
  ring.duration = 8;

  const title = makeText(p, 'Kinetiq');
  title.name = 'Title';
  title.y = p.height / 2 - 40;
  title.text!.size = 220;
  title.text!.color = '#ffffff';
  title.keys.y = [{ t: 0, v: p.height / 2 + 60, e: 'easeOutBack' }, { t: 1, v: p.height / 2 - 40, e: 'linear' }];
  title.keys.opacity = [{ t: 0.4, v: 0, e: 'easeOut' }, { t: 1.2, v: 1, e: 'linear' }];
  title.start = 0.2;
  title.duration = 7.8;

  const sub = makeText(p, 'استوديو الموشن جرافيك');
  sub.name = 'Subtitle';
  sub.y = p.height / 2 + 150;
  sub.text!.size = 64;
  sub.text!.bold = false;
  sub.text!.color = '#9fb3ff';
  sub.start = 1.2;
  sub.duration = 6.8;
  sub.keys.opacity = [{ t: 0, v: 0, e: 'easeIn' }, { t: 0.8, v: 1, e: 'linear' }];

  p.layers = [ring, title, sub];
  return p;
}

export function fmtTime(sec: number, fps = 30): string {
  const s = Math.max(0, sec);
  const m = Math.floor(s / 60);
  const r = Math.floor(s % 60);
  const f = Math.floor((s - Math.floor(s)) * fps);
  return `${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}:${String(f).padStart(2, '0')}`;
}
