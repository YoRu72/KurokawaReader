import { ktPlugin } from '../native';

export const phoneTooOld = (): number => { const v = !(globalThis as { kurokawaTools?: unknown }).kurokawaTools && ktPlugin() ? parseInt(/Android (\d+)/.exec(navigator.userAgent)?.[1] ?? '', 10) : 0; return v > 0 && v < 8 ? v : 0; };
export const phoneEngine = (): boolean => typeof (ktPlugin() as unknown as { mangaStart?: unknown } | null)?.mangaStart === 'function' && !phoneTooOld();
