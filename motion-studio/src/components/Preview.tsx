import { useEffect, useRef } from 'react';
import { useStore } from '../hooks';
import { getState, setProp, setTool, pushHistory, select, finishPath, setPenPts } from '../store';
import { ancestorMatrix, hitTest, layerMatrix, layerSize, renderProject, syncMedia } from '../render';
import { ctxList, findLayer, ctxOffset } from '../model';
import { registerPreviewCanvas } from '../export';
import { valueAt } from '../animate';
import { useT } from '../hooks';
import type { PathPoint, Project } from '../types';

function drawOverlay(ctx: CanvasRenderingContext2D, project: Project, time: number, selection: string[], editPath: string[], penPts: PathPoint[], unit: number) {
  const { M, t } = ancestorMatrix(project.layers, editPath, time);
  const list = ctxList(project.layers, editPath);
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  for (const l of list) {
    if (!selection.includes(l.id)) continue;
    const lt = t - l.start;
    const { w, h } = layerSize(l, lt);
    const L = layerMatrix(l, lt);
    ctx.save();
    ctx.setTransform(M.multiply(L));
    ctx.strokeStyle = '#4fd1ff';
    ctx.lineWidth = 2 * unit;
    ctx.setLineDash([8 * unit, 6 * unit]);
    ctx.strokeRect(-w / 2, -h / 2, w, h);
    ctx.setLineDash([]);
    ctx.fillStyle = '#4fd1ff';
    const r = 5 * unit;
    for (const [x, y] of [[-w / 2, -h / 2], [w / 2, -h / 2], [w / 2, h / 2], [-w / 2, h / 2]]) {
      ctx.fillRect(x - r, y - r, 2 * r, 2 * r);
    }
    ctx.restore();
  }
  if (penPts.length) {
    ctx.save();
    ctx.setTransform(M); // pen points live in composition space
    ctx.strokeStyle = '#ffd166';
    ctx.fillStyle = '#ffd166';
    ctx.lineWidth = 2 * unit;
    ctx.beginPath();
    penPts.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
    ctx.stroke();
    for (const p of penPts) {
      ctx.beginPath();
      ctx.arc(p.x, p.y, 6 * unit, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }
}

export function Preview() {
  const t = useT();
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const project = useStore((s) => s.project);
  const time = useStore((s) => s.time);
  const playing = useStore((s) => s.playing);
  const selection = useStore((s) => s.selection);
  const editPath = useStore((s) => s.editPath);
  const tool = useStore((s) => s.tool);
  const penPts = useStore((s) => s.penPts);
  const mediaTick = useStore((s) => s.mediaTick);
  const exporting = useStore((s) => s.exporting);
  const dragRef = useRef<{ before: Project; origin: Record<string, { x: number; y: number }>; sx: number; sy: number; moved: boolean } | null>(null);
  const penDrag = useRef<{ idx: number } | null>(null);

  useEffect(() => { registerPreviewCanvas(canvasRef.current); return () => registerPreviewCanvas(null); }, []);

  // draw
  useEffect(() => {
    const c = canvasRef.current;
    if (!c) return;
    if (c.width !== project.width || c.height !== project.height) {
      c.width = project.width;
      c.height = project.height;
    }
    const ctx = c.getContext('2d')!;
    syncMedia(project.layers, time, playing);
    renderProject(ctx, project, time);
    if (!exporting) {
      const rect = c.getBoundingClientRect();
      const unit = rect.width ? project.width / rect.width : 1;
      drawOverlay(ctx, project, time, selection, editPath, penPts, unit);
    }
  }, [project, time, playing, selection, editPath, penPts, mediaTick, exporting]);

  const toWorld = (e: { clientX: number; clientY: number }) => {
    const c = canvasRef.current!;
    const r = c.getBoundingClientRect();
    const s = getState();
    return {
      x: ((e.clientX - r.left) / r.width) * s.project.width,
      y: ((e.clientY - r.top) / r.height) * s.project.height,
    };
  };

  const ctxPoint = (wp: { x: number; y: number }) => {
    const s = getState();
    const { M } = ancestorMatrix(s.project.layers, s.editPath, s.time);
    const q = M.inverse().transformPoint(new DOMPoint(wp.x, wp.y));
    return { x: q.x, y: q.y };
  };

  const onPointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const s = getState();
    const wp = toWorld(e);
    const cp = ctxPoint(wp);
    if (s.tool === 'pen') {
      (e.target as HTMLElement).setPointerCapture(e.pointerId);
      const pt: PathPoint = { x: cp.x, y: cp.y, hx: 0, hy: 0 };
      // click close to the first point closes the path
      if (s.penPts.length > 2 && Math.hypot(cp.x - s.penPts[0].x, cp.y - s.penPts[0].y) < 14) {
        finishPath(s.penPts, true);
        return;
      }
      setPenPts([...s.penPts, pt]);
      penDrag.current = { idx: s.penPts.length };
      return;
    }
    const list = ctxList(s.project.layers, s.editPath);
    const hit = hitTest(list, cp.x, cp.y, s.time - ctxOffset(s.project.layers, s.editPath));
    if (!hit) {
      if (!e.shiftKey) select([]);
      return;
    }
    let ids = s.selection;
    if (e.shiftKey) ids = ids.includes(hit) ? ids.filter((i) => i !== hit) : [...ids, hit];
    else if (!ids.includes(hit)) ids = [hit];
    select(ids);
    const origin: Record<string, { x: number; y: number }> = {};
    const off = ctxOffset(s.project.layers, s.editPath);
    for (const id of ids) {
      const l = findLayer(s.project.layers, id);
      if (!l || l.locked) continue;
      const lt = s.time - off - l.start;
      origin[id] = { x: valueAt(l, 'x', lt), y: valueAt(l, 'y', lt) };
    }
    dragRef.current = { before: s.project, origin, sx: wp.x, sy: wp.y, moved: false };
    (e.target as HTMLElement).setPointerCapture(e.pointerId);
  };

  const onPointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const s = getState();
    const wp = toWorld(e);
    if (s.tool === 'pen' && penDrag.current) {
      const cp = ctxPoint(wp);
      const idx = penDrag.current.idx;
      const pts = s.penPts.map((p, i) => (i === idx ? { ...p, hx: cp.x - p.x, hy: cp.y - p.y } : p));
      setPenPts(pts);
      return;
    }
    const d = dragRef.current;
    if (!d) return;
    // convert world delta into the ctx space (ignores comp scale/rotation for drags)
    const dx = wp.x - d.sx, dy = wp.y - d.sy;
    if (!d.moved && Math.hypot(dx, dy) < 2) return;
    d.moved = true;
    for (const [id, o] of Object.entries(d.origin)) {
      setProp(id, 'x', Math.round(o.x + dx), { record: false });
      setProp(id, 'y', Math.round(o.y + dy), { record: false });
    }
  };

  const onPointerUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const s = getState();
    if (penDrag.current) { penDrag.current = null; return; }
    const d = dragRef.current;
    dragRef.current = null;
    if (d && d.moved) pushHistory(d.before);
    void e;
    void s;
  };

  const onDoubleClick = () => {
    const s = getState();
    if (s.tool === 'pen' && s.penPts.length > 1) finishPath(s.penPts, false);
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const s = getState();
      if (s.tool !== 'pen') return;
      if (e.key === 'Enter') { e.preventDefault(); finishPath(s.penPts, false); }
      else if (e.key.toLowerCase() === 'c' && !e.ctrlKey && !e.metaKey) { if (s.penPts.length > 2) finishPath(s.penPts, true); }
      else if (e.key === 'Escape') { setPenPts([]); setTool('select'); }
      else if (e.key === 'Backspace') { setPenPts(s.penPts.slice(0, -1)); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  return (
    <div className="preview">
      <canvas
        ref={canvasRef}
        className={tool === 'pen' ? 'pen-cursor' : ''}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
        onDoubleClick={onDoubleClick}
        aria-label="preview"
      />
      {tool === 'pen' && (
        <div className="pen-bar">
          <span>{t('penHint')}</span>
          <button onClick={() => finishPath(getState().penPts, false)}>{t('finishOpen')}</button>
          <button onClick={() => finishPath(getState().penPts, true)}>{t('finishClosed')}</button>
          <button onClick={() => { setPenPts([]); setTool('select'); }}>{t('penCancel')}</button>
        </div>
      )}
      {!project.layers.length && <div className="empty-hint">{t('sceneEmpty')}</div>}
    </div>
  );
}
