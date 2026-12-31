import { useStore } from './store';
import { translate, type Lang } from './i18n';

/** Returns a translator bound to the current language. Re-renders when the language changes. */
export function useT(): (key: Parameters<typeof translate>[1]) => string {
  const lang = useStore((s) => s.lang);
  return (key) => translate(lang as Lang, key);
}

export function fmtTime(sec: number, tenths = false): string {
  const s = Math.max(0, sec);
  const m = Math.floor(s / 60);
  const r = Math.floor(s % 60);
  const base = `${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}`;
  if (!tenths) return base;
  const f = Math.floor((s - Math.floor(s)) * 10);
  return `${base}.${f}`;
}

export function fmtDate(ts: number, lang: Lang): string {
  return new Intl.DateTimeFormat(lang === 'ar' ? 'ar-EG' : 'en-GB', { day: 'numeric', month: 'short', year: 'numeric' }).format(ts);
}
