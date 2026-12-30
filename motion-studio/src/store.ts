// Editor state, history (undo/redo) and all project mutations.
import type { AnimProp, Keyframe, Lang, Layer, PathPoint, Project, Template, Tool, View } from './types';
import { applyPresetToLayer, findPreset, type Built } from './presets';
import {
  cloneTree, ctxList, ctxOffset, findLayer, makeLayer, mapCtx, starterProject, uid, updateTree,
} from './model';
import { baseValue, valueAt, clamp } from './animate';
import { loadLang, loadProject, loadTemplates, saveLang, saveProject, saveTemplates } from './storage';

export interface EditorState {
  project: Project;
  selection: string[];
  editPath: string[]; // composition ids we are editing inside
  tool: Tool;
  time: number; // project (root) time, seconds
  playing: boolean;
  loop: boolean;
  zoom: number; // timeline px per second
  autoKey: boolean;
  lang: Lang;
  past: Project[];
  future: Project[];
  templates: Template[];
  mediaTick: number;
  exporting: boolean;
  penPts: PathPoint[];
  toast: string;
  view: View; // timeline or graph editor
  graphProp: AnimProp | null;
  nodeMode: boolean; // edit path anchors / handles of the selected path
  nodeSel: number | null;
  exportProgress: number; // 0..1 during offline export
}

const saved = loadProject();
let state: EditorState = {
  project: saved ?? starterProject(),
  selection: [],
  editPath: [],
  tool: 'select',
  time: 0,
  playing: false,
  loop: true,
  zoom: 80,
  autoKey: false,
  lang: loadLang(),
  past: [],
  future: [],
  templates: loadTemplates(),
  mediaTick: 0,
  exporting: false,
  penPts: [],
  toast: '',
  view: 'timeline',
  graphProp: null,
  nodeMode: false,
  nodeSel: null,
  exportProgress: 0,
};

const listeners = new Set<() => void>();
export const getState = () => state;
export function subscribe(l: () => void) {
  listeners.add(l);
  return () => { listeners.delete(l); };
}
export function setState(p: Partial<EditorState>) {
  state = { ...state, ...p };
  listeners.forEach((l) => l());
}

let toastTimer = 0;
export function toast(msg: string) {
  setState({ toast: msg });
  window.clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => setState({ toast: '' }), 2400);
}

/** Apply a project change. record=false is used for live drag updates. */
export function commit(fn: (p: Project) => Project, record = true) {
  const s = state;
  const next = fn(s.project);
  if (next === s.project) return;
  setState({
    project: { ...next, updatedAt: Date.now() },
    past: record ? [...s.past.slice(-99), s.project] : s.past,
    future: record ? [] : s.future,
  });
}

/** Record a snapshot taken before a series of non-recorded updates (e.g. a drag). */
export function pushHistory(before: Project) {
  if (before === state.project) return;
  setState({ past: [...state.past.slice(-99), before], future: [] });
}

export function undo() {
  const s = state;
  if (!s.past.length) return;
  const prev = s.past[s.past.length - 1];
  setState({ project: prev, past: s.past.slice(0, -1), future: [s.project, ...s.future] });
  pruneSelection();
}
export function redo() {
  const s = state;
  if (!s.future.length) return;
  const [next, ...rest] = s.future;
  setState({ project: next, past: [...s.past, s.project], future: rest });
  pruneSelection();
}

function pruneSelection() {
  const s = state;
  const list = ctxList(s.project.layers, s.editPath);
  setState({ selection: s.selection.filter((id) => list.some((l) => l.id === id)) });
}

// ---------- time helpers ----------
export function localTimeOf(s: EditorState, l: Layer): number {
  return s.time - ctxOffset(s.project.layers, s.editPath) - l.start;
}

export function setTime(t: number) {
  setState({ time: clamp(t, 0, state.project.duration) });
}

export function togglePlay() {
  const s = state;
  if (!s.playing && s.time >= s.project.duration - 0.001) setState({ time: 0 });
  setState({ playing: !state.playing });
}

// ---------- selection / tools ----------
export function select(ids: string[]) { setState({ selection: ids }); }
export function setTool(tool: Tool) { setState({ tool, penPts: [] }); }
export function setPenPts(penPts: PathPoint[]) { setState({ penPts }); }

// ---------- layer creation ----------
export function addLayer(layer: Layer, keepStart = false) {
  const s = state;
  const off = ctxOffset(s.project.layers, s.editPath);
  if (!keepStart) layer.start = Math.max(0, s.time - off);
  commit((p) => ({ ...p, layers: mapCtx(p.layers, s.editPath, (list) => [...list, layer]) }));
  setState({ selection: [layer.id], tool: 'select' });
}

// ---------- property edits ----------
function setBase(l: Layer, prop: AnimProp, v: number): Layer {
  switch (prop) {
    case 'x': case 'y': case 'w': case 'h': case 'scale': case 'rotation': case 'opacity':
      return { ...l, [prop]: v };
    case 'blur': case 'brightness': case 'contrast': case 'saturate': case 'hue':
      return { ...l, fx: { ...l.fx, [prop]: v } };
    case 'strokeWidth':
      if (l.shape) return { ...l, shape: { ...l.shape, strokeWidth: v } };
      if (l.text) return { ...l, text: { ...l.text, strokeWidth: v } };
      return l;
    case 'volume':
      return l.media ? { ...l, media: { ...l.media, volume: v } } : l;
  }
}

function setKeyAt(l: Layer, prop: AnimProp, lt: number, v: number): Layer {
  let ks: Keyframe[] = [...(l.keys[prop] ?? [])];
  if (ks.length === 0 && lt > 0.001) ks.push({ t: 0, v: baseValue(l, prop), e: 'linear' });
  const i = ks.findIndex((k) => Math.abs(k.t - lt) < 0.001);
  if (i >= 0) ks[i] = { ...ks[i], v };
  else ks.push({ t: Math.max(0, lt), v, e: 'easeInOut' });
  ks = ks.sort((a, b) => a.t - b.t);
  return { ...l, keys: { ...l.keys, [prop]: ks } };
}

export function hasKeys(l: Layer, prop: AnimProp) {
  return !!l.keys[prop]?.length;
}

/** Set a property. keyed=true writes a keyframe at the playhead, otherwise the static value. */
export function setProp(id: string, prop: AnimProp, value: number, opts: { keyed?: boolean; record?: boolean } = {}) {
  const s = state;
  const layer = findLayer(s.project.layers, id);
  if (!layer) return;
  const keyed = opts.keyed ?? (s.autoKey || hasKeys(layer, prop));
  const lt = localTimeOf(s, layer);
  commit((p) => ({
    ...p,
    layers: updateTree(p.layers, id, (l) => (keyed ? setKeyAt(l, prop, lt, value) : setBase(l, prop, value))),
  }), opts.record ?? true);
}

/** Add/remove a keyframe at the playhead for one property (diamond button). */
export function toggleKey(id: string, prop: AnimProp) {
  const s = state;
  const layer = findLayer(s.project.layers, id);
  if (!layer) return;
  const lt = localTimeOf(s, layer);
  const ks = layer.keys[prop] ?? [];
  const i = ks.findIndex((k) => Math.abs(k.t - lt) < 0.001);
  commit((p) => ({
    ...p,
    layers: updateTree(p.layers, id, (l) => {
      if (i >= 0) {
        const rest = ks.filter((_, j) => j !== i);
        const keys = { ...l.keys };
        if (rest.length) keys[prop] = rest; else delete keys[prop];
        return { ...l, keys };
      }
      return setKeyAt(l, prop, lt, valueAt(l, prop, lt));
    }),
  }));
}

export function setKeyEase(id: string, prop: AnimProp, e: Keyframe['e']) {
  const s = state;
  const layer = findLayer(s.project.layers, id);
  if (!layer) return;
  const lt = localTimeOf(s, layer);
  commit((p) => ({
    ...p,
    layers: updateTree(p.layers, id, (l) => {
      const ks = [...(l.keys[prop] ?? [])];
      let idx = -1;
      ks.forEach((k, j) => { if (k.t <= lt + 0.001) idx = j; });
      if (idx < 0) return l;
      ks[idx] = { ...ks[idx], e };
      return { ...l, keys: { ...l.keys, [prop]: ks } };
    }),
  }));
}

export function clearKeys(id: string, prop?: AnimProp) {
  commit((p) => ({
    ...p,
    layers: updateTree(p.layers, id, (l) => {
      if (!prop) return { ...l, keys: {} };
      const keys = { ...l.keys };
      delete keys[prop];
      return { ...l, keys };
    }),
  }));
}

export function patchLayer(id: string, patch: Partial<Layer>, record = true) {
  commit((p) => ({ ...p, layers: updateTree(p.layers, id, (l) => ({ ...l, ...patch })) }), record);
}

export function patchText(id: string, patch: Partial<NonNullable<Layer['text']>>, record = true) {
  commit((p) => ({
    ...p,
    layers: updateTree(p.layers, id, (l) => (l.text ? { ...l, text: { ...l.text, ...patch } } : l)),
  }), record);
}

export function patchShape(id: string, patch: Partial<NonNullable<Layer['shape']>>, record = true) {
  commit((p) => ({
    ...p,
    layers: updateTree(p.layers, id, (l) => (l.shape ? { ...l, shape: { ...l.shape, ...patch } } : l)),
  }), record);
}

export function patchFx(id: string, patch: Partial<Layer['fx']>, record = true) {
  commit((p) => ({
    ...p,
    layers: updateTree(p.layers, id, (l) => ({ ...l, fx: { ...l.fx, ...patch } })),
  }), record);
}

export function patchShadow(id: string, patch: Partial<Layer['fx']['shadow']>, record = true) {
  commit((p) => ({
    ...p,
    layers: updateTree(p.layers, id, (l) => ({ ...l, fx: { ...l.fx, shadow: { ...l.fx.shadow, ...patch } } })),
  }), record);
}

export function toggleFlag(id: string, flag: 'visible' | 'locked') {
  commit((p) => ({ ...p, layers: updateTree(p.layers, id, (l) => ({ ...l, [flag]: !l[flag] })) }));
}

// ---------- timeline editing ----------
/** Move a layer (timeline drag). */
export function moveLayerStart(id: string, start: number, record = true) {
  commit((p) => ({
    ...p,
    layers: updateTree(p.layers, id, (l) => ({ ...l, start: Math.max(0, start) })),
  }), record);
}

/** Trim from the left (delta < 0 extends) or the right edge of a layer. */
export function trimLayer(id: string, edge: 'left' | 'right', delta: number, record = true) {
  commit((p) => ({
    ...p,
    layers: updateTree(p.layers, id, (l) => {
      if (edge === 'right') {
        return { ...l, duration: Math.max(0.1, l.duration + delta) };
      }
      const d = clamp(delta, -l.start, l.duration - 0.1);
      const next: Layer = { ...l, start: l.start + d, duration: l.duration - d };
      if (l.media && l.kind === 'video') {
        next.media = { ...l.media, inPoint: Math.max(0, l.media.inPoint + d) };
      }
      return next;
    }),
  }), record);
}

export function deleteSelected() {
  const s = state;
  if (!s.selection.length) return;
  const ids = new Set(s.selection);
  commit((p) => ({
    ...p,
    layers: mapCtx(p.layers, s.editPath, (list) => list.filter((l) => !ids.has(l.id))),
  }));
  setState({ selection: [] });
}

export function duplicateSelected() {
  const s = state;
  if (!s.selection.length) return;
  const ids = new Set(s.selection);
  const newIds: string[] = [];
  commit((p) => ({
    ...p,
    layers: mapCtx(p.layers, s.editPath, (list) => {
      const out: Layer[] = [];
      for (const l of list) {
        out.push(l);
        if (ids.has(l.id)) {
          const c = cloneTree(l);
          c.name = l.name + ' copy';
          newIds.push(c.id);
          out.push(c);
        }
      }
      return out;
    }),
  }));
  setState({ selection: newIds });
}

export function moveSelectedOrder(id: string, dir: 1 | -1) {
  const s = state;
  commit((p) => ({
    ...p,
    layers: mapCtx(p.layers, s.editPath, (list) => {
      const i = list.findIndex((l) => l.id === id);
      const j = i + dir;
      if (i < 0 || j < 0 || j >= list.length) return list;
      const out = [...list];
      [out[i], out[j]] = [out[j], out[i]];
      return out;
    }),
  }));
}

/** Split the selected layer at the playhead. */
export function splitAtPlayhead() {
  const s = state;
  const id = s.selection[0];
  if (!id) return;
  const layer = ctxList(s.project.layers, s.editPath).find((l) => l.id === id);
  if (!layer) return;
  const lt = localTimeOf(s, layer);
  if (lt <= 0.05 || lt >= layer.duration - 0.05) { toast('—'); return; }
  const right = cloneTree(layer);
  right.start = layer.start + lt;
  right.duration = layer.duration - lt;
  right.name = layer.name + ' ✂';
  if (right.media) right.media = { ...right.media, inPoint: right.media.inPoint + lt };
  commit((p) => ({
    ...p,
    layers: mapCtx(p.layers, s.editPath, (list) => {
      const out: Layer[] = [];
      for (const l of list) {
        if (l.id === id) out.push({ ...l, duration: lt }, right);
        else out.push(l);
      }
      return out;
    }),
  }));
  setState({ selection: [right.id] });
}

/** Wrap selected sibling layers into a composition ("تركيبة"). */
export function groupSelected() {
  const s = state;
  const list = ctxList(s.project.layers, s.editPath);
  const members = list.filter((l) => s.selection.includes(l.id));
  if (members.length < 1) return;
  const minStart = Math.min(...members.map((l) => l.start));
  const maxEnd = Math.max(...members.map((l) => l.start + l.duration));
  const cx = members.reduce((a, l) => a + l.x, 0) / members.length;
  const cy = members.reduce((a, l) => a + l.y, 0) / members.length;
  const children = members.map((l) => ({ ...l, start: l.start - minStart }));
  const comp = makeLayer('comp', 'Composition', {
    start: minStart, duration: maxEnd - minStart, px: cx, py: cy, x: 0, y: 0,
    children,
  });
  const ids = new Set(members.map((l) => l.id));
  commit((p) => ({
    ...p,
    layers: mapCtx(p.layers, s.editPath, (ls) => {
      const idx = ls.reduce((acc, l, i) => (ids.has(l.id) ? i : acc), 0);
      const rest = ls.filter((l) => !ids.has(l.id));
      const before = ls.slice(0, idx).filter((l) => !ids.has(l.id)).length;
      rest.splice(before, 0, comp);
      return rest;
    }),
  }));
  setState({ selection: [comp.id] });
}

/** Explode a composition back into its parent list. */
export function ungroupSelected() {
  const s = state;
  const id = s.selection[0];
  const comp = ctxList(s.project.layers, s.editPath).find((l) => l.id === id);
  if (!comp || comp.kind !== 'comp') return;
  const kids = (comp.children ?? []).map((c) => ({
    ...c,
    start: c.start + comp.start,
    x: c.x + comp.x,
    y: c.y + comp.y,
  }));
  commit((p) => ({
    ...p,
    layers: mapCtx(p.layers, s.editPath, (ls) => {
      const out: Layer[] = [];
      for (const l of ls) { if (l.id === id) out.push(...kids); else out.push(l); }
      return out;
    }),
  }));
  setState({ selection: kids.map((k) => k.id) });
}

export function enterComp(id?: string) {
  const s = state;
  if (!id) { // exit one level
    setState({ editPath: s.editPath.slice(0, -1), selection: [] });
    return;
  }
  const layer = ctxList(s.project.layers, s.editPath).find((l) => l.id === id);
  if (!layer || layer.kind !== 'comp') return;
  setState({ editPath: [...s.editPath, id], selection: [] });
}

export function setProjectMeta(patch: Partial<Project>) {
  commit((p) => ({ ...p, ...patch }));
}

export function finishPath(points: PathPoint[], closed: boolean) {
  if (points.length < 2) { setState({ penPts: [] }); return; }
  const xs = points.map((p) => p.x), ys = points.map((p) => p.y);
  const minX = Math.min(...xs), maxX = Math.max(...xs), minY = Math.min(...ys), maxY = Math.max(...ys);
  const cx = (minX + maxX) / 2, cy = (minY + maxY) / 2;
  const rel = points.map((p) => ({ ...p, x: p.x - cx, y: p.y - cy }));
  const layer = makeLayer('shape', 'Path', {
    x: cx, y: cy, w: Math.max(maxX - minX, 2), h: Math.max(maxY - minY, 2),
    shape: {
      kind: 'path', fill: '#6c5cff', fillOn: closed, stroke: '#ffffff', strokeWidth: 8,
      closed, cornerRadius: 0, points: rel,
    },
  });
  addLayer(layer, true);
  setState({ penPts: [] });
}

// ---------- templates (compositions library) ----------
export function saveTemplate(id: string, name: string) {
  const s = state;
  const layer = findLayer(s.project.layers, id);
  if (!layer) return;
  const tpl: Template = { id: uid(), name, createdAt: Date.now(), layer: cloneTree(layer) };
  const templates = [tpl, ...s.templates];
  saveTemplates(templates);
  setState({ templates });
  toast(name);
}

export function deleteTemplate(id: string) {
  const templates = state.templates.filter((t) => t.id !== id);
  saveTemplates(templates);
  setState({ templates });
}

export function insertTemplate(id: string) {
  const tpl = state.templates.find((t) => t.id === id);
  if (!tpl) return;
  const l = cloneTree(tpl.layer);
  addLayer(l);
}

export function setLang(lang: Lang) {
  saveLang(lang);
  setState({ lang });
}

// ---------- persistence hook ----------
let saveTimer = 0;
export function scheduleSave() {
  window.clearTimeout(saveTimer);
  saveTimer = window.setTimeout(() => saveProject(state.project), 400);
}
export function replaceProject(p: Project) {
  setState({ project: p, past: [], future: [], selection: [], editPath: [], time: 0 });
}

// ---------- clipboard (copy / paste layers) ----------
let clipboard: Layer[] = [];

export function copySelected() {
  const s = state;
  const list = ctxList(s.project.layers, s.editPath);
  clipboard = list.filter((l) => s.selection.includes(l.id)).map(cloneTree);
  if (clipboard.length) toast(`${clipboard.length} ✓`);
}

export function pasteClipboard() {
  if (!clipboard.length) return;
  const s = state;
  const off = ctxOffset(s.project.layers, s.editPath);
  const base = Math.min(...clipboard.map((c) => c.start));
  const at = Math.max(0, s.time - off);
  const items = clipboard.map((c) => ({ ...cloneTree(c), start: c.start - base + at }));
  commit((p) => ({ ...p, layers: mapCtx(p.layers, s.editPath, (list) => [...list, ...items]) }));
  setState({ selection: items.map((i) => i.id) });
}

// ---------- effect presets ----------
export function applyPresetById(presetId: string, targetId?: string) {
  const s = state;
  const preset = findPreset(presetId);
  const id = targetId ?? s.selection[0];
  if (!preset || !id) { toast('—'); return; }
  const layer = findLayer(s.project.layers, id);
  if (!layer) return;
  const built: Built = preset.build(layer);
  commit((p) => ({ ...p, layers: updateTree(p.layers, id, (l) => applyPresetToLayer(l, built)) }));
}

/** Remove all keyframes and reset static effects of the selected layer. */
export function clearEffects() {
  const id = state.selection[0];
  if (!id) return;
  commit((p) => ({
    ...p,
    layers: updateTree(p.layers, id, (l) => ({ ...l, keys: {}, fx: { ...l.fx, blur: 0, brightness: 100, contrast: 100, saturate: 100, hue: 0, grayscale: 0, sepia: 0, invert: 0, blend: 'source-over', shadow: { ...l.fx.shadow, on: false } } })),
  }));
}

// ---------- graph editor (keyframe editing) ----------
export function updateKey(id: string, prop: AnimProp, idx: number, patch: { t?: number; v?: number; e?: Keyframe['e'] }, record = true) {
  commit((p) => ({
    ...p,
    layers: updateTree(p.layers, id, (l) => {
      const ks = [...(l.keys[prop] ?? [])];
      if (!ks[idx]) return l;
      const cur = ks[idx];
      ks[idx] = { ...cur, ...patch, t: Math.max(0, patch.t ?? cur.t) };
      return { ...l, keys: { ...l.keys, [prop]: ks } };
    }),
  }), record);
}

export function sortKeys(id: string, prop: AnimProp) {
  commit((p) => ({
    ...p,
    layers: updateTree(p.layers, id, (l) => {
      const ks = l.keys[prop];
      if (!ks) return l;
      return { ...l, keys: { ...l.keys, [prop]: [...ks].sort((a, b) => a.t - b.t) } };
    }),
  }), false);
}

export function removeKey(id: string, prop: AnimProp, idx: number) {
  commit((p) => ({
    ...p,
    layers: updateTree(p.layers, id, (l) => {
      const ks = (l.keys[prop] ?? []).filter((_, j) => j !== idx);
      const keys = { ...l.keys };
      if (ks.length) keys[prop] = ks; else delete keys[prop];
      return { ...l, keys };
    }),
  }));
}

export function addKeyAt(id: string, prop: AnimProp, t: number, v: number) {
  commit((p) => ({
    ...p,
    layers: updateTree(p.layers, id, (l) => {
      const ks = [...(l.keys[prop] ?? [])];
      const i = ks.findIndex((k) => Math.abs(k.t - t) < 0.001);
      if (i >= 0) ks[i] = { ...ks[i], v };
      else ks.push({ t: Math.max(0, t), v, e: 'easeInOut' });
      return { ...l, keys: { ...l.keys, [prop]: ks.sort((a, b) => a.t - b.t) } };
    }),
  }));
}

export function setView(view: View) { setState({ view }); }
export function setGraphProp(graphProp: AnimProp | null) { setState({ graphProp }); }
export function setNodeMode(nodeMode: boolean) { setState({ nodeMode, nodeSel: null, tool: 'select', penPts: [] }); }
export function setNodeSel(nodeSel: number | null) { setState({ nodeSel }); }

// ---------- path node editing ----------
/** Replace a path's anchors (layer-local coordinates). */
export function setPathPoints(id: string, points: PathPoint[], record = false) {
  commit((p) => ({
    ...p,
    layers: updateTree(p.layers, id, (l) => (l.shape ? { ...l, shape: { ...l.shape, points } } : l)),
  }), record);
}

/** Re-centre a path on its anchors' bounding box, keeping it in the same place on screen. */
export function rebasePath(id: string, record = true) {
  const s = state;
  const layer = findLayer(s.project.layers, id);
  if (!layer?.shape || !layer.shape.points.length) return;
  const pts = layer.shape.points;
  const xs = pts.map((p) => p.x), ys = pts.map((p) => p.y);
  const minX = Math.min(...xs), maxX = Math.max(...xs), minY = Math.min(...ys), maxY = Math.max(...ys);
  const cx = (minX + maxX) / 2, cy = (minY + maxY) / 2;
  const lt = localTimeOf(s, layer);
  const r = valueAt(layer, 'rotation', lt), sc = valueAt(layer, 'scale', lt);
  const shift = new DOMMatrix().rotate(r).scale(sc).transformPoint(new DOMPoint(cx, cy));
  commit((p) => ({
    ...p,
    layers: updateTree(p.layers, id, (l) => ({
      ...l,
      x: l.x + shift.x,
      y: l.y + shift.y,
      w: Math.max(2, maxX - minX),
      h: Math.max(2, maxY - minY),
      shape: { ...l.shape!, points: pts.map((q) => ({ ...q, x: q.x - cx, y: q.y - cy })) },
    })),
  }), record);
}
