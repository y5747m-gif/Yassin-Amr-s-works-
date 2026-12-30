import { useEffect } from 'react';
import { Toolbar } from './components/Toolbar';
import { Sidebar } from './components/Sidebar';
import { Preview } from './components/Preview';
import { Timeline } from './components/Timeline';
import { GraphEditor } from './components/GraphEditor';
import { Inspector } from './components/Inspector';
import { useStore, useT } from './hooks';
import {
  getState, setState, setTime, togglePlay, undo, redo, deleteSelected, duplicateSelected,
  splitAtPlayhead, setTool, groupSelected, scheduleSave, copySelected, pasteClipboard,
} from './store';
import { ensureMedia, ensureAudio } from './media';

export default function App() {
  const project = useStore((s) => s.project);
  const lang = useStore((s) => s.lang);
  const toastMsg = useStore((s) => s.toast);
  const view = useStore((s) => s.view);

  useEffect(() => { document.documentElement.lang = lang; document.documentElement.dir = lang === 'ar' ? 'rtl' : 'ltr'; }, [lang]);

  // autosave
  useEffect(() => {
    scheduleSave();
  }, [project]);

  // load media for every asset in the project
  useEffect(() => {
    const kinds = new Map<string, 'image' | 'video' | 'audio'>();
    const walk = (layers: typeof project.layers) => layers.forEach((l) => {
      if (l.media) kinds.set(l.media.assetId, l.kind === 'video' ? 'video' : l.kind === 'audio' ? 'audio' : 'image');
      if (l.children) walk(l.children);
    });
    walk(project.layers);
    kinds.forEach((kind, id) => { void ensureMedia(id, kind); });
  }, [project]);

  // playback clock
  useEffect(() => {
    let raf = 0;
    let last = performance.now();
    const tick = (now: number) => {
      const dt = Math.min(0.1, (now - last) / 1000);
      last = now;
      const s = getState();
      if (s.playing) {
        let nt = s.time + dt;
        if (nt >= s.project.duration) {
          if (s.loop && !s.exporting) nt = 0;
          else {
            setState({ time: s.project.duration, playing: false });
            raf = requestAnimationFrame(tick);
            return;
          }
        }
        setState({ time: nt });
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, []);

  // keyboard shortcuts
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement;
      if (target.closest('input, textarea, select')) return;
      const mod = e.ctrlKey || e.metaKey;
      const k = e.key.toLowerCase();
      if (mod && k === 'z' && !e.shiftKey) { e.preventDefault(); undo(); return; }
      if (mod && (k === 'y' || (k === 'z' && e.shiftKey))) { e.preventDefault(); redo(); return; }
      if (mod && k === 'd') { e.preventDefault(); duplicateSelected(); return; }
      if (mod && k === 'g') { e.preventDefault(); groupSelected(); return; }
      if (mod && k === 'c') { e.preventDefault(); copySelected(); return; }
      if (mod && k === 'v') { e.preventDefault(); pasteClipboard(); return; }
      if (e.key === ' ') { e.preventDefault(); ensureAudio(); togglePlay(); return; }
      if (e.key === 'Delete' || e.key === 'Backspace') { if (getState().tool === 'select' && !getState().nodeMode) { e.preventDefault(); deleteSelected(); } return; }
      if (k === 'v') setTool('select');
      if (k === 'p') setTool(getState().tool === 'pen' ? 'select' : 'pen');
      if (k === 's' && !mod) splitAtPlayhead();
      if (e.key === 'Home') setTime(0);
      if (e.key === 'End') setTime(getState().project.duration);
      if (e.key === 'ArrowLeft') setTime(getState().time - 1 / getState().project.fps);
      if (e.key === 'ArrowRight') setTime(getState().time + 1 / getState().project.fps);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  return (
    <div className="app">
      <Toolbar />
      <div className="workspace">
        <Sidebar />
        <main className="center">
          <Preview />
          {view === 'graph' ? <GraphEditor /> : <Timeline />}
        </main>
        <Inspector />
      </div>
      {toastMsg && <div className="toast">{toastMsg}</div>}
    </div>
  );
}
