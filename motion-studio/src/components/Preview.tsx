import { useEffect, useRef, useState } from 'react';
import { useStore, useT } from '../hooks';
import { getState, setProp, setTool, pushHistory, select, finishPath, setPenPts, patchText, type EditorState } from '../store';
import { ancestorMatrix, hitTest, layerMatrix, layerSize, renderProject, syncMedia } from '../render';
import { ctxList, findLayer, ctxOffset } from '../model';
import { registerPreviewCanvas } from '../export';
import { valueAt } from '../animate';
import type { Layer, PathPoint, Project } from '../types';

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
    // rotation handle
    if (l.kind !== 'comp') {
      const ry = -h / 2 - 36 * unit;
      ctx.beginPath();
      ctx.moveTo(0, -h / 2);
      ctx.lineTo(0, ry);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(0, ry, 7 * unit, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.fillStyle = '#4fd1ff';
    const r = 6 * unit;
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

type Handle = { kind: 'corner' | 'rotate'; layer: Layer; lt: number; M: DOMMatrix };

/** Resize / rotate handle under the pointer (composition space point cp). */
function findHandle(s: EditorState, cp: { x: number; y: number }, unit: number): Handle | null {
  if (s.selection.length !== 1) return null;
  const id = s.selection[0];
  const l = ctxList(s.project.layers, s.editPath).find((x) => x.id === id);
  if (!l || l.locked || l.kind === 'comp') return null;
  const lt = s.time - ctxOffset(s.project.layers, s.editPath) - l.start;
  const M = layerMatrix(l, lt);
  const q = M.inverse().transformPoint(new DOMPoint(cp.x, cp.y));
  const { w, h } = layerSize(l, lt);
  const tol = 12 * unit;
  if (Math.hypot(q.x, q.y - (-h / 2 - 36 * unit)) < tol) return { kind: 'rotate', layer: l, lt, M };
  for (const sx of [-1, 1]) for (const sy of [-1, 1]) {
    if (Math.hypot(q.x - (sx * w) / 2, q.y - (sy * h) / 2) < tol) return { kind: 'corner', layer: l, lt, M };
  }
  return null;
}

export function Preview() {
  const t = useT();
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const project = useStore((s) => s.project);
  const time = useStore((s) => s.time);
  const playing = useStore((s) => s.playing);
  const selection = useStore((s) => s.selection);
  const editPath = useStore((s) => s.editPath);
  const tool = useStore((s) => s.tool);
  const penPts = useStore((s) => s.penPts);
  const mediaTick = useStore((s) => s.mediaTick);
  const exporting = useStore((s) => s.exporting);
  const [editId, setEditId] = useState<string | null>(null);
  const editBefore = useRef<Project | null>(null);

  const dragRef = useRef<{ before: Project; origin: Record<string, { x: number; y: number }>; sx: number; sy: number; moved: boolean } | null>(null);
  const handleRef = useRef<{
    kind: 'corner' | 'rotate'; id: string; before: Project; inv: DOMMatrix; cx: number; cy: number;
    q0: number; s0: number; text: boolean; moved: boolean;
  } | null>(null);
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

  const unitOf = () => {
    const r = canvasRef.current!.getBoundingClientRect();
    return getState().project.width / (r.width || 1);
  };

  const toWorld = (e: { clientX: number; clientY: number }) => {
    const r = canvasRef.current!.getBoundingClientRect();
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
      if (s.penPts.length > 2 && Math.hypot(cp.x - s.penPts[0].x, cp.y - s.penPts[0].y) < 14 * unitOf()) {
        finishPath(s.penPts, true);
        return;
      }
      setPenPts([...s.penPts, pt]);
      penDrag.current = { idx: s.penPts.length };
      return;
    }
    setEditId(null);
    const handle = findHandle(s, cp, unitOf());
    if (handle) {
      const { layer: l, lt, M } = handle;
      const c = M.transformPoint(new DOMPoint(0, 0));
      const inv = M.inverse();
      const q0 = inv.transformPoint(new DOMPoint(cp.x, cp.y));
      handleRef.current = {
        kind: handle.kind, id: l.id, before: s.project, inv, cx: c.x, cy: c.y,
        q0: Math.max(1, Math.hypot(q0.x, q0.y)), s0: valueAt(l, 'scale', lt),
        text: l.kind === 'text', moved: false,
      };
      (e.target as HTMLElement).setPointerCapture(e.pointerId);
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
      setPenPts(s.penPts.map((p, i) => (i === idx ? { ...p, hx: cp.x - p.x, hy: cp.y - p.y } : p)));
      return;
    }
    const h = handleRef.current;
    if (h) {
      const cp = ctxPoint(wp);
      h.moved = true;
      if (h.kind === 'rotate') {
        let deg = (Math.atan2(cp.y - h.cy, cp.x - h.cx) * 180) / Math.PI + 90;
        if (e.shiftKey) deg = Math.round(deg / 15) * 15;
        setProp(h.id, 'rotation', Math.round(((deg % 360) + 360) % 360), { record: false });
      } else {
        const q = h.inv.transformPoint(new DOMPoint(cp.x, cp.y));
        const l = findLayer(s.project.layers, h.id);
        if (!l) return;
        if (h.text) {
          const f = Math.hypot(q.x, q.y) / h.q0;
          setProp(h.id, 'scale', Math.max(0.05, +(h.s0 * f).toFixed(3)), { record: false });
        } else {
          setProp(h.id, 'w', Math.max(4, Math.round(Math.abs(q.x) * 2)), { record: false });
          setProp(h.id, 'h', Math.max(4, Math.round(Math.abs(q.y) * 2)), { record: false });
        }
      }
      return;
    }
    const d = dragRef.current;
    if (!d) return;
    const dx = wp.x - d.sx, dy = wp.y - d.sy;
    if (!d.moved && Math.hypot(dx, dy) < 2) return;
    d.moved = true;
    for (const [id, o] of Object.entries(d.origin)) {
      setProp(id, 'x', Math.round(o.x + dx), { record: false });
      setProp(id, 'y', Math.round(o.y + dy), { record: false });
    }
  };

  const onPointerUp = () => {
    if (penDrag.current) { penDrag.current = null; return; }
    const h = handleRef.current;
    handleRef.current = null;
    if (h && h.moved) pushHistory(h.before);
    const d = dragRef.current;
    dragRef.current = null;
    if (d && d.moved) pushHistory(d.before);
  };

  const onDoubleClick = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const s = getState();
    if (s.tool === 'pen') {
      if (s.penPts.length > 1) finishPath(s.penPts, false);
      return;
    }
    const cp = ctxPoint(toWorld(e));
    const hit = hitTest(ctxList(s.project.layers, s.editPath), cp.x, cp.y, s.time - ctxOffset(s.project.layers, s.editPath));
    const l = hit ? ctxList(s.project.layers, s.editPath).find((x) => x.id === hit) : undefined;
    if (l && l.kind === 'text' && !l.locked) {
      select([l.id]);
      editBefore.current = s.project;
      setEditId(l.id);
    }
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const s = getState();
      if (e.key === 'Escape') { setEditId(null); if (s.tool === 'pen') { setPenPts([]); setTool('select'); } else select([]); return; }
      if (s.tool !== 'pen') return;
      if (e.key === 'Enter') { e.preventDefault(); finishPath(s.penPts, false); }
      else if (e.key.toLowerCase() === 'c' && !e.ctrlKey && !e.metaKey) { if (s.penPts.length > 2) finishPath(s.penPts, true); }
      else if (e.key === 'Backspace') { setPenPts(s.penPts.slice(0, -1)); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  // on-canvas text editor box (positioned over the layer's screen rectangle)
  let editBox: { left: number; top: number; width: number; height: number; scale: number; layer: Layer } | null = null;
  const cv = canvasRef.current, box = containerRef.current;
  if (editId && cv && box) {
    const l = findLayer(project.layers, editId);
    if (l && l.kind === 'text') {
      const { M: Ma, t: ct } = ancestorMatrix(project.layers, editPath, time);
      const lt = ct - l.start;
      const M = Ma.multiply(layerMatrix(l, lt));
      const { w, h } = layerSize(l, lt);
      const pts = [[-w / 2, -h / 2], [w / 2, -h / 2], [w / 2, h / 2], [-w / 2, h / 2]].map(([x, y]) => M.transformPoint(new DOMPoint(x, y)));
      const minX = Math.min(...pts.map((p) => p.x)), maxX = Math.max(...pts.map((p) => p.x));
      const minY = Math.min(...pts.map((p) => p.y)), maxY = Math.max(...pts.map((p) => p.y));
      const r = cv.getBoundingClientRect(), cr = box.getBoundingClientRect();
      const k = r.width / project.width;
      editBox = {
        left: r.left - cr.left + minX * k, top: r.top - cr.top + minY * k,
        width: Math.max(40, (maxX - minX) * k), height: Math.max(28, (maxY - minY) * k),
        scale: k, layer: l,
      };
    }
  }

  return (
    <div className="preview" ref={containerRef}>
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
      {editBox && (
        <textarea
          className="canvas-text"
          autoFocus
          dir={editBox.layer.text?.rtl ? 'rtl' : 'ltr'}
          value={editBox.layer.text?.content ?? ''}
          style={{
            left: editBox.left, top: editBox.top, width: editBox.width, height: editBox.height,
            fontSize: Math.max(8, (editBox.layer.text?.size ?? 40) * editBox.scale),
            color: editBox.layer.text?.color, textAlign: editBox.layer.text?.align,
          }}
          onChange={(e) => editId && patchText(editId, { content: e.target.value, rtl: /[\u0600-\u06FF]/.test(e.target.value) }, false)}
          onBlur={() => {
            if (editBefore.current) pushHistory(editBefore.current);
            editBefore.current = null;
            setEditId(null);
          }}
          onKeyDown={(e) => { if (e.key === 'Escape') (e.target as HTMLTextAreaElement).blur(); }}
        />
      )}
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
