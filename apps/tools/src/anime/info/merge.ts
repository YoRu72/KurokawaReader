// The services' answers put together: for every fact the first service that has it — an empty text never stands before a
// filled one — and the words picked for the language the app is in.
import type { IdMap } from '../../anilist';
import type { EpPart, Pic, Rec, Texts } from './types';

export interface Info {
  ids: IdMap; titles: Texts; /** The show's summary in other languages than the catalogue's. */ about: Texts; eps: Map<number, EpPart>; /** Specials, by their own numbers. */ specials: [number, EpPart][]; pics: Pic[];
  /** When the newest answer in it came (0: a copy from an older version, or nothing yet). */ at: number;
}
const EMPTY: Info = { ids: {}, titles: {}, about: {}, eps: new Map(), specials: [], pics: [], at: 0 };
const done = new WeakMap<Rec, Info>();
/** One episode from the three that may know it: the episode host first, the film database for what the app's language
 *  lacks, the stand-in last. */
function episode(z: EpPart | undefined, m: EpPart | undefined, k: EpPart | undefined): EpPart {
  if (z && !m && !k) return z; const o: EpPart = { ...k, ...z }; const t: Texts = { ...k?.t, ...m?.t };
  for (const [l, v] of Object.entries(z?.t ?? {}) as [keyof Texts, string][]) if (v && !(l === 'ar' && persian(v))) t[l] = v;
  if (Object.keys(t).length) o.t = t; else delete o.t;
  // (Their pictures stand behind the streaming site's own: views take img, then the stream's, then img2.)
  const img2 = m?.img || k?.img; delete o.img; if (z?.img) o.img = z.img; if (img2) o.img2 = img2; if (m?.o) o.o = m.o; if (z && !z.rate) delete o.rate; return o;
}
export function merged(r: Rec | undefined): Info {
  if (!r) return EMPTY; const had = done.get(r); if (had) return had;
  const { arm, anizip, tmdb, kitsu } = r.by; const ids: IdMap = {};
  for (const p of [arm, anizip]) for (const [k, v] of Object.entries(p?.ids ?? {}) as [keyof IdMap, never][]) if (v && !ids[k]) ids[k] = v;
  const byN = (m: Record<string, EpPart> | undefined): [number, EpPart][] => Object.entries(m ?? {}).map(([k, e]): [number, EpPart] => [Number(k), e]).sort((a, b) => a[0] - b[0]);
  const eps: Record<string, EpPart> = {}; for (const n of new Set([anizip, tmdb, kitsu].flatMap((p) => Object.keys(p?.eps ?? {})))) eps[n] = episode(anizip?.eps?.[n], tmdb?.eps?.[n], kitsu?.eps?.[n]);
  const v: Info = { ids, titles: anizip?.titles ?? {}, about: tmdb?.about ?? {}, eps: new Map(byN(eps)), specials: byN(anizip?.sp), pics: anizip?.pics ?? [], at: Math.max(0, ...[arm, anizip].map((p) => (p && !p.stale ? p.at : 0))) };
  done.set(r, v); return v;
}

const own = (t: Texts | undefined, lang: string): string | undefined => (!t ? undefined : lang === 'zh' ? t.zh || t.zt : lang === 'ar' ? (persian(t.ar) ? undefined : t.ar) : t[lang as 'en']);
/** An episode's title for a reader of `lang`: in that language when somebody wrote it, else English, else what the
 *  catalogue's streaming list calls it, else the stand-in's, else the romanised Japanese. */
export function epTitle(t: Texts | undefined, lang: string, stream?: string): string | undefined { return own(t, lang) || t?.en || stream || t?.k || t?.x || undefined; }
/** An episode's summary: in that language when there is one, else the English. */
export const epSummary = (e: { o?: Texts; ov?: string } | undefined, lang: string): string | undefined => own(e?.o, lang) || e?.ov || undefined;
/** The show's summary in the app's language, when somebody wrote one. */
export const localAbout = (i: Pick<Info, 'about'> | null | undefined, lang: string): string | undefined => (lang === 'en' ? undefined : own(i?.about, lang) || undefined);

// (Persian and Urdu are written with the Arabic script too: their own letters tell them apart.)
const persian = (s: string | undefined): boolean => /[پچژگکیےہھٹڈڑں]/.test(s ?? '');
const inArabic = (s: string): boolean => /[\u0621-\u064a]/.test(s) && !persian(s);
/** Written in that language's own letters? (A service gives another language's text, unmarked, for one it lacks.) */
export const inLanguage = (s: string, lang: string): boolean => (lang === 'ar' ? inArabic(s) : lang === 'ko' ? /[\uac00-\ud7a3]/.test(s) : lang === 'ja' ? /[\u3040-\u30ff\u3400-\u9fff]/.test(s) : lang === 'zh' ? /[\u3400-\u9fff]/.test(s) && !/[\u3040-\u30ff]/.test(s) : true);
/** A show's title in the app's language, for a second line under its name only — never the name it is searched, sorted
 *  or saved by. English readers have it already (AniList's own choice). `known`: what the shipped table calls it. */
export function localTitle(titles: Texts, lang: string, synonyms: string[] = [], shown: (string | undefined)[] = [], known?: string): string | undefined {
  if (lang === 'en') return undefined;
  const same = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');
  const v = own(titles, lang) || (known && inLanguage(known, lang) ? known : undefined) || (lang === 'ar' ? synonyms.find(inArabic) : lang === 'ko' ? synonyms.find((s) => /[\uac00-\ud7a3]/.test(s)) : undefined);
  return v && !shown.some((s) => s && same(s) === same(v)) ? v.trim() : undefined;
}
