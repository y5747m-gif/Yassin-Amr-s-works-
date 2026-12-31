// localStorage persistence + portable project bundles (.kinetiq.json with embedded assets).
import type { Lang, Project, Template } from './types';
import { collectAssets } from './model';
import { getAssetBlob, putAsset } from './media';

const K_PROJECT = 'kinetiq.project.v1';
const K_TEMPLATES = 'kinetiq.templates.v1';
const K_LANG = 'kinetiq.lang.v1';

export function loadProject(): Project | null {
  try { const raw = localStorage.getItem(K_PROJECT); return raw ? (JSON.parse(raw) as Project) : null; }
  catch { return null; }
}
export function saveProject(p: Project) {
  try { localStorage.setItem(K_PROJECT, JSON.stringify(p)); } catch { /* quota */ }
}
export function loadTemplates(): Template[] {
  try { const raw = localStorage.getItem(K_TEMPLATES); return raw ? (JSON.parse(raw) as Template[]) : []; }
  catch { return []; }
}
export function saveTemplates(t: Template[]) {
  try { localStorage.setItem(K_TEMPLATES, JSON.stringify(t)); } catch { /* quota */ }
}
export function loadLang(): Lang {
  const v = localStorage.getItem(K_LANG);
  return v === 'en' ? 'en' : 'ar';
}
export function saveLang(l: Lang) { localStorage.setItem(K_LANG, l); }

function blobToDataUrl(b: Blob): Promise<string> {
  return new Promise((res, rej) => {
    const r = new FileReader();
    r.onload = () => res(String(r.result));
    r.onerror = () => rej(r.error);
    r.readAsDataURL(b);
  });
}

export async function buildBundle(project: Project): Promise<Blob> {
  const assets: Record<string, { kind: string; data: string }> = {};
  for (const id of collectAssets(project.layers)) {
    const blob = await getAssetBlob(id);
    if (blob) assets[id] = { kind: blob.type, data: await blobToDataUrl(blob) };
  }
  const body = JSON.stringify({ format: 'kinetiq-project', version: 1, project, assets });
  return new Blob([body], { type: 'application/json' });
}

export async function readBundle(text: string): Promise<Project> {
  const obj = JSON.parse(text);
  if (obj.format !== 'kinetiq-project' || !obj.project) throw new Error('bad file');
  const assets = (obj.assets ?? {}) as Record<string, { kind: string; data: string }>;
  for (const [id, a] of Object.entries(assets)) {
    const blob = await (await fetch(a.data)).blob();
    await putAsset(id, blob);
  }
  return obj.project as Project;
}
