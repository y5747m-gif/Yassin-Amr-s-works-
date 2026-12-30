import { useEffect, useState } from 'react';
import { useStore, useT } from '../hooks';
import { getState, setProjectMeta } from '../store';
import { exportVideo, exportMimeLabel, renderStill } from '../export';
import { exportOffline, canOfflineExport } from '../export-offline';
import { setState, toast } from '../store';
import { ensureAudio } from '../media';

const PRESETS: { label: string; w: number; h: number }[] = [
  { label: '1920 × 1080 (16:9)', w: 1920, h: 1080 },
  { label: '1280 × 720 (16:9)', w: 1280, h: 720 },
  { label: '1080 × 1920 (9:16)', w: 1080, h: 1920 },
  { label: '1080 × 1080 (1:1)', w: 1080, h: 1080 },
  { label: '1080 × 1350 (4:5)', w: 1080, h: 1350 },
];

function Modal({ title, onClose, children }: { title: string; onClose: () => void; children: React.ReactNode }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  return (
    <div className="modal-back" onPointerDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="modal">
        <div className="modal-head"><b>{title}</b><button onClick={onClose}>✕</button></div>
        <div className="modal-body">{children}</div>
      </div>
    </div>
  );
}

export function ProjectDialog({ onClose }: { onClose: () => void }) {
  const t = useT();
  const p = useStore((s) => s.project);
  return (
    <Modal title={t('projectSettings')} onClose={onClose}>
      <label className="field"><span>{t('name')}</span>
        <input value={p.name} onChange={(e) => setProjectMeta({ name: e.target.value })} />
      </label>
      <label className="field"><span>{t('width')} × {t('height')}</span>
        <select value={`${p.width}x${p.height}`} onChange={(e) => { const [w, h] = e.target.value.split('x').map(Number); setProjectMeta({ width: w, height: h }); }}>
          {PRESETS.map((pr) => <option key={pr.label} value={`${pr.w}x${pr.h}`}>{pr.label}</option>)}
          {!PRESETS.some((pr) => pr.w === p.width && pr.h === p.height) && <option value={`${p.width}x${p.height}`}>{p.width} × {p.height}</option>}
        </select>
      </label>
      <label className="field"><span>{t('fps')}</span>
        <select value={p.fps} onChange={(e) => setProjectMeta({ fps: Number(e.target.value) })}>
          {[24, 25, 30, 50, 60].map((f) => <option key={f} value={f}>{f}</option>)}
        </select>
      </label>
      <label className="field"><span>{t('duration')}</span>
        <input type="number" min={0.5} step={0.5} value={p.duration} onChange={(e) => setProjectMeta({ duration: Math.max(0.5, Number(e.target.value)) })} />
      </label>
      <label className="field"><span>{t('bg')}</span>
        <input type="color" value={p.bg} onChange={(e) => setProjectMeta({ bg: e.target.value })} />
      </label>
    </Modal>
  );
}

export function ExportDialog({ onClose }: { onClose: () => void }) {
  const t = useT();
  const p = useStore((s) => s.project);
  const exporting = useStore((s) => s.exporting);
  const [url, setUrl] = useState<string | null>(null);
  const [ext, setExt] = useState('webm');

  const progress = useStore((s) => s.exportProgress);
  const fast = canOfflineExport();

  const finish = (blob: Blob) => {
    const e = blob.type.includes('mp4') ? 'mp4' : 'webm';
    setExt(e);
    setUrl(URL.createObjectURL(blob));
    toast(t('exportDone'));
  };

  const runFast = async () => {
    setUrl(null);
    try {
      finish(await exportOffline());
    } catch {
      setState({ exporting: false, playing: false, exportProgress: 0 });
      toast('⚠');
    }
  };

  const runRealtime = async () => {
    setUrl(null);
    ensureAudio();
    try {
      finish(await exportVideo());
    } catch {
      setState({ exporting: false, playing: false });
      toast('⚠');
    }
  };

  const still = async () => {
    const blob = await renderStill(getState().project, getState().time);
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'frame.png';
    a.click();
  };

  return (
    <Modal title={t('export')} onClose={() => { if (!exporting) onClose(); }}>
      <p className="muted small">{p.width} × {p.height} · {p.fps} fps · {p.duration.toFixed(1)} s · {t('recordFormat')}: {exportMimeLabel()}</p>
      {!fast && <p className="muted small">{t('noAudioCodec')}</p>}
      <p className="muted small">{t('exportNote')}</p>
      <div className="btn-row">
        {fast && <button className="primary" disabled={exporting} onClick={runFast}>{exporting ? t('exportWait') : t('exportFast')}</button>}
        <button className={fast ? '' : 'primary'} disabled={exporting} onClick={runRealtime}>{t('exportRealtime')}</button>
        {exporting && !fast && <button className="danger" onClick={() => setState({ playing: false })}>{t('stop')}</button>}
        <button onClick={still} disabled={exporting}>{t('exportPng')}</button>
      </div>
      {exporting && fast && (
        <div className="progress"><div style={{ width: `${Math.round(progress * 100)}%` }} /></div>
      )}
      {url && (
        <p>
          <a className="download" href={url} download={`${p.name.replace(/[^\w\-]+/g, '_') || 'video'}.${ext}`}>⬇ {t('exportDone')} (.{ext})</a>
        </p>
      )}
      <p className="muted small">{t('tipInstall')}</p>
    </Modal>
  );
}
