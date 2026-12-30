import { useMemo, useRef, useState, useEffect } from 'react';
import { useStore, useT } from '../hooks';
import {
  getState, updateKey, sortKeys, removeKey, addKeyAt, setGraphProp, pushHistory, setView,
} from '../store';
import { findLayer } from '../model';
import { ANIM_PROPS, sampleKeys, valueAt } from '../animate';
import type { AnimProp, Easing, Keyframe } from '../types';

const EASINGS: Easing[] = ['linear', 'easeIn', 'easeOut', 'easeInOut', 'easeOutBack', 'hold'];

/** Graph editor: plots one animated property (time across, value up) and lets you drag keys. */
export function GraphEditor() {
  const t = useT();
  const project = useStore((s) => s.project);
  const selection = useStore((s) => s.selection);
  const graphProp = useStore((s) => s.graphProp);
  const time = useStore((s) => s.time);
  const boxRef = useRef<HTMLDivElement>(null);
  const [sel, setSel] = useState<number | null>(null);
  const dragRef = useRef<{ idx: number; before: ReturnType<typeof getState>['project'] } | null>(null);

  const layer = selection.length === 1 ? findLayer(project.layers, selection[0]) : undefined;
  const props = layer ? ANIM_PROPS.filter((p) => (layer.keys[p]?.length ?? 0) > 0) : [];
  const prop: AnimProp | null = props.length === 0 ? null : props.includes(graphProp as AnimProp) ? (graphProp as AnimProp) : props[0];

  useEffect(() => { setSel(null); }, [layer?.id, prop]);

  const ks: Keyframe[] = layer && prop ? layer.keys[prop] ?? [] : [];
  const dur = Math.max(0.1, layer?.duration ?? 1);
  const { lo, hi } = useMemo(() => {
    if (!ks.length) return { lo: 0, hi: 1 };
    const vs = ks.map((k) => k.v);
    const mn = Math.min(...vs), mx = Math.max(...vs);
    const pad = (mx - mn) * 0.2 || Math.max(1, Math.abs(mx) * 0.2);
    return { lo: mn - pad, hi: mx + pad };
  }, [ks]);

  if (!layer || !prop) {
    return (
      <div className="graph">
        <div className="graph-head">
          <button onClick={() => setView('timeline')}>⟵ {t('timeline')}</button>
        </div>
        <p className="muted graph-empty">{t('graphEmpty')}</p>
      </div>
    );
  }

  const x2t = (cx: number) => {
    const r = boxRef.current!.getBoundingClientRect();
    return Math.min(dur, Math.max(0, ((cx - r.left) / r.width) * dur));
  };
  const y2v = (cy: number) => {
    const r = boxRef.current!.getBoundingClientRect();
    return hi - ((cy - r.top) / r.height) * (hi - lo);
  };

  const curve: string[] = [];
  for (let i = 0; i <= 200; i++) {
    const tt = (i / 200) * dur;
    const v = sampleKeys(ks, tt, 0);
    curve.push(`${(i / 200) * 100},${((hi - v) / (hi - lo)) * 100}`);
  }

  const onKeyDown = (e: React.PointerEvent, idx: number) => {
    e.stopPropagation();
    setSel(idx);
    dragRef.current = { idx, before: getState().project };
    (e.target as HTMLElement).setPointerCapture(e.pointerId);
  };
  const onMove = (e: React.PointerEvent) => {
    const d = dragRef.current;
    if (!d || !layer) return;
    updateKey(layer.id, prop, d.idx, { t: +x2t(e.clientX).toFixed(3), v: +y2v(e.clientY).toFixed(3) }, false);
  };
  const onUp = () => {
    const d = dragRef.current;
    dragRef.current = null;
    if (d && layer) { sortKeys(layer.id, prop); pushHistory(d.before); }
  };

  const selKey = sel !== null ? ks[sel] : undefined;

  return (
    <div className="graph">
      <div className="graph-head">
        <button onClick={() => setView('timeline')}>⟵ {t('timeline')}</button>
        <div className="graph-tabs">
          {props.map((p) => (
            <button key={p} className={p === prop ? 'on' : ''} onClick={() => setGraphProp(p)}>{p}</button>
          ))}
        </div>
        <span className="muted small">{t('graphHint')}</span>
      </div>
      <div className="graph-body">
        <div className="graph-plot" ref={boxRef}
          onDoubleClick={(e) => { if (e.target === e.currentTarget || (e.target as HTMLElement).tagName === 'svg') addKeyAt(layer.id, prop, +x2t(e.clientX).toFixed(3), +y2v(e.clientY).toFixed(3)); }}
          onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={onUp}>
          <svg viewBox="0 0 100 100" preserveAspectRatio="none" className="graph-svg">
            <line x1="0" y1="50" x2="100" y2="50" className="axis" />
            <polyline points={curve.join(' ')} className="curve" vectorEffect="non-scaling-stroke" />
          </svg>
          <div className="playhead-g" style={{ left: `${Math.min(100, ((time - (layer.start)) / dur) * 100)}%` }} />
          {ks.map((k, i) => (
            <div key={i}
              className={`gkey ${sel === i ? 'sel' : ''}`}
              style={{ left: `${(k.t / dur) * 100}%`, top: `${((hi - k.v) / (hi - lo)) * 100}%` }}
              onPointerDown={(e) => onKeyDown(e, i)}
              title={`${k.t.toFixed(2)}s · ${Number(k.v.toFixed(2))}`}
            />
          ))}
        </div>
        <div className="graph-side">
          {selKey && sel !== null ? (
            <>
              <label className="field"><span>t (s)</span>
                <input type="number" step={0.01} min={0} value={Number(selKey.t.toFixed(3))}
                  onChange={(e) => updateKey(layer.id, prop, sel, { t: Math.max(0, Number(e.target.value)) })}
                  onBlur={() => sortKeys(layer.id, prop)} />
              </label>
              <label className="field"><span>{t('value')}</span>
                <input type="number" step={0.1} value={Number(selKey.v.toFixed(3))}
                  onChange={(e) => updateKey(layer.id, prop, sel, { v: Number(e.target.value) })} />
              </label>
              <label className="field"><span>{t('easing')}</span>
                <select value={selKey.e} onChange={(e) => updateKey(layer.id, prop, sel, { e: e.target.value as Easing })}>
                  {EASINGS.map((x) => <option key={x} value={x}>{x}</option>)}
                </select>
              </label>
              <button className="danger" onClick={() => { removeKey(layer.id, prop, sel); setSel(null); }}>{t('delete')}</button>
            </>
          ) : (
            <p className="muted small">{t('graphSelectKey')}</p>
          )}
          <div className="seg-list">
            {ks.slice(0, -1).map((k, i) => (
              <label key={i} className="field seg">
                <span>{Number(k.t.toFixed(2))}s → {Number(ks[i + 1].t.toFixed(2))}s</span>
                <select value={k.e} onChange={(e) => updateKey(layer.id, prop, i, { e: e.target.value as Easing })}>
                  {EASINGS.map((x) => <option key={x} value={x}>{x}</option>)}
                </select>
              </label>
            ))}
          </div>
          <p className="muted small">{t('current')}: {Number(valueAt(layer, prop, time - layer.start).toFixed(2))}</p>
        </div>
      </div>
    </div>
  );
}
