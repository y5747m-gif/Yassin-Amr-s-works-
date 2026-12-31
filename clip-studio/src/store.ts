import { useSyncExternalStore } from 'react';
import { loadProject, saveProject } from './db';
import type { Lang } from './i18n';
import type { Project } from './types';

export type Panel =
  | null
  | 'speed'
  | 'volume'
  | 'opacity'
  | 'filters'
  | 'adjust'
  | 'transform'
  | 'crop'
  | 'text'
  | 'canvas'
  | 'audio'
  | 'add';

export interface State {
  view: 'home' | 'editor';
  lang: Lang;
  project: Project | null;
  sel: string | null;
  playing: boolean;
  pxPerSec: number;
  panel: Panel;
  exportOpen: boolean;
  undo: Project[];
  redo: Project[];
  saving: 'saved' | 'saving' | 'dirty';
  snap: boolean;
  safeZones: boolean;
  toast: string | null;
}

const LIMIT = 100;
const RECOVER_KEY = 'kc.openProject';
const LANG_KEY = 'kc.lang';

const initialLang: Lang = (typeof localStorage !== 'undefined' && (localStorage.getItem(LANG_KEY) as Lang)) || 'ar';

let state: State = {
  view: 'home',
  lang: initialLang,
  project: null,
  sel: null,
  playing: false,
  pxPerSec: 60,
  panel: null,
  exportOpen: false,
  undo: [],
  redo: [],
  saving: 'saved',
  snap: true,
  safeZones: false,
  toast: null,
};

const listeners = new Set<() => void>();

export function getState(): State {
  return state;
}

export function setState(partial: Partial<State>): void {
  state = { ...state, ...partial };
  listeners.forEach((l) => l());
}

export function useStore<T>(selector: (s: State) => T): T {
  return useSyncExternalStore(
    (cb) => {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
    () => selector(state),
    () => selector(state),
  );
}

export function setLang(lang: Lang): void {
  localStorage.setItem(LANG_KEY, lang);
  document.documentElement.lang = lang;
  document.documentElement.dir = lang === 'ar' ? 'rtl' : 'ltr';
  setState({ lang });
}

export function toast(msg: string): void {
  setState({ toast: msg });
  window.setTimeout(() => {
    if (getState().toast === msg) setState({ toast: null });
  }, 2200);
}

// ---- autosave -------------------------------------------------------------

let saveTimer: number | undefined;

function scheduleSave(): void {
  setState({ saving: 'dirty' });
  window.clearTimeout(saveTimer);
  saveTimer = window.setTimeout(flushSave, 500);
}

export async function flushSave(): Promise<void> {
  window.clearTimeout(saveTimer);
  const p = getState().project;
  if (!p) return;
  setState({ saving: 'saving' });
  try {
    await saveProject(p);
    if (getState().project === p) setState({ saving: 'saved' });
  } catch {
    setState({ saving: 'dirty' });
    toast('ما قدرناش نحفظ. مساحة التخزين ممكن تكون خلصت');
  }
}

// ---- project lifecycle ----------------------------------------------------

export function openProject(p: Project): void {
  localStorage.setItem(RECOVER_KEY, p.id);
  setState({ project: p, view: 'editor', sel: null, playing: false, undo: [], redo: [], panel: null, exportOpen: false, saving: 'saved' });
}

export async function openById(id: string): Promise<boolean> {
  const p = await loadProject(id);
  if (!p) return false;
  openProject(p);
  return true;
}

export async function closeProject(): Promise<void> {
  await flushSave();
  localStorage.removeItem(RECOVER_KEY);
  setState({ view: 'home', project: null, sel: null, playing: false, undo: [], redo: [], panel: null, exportOpen: false });
}

export function recoverableProjectId(): string | null {
  return localStorage.getItem(RECOVER_KEY);
}

export function dismissRecovery(): void {
  localStorage.removeItem(RECOVER_KEY);
}

// ---- edits ----------------------------------------------------------------

/** Applies a pure change to the project, records undo, and schedules autosave. */
export function commit(fn: (p: Project) => Project): void {
  const { project, undo } = getState();
  if (!project) return;
  const next0 = fn(project);
  if (next0 === project) return;
  const next = { ...next0, updatedAt: Date.now() };
  setState({
    project: next,
    undo: [...undo.slice(-(LIMIT - 1)), project],
    redo: [],
  });
  scheduleSave();
}

/** Same as commit but without an undo step (used while dragging; call commit at the end). */
export function setProjectSilently(next: Project): void {
  setState({ project: next });
  scheduleSave();
}

export function undo(): void {
  const s = getState();
  if (!s.project || s.undo.length === 0) return;
  const prev = s.undo[s.undo.length - 1];
  const keep = s.sel && prev.clips.some((c) => c.id === s.sel) ? s.sel : null;
  setState({ project: prev, undo: s.undo.slice(0, -1), redo: [...s.redo, s.project], sel: keep });
  scheduleSave();
}

export function redo(): void {
  const s = getState();
  if (!s.project || s.redo.length === 0) return;
  const next = s.redo[s.redo.length - 1];
  const keep = s.sel && next.clips.some((c) => c.id === s.sel) ? s.sel : null;
  setState({ project: next, redo: s.redo.slice(0, -1), undo: [...s.undo, s.project], sel: keep });
  scheduleSave();
}

let lastKey = '';
let lastKeyAt = 0;

/**
 * Like commit, but consecutive edits with the same key (e.g. dragging a slider) share one undo step.
 */
export function commitKeyed(key: string, fn: (p: Project) => Project): void {
  const now = Date.now();
  const { project, undo } = getState();
  if (!project) return;
  const next0 = fn(project);
  if (next0 === project) return;
  const next = { ...next0, updatedAt: now };
  if (key === lastKey && now - lastKeyAt < 1200 && undo.length > 0) {
    setState({ project: next });
  } else {
    setState({ project: next, undo: [...undo.slice(-(LIMIT - 1)), project], redo: [] });
  }
  lastKey = key;
  lastKeyAt = now;
  scheduleSave();
}

/** Ends the current coalescing group so the next edit gets its own undo step. */
export function breakCoalesce(): void {
  lastKey = '';
}
