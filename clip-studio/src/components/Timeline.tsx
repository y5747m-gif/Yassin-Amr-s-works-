import { useEffect, useRef, useState } from 'react';
import {
  clipEnd,
  findClip,
  moveClip,
  projectDuration,
  snapTargets,
  snapTime,
  trackAccepts,
  trimClip,
} from '../model';
import { clock } from '../media';
import { breakCoalesce, commit, getState, setState, useStore } from '../store';
import { fmtTime, useT } from '../hooks';
import type { Clip, Project, Track } from '../types';

const ROW_H = 56;
const LABEL_W = 132;
const RULER_H = 28;
const SNAP_PX = 8;
const STEPS = [0.1, 0.25, 0.5, 1, 2, 5, 10, 30, 60];
const MIN_PX = 12;
const MAX_PX = 420;

interface Drag {
  base: Project;
  id: string;
  mode: 'move' | 'l' | 'r';
  x0: number;
  trackId: string;
  px: number;
}

export function Timeline() {
  const t = useT();
  const project = useStore((s) => s.project);
  const sel = useStore((s) => s.sel);
  const pxPerSec = useStore((s) => s.pxPerSec);
  const snapOn = useStore((s) => s.snap);
  const [live, setLive] = useState<Project | null>(null);
  const dragRef = useRef<Drag | null>(null);
  const liveRef = useRef<Project | null>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const tracksRef = useRef<HTMLDivElement>(null);
  const playheadRef = useRef<HTMLDivElement>(null);
  const pxRef = useRef(pxPerSec);
  pxRef.current = pxPerSec;

  // Timeline is only mounted while a project is open (see Editor).
  const view: Project = (live ?? project) as Project;
  const px = pxPerSec;

  const dur = projectDuration(view);
  const totalSec = Math.max(30, dur + 10);
  const contentW = totalSec * px;

  // Playhead moves by writing transform directly, so playback does not re-render the timeline.
  useEffect(() => {
    const place = (time: number) => {
      if (playheadRef.current) playheadRef.current.style.transform = `translateX(${time * pxRef.current}px)`;
    };
    place(clock.get());
    return clock.subscribe(place);
  }, []);

  useEffect(() => {
    if (playheadRef.current) playheadRef.current.style.transform = `translateX(${clock.get() * px}px)`;
  }, [px]);

  // Pinch to zoom the timeline on touch screens.
  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const dist = (a: Touch, b: Touch) => Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY);
    let pinch: { d0: number; px0: number } | null = null;
    const start = (e: TouchEvent) => {
      if (e.touches.length === 2) pinch = { d0: dist(e.touches[0], e.touches[1]), px0: pxRef.current };
    };
    const move = (e: TouchEvent) => {
      if (e.touches.length === 2 && pinch) {
        e.preventDefault();
        const d = dist(e.touches[0], e.touches[1]);
        setState({ pxPerSec: Math.min(MAX_PX, Math.max(MIN_PX, (pinch.px0 * d) / Math.max(1, pinch.d0))) });
      }
    };
    const end = () => {
      pinch = null;
    };
    el.addEventListener('touchstart', start, { passive: true });
    el.addEventListener('touchmove', move, { passive: false });
    el.addEventListener('touchend', end);
    el.addEventListener('touchcancel', end);
    return () => {
      el.removeEventListener('touchstart', start);
      el.removeEventListener('touchmove', move);
      el.removeEventListener('touchend', end);
      el.removeEventListener('touchcancel', end);
    };
  }, []);

  const seekFromX = (clientX: number, rect: DOMRect) => {
    const time = Math.max(0, (clientX - rect.left) / px);
    clock.set(Math.round(time * 100) / 100);
    setState({ playing: false });
  };

  const tickStep = STEPS.find((s) => s * px >= 64) ?? 60;
  const ticks: number[] = [];
  for (let x = 0; x <= totalSec + 0.001; x += tickStep) ticks.push(Math.round(x * 100) / 100);

  // ---- clip dragging -----------------------------------------------------------

  const beginDrag = (e: React.PointerEvent<HTMLElement>, c: Clip, mode: 'move' | 'l' | 'r') => {
    e.stopPropagation();
    const base = getState().project;
    if (!base) return;
    setState({ sel: c.id });
    const track = base.tracks.find((tr) => tr.id === c.trackId);
    if (!track || track.locked) return;
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    dragRef.current = { base, id: c.id, mode, x0: e.clientX, trackId: c.trackId, px };
    liveRef.current = base;
  };

  const onDragMove = (e: React.PointerEvent<HTMLElement>) => {
    const d = dragRef.current;
    if (!d) return;
    const c = findClip(d.base, d.id);
    if (!c) return;
    const dx = (e.clientX - d.x0) / d.px;
    const snapOnNow = getState().snap;
    const thr = SNAP_PX / d.px;
    const targets = snapTargets(d.base, c.id, clock.get());
    let next: Project;
    if (d.mode === 'move') {
      let ns = c.start + dx;
      if (snapOnNow) {
        const a = snapTime(ns, targets, thr);
        const b = snapTime(ns + c.duration, targets, thr);
        if (a.snapped) ns = a.t;
        else if (b.snapped) ns = b.t - c.duration;
      }
      let trackId = d.trackId;
      const rect = tracksRef.current?.getBoundingClientRect();
      if (rect) {
        const idx = Math.min(d.base.tracks.length - 1, Math.max(0, Math.floor((e.clientY - rect.top) / ROW_H)));
        const tr = d.base.tracks[idx];
        if (tr && !tr.locked && trackAccepts(tr, c.kind)) trackId = tr.id;
      }
      d.trackId = trackId;
      next = moveClip(d.base, c.id, ns, trackId);
    } else if (d.mode === 'l') {
      let edge = c.start + dx;
      if (snapOnNow) {
        const s = snapTime(edge, targets, thr);
        if (s.snapped) edge = s.t;
      }
      next = trimClip(d.base, c.id, 'start', edge);
    } else {
      let edge = clipEnd(c) + dx;
      if (snapOnNow) {
        const s = snapTime(edge, targets, thr);
        if (s.snapped) edge = s.t;
      }
      next = trimClip(d.base, c.id, 'end', edge);
    }
    liveRef.current = next;
    setLive(next);
  };

  const endDrag = () => {
    const d = dragRef.current;
    const result = liveRef.current;
    dragRef.current = null;
    liveRef.current = null;
    setLive(null);
    if (!d || !result) return;
    if (result !== d.base) {
      breakCoalesce();
      const final = result;
      commit(() => final);
    }
  };

  // ---- track actions -------------------------------------------------------------

  const patchTrack = (id: string, patch: Partial<Track>) => {
    commit((p) => ({ ...p, tracks: p.tracks.map((tr) => (tr.id === id ? { ...tr, ...patch } : tr)) }));
  };

  const moveTrack = (id: string, dir: -1 | 1) => {
    commit((p) => {
      const i = p.tracks.findIndex((tr) => tr.id === id);
      const j = i + dir;
      if (i < 0 || j < 0 || j >= p.tracks.length) return p;
      const tracks = [...p.tracks];
      [tracks[i], tracks[j]] = [tracks[j], tracks[i]];
      return { ...p, tracks };
    });
  };

  const trackName = (tr: Track) => {
    if (tr.kind === 'main') return t('mainTrack');
    if (tr.kind === 'text') return t('textTrack');
    if (tr.kind === 'audio') return t('audioTrack');
    return `${t('overlayTrack')} ${view.tracks.filter((x) => x.kind === 'overlay').indexOf(tr) + 1}`;
  };

  const zoom = (factor: number) => setState({ pxPerSec: Math.min(MAX_PX, Math.max(MIN_PX, pxRef.current * factor)) });

  return (
    <div className="timeline" style={{ direction: 'ltr' }}>
      <div className="tl-bar">
        <button className="pill small-pill" onClick={() => zoom(0.7)} aria-label={t('zoomOut')}>−</button>
        <button className="pill small-pill" onClick={() => zoom(1.4)} aria-label={t('zoomIn')}>+</button>
        <button className={`pill small-pill ${snapOn ? 'on' : ''}`} onClick={() => setState({ snap: !snapOn })}>{t('snap')}</button>
        <span className="tl-hint small muted">{view.clips.length === 0 ? t('emptyTimeline') : ''}</span>
      </div>
      <div className="tl-scroll" ref={scrollRef}>
        <div className="tl-inner" style={{ width: LABEL_W + contentW }}>
          <div className="tl-row ruler-row" style={{ height: RULER_H }}>
            <div className="label-cell ruler-label" />
            <div
              className="lane ruler"
              style={{ width: contentW }}
              onPointerDown={(e) => seekFromX(e.clientX, e.currentTarget.getBoundingClientRect())}
            >
              {ticks.map((x) => (
                <span key={x} className="tick" style={{ left: x * px }}>
                  <span className="tick-label">{fmtTime(x)}</span>
                </span>
              ))}
              {view.markers.map((m) => (
                <button
                  key={m}
                  className="marker"
                  style={{ left: m * px }}
                  aria-label={`${t('marker')} ${fmtTime(m)}`}
                  onPointerDown={(e) => {
                    e.stopPropagation();
                    clock.set(m);
                    setState({ playing: false });
                  }}
                />
              ))}
            </div>
          </div>

          <div className="tracks" ref={tracksRef}>
            {view.tracks.map((tr) => (
              <div className={`tl-row ${tr.hidden ? 'is-hidden' : ''}`} key={tr.id} style={{ height: ROW_H }}>
                <div className="label-cell">
                  <span className="track-name" dir="auto">{trackName(tr)}</span>
                  <div className="track-btns">
                    <button className={tr.locked ? 'on' : ''} onClick={() => patchTrack(tr.id, { locked: !tr.locked })} aria-label={tr.locked ? t('unlock') : t('lock')}>{tr.locked ? '🔒' : '🔓'}</button>
                    <button className={tr.muted ? 'on' : ''} onClick={() => patchTrack(tr.id, { muted: !tr.muted })} aria-label={tr.muted ? t('unmute') : t('mute')}>{tr.muted ? '🔇' : '🔊'}</button>
                    <button className={tr.hidden ? 'on' : ''} onClick={() => patchTrack(tr.id, { hidden: !tr.hidden })} aria-label={tr.hidden ? t('show') : t('hide')}>{tr.hidden ? '🙈' : '👁'}</button>
                    <button onClick={() => moveTrack(tr.id, -1)} aria-label={t('moveUp')}>▲</button>
                    <button onClick={() => moveTrack(tr.id, 1)} aria-label={t('moveDown')}>▼</button>
                  </div>
                </div>
                <div
                  className={`lane ${tr.locked ? 'locked' : ''}`}
                  style={{ width: contentW }}
                  onPointerDown={(e) => {
                    if (e.target !== e.currentTarget) return;
                    setState({ sel: null });
                    seekFromX(e.clientX, e.currentTarget.getBoundingClientRect());
                  }}
                >
                  {view.clips
                    .filter((c) => c.trackId === tr.id)
                    .map((c) => (
                      <div
                        key={c.id}
                        className={`clip k-${c.kind} ${sel === c.id ? 'sel' : ''} ${c.muted ? 'is-muted' : ''}`}
                        style={{ left: c.start * px, width: Math.max(10, c.duration * px) }}
                        onPointerDown={(e) => beginDrag(e, c, 'move')}
                        onPointerMove={onDragMove}
                        onPointerUp={endDrag}
                        onPointerCancel={endDrag}
                        role="button"
                        aria-label={c.name}
                      >
                        <span className="handle l" onPointerDown={(e) => beginDrag(e, c, 'l')} onPointerMove={onDragMove} onPointerUp={endDrag} onPointerCancel={endDrag} />
                        <span className="clip-name" dir="auto">{c.kind === 'text' ? c.text?.content || c.name : c.name}</span>
                        {c.speed !== 1 && <span className="clip-badge">{c.speed}x</span>}
                        <span className="handle r" onPointerDown={(e) => beginDrag(e, c, 'r')} onPointerMove={onDragMove} onPointerUp={endDrag} onPointerCancel={endDrag} />
                      </div>
                    ))}
                </div>
              </div>
            ))}
          </div>
          <div className="playhead" ref={playheadRef} style={{ left: LABEL_W }} />
        </div>
      </div>
    </div>
  );
}
