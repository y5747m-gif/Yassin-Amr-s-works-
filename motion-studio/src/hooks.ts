import { useSyncExternalStore, useCallback } from 'react';
import { getState, subscribe, type EditorState } from './store';
import { translate } from './i18n';
import type { Lang } from './types';

/** Subscribe to a slice of the editor state. Selectors must return stable primitives or references. */
export function useStore<T>(selector: (s: EditorState) => T): T {
  return useSyncExternalStore(subscribe, () => selector(getState()), () => selector(getState()));
}

export function useT(): (key: string) => string {
  const lang: Lang = useStore((s) => s.lang);
  return useCallback((key: string) => translate(lang, key), [lang]);
}
