import { useRef, useState } from 'react';
import { useStore, useT } from '../hooks';
import { getState, setState, togglePlay, undo, redo, setLang, replaceProject, toast, setView, setNodeMode } from '../store';
import { fmtTime, makeProject, findLayer } from '../model';
import { buildBundle, readBundle } from '../storage';
import { ProjectDialog, ExportDialog } from './Dialogs';

export function Toolbar() {
  const t = useT();
  const project = useStore((s) => s.project);
  const time = useStore((s) => s.time);
  const playing = useStore((s) => s.playing);
  const loop = useStore((s) => s.loop);
  const zoom = useStore((s) => s.zoom);
  const autoKey = useStore((s) => s.autoKey);
  const lang = useStore((s) => s.lang);
  const tool = useStore((s) => s.tool);
  const view = useStore((s) => s.view);
  const nodeMode = useStore((s) => s.nodeMode);
  const selectedPath = useStore((s) => { const id = s.selection[0]; const f = id && s.selection.length === 1 ? findLayer(s.project.layers, id) : undefined; return !!f?.shape && f.shape.kind === 'path'; });
  const past = useStore((s) => s.past.length);
  const future = useStore((s) => s.future.length);
  const [showProject, setShowProject] = useState(false);
  const [showExport, setShowExport] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  const saveFile = async () => {
    const blob = await buildBundle(getState().project);
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `${getState().project.name.replace(/[^\w\-]+/g, '_') || 'project'}.kinetiq.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 4000);
    toast(t('saved'));
  };

  const openFile = async (file: File | undefined) => {
    if (!file) return;
    try {
      const p = await readBundle(await file.text());
      replaceProject(p);
      toast(t('imported'));
    } catch {
      toast('⚠');
    }
  };

  const newProject = () => {
    if (!confirm(t('new') + '?')) return;
    replaceProject(makeProject('Untitled', 1920, 1080));
  };

  return (
    <header className="toolbar">
      <div className="brand">
        <span className="logo" />
        <b>Kinetiq</b>
      </div>

      <div className="group">
        <button onClick={newProject} title={t('new')}>＋</button>
        <button onClick={() => fileRef.current?.click()} title={t('open')}>📂</button>
        <button onClick={saveFile} title={t('save')}>💾</button>
        <input ref={fileRef} type="file" accept=".json,application/json" hidden onChange={(e) => { void openFile(e.target.files?.[0]); e.target.value = ''; }} />
        <button onClick={() => setShowProject(true)} title={t('projectSettings')}>⚙</button>
      </div>

      <div className="group">
        <button onClick={undo} disabled={!past} title={t('undo')}>↶</button>
        <button onClick={redo} disabled={!future} title={t('redo')}>↷</button>
      </div>

      <div className="group">
        <button className={tool === 'select' ? 'on' : ''} onClick={() => setState({ tool: 'select', penPts: [] })} title={t('select')}>↖</button>
        <button className={tool === 'pen' ? 'on' : ''} onClick={() => setState({ tool: tool === 'pen' ? 'select' : 'pen', penPts: [], nodeMode: false })} title={t('pen')}>✎</button>
        <button className={nodeMode ? 'on' : ''} disabled={!selectedPath} onClick={() => setNodeMode(!nodeMode)} title={t('nodeEdit')}>◇</button>
      </div>

      <div className="group">
        <button className={view === 'timeline' ? 'on' : ''} onClick={() => setView('timeline')}>▤ {t('timeline')}</button>
        <button className={view === 'graph' ? 'on' : ''} onClick={() => setView('graph')} title={t('graphHint')}>〜 {t('graph')}</button>
      </div>

      <div className="transport">
        <button className="play" onClick={togglePlay} title={playing ? t('pause') : t('play')}>{playing ? '❚❚' : '▶'}</button>
        <span className="timecode">{fmtTime(time, project.fps)} / {fmtTime(project.duration, project.fps)}</span>
        <button className={loop ? 'on' : ''} onClick={() => setState({ loop: !loop })} title={t('loop')}>⟲</button>
        <label className="check small"><input type="checkbox" checked={autoKey} onChange={(e) => setState({ autoKey: e.target.checked })} />{t('autoKey')}</label>
      </div>

      <div className="group">
        <label className="small" title={t('zoom')}>⤢
          <input type="range" min={20} max={300} value={zoom} onChange={(e) => setState({ zoom: Number(e.target.value) })} />
        </label>
      </div>

      <div className="group grow-right">
        <button onClick={() => setShowExport(true)} className="primary">⬇ {t('export')}</button>
        <button onClick={() => setLang(lang === 'ar' ? 'en' : 'ar')}>{t('lang')}</button>
      </div>

      {showProject && <ProjectDialog onClose={() => setShowProject(false)} />}
      {showExport && <ExportDialog onClose={() => setShowExport(false)} />}
    </header>
  );
}
