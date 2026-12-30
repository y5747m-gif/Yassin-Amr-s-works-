// Ready-made effects. Each preset builds keyframes (layer-local time) and/or static effect values
// from the layer's current transform, so applying it keeps the layer where it is.
import { baseValue } from './animate';
import type { AnimProp, Easing, Fx, Keyframe, Keys, Layer } from './types';

export type PresetCat = 'entrance' | 'exit' | 'emphasis' | 'text' | 'color' | 'glow' | 'glitch' | 'camera';

export interface Built {
  keys: Keys;
  fx?: Partial<Fx> & { shadow?: Partial<Fx['shadow']> };
}

export interface Preset {
  id: string;
  cat: PresetCat;
  ar: string;
  en: string;
  build: (l: Layer) => Built;
}

const k = (t: number, v: number, e: Easing = 'easeOut'): Keyframe => ({ t: +t.toFixed(3), v, e });
const base = (l: Layer, p: AnimProp) => baseValue(l, p);
const entryLen = (l: Layer) => Math.max(0.2, Math.min(1, l.duration / 3));
const exitAt = (l: Layer) => Math.max(0, l.duration - entryLen(l));

/** Repeating pattern over the whole layer duration. */
function loop(l: Layer, period: number, pattern: number[], e: Easing = 'easeInOut'): Keyframe[] {
  const out: Keyframe[] = [];
  let i = 0;
  for (let t = 0; t < l.duration - 1e-6; t += period, i++) out.push(k(t, pattern[i % pattern.length], e));
  out.push(k(l.duration, pattern[0], 'linear'));
  return out;
}

const entrance = (fn: (l: Layer) => Keys, fx?: (l: Layer) => Built['fx']): ((l: Layer) => Built) =>
  (l) => ({ keys: fn(l), fx: fx?.(l) });

export const PRESETS: Preset[] = [
  // ---------- entrance ----------
  { id: 'fadeIn', cat: 'entrance', ar: 'ظهور تدريجي', en: 'Fade in', build: entrance((l) => ({
    opacity: [k(0, 0, 'easeOut'), k(entryLen(l), base(l, 'opacity'), 'linear')],
  })) },
  { id: 'slideUp', cat: 'entrance', ar: 'انزلاق من الأسفل', en: 'Slide up', build: entrance((l) => {
    const y = base(l, 'y');
    return { y: [k(0, y + 160), k(entryLen(l), y)], opacity: [k(0, 0), k(entryLen(l), base(l, 'opacity'), 'linear')] };
  }) },
  { id: 'slideDown', cat: 'entrance', ar: 'انزلاق من الأعلى', en: 'Slide down', build: entrance((l) => {
    const y = base(l, 'y');
    return { y: [k(0, y - 160), k(entryLen(l), y)], opacity: [k(0, 0), k(entryLen(l), base(l, 'opacity'), 'linear')] };
  }) },
  { id: 'slideLeft', cat: 'entrance', ar: 'انزلاق من اليمين', en: 'Slide from right', build: entrance((l) => {
    const x = base(l, 'x');
    return { x: [k(0, x + 260), k(entryLen(l), x)], opacity: [k(0, 0), k(entryLen(l), base(l, 'opacity'), 'linear')] };
  }) },
  { id: 'slideRight', cat: 'entrance', ar: 'انزلاق من اليسار', en: 'Slide from left', build: entrance((l) => {
    const x = base(l, 'x');
    return { x: [k(0, x - 260), k(entryLen(l), x)], opacity: [k(0, 0), k(entryLen(l), base(l, 'opacity'), 'linear')] };
  }) },
  { id: 'popIn', cat: 'entrance', ar: 'قفزة الظهور', en: 'Pop in', build: entrance((l) => ({
    scale: [k(0, 0, 'easeOutBack'), k(entryLen(l), base(l, 'scale'), 'linear')],
  })) },
  { id: 'zoomIn', cat: 'entrance', ar: 'تكبير الظهور', en: 'Zoom in', build: entrance((l) => {
    const s = base(l, 'scale');
    return { scale: [k(0, s * 2.5), k(entryLen(l), s)], opacity: [k(0, 0), k(entryLen(l), base(l, 'opacity'), 'linear')] };
  }) },
  { id: 'spinIn', cat: 'entrance', ar: 'دوران الظهور', en: 'Spin in', build: entrance((l) => {
    const r = base(l, 'rotation'), s = base(l, 'scale');
    return {
      rotation: [k(0, r - 540, 'easeOut'), k(entryLen(l), r, 'linear')],
      scale: [k(0, 0, 'easeOutBack'), k(entryLen(l), s, 'linear')],
    };
  }) },
  { id: 'blurIn', cat: 'entrance', ar: 'ظهور من الضبابية', en: 'Blur in', build: entrance((l) => ({
    blur: [k(0, 28), k(entryLen(l), 0, 'linear')],
    opacity: [k(0, 0), k(entryLen(l), base(l, 'opacity'), 'linear')],
  })) },
  { id: 'dropBounce', cat: 'entrance', ar: 'سقوط مرتد', en: 'Drop & bounce', build: entrance((l) => {
    const y = base(l, 'y');
    return { y: [k(0, y - 600, 'easeOutBack'), k(entryLen(l) * 1.4, y)] };
  }) },

  // ---------- exit ----------
  { id: 'fadeOut', cat: 'exit', ar: 'اختفاء تدريجي', en: 'Fade out', build: (l) => ({
    keys: { opacity: [k(exitAt(l), base(l, 'opacity'), 'linear'), k(l.duration, 0, 'linear')] },
  }) },
  { id: 'slideOutUp', cat: 'exit', ar: 'انزلاق للأعلى (خروج)', en: 'Slide out up', build: (l) => {
    const y = base(l, 'y');
    return { keys: { y: [k(exitAt(l), y, 'easeIn'), k(l.duration, y - 200, 'easeIn')], opacity: [k(exitAt(l), base(l, 'opacity'), 'linear'), k(l.duration, 0, 'linear')] } };
  } },
  { id: 'zoomOut', cat: 'exit', ar: 'تصغير الخروج', en: 'Zoom out', build: (l) => {
    const s = base(l, 'scale');
    return { keys: { scale: [k(exitAt(l), s, 'easeIn'), k(l.duration, 0, 'easeIn')] } };
  } },
  { id: 'blurOut', cat: 'exit', ar: 'اختفاء بالضبابية', en: 'Blur out', build: (l) => ({
    keys: { blur: [k(exitAt(l), 0, 'linear'), k(l.duration, 28, 'easeIn')], opacity: [k(exitAt(l), base(l, 'opacity'), 'linear'), k(l.duration, 0, 'linear')] },
  }) },
  { id: 'spinOut', cat: 'exit', ar: 'دوران الخروج', en: 'Spin out', build: (l) => {
    const r = base(l, 'rotation'), s = base(l, 'scale');
    return { keys: {
      rotation: [k(exitAt(l), r, 'easeIn'), k(l.duration, r + 540, 'easeIn')],
      scale: [k(exitAt(l), s, 'easeIn'), k(l.duration, 0, 'easeIn')],
    } };
  } },

  // ---------- emphasis (loops) ----------
  { id: 'pulse', cat: 'emphasis', ar: 'نبض', en: 'Pulse', build: (l) => {
    const s = base(l, 'scale');
    return { keys: { scale: loop(l, 0.8, [s, s * 1.1, s]) } };
  } },
  { id: 'heartbeat', cat: 'emphasis', ar: 'نبضات القلب', en: 'Heartbeat', build: (l) => {
    const s = base(l, 'scale');
    return { keys: { scale: loop(l, 0.15, [s, s * 1.15, s, s * 1.08, s, s, s, s, s], 'easeOut') } };
  } },
  { id: 'shake', cat: 'emphasis', ar: 'اهتزاز', en: 'Shake', build: (l) => {
    const x = base(l, 'x');
    return { keys: { x: loop(l, 0.08, [x, x + 14, x - 14, x + 8, x - 8, x], 'linear') } };
  } },
  { id: 'wobble', cat: 'emphasis', ar: 'تأرجح', en: 'Wobble', build: (l) => {
    const r = base(l, 'rotation');
    return { keys: { rotation: loop(l, 0.5, [r, r + 8, r - 8, r]) } };
  } },
  { id: 'waveMove', cat: 'emphasis', ar: 'موجة عمودية', en: 'Wave motion', build: (l) => {
    const y = base(l, 'y');
    return { keys: { y: loop(l, 0.6, [y, y - 40, y, y + 40]) } };
  } },
  { id: 'bounceLoop', cat: 'emphasis', ar: 'قفز متكرر', en: 'Bounce loop', build: (l) => {
    const y = base(l, 'y');
    return { keys: { y: loop(l, 0.5, [y, y - 70, y], 'easeOut') } };
  } },
  { id: 'flashLoop', cat: 'emphasis', ar: 'وميض', en: 'Flash', build: (l) => ({
    keys: { opacity: loop(l, 0.4, [1, 0.15, 1], 'linear') },
  }) },
  { id: 'breathe', cat: 'emphasis', ar: 'تنفس (شفافية)', en: 'Breathe', build: (l) => ({
    keys: { opacity: loop(l, 1.2, [1, 0.45, 1]), scale: loop(l, 1.2, [base(l, 'scale'), base(l, 'scale') * 0.97, base(l, 'scale')]) },
  }) },

  // ---------- text ----------
  { id: 'neonFlicker', cat: 'text', ar: 'نيون وامض', en: 'Neon flicker', build: (l) => ({
    keys: { opacity: loop(l, 0.23, [1, 0.35, 1, 1, 0.5, 1], 'hold') },
    fx: { shadow: { on: true, color: '#4fd1ff', blur: 40, x: 0, y: 0 } },
  }) },
  { id: 'outlineDraw', cat: 'text', ar: 'رسم الحدود', en: 'Outline draw', build: (l) => ({
    keys: { strokeWidth: [k(0, 0, 'linear'), k(entryLen(l) * 1.5, 10, 'linear')], opacity: [k(0, 0), k(entryLen(l), base(l, 'opacity'), 'linear')] },
  }) },
  { id: 'shadowPop', cat: 'text', ar: 'ظل وقفزة', en: 'Shadow pop', build: (l) => ({
    keys: { scale: [k(0, 0.6, 'easeOutBack'), k(entryLen(l), base(l, 'scale'), 'linear')] },
    fx: { shadow: { on: true, color: '#000000', blur: 18, x: 10, y: 14 } },
  }) },
  { id: 'typeBlur', cat: 'text', ar: 'كتابة ضبابية', en: 'Soft type-in', build: entrance((l) => {
    const x = base(l, 'x');
    return { x: [k(0, x - 60, 'easeOut'), k(entryLen(l), x)], blur: [k(0, 12), k(entryLen(l), 0, 'linear')], opacity: [k(0, 0), k(entryLen(l), base(l, 'opacity'), 'linear')] };
  }) },
  { id: 'punchText', cat: 'text', ar: 'ضربة تأكيد', en: 'Punch', build: (l) => {
    const s = base(l, 'scale');
    return { keys: { scale: loop(l, 0.9, [s, s * 1.12, s], 'easeOutBack'), brightness: loop(l, 0.9, [100, 150, 100]) } };
  } },
  { id: 'rainbowText', cat: 'text', ar: 'ألوان قوس قزح', en: 'Rainbow text', build: (l) => ({
    keys: { hue: [k(0, 0, 'linear'), k(l.duration, 360, 'linear')] },
  }) },
  { id: 'waveText', cat: 'text', ar: 'نص متموج', en: 'Wavy text', build: (l) => {
    const y = base(l, 'y');
    return { keys: { y: loop(l, 0.5, [y, y - 18, y, y + 18]) } };
  } },
  { id: 'outlineGlow', cat: 'text', ar: 'حدود متوهجة', en: 'Glowing outline', build: () => ({
    keys: {},
    fx: { shadow: { on: true, color: '#ff6b9a', blur: 26, x: 0, y: 0 } },
  }) },

  // ---------- color ----------
  { id: 'hueCycle', cat: 'color', ar: 'دوران الألوان', en: 'Hue cycle', build: (l) => ({
    keys: { hue: [k(0, 0, 'linear'), k(l.duration, 360, 'linear')] },
  }) },
  { id: 'grayToColor', cat: 'color', ar: 'من الرمادي للألوان', en: 'Gray to color', build: (l) => ({
    keys: { saturate: [k(0, 0, 'linear'), k(entryLen(l) * 2, base(l, 'saturate') || 100, 'linear')] },
  }) },
  { id: 'saturatePop', cat: 'color', ar: 'تشبع متوهج', en: 'Saturate pop', build: (l) => ({
    keys: { saturate: loop(l, 0.7, [100, 240, 100]) },
  }) },
  { id: 'brightFlash', cat: 'color', ar: 'ومضة سطوع', en: 'Brightness flash', build: (l) => ({
    keys: { brightness: loop(l, 0.5, [100, 260, 100]) },
  }) },
  { id: 'contrastPump', cat: 'color', ar: 'نبض التباين', en: 'Contrast pump', build: (l) => ({
    keys: { contrast: loop(l, 0.6, [100, 170, 100]) },
  }) },
  { id: 'sepiaLook', cat: 'color', ar: 'لون سيبيا', en: 'Sepia look', build: () => ({ keys: {}, fx: { sepia: 85 } }) },
  { id: 'noirLook', cat: 'color', ar: 'أبيض وأسود', en: 'Noir', build: () => ({ keys: {}, fx: { grayscale: 100, contrast: 0 } }) },
  { id: 'invertLook', cat: 'color', ar: 'عكس الألوان', en: 'Invert', build: () => ({ keys: {}, fx: { invert: 100 } }) },
  { id: 'vintage', cat: 'color', ar: 'ريترو', en: 'Vintage', build: () => ({ keys: {}, fx: { sepia: 40, contrast: 110, saturate: 80, brightness: 96 } }) },
  { id: 'coolTone', cat: 'color', ar: 'درجة باردة', en: 'Cool tone', build: () => ({ keys: {}, fx: { hue: -12, saturate: 110 } }) },
  { id: 'warmTone', cat: 'color', ar: 'درجة دافئة', en: 'Warm tone', build: () => ({ keys: {}, fx: { hue: 12, saturate: 120, brightness: 104 } }) },

  // ---------- glow / shadow ----------
  { id: 'softShadow', cat: 'glow', ar: 'ظل ناعم', en: 'Soft shadow', build: () => ({ keys: {}, fx: { shadow: { on: true, color: '#000000', blur: 36, x: 0, y: 18 } } }) },
  { id: 'hardShadow', cat: 'glow', ar: 'ظل حاد', en: 'Hard shadow', build: () => ({ keys: {}, fx: { shadow: { on: true, color: '#000000', blur: 0, x: 14, y: 14 } } }) },
  { id: 'longShadow', cat: 'glow', ar: 'ظل طويل', en: 'Long shadow', build: () => ({ keys: {}, fx: { shadow: { on: true, color: '#000000', blur: 0, x: 60, y: 60 } } }) },
  { id: 'neonGlow', cat: 'glow', ar: 'توهج نيون', en: 'Neon glow', build: () => ({ keys: {}, fx: { shadow: { on: true, color: '#4fd1ff', blur: 50, x: 0, y: 0 } } }) },
  { id: 'purpleGlow', cat: 'glow', ar: 'توهج بنفسجي', en: 'Purple glow', build: () => ({ keys: {}, fx: { shadow: { on: true, color: '#8a5cff', blur: 60, x: 0, y: 0 } } }) },
  { id: 'glowPulse', cat: 'glow', ar: 'نبض توهج', en: 'Glow pulse', build: (l) => ({
    keys: { brightness: loop(l, 1, [100, 130, 100]), blur: loop(l, 1, [0, 2, 0]) },
    fx: { shadow: { on: true, color: '#ffd166', blur: 40, x: 0, y: 0 } },
  }) },
  { id: 'outlineGrow', cat: 'glow', ar: 'حدود تتسع', en: 'Outline grow', build: (l) => ({
    keys: { strokeWidth: [k(0, 0, 'linear'), k(l.duration, 14, 'linear')] },
  }) },
  { id: 'embossLook', cat: 'glow', ar: 'بروز ثلاثي', en: '3D emboss', build: () => ({ keys: {}, fx: { shadow: { on: true, color: '#000000', blur: 0, x: 4, y: 4 } } }) },

  // ---------- glitch ----------
  { id: 'glitchJitter', cat: 'glitch', ar: 'تشويش أفقي', en: 'Glitch jitter', build: (l) => {
    const x = base(l, 'x');
    const pat = Array.from({ length: 12 }, (_, i) => x + Math.round(Math.sin(i * 12.9898) * 22));
    return { keys: { x: loop(l, 0.1, pat, 'hold') } };
  } },
  { id: 'glitchFlash', cat: 'glitch', ar: 'ومضات تشويش', en: 'Glitch flash', build: (l) => ({
    keys: { brightness: loop(l, 0.25, [100, 300, 100, 100], 'hold'), hue: loop(l, 0.25, [0, 40, 0, -30], 'hold') },
  }) },
  { id: 'scanFlicker', cat: 'glitch', ar: 'وميض الخطوط', en: 'Scan flicker', build: (l) => ({
    keys: { opacity: loop(l, 0.12, [1, 0.4, 1, 0.7, 1], 'hold') },
  }) },
  { id: 'glitchBlur', cat: 'glitch', ar: 'ضبابية متقطعة', en: 'Glitch blur', build: (l) => ({
    keys: { blur: loop(l, 0.2, [0, 9, 0, 4, 0], 'hold') },
  }) },

  // ---------- camera ----------
  { id: 'kenBurns', cat: 'camera', ar: 'كين بيرنز (تكبير بطيء)', en: 'Ken Burns zoom', build: (l) => {
    const s = base(l, 'scale');
    return { keys: { scale: [k(0, s, 'linear'), k(l.duration, s * 1.25, 'linear')] } };
  } },
  { id: 'dollyIn', cat: 'camera', ar: 'اقتراب', en: 'Dolly in', build: (l) => {
    const s = base(l, 'scale');
    return { keys: { scale: [k(0, s * 0.8, 'easeOut'), k(l.duration, s * 1.2, 'easeOut')] } };
  } },
  { id: 'dollyOut', cat: 'camera', ar: 'ابتعاد', en: 'Dolly out', build: (l) => {
    const s = base(l, 'scale');
    return { keys: { scale: [k(0, s * 1.2, 'easeOut'), k(l.duration, s * 0.8, 'easeOut')] } };
  } },
  { id: 'panLeft', cat: 'camera', ar: 'انتقال لليسار', en: 'Pan left', build: (l) => {
    const x = base(l, 'x');
    return { keys: { x: [k(0, x + 150, 'linear'), k(l.duration, x - 150, 'linear')] } };
  } },
  { id: 'panRight', cat: 'camera', ar: 'انتقال لليمين', en: 'Pan right', build: (l) => {
    const x = base(l, 'x');
    return { keys: { x: [k(0, x - 150, 'linear'), k(l.duration, x + 150, 'linear')] } };
  } },
  { id: 'spinLoop', cat: 'camera', ar: 'دوران مستمر', en: 'Continuous spin', build: (l) => {
    const r = base(l, 'rotation');
    return { keys: { rotation: [k(0, r, 'linear'), k(l.duration, r + 360 * Math.max(1, Math.round(l.duration / 4)), 'linear')] } };
  } },
];

export const PRESET_CATS: PresetCat[] = ['entrance', 'exit', 'emphasis', 'text', 'color', 'glow', 'glitch', 'camera'];

export function findPreset(id: string): Preset | undefined {
  return PRESETS.find((p) => p.id === id);
}

/** Merge a preset's effects into a layer (keys replace the props they touch). */
export function applyPresetToLayer(l: Layer, b: Built): Layer {
  const keys: Keys = { ...l.keys, ...b.keys };
  let fx = l.fx;
  if (b.fx) {
    const { shadow, ...rest } = b.fx;
    fx = { ...fx, ...rest, shadow: shadow ? { ...fx.shadow, ...shadow } : fx.shadow };
  }
  return { ...l, keys, fx };
}
