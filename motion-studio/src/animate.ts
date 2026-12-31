import type { AnimProp, Easing, Keyframe, Layer } from './types';

export const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

export function ease(e: Easing, u: number): number {
  switch (e) {
    case 'easeIn': return u * u * u;
    case 'easeOut': return 1 - Math.pow(1 - u, 3);
    case 'easeInOut': return u < 0.5 ? 4 * u * u * u : 1 - Math.pow(-2 * u + 2, 3) / 2;
    case 'easeOutBack': {
      const c1 = 1.70158, c3 = c1 + 1;
      return 1 + c3 * Math.pow(u - 1, 3) + c1 * Math.pow(u - 1, 2);
    }
    case 'hold': return 0;
    default: return u;
  }
}

/** Value of a keyframe track at local time t. Falls back to `base` when there are no keys. */
export function sampleKeys(keys: Keyframe[] | undefined, t: number, base: number): number {
  if (!keys || keys.length === 0) return base;
  if (t <= keys[0].t) return keys[0].v;
  const last = keys[keys.length - 1];
  if (t >= last.t) return last.v;
  let i = 1;
  while (i < keys.length && keys[i].t < t) i++;
  const a = keys[i - 1], b = keys[i];
  if (a.e === 'hold') return a.v;
  const span = b.t - a.t || 1e-9;
  const u = clamp((t - a.t) / span, 0, 1);
  return a.v + (b.v - a.v) * ease(a.e, u);
}

/** Non-keyed (static) value of an animatable property. */
export function baseValue(l: Layer, p: AnimProp): number {
  switch (p) {
    case 'x': return l.x;
    case 'y': return l.y;
    case 'w': return l.w;
    case 'h': return l.h;
    case 'scale': return l.scale;
    case 'rotation': return l.rotation;
    case 'opacity': return l.opacity;
    case 'blur': return l.fx.blur;
    case 'brightness': return l.fx.brightness;
    case 'contrast': return l.fx.contrast;
    case 'saturate': return l.fx.saturate;
    case 'hue': return l.fx.hue;
    case 'strokeWidth': return l.shape?.strokeWidth ?? l.text?.strokeWidth ?? 0;
    case 'volume': return l.media?.volume ?? 1;
  }
}

/** Value of a property at layer-local time lt (keys win over the static value). */
export function valueAt(l: Layer, p: AnimProp, lt: number): number {
  return sampleKeys(l.keys[p], lt, baseValue(l, p));
}

export const ANIM_PROPS: AnimProp[] = [
  'x', 'y', 'w', 'h', 'scale', 'rotation', 'opacity', 'blur',
  'brightness', 'contrast', 'saturate', 'hue', 'strokeWidth', 'volume',
];
