import { useEffect, useRef, useState } from 'react';
import { canvasSize, projectDuration } from '../model';
import { renderer } from '../player';
import { clock } from '../media';
import { getState, setState, useStore } from '../store';
import { fmtTime, useT } from '../hooks';

const PREVIEW_SHORT = 540; // preview renders at a modest size so low-end phones stay smooth

export function Preview() {
  const t = useT();
  const project = useStore((s) => s.project);
  const playing = useStore((s) => s.playing);
  const safe = useStore((s) => s.safeZones);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const boxRef = useRef<HTMLDivElement>(null);
  const [now, setNow] = useState(0);
  const shownRef = useRef(0);

  const size = project
    ? canvasSize(project.aspect, PREVIEW_SHORT, project.assets.find((a) => a.kind !== 'audio' && a.width > 0) ?? undefined)
    : { w: 9, h: 16 };
  const sizeRef = useRef(size);
  sizeRef.current = size;

  const draw = (play: boolean) => {
    const c = canvasRef.current;
    const ctx = c?.getContext('2d');
    if (!c || !ctx) return;
    const want = sizeRef.current;
    if (c.width !== want.w || c.height !== want.h) {
      c.width = want.w;
      c.height = want.h;
    }
    renderer.render(ctx, c.width, c.height, clock.get(), play);
  };

  // Keep the canvas in the renderer's current project and redraw when media becomes ready.
  useEffect(() => {
    renderer.onFrame = () => {
      if (!getState().playing) draw(false);
    };
    renderer.setProject(project);
    draw(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [project]);

  useEffect(() => {
    draw(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [size.w, size.h]);

  // Scrubbing / seeking while paused.
  useEffect(() => {
    return clock.subscribe((t) => {
      // Update the timecode text at most every 100 ms to keep React out of the frame loop.
      if (Math.abs(t - shownRef.current) >= 0.1 || !getState().playing) {
        shownRef.current = t;
        setNow(t);
      }
      if (!getState().playing) draw(false);
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Playback loop: advances the clock and draws every frame while playing.
  useEffect(() => {
    if (!playing) {
      draw(false);
      return;
    }
    renderer.initAudio();
    let raf = 0;
    let last = performance.now();
    const tick = (ts: number) => {
      const dt = Math.min(0.1, (ts - last) / 1000);
      last = ts;
      const p = getState().project;
      const dur = p ? projectDuration(p) : 0;
      const next = clock.get() + dt;
      if (!p || next >= dur) {
        clock.set(dur);
        setState({ playing: false });
        draw(false);
        return;
      }
      clock.set(next);
      draw(true);
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [playing]);

  const dur = project ? projectDuration(project) : 0;

  const togglePlay = () => {
    if (!project || dur <= 0) return;
    if (!playing && clock.get() >= dur) clock.set(0);
    setState({ playing: !playing });
  };

  const fullscreen = () => {
    const el = boxRef.current;
    if (!el) return;
    if (document.fullscreenElement) void document.exitFullscreen();
    else void el.requestFullscreen?.().catch(() => {});
  };

  return (
    <div className="preview-wrap">
      <div className="preview" ref={boxRef} style={{ aspectRatio: `${size.w} / ${size.h}` }}>
        <canvas ref={canvasRef} className="preview-canvas" width={size.w} height={size.h} onClick={togglePlay} />
        {safe && <SafeZones />}
        {project && project.clips.length === 0 && <div className="preview-empty">{t('emptyTimeline')}</div>}
      </div>
      <div className="transport">
        <button className="round" onClick={togglePlay} aria-label={playing ? t('pause') : t('play')}>{playing ? '❚❚' : '▶'}</button>
        <span className="timecode">{fmtTime(now, true)} / {fmtTime(dur, true)}</span>
        <button className="pill small-pill" onClick={() => setState({ safeZones: !safe })}>{t('safeZones')}</button>
        <button className="pill small-pill" onClick={fullscreen}>{t('fullscreen')}</button>
      </div>
    </div>
  );
}

function SafeZones() {
  const t = useT();
  return (
    <div className="safe" aria-hidden>
      <div className="safe-inner" />
      <span className="safe-label top">{t('top')}</span>
      <span className="safe-label bottom">{t('bottom')}</span>
    </div>
  );
}
