// The services' answers put together: for every fact the first service that has it — an empty text never stands before a
// filled one — and the words picked for the language the app is in.
import type { IdMap } from '../../anilist';
import type { EpPart, Pic, Rec, Texts } from './types';

export interface Info {
  ids: IdMap; titles: Texts; eps: Map<number, EpPart>; /** Specials, by their own numbers. */ specials: [number, EpPart][]; pics: Pic[];
  /** When the newest answer in it came (0: a copy from an older version, or nothing yet). */ at: number;
}
const EMPTY: Info = { ids: {}, titles: {}, eps: new Map(), specials: [], pics: [], at: 0 };
const done = new WeakMap<Rec, Info>();
export function merged(r: Rec | undefined): Info {
  if (!r) return EMPTY; const had = done.get(r); if (had) return had;
  const { arm, anizip } = r.by; const ids: IdMap = {};
  for (const p of [arm, anizip]) for (const [k, v] of Object.entries(p?.ids ?? {}) as [keyof IdMap, never][]) if (v && !ids[k]) ids[k] = v;
  const byN = (m: Record<string, EpPart> | undefined): [number, EpPart][] => Object.entries(m ?? {}).map(([k, e]): [number, EpPart] => [Number(k), e]).sort((a, b) => a[0] - b[0]);
  const v: Info = { ids, titles: anizip?.titles ?? {}, eps: new Map(byN(anizip?.eps)), specials: byN(anizip?.sp), pics: anizip?.pics ?? [], at: Math.max(0, ...[arm, anizip].map((p) => (p && !p.stale ? p.at : 0))) };
  done.set(r, v); return v;
}

const own = (t: Texts | undefined, lang: string): string | undefined => (!t ? undefined : lang === 'zh' ? t.zh ?? t.zt : lang === 'ar' ? (persian(t.ar) ? undefined : t.ar) : t[lang as 'en']);
/** An episode's title for a reader of `lang`: in that language when somebody wrote it, else English, else what the
 *  catalogue's streaming list calls it, else the romanised Japanese. */
export function epTitle(t: Texts | undefined, lang: string, stream?: string): string | undefined { return own(t, lang) || t?.en || stream || t?.x || undefined; }

// (Persian and Urdu are written with the Arabic script too: their own letters tell them apart.)
const persian = (s: string | undefined): boolean => /[پچژگکیےہھٹڈڑں]/.test(s ?? '');
const inArabic = (s: string): boolean => /[\u0621-\u064a]/.test(s) && !persian(s);
/** A show's title in the app's language, for a second line under its name only — never the name it is searched, sorted
 *  or saved by. English readers have it already (AniList's own choice). */
export function localTitle(titles: Texts, lang: string, synonyms: string[] = [], shown: (string | undefined)[] = []): string | undefined {
  if (lang === 'en') return undefined;
  const same = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');
  const v = own(titles, lang) || (lang === 'ar' ? synonyms.find(inArabic) : lang === 'ko' ? synonyms.find((s) => /[\uac00-\ud7a3]/.test(s)) : undefined);
  return v && !shown.some((s) => s && same(s) === same(v)) ? v.trim() : undefined;
}
