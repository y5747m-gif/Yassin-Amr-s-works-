import { useStore, useT } from '../hooks';
import {
  getState, setProp, toggleKey, setKeyEase, clearKeys, patchLayer, patchText, patchShape, patchFx, patchShadow,
  localTimeOf, splitAtPlayhead, enterComp, ungroupSelected, saveTemplate, hasKeys,
} from '../store';
import { findLayer } from '../model';
import { valueAt, ANIM_PROPS } from '../animate';
import { BLEND_MODES } from '../render-const';
import type { AnimProp, Keyframe, Layer } from '../types';
import { SHAPE_KINDS } from '../geometry';

type Scale = 1 | 100;

function Num({ label, value, step = 1, onChange }: {
  label: string; value: number; step?: number; onChange: (v: number) => void;
}) {
  return (
    <label className="field">
      <span>{label}</span>
      <input
        type="number"
        step={step}
        value={Number.isFinite(value) ? Number(value.toFixed(3)) : 0}
        onChange={(e) => onChange(Number(e.target.value))}
        
      />
    </label>
  );
}

function AnimRow({ layer, prop, label, scale = 1, step = 1, min, max }: {
  layer: Layer; prop: AnimProp; label: string; scale?: Scale; step?: number; min?: number; max?: number;
}) {
  const s = getState();
  const lt = localTimeOf(s, layer);
  const v = valueAt(layer, prop, lt);
  const keyed = !!layer.keys[prop]?.some((k) => Math.abs(k.t - lt) < 0.001);
  const animated = hasKeys(layer, prop);
  const set = (raw: number) => {
    let val = raw / scale;
    if (min !== undefined) val = Math.max(min, val);
    if (max !== undefined) val = Math.min(max, val);
    setProp(layer.id, prop, val);
  };
  return (
    <div className="anim-row">
      <Num label={label} value={v * scale} step={step} onChange={(x) => set(x)} />
      <button
        className={`kf-btn ${keyed ? 'on' : ''} ${animated && !keyed ? 'partial' : ''}`}
        title="◆"
        onClick={() => toggleKey(layer.id, prop)}
      >◆</button>
    </div>
  );
}

function KeyList({ layer, prop }: { layer: Layer; prop: AnimProp }) {
  const t = useT();
  const ks: Keyframe[] = layer.keys[prop] ?? [];
  if (!ks.length) return null;
  return (
    <div className="key-list">
      <div className="key-head">
        <b>{prop}</b>
        <button onClick={() => clearKeys(layer.id, prop)}>{t('clearKeys')}</button>
      </div>
      <div className="key-row">
        {ks.map((k) => (
          <span key={k.t} className="chip" title={`${k.t.toFixed(2)}s`}>{k.t.toFixed(2)}s · {Number(k.v.toFixed(2))}</span>
        ))}
      </div>
      <select
        defaultValue=""
        onChange={(e) => { if (e.target.value) setKeyEase(layer.id, prop, e.target.value as Keyframe['e']); e.target.value = ''; }}
      >
        <option value="">{t('easing')} ▸ …</option>
        <option value="linear">{t('easeLinear')}</option>
        <option value="easeIn">{t('easeIn')}</option>
        <option value="easeOut">{t('easeOut')}</option>
        <option value="easeInOut">{t('easeInOut')}</option>
        <option value="easeOutBack">{t('easeOutBack')}</option>
        <option value="hold">{t('easeHold')}</option>
      </select>
    </div>
  );
}

function Section({ title, children, open = true }: { title: string; children: React.ReactNode; open?: boolean }) {
  return (
    <details className="section" open={open}>
      <summary>{title}</summary>
      <div className="section-body">{children}</div>
    </details>
  );
}

export function Inspector() {
  const t = useT();
  const project = useStore((s) => s.project);
  const selection = useStore((s) => s.selection);
  const editPath = useStore((s) => s.editPath);
  useStore((s) => s.time); // re-render while the playhead moves so keyed values stay current

  if (selection.length === 0) return <aside className="inspector"><p className="muted">{t('noSelection')}</p></aside>;
  if (selection.length > 1) return <aside className="inspector"><p className="muted">{t('multiSelection')}</p></aside>;

  const id = selection[0];
  const layer = findLayer(project.layers, id);
  if (!layer) return <aside className="inspector"><p className="muted">{t('noSelection')}</p></aside>;
  void editPath;

  const keyedProps = ANIM_PROPS.filter((p) => hasKeys(layer, p));

  return (
    <aside className="inspector">
      <div className="insp-head">
        <input className="name-input" value={layer.name} onChange={(e) => patchLayer(layer.id, { name: e.target.value })} onBlur={(e) => patchLayer(layer.id, { name: e.target.value })} />
        <span className="muted small">{layer.kind}</span>
      </div>

      <div className="btn-row">
        <button onClick={() => splitAtPlayhead()}>{t('split')}</button>
        <button onClick={() => { const n = prompt(t('name'), layer.name); if (n) saveTemplate(layer.id, n); }}>{t('saveTemplate')}</button>
        {layer.kind === 'comp' && <button onClick={() => enterComp(layer.id)}>{t('enterComp')}</button>}
        {layer.kind === 'comp' && <button onClick={() => ungroupSelected()}>{t('ungroup')}</button>}
      </div>

      {layer.kind === 'audio' && layer.media && (
        <Section title={t('media')}>
          <AnimRow layer={layer} prop="volume" label={`${t('volume')} %`} scale={100} min={0} max={100} />
          <label className="check"><input type="checkbox" checked={layer.media.muted} onChange={(e) => setMuted(layer.id, e.target.checked)} />{t('muted')}</label>
          <p className="muted small">{t('inPoint')}: {layer.media.inPoint.toFixed(2)}s · {t('volKeys')}</p>
        </Section>
      )}

      {layer.kind !== 'audio' && <Section title={t('transform')}>
        <AnimRow layer={layer} prop="x" label={t('x')} step={1} />
        <AnimRow layer={layer} prop="y" label={t('y')} step={1} />
        {layer.kind !== 'comp' && layer.kind !== 'text' && (
          <>
            <AnimRow layer={layer} prop="w" label={t('w')} min={1} />
            <AnimRow layer={layer} prop="h" label={t('h')} min={1} />
          </>
        )}
        <AnimRow layer={layer} prop="scale" label={`${t('scale')} %`} scale={100} step={1} min={0} />
        <AnimRow layer={layer} prop="rotation" label={`${t('rotation')}°`} step={1} />
        <AnimRow layer={layer} prop="opacity" label={`${t('opacity')} %`} scale={100} min={0} max={100} />
      </Section>}

      {layer.kind === 'shape' && layer.shape && (
        <Section title={t('shape')}>
          <label className="field"><span>{t('shape')}</span>
            <select value={layer.shape.kind} disabled={layer.shape.kind === 'path'} onChange={(e) => patchShape(layer.id, { kind: e.target.value as NonNullable<Layer['shape']>['kind'] })}>
              {SHAPE_KINDS.map((k) => <option key={k.kind} value={k.kind}>{k.label}</option>)}
              {layer.shape.kind === 'path' && <option value="path">Path</option>}
            </select>
          </label>
          <label className="field"><span>{t('fill')}</span><input type="color" value={layer.shape.fill} onChange={(e) => patchShape(layer.id, { fill: e.target.value })} /></label>
          <label className="check"><input type="checkbox" checked={layer.shape.fillOn} onChange={(e) => patchShape(layer.id, { fillOn: e.target.checked })} />{t('fillOn')}</label>
          <label className="field"><span>{t('stroke')}</span><input type="color" value={layer.shape.stroke} onChange={(e) => patchShape(layer.id, { stroke: e.target.value })} /></label>
          <AnimRow layer={layer} prop="strokeWidth" label={t('strokeWidth')} min={0} />
          <Num label={t('cornerRadius')} value={layer.shape.cornerRadius} onChange={(v) => patchShape(layer.id, { cornerRadius: v })} />
          {layer.shape.kind === 'path' && (
            <label className="check"><input type="checkbox" checked={layer.shape.closed} onChange={(e) => patchShape(layer.id, { closed: e.target.checked })} />{t('closed')}</label>
          )}
        </Section>
      )}

      {layer.kind === 'text' && layer.text && (
        <Section title={t('text')}>
          <textarea
            className="text-area"
            value={layer.text.content}
            onChange={(e) => patchText(layer.id, { content: e.target.value, rtl: /[\u0600-\u06FF]/.test(e.target.value) })}
          />
          <Num label={t('fontSize')} value={layer.text.size} onChange={(v) => patchText(layer.id, { size: v })} />
          <label className="field"><span>{t('color')}</span><input type="color" value={layer.text.color} onChange={(e) => patchText(layer.id, { color: e.target.value })} /></label>
          <label className="field"><span>{t('stroke')}</span><input type="color" value={layer.text.strokeColor} onChange={(e) => patchText(layer.id, { strokeColor: e.target.value })} /></label>
          <AnimRow layer={layer} prop="strokeWidth" label={t('strokeWidth')} min={0} />
          <div className="btn-row">
            <button className={layer.text.bold ? 'on' : ''} onClick={() => patchText(layer.id, { bold: !layer.text!.bold })}>{t('bold')}</button>
            <button className={layer.text.italic ? 'on' : ''} onClick={() => patchText(layer.id, { italic: !layer.text!.italic })}>{t('italic')}</button>
            <button className={layer.text.rtl ? 'on' : ''} onClick={() => patchText(layer.id, { rtl: !layer.text!.rtl })}>{t('rtl')}</button>
          </div>
          <div className="btn-row">
            {(['left', 'center', 'right'] as const).map((a) => (
              <button key={a} className={layer.text!.align === a ? 'on' : ''} onClick={() => patchText(layer.id, { align: a })}>{t(a)}</button>
            ))}
          </div>
        </Section>
      )}

      {layer.kind === 'video' && layer.media && (
        <Section title={t('media')}>
          <AnimRow layer={layer} prop="volume" label={`${t('volume')} %`} scale={100} min={0} max={100} />
          <label className="check"><input type="checkbox" checked={layer.media.muted} onChange={(e) => setMuted(layer.id, e.target.checked)} />{t('muted')}</label>
          <p className="muted small">{t('inPoint')}: {layer.media.inPoint.toFixed(2)}s</p>
        </Section>
      )}

      {layer.kind !== 'audio' && <Section title={t('effects')} open={false}>
        <AnimRow layer={layer} prop="blur" label={t('blur')} min={0} />
        <AnimRow layer={layer} prop="brightness" label={t('brightness')} min={0} />
        <AnimRow layer={layer} prop="contrast" label={t('contrast')} min={0} />
        <AnimRow layer={layer} prop="saturate" label={t('saturate')} min={0} />
        <AnimRow layer={layer} prop="hue" label={t('hue')} />
        <Num label={t('grayscale')} value={layer.fx.grayscale} onChange={(v) => patchFx(layer.id, { grayscale: v })} />
        <Num label={t('sepia')} value={layer.fx.sepia} onChange={(v) => patchFx(layer.id, { sepia: v })} />
        <Num label={t('invert')} value={layer.fx.invert} onChange={(v) => patchFx(layer.id, { invert: v })} />
        <label className="field"><span>{t('blend')}</span>
          <select value={layer.fx.blend} onChange={(e) => patchFx(layer.id, { blend: e.target.value })}>
            {BLEND_MODES.map((b) => <option key={b} value={b}>{b}</option>)}
          </select>
        </label>
        <label className="check"><input type="checkbox" checked={layer.fx.shadow.on} onChange={(e) => patchShadow(layer.id, { on: e.target.checked })} />{t('shadowOn')}</label>
        {layer.fx.shadow.on && (
          <>
            <Num label={t('shadowX')} value={layer.fx.shadow.x} onChange={(v) => patchShadow(layer.id, { x: v })} />
            <Num label={t('shadowY')} value={layer.fx.shadow.y} onChange={(v) => patchShadow(layer.id, { y: v })} />
            <Num label={t('shadowBlur')} value={layer.fx.shadow.blur} onChange={(v) => patchShadow(layer.id, { blur: v })} />
            <label className="field"><span>{t('shadowColor')}</span><input type="color" value={layer.fx.shadow.color} onChange={(e) => patchShadow(layer.id, { color: e.target.value })} /></label>
          </>
        )}
      </Section>}

      {layer.kind !== 'audio' && <Section title={`${t('keyframes')} (${keyedProps.length})`} open={keyedProps.length > 0}>
        {keyedProps.length === 0 && <p className="muted small">{t('keyHint')}</p>}
        {keyedProps.map((p) => <KeyList key={p} layer={layer} prop={p} />)}
      </Section>}
    </aside>
  );
}

function setMuted(id: string, muted: boolean) {
  const l = findLayer(getState().project.layers, id);
  if (!l?.media) return;
  patchLayer(id, { media: { ...l.media, muted } });
}
