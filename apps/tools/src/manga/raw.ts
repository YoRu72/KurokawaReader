// «Raw»: a work in the language it first came out in, Japanese for a manga, Korean for a manhwa, Chinese for a manhua. A
// choice beside the languages he reads, for every work or for one alone: chosen, whoever has the work in that language is
// asked too; not chosen, nobody is. Where no catalogue says what the original is, nothing is called raw.
import { langMatch, langTag } from './lang';
import { mangaPrefs, readingLangs } from './prefs';
import type { Lang, Work } from './types';
import { editSets, setsOf } from './workStore';

export const rawLang = (w: Pick<Work, 'origin'>): Lang | undefined => { const l = langTag(w.origin); return /^(?:ja|ko|zh)\b(?!.*Latn)/.test(l) ? l : undefined; };
export const isRaw = (l: Lang, w: Pick<Work, 'origin'>): boolean => { const o = rawLang(w); return !!o && langMatch(l, o) > 0; };
export const wantsRaw = (w: Work): boolean => setsOf(w).raw ?? mangaPrefs().raw;
/** For this work alone. (As it is for all of them: nothing is kept.) */
export const setRaw = (w: Work, on: boolean): void => { editSets(w, { raw: on === mangaPrefs().raw ? undefined : on }); };
/** The languages its extensions are looked for in: his own, and its first one when he wants that too. */
export function langsFor(w: Work): Lang[] { const l = readingLangs(), o = rawLang(w); return o && wantsRaw(w) && !l.some((x) => langMatch(x, o) > 0) ? [...l, o] : l; }
