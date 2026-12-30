import { useRef, useState } from 'react';
import { useStore, useT } from '../hooks';
import {
  getState, select, setTime, moveLayerStart, trimLayer, toggleFlag, moveSelectedOrder,
  enterComp, pushHistory,
} from '../store';
import { ctxList, ctxOffset, fmtTime } from '../model';
import type { Layer, Project } from '../types';
import { ANIM_PROPS } from '../animate';

const ROW = 38;

function keyTimes(l: Layer): number[] {
  const set = new Set<number>();
  for (const p of ANIM_PROPS) for (const k of l.keys[p] ?? []) set.add(Math.round(k.t * 100) / 100);
  return [...set];
}

function rulerStep(zoom: number): number {
  for (const s of [0.1, 0.25, 0.5, 1, 2, 5, 10, 30]) if (s * zoom >= 70) return s;
  return 60;
}

export function Timeline() {
  const t = useT();
  const project = useStore((s) => s.project);
  const editPath = useStore((s) => s.editPath);
  const selection = useStore((s) => s.selection);
  const time = useStore((s) => s.time);
  const zoom = useStore((s) => s.zoom);
  const fps = project.fps;
  const off = ctxOffset(project.layers, editPath);
  const list = ctxList(project.layers, editPath);
  const rows = [...list].reverse(); // top layer first
  const width = Math.max(project.duration + 4, 10) * zoom;
  const scrubRef = useRef(false);
  const dragRef = useRef<null | { kind: 'move' | 'left' | 'right'; id: string; sx: number; start: number; dur: number; before: Project; moved: boolean }>(null);
  const [, force] = useState(0);
  const step = rulerStep(zoom);
  const ticks: number[] = [];
  for (let s = 0; s <= project.duration + 0.001; s += step) ticks.push(s);

  const snap = (v: number) => Math.round(v * fps) / fps;

  // the ruler/rows scroll with their content, so the rect already includes the scroll offset
  const xToTime = (clientX: number, el: HTMLElement) => {
    const r = el.getBoundingClientRect();
    return (clientX - r.left) / zoom;
  };

  const onRulerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    scrubRef.current = true;
    (e.target as HTMLElement).setPointerCapture?.(e.pointerId);
    setTime(snap(xToTime(e.clientX, e.currentTarget)) + off);
  };
  const onRulerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!scrubRef.current) return;
    setTime(snap(xToTime(e.clientX, e.currentTarget)) + off);
  };
  const onRulerUp = () => { scrubRef.current = false; };

  const onBarDown = (e: React.PointerEvent<HTMLDivElement>, l: Layer, kind: 'move' | 'left' | 'right') => {
    e.stopPropagation();
    const s = getState();
    if (!s.selection.includes(l.id)) select([l.id]);
    if (l.locked) return;
    dragRef.current = { kind, id: l.id, sx: e.clientX, start: l.start, dur: l.duration, before: s.project, moved: false };
    (e.target as HTMLElement).setPointerCapture(e.pointerId);
  };

  const onBarMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const d = dragRef.current;
    if (!d) return;
    const dt = snap((e.clientX - d.sx) / zoom);
    if (Math.abs(dt) < 0.001 && !d.moved) return;
    d.moved = true;
    if (d.kind === 'move') moveLayerStart(d.id, d.start + dt, false);
    else if (d.kind === 'left') {
      // left edge: change start and duration; the trim function uses deltas relative to current state
      const cur = findCurrent(d.id);
      if (!cur) return;
      const target = d.start + dt;
      const delta = target - cur.start;
      trimLayer(d.id, 'left', delta, false);
    } else {
      const cur = findCurrent(d.id);
      if (!cur) return;
      trimLayer(d.id, 'right', d.dur + dt - cur.duration, false);
    }
    force((n) => n + 1);
  };

  const onBarUp = () => {
    const d = dragRef.current;
    dragRef.current = null;
    if (d && d.moved) pushHistory(d.before);
  };

  const findCurrent = (id: string): Layer | undefined => ctxList(getState().project.layers, getState().editPath).find((l) => l.id === id);

  const playheadX = (time - off) * zoom;

  return (
    <div className="timeline">
      <div className="tl-toolbar">
        <span className="tl-time">{fmtTime(time - off, fps)}</span>
        <span className="tl-crumb">
          {editPath.length ? `${t('ctxRoot')} ›` : t('ctxRoot')}
          {editPath.length > 0 && <button onClick={() => enterComp()}>{t('exitComp')}</button>}
        </span>
      </div>
      <div className="tl-body">
        <div className="tl-labels">
          <div className="tl-label-head" />
          {rows.map((l) => (
            <div key={l.id} className={`tl-label ${selection.includes(l.id) ? 'sel' : ''}`} style={{ height: ROW }} onClick={() => select([l.id])}>
              <span className="tl-kind">{kindIcon(l.kind)}</span>
              <span className="tl-name" title={l.name}>{l.name}</span>
              <button title={t('visible')} className={l.visible ? '' : 'off'} onClick={(e) => { e.stopPropagation(); toggleFlag(l.id, 'visible'); }}>{l.visible ? '◉' : '○'}</button>
              <button title={t('locked')} className={l.locked ? 'on' : ''} onClick={(e) => { e.stopPropagation(); toggleFlag(l.id, 'locked'); }}>{l.locked ? '🔒' : '🔓'}</button>
              <button title={t('moveUp')} onClick={(e) => { e.stopPropagation(); moveSelectedOrder(l.id, 1); }}>↑</button>
              <button title={t('moveDown')} onClick={(e) => { e.stopPropagation(); moveSelectedOrder(l.id, -1); }}>↓</button>
            </div>
          ))}
          {!rows.length && <div className="tl-empty">—</div>}
        </div>
        <div className="tl-scroll">
          <div className="tl-inner" style={{ width }}>
            <div className="tl-ruler" onPointerDown={onRulerDown} onPointerMove={onRulerMove} onPointerUp={onRulerUp}>
              {ticks.map((s) => (
                <div key={s} className="tick" style={{ left: s * zoom }}>
                  <span>{s >= 60 ? `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, '0')}` : s.toFixed(step < 1 ? 1 : 0)}</span>
                </div>
              ))}
            </div>
            <div className="tl-rows">
              {rows.map((l) => (
                <div key={l.id} className="tl-row" style={{ height: ROW }}>
                  <div
                    className={`tl-bar kind-${l.kind} ${selection.includes(l.id) ? 'sel' : ''} ${l.visible ? '' : 'hidden'}`}
                    style={{ left: (l.start) * zoom, width: Math.max(l.duration * zoom, 6) }}
                    onPointerDown={(e) => onBarDown(e, l, 'move')}
                    onPointerMove={onBarMove}
                    onPointerUp={onBarUp}
                    onDoubleClick={() => l.kind === 'comp' && enterComp(l.id)}
                    title={`${l.name}  (${fmtTime(l.start)} → ${fmtTime(l.start + l.duration)})`}
                  >
                    <div className="edge left" onPointerDown={(e) => onBarDown(e, l, 'left')} onPointerMove={onBarMove} onPointerUp={onBarUp} />
                    <span className="bar-label">{l.name}</span>
                    {keyTimes(l).map((kt) => (
                      <i
                        key={kt}
                        className="kf"
                        style={{ left: kt * zoom }}
                        title={`${kt.toFixed(2)}s`}
                        onPointerDown={(e) => { e.stopPropagation(); setTime(off + l.start + kt); }}
                      />
                    ))}
                    <div className="edge right" onPointerDown={(e) => onBarDown(e, l, 'right')} onPointerMove={onBarMove} onPointerUp={onBarUp} />
                  </div>
                </div>
              ))}
            </div>
            <div className="playhead" style={{ left: playheadX }} />
          </div>
        </div>
      </div>
    </div>
  );
}

function kindIcon(k: Layer['kind']) {
  return { shape: '◆', text: 'T', image: '▣', video: '▶', audio: '♪', comp: '❖' }[k];
}
