import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { sampleKeys, ease, valueAt, clamp } from '../animate';
import * as M from '../model';
import { unitPoints, SHAPE_KINDS } from '../geometry';
import { dicts, translate } from '../i18n';
import { PRESETS, applyPresetToLayer, findPreset } from '../presets';

describe('keyframes & easing', () => {
  it('interpolates linearly and clamps outside the track', () => {
    const ks = [{ t: 0, v: 0, e: 'linear' as const }, { t: 2, v: 10, e: 'linear' as const }];
    expect(sampleKeys(ks, 1, 0)).toBe(5);
    expect(sampleKeys(ks, -1, 0)).toBe(0);
    expect(sampleKeys(ks, 9, 0)).toBe(10);
  });
  it('holds a value with the hold easing', () => {
    expect(sampleKeys([{ t: 0, v: 1, e: 'hold' }, { t: 2, v: 9, e: 'linear' }], 1, 0)).toBe(1);
  });
  it('falls back to the static value without keys', () => {
    expect(sampleKeys(undefined, 1, 42)).toBe(42);
  });
  it('easing curves hit both endpoints', () => {
    for (const e of ['linear', 'easeIn', 'easeOut', 'easeInOut', 'easeOutBack'] as const) {
      expect(ease(e, 0)).toBeCloseTo(0);
      expect(ease(e, 1)).toBeCloseTo(1);
    }
  });
  it('valueAt prefers keys over the base value', () => {
    const l = M.makeLayer('shape', 'a', { x: 5, keys: { x: [{ t: 0, v: 0, e: 'linear' }, { t: 1, v: 100, e: 'linear' }] } });
    expect(valueAt(l, 'x', 0.5)).toBe(50);
    expect(clamp(150, 0, 100)).toBe(100);
  });
});

describe('layer tree', () => {
  it('updateTree is immutable and reaches nested layers', () => {
    const p = M.starterProject();
    const ring = p.layers[0];
    const comp = M.makeLayer('comp', 'c', { children: [ring, p.layers[1]] });
    const next = M.updateTree([comp], ring.id, (l) => ({ ...l, x: 5 }));
    expect(M.findLayer(next, ring.id)?.x).toBe(5);
    expect(M.findLayer([comp], ring.id)?.x).toBe(p.width / 2);
  });
  it('context helpers resolve composition paths and offsets', () => {
    const child = M.makeLayer('shape', 'k', { start: 1 });
    const comp = M.makeLayer('comp', 'c', { start: 3, children: [child] });
    expect(M.ctxList([comp], [comp.id])).toHaveLength(1);
    expect(M.ctxOffset([comp], [comp.id])).toBe(3);
    expect(M.ctxOffset([comp], [])).toBe(0);
  });
  it('cloneTree gives fresh ids everywhere', () => {
    const child = M.makeLayer('shape', 'k');
    const comp = M.makeLayer('comp', 'c', { children: [child] });
    const c = M.cloneTree(comp);
    expect(c.id).not.toBe(comp.id);
    expect(c.children?.[0].id).not.toBe(child.id);
  });
  it('collects media asset ids recursively', () => {
    const v = M.makeLayer('video', 'v', { media: { assetId: 'abc', inPoint: 0, natW: 1, natH: 1, muted: false, volume: 1 } });
    const comp = M.makeLayer('comp', 'c', { children: [v] });
    expect([...M.collectAssets([comp])]).toEqual(['abc']);
  });
  it('formats timecodes', () => {
    expect(M.fmtTime(65.5, 30)).toBe('01:05:15');
  });
});

describe('geometry', () => {
  it('every polygon shape has a usable outline', () => {
    for (const s of SHAPE_KINDS) {
      const pts = unitPoints(s.kind);
      if (pts) {
        expect(pts.length).toBeGreaterThanOrEqual(3);
        for (const [x, y] of pts) {
          expect(Math.abs(x)).toBeLessThanOrEqual(0.51);
          expect(Math.abs(y)).toBeLessThanOrEqual(0.51);
        }
      }
    }
  });
  it('the library has at least 20 shapes', () => {
    expect(SHAPE_KINDS.length).toBeGreaterThanOrEqual(20);
  });
});

describe('translations', () => {
  const src = join(__dirname, '..');
  const files: string[] = [];
  const walk = (d: string) => {
    for (const f of readdirSync(d)) {
      const p = join(d, f);
      if (statSync(p).isDirectory()) { if (f !== '__tests__') walk(p); }
      else if (/\.tsx?$/.test(f)) files.push(p);
    }
  };
  walk(src);
  const used = new Set<string>();
  for (const f of files) {
    for (const m of readFileSync(f, 'utf8').matchAll(/\bt\('([A-Za-z0-9]+)'\)/g)) used.add(m[1]);
  }
  it('every used key exists in Arabic and English', () => {
    const missing = [...used].filter((k) => !(k in dicts.ar) || !(k in dicts.en));
    expect(missing).toEqual([]);
  });
  it('translate falls back to the key name', () => {
    expect(translate('en', 'nope')).toBe('nope');
    expect(translate('ar', 'undo')).not.toBe('undo');
  });
});

describe('effect presets', () => {
  const layer = () => M.makeLayer('text', 'T', { duration: 6, x: 100, y: 200, scale: 1, opacity: 1, text: { content: 'x', font: 'sans-serif', size: 40, color: '#fff', bold: false, italic: false, align: 'center', strokeColor: '#000', strokeWidth: 0, rtl: false, lineHeight: 1.2 } });
  it('has at least 50 presets with unique ids and both labels', () => {
    expect(PRESETS.length).toBeGreaterThanOrEqual(50);
    expect(new Set(PRESETS.map((p) => p.id)).size).toBe(PRESETS.length);
    for (const p of PRESETS) { expect(p.ar.length).toBeGreaterThan(0); expect(p.en.length).toBeGreaterThan(0); }
  });
  it('builds valid, time-ordered keyframes for every preset', () => {
    for (const p of PRESETS) {
      const l = layer();
      const b = p.build(l);
      for (const ks of Object.values(b.keys)) {
        expect(ks!.length).toBeGreaterThan(0);
        for (let i = 1; i < ks!.length; i++) expect(ks![i].t).toBeGreaterThanOrEqual(ks![i - 1].t);
        for (const k of ks!) expect(Number.isFinite(k.v)).toBe(true);
      }
    }
  });
  it('fade-in starts invisible and ends at the base opacity', () => {
    const l = layer();
    const b = findPreset('fadeIn')!.build(l);
    expect(sampleKeys(b.keys.opacity, 0, 1)).toBe(0);
    expect(sampleKeys(b.keys.opacity, 5, 1)).toBe(1);
  });
  it('slide-up keeps the layer at its base position at the end', () => {
    const l = layer();
    const b = findPreset('slideUp')!.build(l);
    expect(sampleKeys(b.keys.y, 0, 0)).toBe(200 + 160);
    expect(sampleKeys(b.keys.y, 5, 0)).toBe(200);
  });
  it('applyPresetToLayer merges keys and effects without losing others', () => {
    const l = layer();
    const out = applyPresetToLayer(l, findPreset('neonGlow')!.build(l));
    expect(out.fx.shadow.on).toBe(true);
    expect(out.fx.shadow.color).toBe('#4fd1ff');
    expect(out.text).toEqual(l.text);
  });
});
