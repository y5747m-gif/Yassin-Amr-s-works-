import { FILTER_IDS, FILTER_LABELS } from '../filters';
import { useT } from '../hooks';
import { MAX_SPEED, MIN_SPEED, setClipSpeed, updateClip } from '../model';
import { commit, commitKeyed, breakCoalesce, useStore } from '../store';
import type { Panel } from '../store';
import type { AspectId, BgMode, Clip, FilterId, TextStyle } from '../types';

type T = ReturnType<typeof useT>;

export function PANEL_TITLE(panel: Panel, t: T): string {
  switch (panel) {
    case 'speed':
      return t('speed');
    case 'volume':
      return t('volume');
    case 'opacity':
      return t('opacity');
    case 'filters':
      return t('filters');
    case 'adjust':
      return t('adjust');
    case 'transform':
      return t('transform');
    case 'crop':
      return t('crop');
    case 'text':
      return t('text');
    case 'canvas':
      return t('canvas');
    case 'add':
      return t('addMedia');
    case 'audio':
      return t('audio');
    default:
      return '';
  }
}

interface Pick {
  gallery: () => void;
  files: () => void;
  camera: () => void;
  image: () => void;
}

interface Props {
  panel: Panel;
  clip?: Clip;
  title: string;
  onClose: () => void;
  pick: Pick;
}

const SWATCHES = ['#ffffff', '#000000', '#ff3b5c', '#ffb020', '#37d67a', '#38b6ff', '#a46bff'];

export function Panels({ panel, clip, title, onClose, pick }: Props) {
  const t = useT();
  const project = useStore((s) => s.project);
  const lang = useStore((s) => s.lang);
  if (!project) return null;

  const needsClip = panel !== 'add' && panel !== 'canvas' && panel !== 'audio';
  const id = clip?.id ?? '';

  const patch = (key: string, p: Partial<Clip>) => {
    if (!id) return;
    commitKeyed(`${id}:${key}`, (proj) => updateClip(proj, id, (c) => ({ ...c, ...p })));
  };

  const patchText = (key: string, p: Partial<TextStyle>) => {
    if (!id || !clip?.text) return;
    commitKeyed(`${id}:${key}`, (proj) =>
      updateClip(proj, id, (c) => {
        const text = { ...(c.text as TextStyle), ...p };
        return { ...c, text, name: p.content !== undefined ? (p.content || c.name).slice(0, 40) : c.name };
      }),
    );
  };

  const body = () => {
    if (needsClip && !clip) return <p className="muted small">{t('noClipSel')}</p>;
    switch (panel) {
      case 'add':
        return (
          <div className="grid3">
            <Action label={t('fromGallery')} icon="🖼" onClick={() => { onClose(); pick.gallery(); }} />
            <Action label={t('fromFiles')} icon="📁" onClick={() => { onClose(); pick.files(); }} />
            <Action label={t('fromCamera')} icon="📷" onClick={() => { onClose(); pick.camera(); }} />
          </div>
        );
      case 'audio':
        return (
          <div className="grid3">
            <Action label={t('audio')} icon="♫" onClick={() => { onClose(); pick.files(); }} />
          </div>
        );
      case 'speed': {
        const c = clip as Clip;
        const presets = [0.25, 0.5, 1, 1.5, 2, 4, 8];
        return (
          <>
            <div className="chips">
              {presets.map((s) => (
                <button key={s} className={`chip ${Math.abs(c.speed - s) < 0.01 ? 'on' : ''}`} onClick={() => { breakCoalesce(); commit((p) => setClipSpeed(p, c.id, s)); }}>{s}x</button>
              ))}
            </div>
            <Slider label={t('speed')} min={MIN_SPEED} max={MAX_SPEED} step={0.1} value={c.speed} fmt={(v) => `${v.toFixed(1)}x`}
              onChange={(v) => commitKeyed(`${c.id}:speed`, (p) => setClipSpeed(p, c.id, v))} />
            <p className="muted small">{c.speed > 16 ? '⚠ ' : ''}{c.speed > 16 ? 'السرعة فوق 16x ممكن تتقطع على الموبايلات الضعيفة' : 'الصوت بيفضل بنفس الطبقة (من غير ما يتغير)'}</p>
          </>
        );
      }
      case 'volume': {
        const c = clip as Clip;
        return (
          <>
            <div className="row gap">
              <button className={`chip ${c.muted ? 'on' : ''}`} onClick={() => patch('mute', { muted: !c.muted })}>{c.muted ? t('unmute') : t('mute')}</button>
            </div>
            <Slider label={t('volume')} min={0} max={200} step={1} value={Math.round(c.volume * 100)} fmt={(v) => `${v}%`} onChange={(v) => patch('vol', { volume: v / 100 })} />
            <Slider label={t('fadeIn')} min={0} max={5} step={0.1} value={c.fadeIn} fmt={(v) => `${v.toFixed(1)}s`} onChange={(v) => patch('fi', { fadeIn: v })} />
            <Slider label={t('fadeOut')} min={0} max={5} step={0.1} value={c.fadeOut} fmt={(v) => `${v.toFixed(1)}s`} onChange={(v) => patch('fo', { fadeOut: v })} />
          </>
        );
      }
      case 'opacity': {
        const c = clip as Clip;
        return (
          <>
            <Slider label={t('opacity')} min={0} max={100} step={1} value={Math.round(c.opacity * 100)} fmt={(v) => `${v}%`} onChange={(v) => patch('op', { opacity: v / 100 })} />
            <Slider label={t('fadeIn')} min={0} max={5} step={0.1} value={c.fadeIn} fmt={(v) => `${v.toFixed(1)}s`} onChange={(v) => patch('fi', { fadeIn: v })} />
            <Slider label={t('fadeOut')} min={0} max={5} step={0.1} value={c.fadeOut} fmt={(v) => `${v.toFixed(1)}s`} onChange={(v) => patch('fo', { fadeOut: v })} />
          </>
        );
      }
      case 'filters': {
        const c = clip as Clip;
        return (
          <>
            <div className="filter-grid">
              {FILTER_IDS.map((f: FilterId) => (
                <button key={f} className={`filter ${c.filter === f ? 'on' : ''}`} onClick={() => { breakCoalesce(); patch('filter', { filter: f }); }}>
                  <span className={`swatch f-${f}`} aria-hidden />
                  <span className="small">{FILTER_LABELS[f][lang]}</span>
                </button>
              ))}
            </div>
            <Slider label={t('intensity')} min={0} max={100} step={1} value={c.filterIntensity} fmt={(v) => `${v}%`} onChange={(v) => patch('fint', { filterIntensity: v })} />
          </>
        );
      }
      case 'adjust': {
        const c = clip as Clip;
        const set = (k: 'brightness' | 'contrast' | 'saturation') => (v: number) => patch(`adj-${k}`, { adjust: { ...c.adjust, [k]: v } });
        return (
          <>
            <Slider label={t('brightness')} min={-100} max={100} step={1} value={c.adjust.brightness} onChange={set('brightness')} />
            <Slider label={t('contrast')} min={-100} max={100} step={1} value={c.adjust.contrast} onChange={set('contrast')} />
            <Slider label={t('saturation')} min={-100} max={100} step={1} value={c.adjust.saturation} onChange={set('saturation')} />
            <button className="ghost" onClick={() => { breakCoalesce(); patch('adj-reset', { adjust: { brightness: 0, contrast: 0, saturation: 0 } }); }}>↺</button>
          </>
        );
      }
      case 'transform': {
        const c = clip as Clip;
        return (
          <>
            <div className="chips">
              <button className="chip" onClick={() => { breakCoalesce(); patch('rot', { rotation: normalize(c.rotation - 90) }); }}>↺ 90°</button>
              <button className="chip" onClick={() => { breakCoalesce(); patch('rot', { rotation: normalize(c.rotation + 90) }); }}>↻ 90°</button>
              <button className={`chip ${c.flipH ? 'on' : ''}`} onClick={() => { breakCoalesce(); patch('fh', { flipH: !c.flipH }); }}>{t('flipH')}</button>
              <button className={`chip ${c.flipV ? 'on' : ''}`} onClick={() => { breakCoalesce(); patch('fv', { flipV: !c.flipV }); }}>{t('flipV')}</button>
            </div>
            <Slider label={t('straighten')} min={-180} max={180} step={1} value={c.rotation} fmt={(v) => `${v}°`} onChange={(v) => patch('rot-s', { rotation: v })} />
            <Slider label={t('x')} min={-100} max={100} step={1} value={c.x} fmt={(v) => `${v}%`} onChange={(v) => patch('x', { x: v })} />
            <Slider label={t('y')} min={-100} max={100} step={1} value={c.y} fmt={(v) => `${v}%`} onChange={(v) => patch('y', { y: v })} />
            <Slider label={t('scale')} min={10} max={300} step={1} value={Math.round(c.scale * 100)} fmt={(v) => `${v}%`} onChange={(v) => patch('sc', { scale: v / 100 })} />
          </>
        );
      }
      case 'crop': {
        const c = clip as Clip;
        const set = (k: keyof Clip['crop']) => (v: number) => patch(`crop-${k}`, { crop: { ...c.crop, [k]: v } });
        return (
          <>
            <Slider label={t('left')} min={0} max={45} step={1} value={c.crop.left} fmt={(v) => `${v}%`} onChange={set('left')} />
            <Slider label={t('top')} min={0} max={45} step={1} value={c.crop.top} fmt={(v) => `${v}%`} onChange={set('top')} />
            <Slider label={t('right')} min={0} max={45} step={1} value={c.crop.right} fmt={(v) => `${v}%`} onChange={set('right')} />
            <Slider label={t('bottom')} min={0} max={45} step={1} value={c.crop.bottom} fmt={(v) => `${v}%`} onChange={set('bottom')} />
            <button className="ghost" onClick={() => { breakCoalesce(); patch('crop-reset', { crop: { left: 0, top: 0, right: 0, bottom: 0 } }); }}>↺</button>
          </>
        );
      }
      case 'text': {
        const c = clip as Clip;
        const s = c.text as TextStyle;
        return (
          <>
            <textarea className="text-input" rows={2} value={s.content} placeholder={t('textPlaceholder')} onChange={(e) => patchText('content', { content: e.target.value })} />
            <Slider label={t('size')} min={2} max={20} step={0.5} value={s.size} fmt={(v) => v.toFixed(1)} onChange={(v) => patchText('size', { size: v })} />
            <div className="row gap wrap">
              <span className="small muted">{t('color')}</span>
              {SWATCHES.map((col) => (
                <button key={col} className={`dot ${s.color === col ? 'on' : ''}`} style={{ background: col }} onClick={() => { breakCoalesce(); patchText('color', { color: col }); }} aria-label={col} />
              ))}
            </div>
            <div className="row gap wrap">
              <span className="small muted">{t('bgColor')}</span>
              <button className={`chip ${s.bg === null ? 'on' : ''}`} onClick={() => { breakCoalesce(); patchText('bg', { bg: null }); }}>{t('presetNone')}</button>
              {SWATCHES.slice(1).map((col) => (
                <button key={col} className={`dot ${s.bg === col ? 'on' : ''}`} style={{ background: col }} onClick={() => { breakCoalesce(); patchText('bg', { bg: col + 'cc' }); }} aria-label={col} />
              ))}
            </div>
            <div className="chips">
              {(['start', 'center', 'end'] as const).map((a) => (
                <button key={a} className={`chip ${s.align === a ? 'on' : ''}`} onClick={() => { breakCoalesce(); patchText('align', { align: a }); }}>{a === 'start' ? '⇤' : a === 'center' ? '↔' : '⇥'}</button>
              ))}
              <button className={`chip ${s.bold ? 'on' : ''}`} onClick={() => { breakCoalesce(); patchText('bold', { bold: !s.bold }); }}><b>B</b></button>
            </div>
          </>
        );
      }
      case 'canvas': {
        const bgMode: BgMode = project.bg.mode;
        const setAspect = (a: AspectId) => { breakCoalesce(); commit((p) => ({ ...p, aspect: a })); };
        const setBg = (mode: BgMode, color?: string) => {
          breakCoalesce();
          commit((p) => ({ ...p, bg: { ...p.bg, mode, color: color ?? p.bg.color } }));
        };
        const aspects: AspectId[] = ['9:16', '16:9', '1:1', '4:5', '3:4', 'original'];
        return (
          <>
            <div className="chips">
              {aspects.map((a) => (
                <button key={a} className={`chip ${project.aspect === a ? 'on' : ''}`} onClick={() => setAspect(a)}>
                  {a === 'original' ? (lang === 'ar' ? 'الأصلية' : 'Original') : a}
                </button>
              ))}
            </div>
            <div className="chips">
              <button className={`chip ${bgMode === 'color' ? 'on' : ''}`} onClick={() => setBg('color')}>{t('bgColorMode')}</button>
              <button className={`chip ${bgMode === 'blur' ? 'on' : ''}`} onClick={() => setBg('blur')}>{t('bgBlur')}</button>
              <button className={`chip ${bgMode === 'image' ? 'on' : ''}`} onClick={() => { if (project.bg.assetId) setBg('image'); else pick.image(); }}>{t('bgImage')}</button>
              {bgMode === 'image' && <button className="chip" onClick={pick.image}>{t('pickImage')}</button>}
            </div>
            {bgMode === 'color' && (
              <div className="row gap wrap">
                {SWATCHES.map((col) => (
                  <button key={col} className={`dot ${project.bg.color === col ? 'on' : ''}`} style={{ background: col }} onClick={() => setBg('color', col)} aria-label={col} />
                ))}
              </div>
            )}
          </>
        );
      }
      default:
        return null;
    }
  };

  return (
    <div className="panel" role="dialog" aria-label={title}>
      <div className="panel-head">
        <strong>{title}</strong>
        <button className="pill small-pill" onClick={onClose}>{t('done')}</button>
      </div>
      <div className="panel-body">{body()}</div>
    </div>
  );
}

function normalize(deg: number): number {
  let d = ((deg + 180) % 360 + 360) % 360 - 180;
  if (d === -180) d = 180;
  return d;
}

function Action({ label, icon, onClick }: { label: string; icon: string; onClick: () => void }) {
  return (
    <button className="action" onClick={onClick}>
      <span className="tool-ic" aria-hidden>{icon}</span>
      <span className="tool-label">{label}</span>
    </button>
  );
}

function Slider({
  label,
  value,
  min,
  max,
  step,
  onChange,
  fmt,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  onChange: (v: number) => void;
  fmt?: (v: number) => string;
}) {
  return (
    <label className="slider">
      <span className="slider-head">
        <span>{label}</span>
        <span className="val">{fmt ? fmt(value) : value}</span>
      </span>
      <input type="range" min={min} max={max} step={step} value={value} onChange={(e) => onChange(Number(e.target.value))} />
    </label>
  );
}
