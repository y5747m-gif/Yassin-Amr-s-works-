import { useEffect, useMemo, useState } from 'react';
import { copyProjectMedia, deleteProject, listProjectMeta, loadProject, saveProject } from '../db';
import { useT, fmtDate, fmtTime } from '../hooks';
import { setLang, openProject, recoverableProjectId, dismissRecovery, toast, useStore } from '../store';
import { newProject, uid } from '../model';
import { releaseMediaUrls } from '../media';
import type { AspectId, Project, ProjectMeta } from '../types';

const TEMPLATES: { id: string; aspect: AspectId; ar: string; en: string; sub: string; sub_en: string }[] = [
  { id: 'tt', aspect: '9:16', ar: 'تيك توك / ريلز', en: 'TikTok / Reels', sub: 'رأسي 9:16', sub_en: 'Vertical 9:16' },
  { id: 'yt', aspect: '16:9', ar: 'يوتيوب', en: 'YouTube', sub: 'أفقي 16:9', sub_en: 'Landscape 16:9' },
  { id: 'sq', aspect: '1:1', ar: 'بوست مربع', en: 'Square post', sub: 'مربع 1:1', sub_en: 'Square 1:1' },
  { id: 'ig', aspect: '4:5', ar: 'إنستجرام', en: 'Instagram', sub: 'بورتريه 4:5', sub_en: 'Portrait 4:5' },
];

export function Home() {
  const t = useT();
  const lang = useStore((s) => s.lang);
  const [items, setItems] = useState<ProjectMeta[]>([]);
  const [query, setQuery] = useState('');
  const [menuFor, setMenuFor] = useState<ProjectMeta | null>(null);
  const [renaming, setRenaming] = useState<ProjectMeta | null>(null);
  const [recover, setRecover] = useState<Project | null>(null);
  const [loading, setLoading] = useState(true);

  const refresh = async () => {
    setItems(await listProjectMeta());
    setLoading(false);
  };

  useEffect(() => {
    void refresh();
    const id = recoverableProjectId();
    if (id) void loadProject(id).then((p) => p && setRecover(p));
  }, []);

  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    return q ? items.filter((i) => i.name.toLowerCase().includes(q)) : items;
  }, [items, query]);

  const create = async (aspect: AspectId, name?: string) => {
    const p = newProject(name ?? (lang === 'ar' ? `مشروع ${items.length + 1}` : `Project ${items.length + 1}`), aspect);
    await saveProject(p);
    openProject(p);
  };

  const open = async (id: string) => {
    const p = await loadProject(id);
    if (!p) {
      toast(t('noResults'));
      await refresh();
      return;
    }
    openProject(p);
  };

  const duplicate = async (m: ProjectMeta) => {
    const src = await loadProject(m.id);
    if (!src) return;
    const id = uid();
    const copy: Project = { ...src, id, name: `${src.name} (2)`, createdAt: Date.now(), updatedAt: Date.now() };
    await copyProjectMedia(src.id, id);
    await saveProject(copy);
    setMenuFor(null);
    await refresh();
  };

  const remove = async (m: ProjectMeta) => {
    if (!window.confirm(t('confirmDelete'))) return;
    releaseMediaUrls(m.id);
    await deleteProject(m.id);
    setMenuFor(null);
    await refresh();
  };

  const rename = async (m: ProjectMeta, name: string) => {
    const src = await loadProject(m.id);
    if (!src || !name.trim()) return;
    await saveProject({ ...src, name: name.trim().slice(0, 60), updatedAt: Date.now() });
    setRenaming(null);
    await refresh();
  };

  const recoverNow = () => {
    if (!recover) return;
    openProject(recover);
    setRecover(null);
  };

  return (
    <div className="home">
      <header className="home-head">
        <div className="brand">
          <div className="logo" aria-hidden>K</div>
          <div>
            <h1>{t('appName')}</h1>
            <p className="muted small">{t('noWatermark')}</p>
          </div>
        </div>
        <button className="pill" onClick={() => setLang(lang === 'ar' ? 'en' : 'ar')}>{t('langToggle')}</button>
      </header>

      {recover && (
        <div className="banner">
          <div>
            <strong>{t('recoverTitle')}</strong>
            <p className="small muted">{recover.name} · {t('recoverBody')}</p>
          </div>
          <div className="row gap">
            <button className="primary" onClick={recoverNow}>{t('recover')}</button>
            <button onClick={() => { dismissRecovery(); setRecover(null); }}>{t('dismiss')}</button>
          </div>
        </div>
      )}

      <button className="big-new" onClick={() => create('9:16')}>
        <span className="plus" aria-hidden>+</span>
        <span>{t('newProject')}</span>
      </button>

      <section>
        <h2>{t('templates')}</h2>
        <div className="template-row">
          {TEMPLATES.map((tp) => (
            <button key={tp.id} className="template" onClick={() => create(tp.aspect, lang === 'ar' ? tp.ar : tp.en)}>
              <span className={`ratio r-${tp.aspect.replace(':', 'x')}`} aria-hidden />
              <strong>{lang === 'ar' ? tp.ar : tp.en}</strong>
              <span className="small muted">{lang === 'ar' ? tp.sub : tp.sub_en}</span>
            </button>
          ))}
        </div>
      </section>

      <section>
        <div className="section-head">
          <h2>{t('myProjects')}</h2>
          <input className="search" type="search" placeholder={t('searchProjects')} value={query} onChange={(e) => setQuery(e.target.value)} />
        </div>
        {loading ? null : items.length === 0 ? (
          <p className="muted empty">{t('noProjects')}</p>
        ) : shown.length === 0 ? (
          <p className="muted empty">{t('noResults')}</p>
        ) : (
          <ul className="project-list">
            {shown.map((m) => (
              <li key={m.id} className="project-card">
                <button className="thumb" onClick={() => open(m.id)} aria-label={m.name}>
                  {m.thumb ? <img src={m.thumb} alt="" /> : <span className="thumb-empty">▶</span>}
                  <span className="dur">{fmtTime(m.duration)}</span>
                </button>
                <div className="meta">
                  <button className="name" onClick={() => open(m.id)}>{m.name}</button>
                  <span className="small muted">{t('updated')}: {fmtDate(m.updatedAt, lang)}</span>
                </div>
                <button className="icon-btn" aria-label="more" onClick={() => setMenuFor(m)}>⋮</button>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="tip">
        <h2>{t('tutorial')}</h2>
        <p className="small muted">{t('tutorialBody')}</p>
      </section>

      {menuFor && (
        <div className="sheet-backdrop" onClick={() => setMenuFor(null)}>
          <div className="sheet" onClick={(e) => e.stopPropagation()}>
            <h3>{menuFor.name}</h3>
            <button className="sheet-item" onClick={() => { setRenaming(menuFor); setMenuFor(null); }}>{t('rename')}</button>
            <button className="sheet-item" onClick={() => duplicate(menuFor)}>{t('duplicate')}</button>
            <button className="sheet-item danger" onClick={() => remove(menuFor)}>{t('delete')}</button>
            <button className="sheet-item" onClick={() => setMenuFor(null)}>{t('cancel')}</button>
          </div>
        </div>
      )}

      {renaming && <RenameDialog initial={renaming.name} onCancel={() => setRenaming(null)} onSave={(n) => rename(renaming, n)} />}
    </div>
  );
}

function RenameDialog({ initial, onSave, onCancel }: { initial: string; onSave: (n: string) => void; onCancel: () => void }) {
  const t = useT();
  const [value, setValue] = useState(initial);
  return (
    <div className="sheet-backdrop" onClick={onCancel}>
      <div className="sheet" onClick={(e) => e.stopPropagation()}>
        <h3>{t('rename')}</h3>
        <input autoFocus className="text-input" value={value} maxLength={60} onChange={(e) => setValue(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && onSave(value)} />
        <div className="row gap end">
          <button onClick={onCancel}>{t('cancel')}</button>
          <button className="primary" onClick={() => onSave(value)}>{t('save')}</button>
        </div>
      </div>
    </div>
  );
}
