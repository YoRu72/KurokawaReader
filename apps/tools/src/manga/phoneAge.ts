// Whether this phone can run the manga engine: it needs Android 8 (core/kt-manga/engine-android). On an older one the
// section works without chapters, and says why. (By itself, so that asking brings nothing of the section along.)
import { ktPlugin } from '../native';

/** This phone's Android when it is older than that, else 0. */
export const phoneTooOld = (): number => { const v = !(globalThis as { kurokawaTools?: unknown }).kurokawaTools && ktPlugin() ? parseInt(/Android (\d+)/.exec(navigator.userAgent)?.[1] ?? '', 10) : 0; return v > 0 && v < 8 ? v : 0; };
/** It can, and this app has what runs it. */
export const phoneEngine = (): boolean => typeof (ktPlugin() as unknown as { mangaStart?: unknown } | null)?.mangaStart === 'function' && !phoneTooOld();
