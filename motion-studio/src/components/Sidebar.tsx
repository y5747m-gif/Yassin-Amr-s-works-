import { useRef, useState } from 'react';
import { useStore, useT } from '../hooks';
import { addLayer, insertTemplate, deleteTemplate, groupSelected, duplicateSelected, deleteSelected, toast, setTool, getState, applyPresetById, clearEffects } from '../store';
import { PRESETS, PRESET_CATS } from '../presets';
import { makeAudio, makeMedia, makeShape, makeText } from '../model';
import { importAsset } from '../media';
import { iconPoints, SHAPE_KINDS } from '../geometry';
import type { ShapeKind } from '../types';

export function Sidebar() {
  const t = useT();
  const project = useStore((s) => s.project);
  const templates = useStore((s) => s.templates);
  const selection = useStore((s) => s.selection);
  const tool = useStore((s) => s.tool);
  const lang = useStore((s) => s.lang);
  const imgRef = useRef<HTMLInputElement>(null);
  const vidRef = useRef<HTMLInputElement>(null);
  const audRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);

  const onFile = async (file: File | undefined, kind: 'image' | 'video' | 'audio') => {
    if (!file) return;
    setBusy(true);
    try {
      const a = await importAsset(file);
      const s = getState();
      const name = file.name.replace(/\.[^.]+$/, '');
      const layer = a.kind === 'audio'
        ? makeAudio(s.project, a.id, a.duration, name)
        : makeMedia(s.project, a.kind, a.id, a.w || 800, a.h || 600, a.duration, name);
      void kind;
      addLayer(layer);
      toast(t('imported'));
    } catch {
      toast('⚠');
    } finally {
      setBusy(false);
    }
  };

  const addShape = (kind: ShapeKind) => addLayer(makeShape(getState().project, kind, pickColor(kind)));

  return (
    <aside className="sidebar">
      <section>
        <h4>{t('library')}</h4>
        <div className="btn-grid">
          <button onClick={() => addLayer(makeText(getState().project, 'Text'))}>+ {t('addText')}</button>
          <button onClick={() => imgRef.current?.click()} disabled={busy}>+ {t('addImage')}</button>
          <button onClick={() => vidRef.current?.click()} disabled={busy}>+ {t('addVideo')}</button>
          <button onClick={() => audRef.current?.click()} disabled={busy}>+ {t('addAudio')}</button>
          <button className={tool === 'pen' ? 'on' : ''} onClick={() => setTool(tool === 'pen' ? 'select' : 'pen')}>✎ {t('pen')}</button>
        </div>
        <input ref={imgRef} type="file" accept="image/*" hidden onChange={(e) => { void onFile(e.target.files?.[0], 'image'); e.target.value = ''; }} />
        <input ref={vidRef} type="file" accept="video/*" hidden onChange={(e) => { void onFile(e.target.files?.[0], 'video'); e.target.value = ''; }} />
        <input ref={audRef} type="file" accept="audio/*" hidden onChange={(e) => { void onFile(e.target.files?.[0], 'audio'); e.target.value = ''; }} />
      </section>

      <section>
        <h4>{t('shapes')}</h4>
        <div className="shape-grid">
          {SHAPE_KINDS.map((s) => (
            <button key={s.kind} className="shape-btn" title={s.label} onClick={() => addShape(s.kind)}>
              <ShapeIcon kind={s.kind} />
            </button>
          ))}
        </div>
      </section>

      <section>
        <h4>{t('presets')}</h4>
        {!selection.length && <p className="muted small">{t('presetsNone')}</p>}
        {PRESET_CATS.map((cat) => (
          <div key={cat} className="preset-group">
            <div className="preset-cat">{t('cat_' + cat)}</div>
            <div className="preset-grid">
              {PRESETS.filter((p) => p.cat === cat).map((p) => (
                <button key={p.id} disabled={!selection.length} title={lang === 'ar' ? p.en : p.ar} onClick={() => applyPresetById(p.id)}>
                  {lang === 'ar' ? p.ar : p.en}
                </button>
              ))}
            </div>
          </div>
        ))}
        <button className="danger wide" disabled={!selection.length} onClick={() => clearEffects()}>{t('clearEffects')}</button>
      </section>

      <section>
        <h4>{t('groupComp')}</h4>
        <div className="btn-grid">
          <button disabled={!selection.length} onClick={() => groupSelected()}>❖ {t('groupComp')}</button>
          <button disabled={!selection.length} onClick={() => duplicateSelected()}>⧉ {t('duplicate')}</button>
          <button disabled={!selection.length} className="danger" onClick={() => deleteSelected()}>🗑 {t('delete')}</button>
        </div>
      </section>

      <section>
        <h4>{t('templates')}</h4>
        {templates.length === 0 && <p className="muted small">{t('noTemplates')}</p>}
        {templates.map((tp) => (
          <div key={tp.id} className="tpl-row">
            <span title={tp.name}>{tp.name}</span>
            <button onClick={() => insertTemplate(tp.id)}>{t('insertTemplate')}</button>
            <button className="danger" onClick={() => deleteTemplate(tp.id)}>✕</button>
          </div>
        ))}
      </section>
      <p className="muted small">{project.layers.length} layer(s)</p>
    </aside>
  );
}

const PALETTE = ['#6c5cff', '#4fd1ff', '#ff6b9a', '#ffd166', '#06d6a0', '#ef476f', '#118ab2', '#f78c6b'];
function pickColor(kind: ShapeKind) {
  return PALETTE[(kind.length * 7 + kind.charCodeAt(0)) % PALETTE.length];
}

function ShapeIcon({ kind }: { kind: ShapeKind }) {
  if (kind === 'ellipse') return <svg viewBox="0 0 100 100"><circle cx="50" cy="50" r="42" /></svg>;
  if (kind === 'ring') return <svg viewBox="0 0 100 100"><circle cx="50" cy="50" r="42" fill="none" stroke="currentColor" strokeWidth="12" /></svg>;
  if (kind === 'line') return <svg viewBox="0 0 100 100"><line x1="10" y1="50" x2="90" y2="50" stroke="currentColor" strokeWidth="10" strokeLinecap="round" /></svg>;
  if (kind === 'rect') return <svg viewBox="0 0 100 100"><rect x="10" y="22" width="80" height="56" /></svg>;
  if (kind === 'roundRect') return <svg viewBox="0 0 100 100"><rect x="10" y="22" width="80" height="56" rx="16" /></svg>;
  return <svg viewBox="0 0 100 100"><polygon points={iconPoints(kind) ?? ''} /></svg>;
}

