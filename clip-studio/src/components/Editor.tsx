import { useEffect, useRef, useState } from 'react';
import { Preview } from './Preview';
import { Timeline } from './Timeline';
import { Panels, PANEL_TITLE } from './Panels';
import { ExportSheet } from './ExportSheet';
import { useT } from '../hooks';
import { clock, importFile, replaceWithFile, importAssetOnly } from '../media';
import {
  deleteClip,
  duplicateClip,
  extractAudio,
  findClip,
  freezeFrame,
  splitClip,
  toggleMarker,
  addTextClip,
} from '../model';
import { closeProject, commit, getState, redo, setState, undo, useStore, toast, breakCoalesce } from '../store';
import type { Panel } from '../store';
import type { Clip } from '../types';

type ToolDef = { id: string; label: string; icon: string; run: () => void; show?: boolean };

export function Editor() {
  const t = useT();
  const project = useStore((s) => s.project);
  const sel = useStore((s) => s.sel);
  const panel = useStore((s) => s.panel);
  const exportOpen = useStore((s) => s.exportOpen);
  const saving = useStore((s) => s.saving);
  const canUndo = useStore((s) => s.undo.length > 0);
  const canRedo = useStore((s) => s.redo.length > 0);
  const [busy, setBusy] = useState<string | null>(null);
  const [replaceFor, setReplaceFor] = useState<string | null>(null);
  const galleryRef = useRef<HTMLInputElement>(null);
  const filesRef = useRef<HTMLInputElement>(null);
  const cameraRef = useRef<HTMLInputElement>(null);
  const audioRef = useRef<HTMLInputElement>(null);
  const imageRef = useRef<HTMLInputElement>(null);
  const replaceRef = useRef<HTMLInputElement>(null);

  const selClip: Clip | undefined = project && sel ? findClip(project, sel) : undefined;

  // A newly opened project starts at the beginning.
  useEffect(() => {
    clock.set(0);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Keyboard shortcuts (tablets and keyboards): Space play/pause, Delete, Ctrl+Z / Ctrl+Y.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)) return;
      const mod = e.ctrlKey || e.metaKey;
      if (e.code === 'Space') {
        e.preventDefault();
        const s = getState();
        if (!s.project || s.exportOpen) return;
        setState({ playing: !s.playing });
      } else if ((e.key === 'Delete' || e.key === 'Backspace') && getState().sel) {
        e.preventDefault();
        removeSelected();
      } else if (mod && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        if (e.shiftKey) redo();
        else undo();
      } else if (mod && e.key.toLowerCase() === 'y') {
        e.preventDefault();
        redo();
      } else if (e.key === 'Escape') {
        setState({ sel: null, panel: null });
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (!project) return null;

  const selectNewest = () => {
    const p = getState().project;
    if (p && p.clips.length) setState({ sel: p.clips[p.clips.length - 1].id });
  };

  const handleFiles = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    setBusy(t('importing'));
    for (const f of Array.from(files)) {
      await importFile(f);
    }
    setBusy(null);
    selectNewest();
  };

  const handleAudio = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    setBusy(t('importing'));
    for (const f of Array.from(files)) await importFile(f);
    setBusy(null);
    selectNewest();
  };

  const handleReplace = async (files: FileList | null) => {
    if (!files || files.length === 0 || !replaceFor) return;
    setBusy(t('importing'));
    await replaceWithFile(replaceFor, files[0]);
    setBusy(null);
    setReplaceFor(null);
  };

  const removeSelected = () => {
    const id = getState().sel;
    if (!id) return;
    breakCoalesce();
    commit((p) => deleteClip(p, id));
    setState({ sel: null, panel: null });
  };

  const onSplit = () => {
    if (!selClip) return;
    const at = clock.get();
    if (at <= selClip.start || at >= selClip.start + selClip.duration) {
      toast(t('tapToSelect'));
      return;
    }
    breakCoalesce();
    commit((p) => splitClip(p, selClip.id, at));
  };

  const onDuplicate = () => {
    if (!selClip) return;
    const { project: next, clipId } = duplicateClip(getState().project!, selClip.id);
    breakCoalesce();
    commit(() => next);
    setState({ sel: clipId });
  };

  const onFreeze = () => {
    if (!selClip) return;
    breakCoalesce();
    commit((p) => freezeFrame(p, selClip.id, clock.get()));
  };

  const onExtract = () => {
    if (!selClip) return;
    breakCoalesce();
    commit((p) => extractAudio(p, selClip.id));
  };

  const onMarker = () => {
    breakCoalesce();
    commit((p) => toggleMarker(p, clock.get()));
  };

  const onText = () => {
    const at = clock.get();
    const { project: next, clipId } = addTextClip(getState().project!, at);
    breakCoalesce();
    commit(() => next);
    setState({ sel: clipId, panel: 'text' });
  };

  const openPanel = (p: Panel) => setState({ panel: p });

  const globalTools: ToolDef[] = [
    { id: 'add', label: t('addMedia'), icon: '＋', run: () => openPanel('add') },
    { id: 'text', label: t('text'), icon: 'T', run: onText },
    { id: 'audio', label: t('audio'), icon: '♫', run: () => audioRef.current?.click() },
    { id: 'canvas', label: t('canvas'), icon: '▢', run: () => openPanel('canvas') },
    { id: 'marker', label: t('marker'), icon: '◆', run: onMarker },
  ];

  const kind = selClip?.kind;
  const clipTools: ToolDef[] = selClip
    ? [
        { id: 'split', label: t('split'), icon: '✂', run: onSplit },
        { id: 'dup', label: t('dupClip'), icon: '⧉', run: onDuplicate },
        { id: 'del', label: t('delClip'), icon: '🗑', run: removeSelected },
        { id: 'speed', label: t('speed'), icon: '⏩', run: () => openPanel('speed'), show: kind !== 'image' && kind !== 'text' },
        { id: 'volume', label: t('volume'), icon: '🔊', run: () => openPanel('volume'), show: kind === 'video' || kind === 'audio' },
        { id: 'opacity', label: t('opacity'), icon: '◐', run: () => openPanel('opacity') },
        { id: 'filters', label: t('filters'), icon: '✦', run: () => openPanel('filters'), show: kind !== 'audio' && kind !== 'text' },
        { id: 'adjust', label: t('adjust'), icon: '☼', run: () => openPanel('adjust'), show: kind !== 'audio' && kind !== 'text' },
        { id: 'transform', label: t('transform'), icon: '⟳', run: () => openPanel('transform'), show: kind !== 'audio' },
        { id: 'crop', label: t('crop'), icon: '⛶', run: () => openPanel('crop'), show: kind === 'video' || kind === 'image' },
        { id: 'freeze', label: t('freeze'), icon: '❄', run: onFreeze, show: kind === 'video' },
        { id: 'extract', label: t('extractAudio'), icon: '♪', run: onExtract, show: kind === 'video' },
        { id: 'replace', label: t('replace'), icon: '⇄', run: () => { setReplaceFor(selClip.id); replaceRef.current?.click(); }, show: kind !== 'text' },
        { id: 'edittext', label: t('editText'), icon: 'Aa', run: () => openPanel('text'), show: kind === 'text' },
      ].filter((x) => x.show !== false)
    : [];

  const tools = selClip ? clipTools : globalTools;

  const title = panel ? PANEL_TITLE(panel, t) : '';

  return (
    <div className="editor">
      <header className="topbar">
        <button className="ghost" onClick={() => closeProject()} aria-label={t('back')}>→</button>
        <div className="top-group">
          <button className="ghost" onClick={undo} disabled={!canUndo} aria-label={t('undo')}>↶</button>
          <button className="ghost" onClick={redo} disabled={!canRedo} aria-label={t('redo')}>↷</button>
        </div>
        <span className="project-title" dir="auto">{project.name}</span>
        <span className="save-state small muted">{saving === 'saved' ? '✓' : saving === 'saving' ? '…' : '•'}</span>
        <button className="pill" onClick={() => openPanel('canvas')} aria-label={t('aspect')}>{project.aspect}</button>
        <button className="primary" onClick={() => { setState({ playing: false, sel: null, exportOpen: true }); }}>{t('export')}</button>
      </header>

      <main className="stage">
        <Preview />
      </main>

      <Timeline />

      <footer className="toolbar">
        {panel ? (
          <Panels
            panel={panel}
            clip={selClip}
            title={title}
            onClose={() => setState({ panel: null })}
            pick={{
              gallery: () => galleryRef.current?.click(),
              files: () => filesRef.current?.click(),
              camera: () => cameraRef.current?.click(),
              image: () => imageRef.current?.click(),
            }}
          />
        ) : (
          <>
            {selClip && <div className="sel-hint small"><span dir="auto">{selClip.name}</span><button className="ghost small-ghost" onClick={() => setState({ sel: null })}>{t('done')}</button></div>}
            <div className="tool-row" role="toolbar">
              {tools.map((tl) => (
                <button key={tl.id} className={`tool ${tl.id === 'del' ? 'danger' : ''}`} onClick={tl.run}>
                  <span className="tool-ic" aria-hidden>{tl.icon}</span>
                  <span className="tool-label">{tl.label}</span>
                </button>
              ))}
            </div>
          </>
        )}
      </footer>

      <input ref={galleryRef} type="file" accept="video/*,image/*" multiple hidden onChange={(e) => { void handleFiles(e.target.files); e.target.value = ''; }} />
      <input ref={filesRef} type="file" accept="video/*,image/*,audio/*" multiple hidden onChange={(e) => { void handleFiles(e.target.files); e.target.value = ''; }} />
      <input ref={cameraRef} type="file" accept="video/*,image/*" capture="environment" hidden onChange={(e) => { void handleFiles(e.target.files); e.target.value = ''; }} />
      <input ref={audioRef} type="file" accept="audio/*,video/*" hidden onChange={(e) => { void handleAudio(e.target.files); e.target.value = ''; }} />
      <input ref={imageRef} type="file" accept="image/*" hidden onChange={async (e) => {
        const a = e.target.files?.[0];
        e.target.value = '';
        if (!a) return;
        setBusy(t('importing'));
        const asset = await importAssetOnly(a);
        setBusy(null);
        if (asset) {
          commit((p) => ({ ...p, bg: { mode: 'image', color: p.bg.color, assetId: asset.id } }));
          toast(t('bgSet'));
        }
      }} />
      <input ref={replaceRef} type="file" accept="video/*,image/*,audio/*" hidden onChange={(e) => { void handleReplace(e.target.files); e.target.value = ''; }} />

      {busy && <div className="busy"><div className="spinner" />{busy}</div>}
      {exportOpen && <ExportSheet onClose={() => setState({ exportOpen: false })} />}

    </div>
  );
}
