import { langMatch, langTag } from './lang';
import { mangaPrefs, readingLangs } from './prefs';
import type { Lang, Work } from './types';
import { editSets, setsOf } from './workStore';

export const rawLang = (w: Pick<Work, 'origin'>): Lang | undefined => { const l = langTag(w.origin); return /^(?:ja|ko|zh)\b(?!.*Latn)/.test(l) ? l : undefined; };
export const isRaw = (l: Lang, w: Pick<Work, 'origin'>): boolean => { const o = rawLang(w); return !!o && langMatch(l, o) > 0; };
export const wantsRaw = (w: Work): boolean => setsOf(w).raw ?? mangaPrefs().raw;
export const setRaw = (w: Work, on: boolean): void => { editSets(w, { raw: on === mangaPrefs().raw ? undefined : on }); };
export function langsFor(w: Work): Lang[] { const l = readingLangs(), o = rawLang(w); return o && wantsRaw(w) && !l.some((x) => langMatch(x, o) > 0) ? [...l, o] : l; }
