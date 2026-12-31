import { useRef, useState } from 'react';
import { useT } from '../hooks';
import { exportSupported, downloadBlob, runExport, shareBlob, type ExportResult, type Quality } from '../export';
import { getState, useStore } from '../store';

const RES: { value: number; ar: string; en: string }[] = [
  { value: 480, ar: '480p', en: '480p' },
  { value: 720, ar: '720p', en: '720p' },
  { value: 1080, ar: '1080p', en: '1080p' },
  { value: 1440, ar: '2K', en: '2K' },
  { value: 2160, ar: '4K', en: '4K' },
];

type Phase = 'idle' | 'running' | 'done' | 'error';

export function ExportSheet({ onClose }: { onClose: () => void }) {
  const t = useT();
  const lang = useStore((s) => s.lang);
  const project = useStore((s) => s.project);
  const [res, setRes] = useState(1080);
  const [fps, setFps] = useState<24 | 30 | 60>(30);
  const [quality, setQuality] = useState<Quality>('medium');
  const [phase, setPhase] = useState<Phase>('idle');
  const [progress, setProgress] = useState(0);
  const [result, setResult] = useState<ExportResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const control = useRef({ cancelled: false });

  if (!project) return null;

  const supported = exportSupported();
  const fileName = () => {
    const base = (getState().project?.name ?? 'clip').replace(/[^\p{L}\p{N}_-]+/gu, '_').slice(0, 40) || 'clip';
    return `${base}.${result?.ext ?? 'mp4'}`;
  };

  // Called straight from the tap so the browser allows audio to start.
  const start = () => {
    control.current = { cancelled: false };
    setPhase('running');
    setProgress(0);
    setError(null);
    runExport(project, { resolution: res, fps, quality }, control.current, (f) => setProgress(f))
      .then((r) => {
        setResult(r);
        setPhase('done');
      })
      .catch((e: Error) => {
        setError(e.message === 'empty' || e.message === 'empty-output' ? t('noClipSel') : t('exportFail'));
        setPhase('error');
      });
  };

  const stop = () => {
    control.current.cancelled = true;
  };

  const share = async () => {
    if (!result) return;
    const ok = await shareBlob(result.blob, fileName(), result.mime);
    if (!ok) downloadBlob(result.blob, fileName());
  };

  return (
    <div className="sheet-backdrop" onClick={phase === 'running' ? undefined : onClose}>
      <div className="sheet export" onClick={(e) => e.stopPropagation()}>
        <div className="panel-head">
          <strong>{t('export')}</strong>
          {phase !== 'running' && <button className="pill small-pill" onClick={onClose}>✕</button>}
        </div>

        {!supported && <p className="error">{t('exportFail')}</p>}

        {phase === 'idle' || phase === 'error' ? (
          <>
            <Group label={t('resolution')}>
              {RES.map((r) => (
                <button key={r.value} className={`chip ${res === r.value ? 'on' : ''}`} onClick={() => setRes(r.value)}>{lang === 'ar' ? r.ar : r.en}</button>
              ))}
            </Group>
            <Group label={t('fps')}>
              {[24, 30, 60].map((f) => (
                <button key={f} className={`chip ${fps === f ? 'on' : ''}`} onClick={() => setFps(f as 24 | 30 | 60)}>{f}</button>
              ))}
            </Group>
            <Group label={t('bitrate')}>
              {(['low', 'medium', 'high'] as Quality[]).map((q) => (
                <button key={q} className={`chip ${quality === q ? 'on' : ''}`} onClick={() => setQuality(q)}>{t(q)}</button>
              ))}
            </Group>
            <p className="small muted">{t('exportWait')}</p>
            <p className="small muted">{t('noWatermark')} · MP4</p>
            {error && <p className="error">{error}</p>}
            <button className="primary wide" onClick={start} disabled={!supported}>{t('exportNow')}</button>
          </>
        ) : phase === 'running' ? (
          <>
            <p>{t('exporting')} {Math.round(progress * 100)}%</p>
            <div className="progress"><div style={{ width: `${Math.round(progress * 100)}%` }} /></div>
            <p className="small muted">{t('exportWait')}</p>
            <button className="danger wide" onClick={stop}>{t('stop')}</button>
          </>
        ) : (
          <>
            <p><strong>{t('exportDone')}</strong></p>
            {result && <p className="small muted">{result.width}×{result.height} · {Math.round(result.seconds)}s · {result.ext.toUpperCase()}</p>}
            <div className="row gap wrap">
              <button className="primary" onClick={share}>{t('share')}</button>
              <button onClick={() => result && downloadBlob(result.blob, fileName())}>{t('download')}</button>
            </div>
            <button className="ghost" onClick={() => setPhase('idle')}>↺</button>
          </>
        )}
      </div>
    </div>
  );
}

function Group({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="group">
      <span className="small muted">{label}</span>
      <div className="chips">{children}</div>
    </div>
  );
}
