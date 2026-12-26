import { getLang } from '../i18n';
import { pk } from '../library/profiles';
import { setItemWithRecovery } from '../storage/recovery';
import { langTag } from './lang';
import type { Lang, Rating } from './types';

export interface MangaPrefs {
  adult: boolean;
  ratings: Rating[];
  doujinshi: boolean;
  languages: Lang[];
  titles: 'preferred' | 'english' | 'romaji' | 'native';
  tracking: boolean;
  trackReading: boolean;
  sources: string[];
  off: string[];
  dataOff: string[];
  askSource: boolean; askLang: boolean;
  raw: boolean;
  seekOnOpen: boolean;
}
const DEFAULTS: MangaPrefs = { adult: false, ratings: [], doujinshi: false, languages: [], titles: 'preferred', tracking: false, trackReading: false, sources: [], off: [], dataOff: [], askSource: false, askLang: false, seekOnOpen: true, raw: false };
const list = (v: unknown): string[] => (Array.isArray(v) ? [...new Set(v.filter((x): x is string => typeof x === 'string' && !!x))] : []);
export function mangaPrefs(): MangaPrefs {
  let v: Partial<MangaPrefs> = {}; try { const j = JSON.parse(localStorage.getItem(pk('kt.manga.prefs')) ?? '{}') as Partial<MangaPrefs>; if (j && typeof j === 'object') v = j; } catch { }
  return { adult: v.adult === true, ratings: (['safe', 'suggestive', 'erotica', 'explicit'] as const).filter((r) => list(v.ratings).includes(r)), doujinshi: v.doujinshi === true, languages: list(v.languages).map(langTag), titles: (['preferred', 'english', 'romaji', 'native'] as const).find((x) => x === v.titles) ?? DEFAULTS.titles, tracking: v.tracking === true, trackReading: v.trackReading === true, sources: list(v.sources), off: list(v.off), dataOff: list(v.dataOff), askSource: v.askSource === true, askLang: v.askLang === true, seekOnOpen: v.seekOnOpen !== false, raw: v.raw === true };
}
export function setMangaPrefs(patch: Partial<MangaPrefs>): MangaPrefs {
  setItemWithRecovery(pk('kt.manga.prefs'), JSON.stringify({ ...mangaPrefs(), ...patch })); try { window.dispatchEvent(new Event('kt-manga-prefs')); } catch { } return mangaPrefs();
}
export const dataOn = (id: string): boolean => !mangaPrefs().dataOff.includes(id);
export function readingLangs(p = mangaPrefs()): Lang[] { return p.languages.length ? p.languages : [...new Set([getLang() as string, 'en'])]; }
