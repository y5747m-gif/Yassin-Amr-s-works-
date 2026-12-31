import type { FilterId } from './types';

export const FILTER_IDS: FilterId[] = ['none', 'vivid', 'warm', 'cool', 'bw', 'vintage', 'cinematic'];

export const FILTER_LABELS: Record<FilterId, { ar: string; en: string }> = {
  none: { ar: 'من غير', en: 'None' },
  vivid: { ar: 'زاهي', en: 'Vivid' },
  warm: { ar: 'دافي', en: 'Warm' },
  cool: { ar: 'بارد', en: 'Cool' },
  bw: { ar: 'أبيض وأسود', en: 'B&W' },
  vintage: { ar: 'قديم', en: 'Vintage' },
  cinematic: { ar: 'سينمائي', en: 'Cinematic' },
};
