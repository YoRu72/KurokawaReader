// The Manga section's own settings, each profile's. What is for adults, and fans' own works, are hidden until asked for.
import { getLang } from '../i18n';
import { pk } from '../library/profiles';
import { setItemWithRecovery } from '../storage/recovery';
import { langTag } from './lang';
import type { Lang, Rating } from './types';

export interface MangaPrefs {
  /** Show what is for adults. (Whether it is shown is policy.ts adultOn: parental controls come first.) */
  adult: boolean;
  /** The age ratings chosen last, when such things are shown (policy.ts ratingsChosen). */
  ratings: Rating[];
  doujinshi: boolean;
  /** Languages chapters and synopses are read in, the first one first. Empty: the app's, then English. */
  languages: Lang[];
  /** Which name of a work is shown. */
  titles: 'preferred' | 'english' | 'romaji' | 'native';
  /** AniList may keep what he tracks by hand (alManga.ts trackingOn): off until he says so here, whoever is signed in. */
  tracking: boolean;
  /** … and is told when a chapter of a tracked manga is finished. */
  trackReading: boolean;
  /** Sources in the order they are tried. */
  sources: string[];
  /** Sources switched off. */
  off: string[];
  /** Databases that are not to be asked (moreVoices.ts). */
  dataOff: string[];
  /** Before a chapter opens he is asked where it comes from, or in which language it is read (askFirst.ts). */
  askSource: boolean; askLang: boolean;
  /** The language a work first came out in is one of his too, whatever it is (raw.ts). */
  raw: boolean;
  /** Opening a manga looks for it in the extensions. Off: only what he opens, looks into or downloads does (chapterFeed.ts `seek`). */
  seekOnOpen: boolean;
}
const DEFAULTS: MangaPrefs = { adult: false, ratings: [], doujinshi: false, languages: [], titles: 'preferred', tracking: false, trackReading: false, sources: [], off: [], dataOff: [], askSource: false, askLang: false, seekOnOpen: true, raw: false };
const list = (v: unknown): string[] => (Array.isArray(v) ? [...new Set(v.filter((x): x is string => typeof x === 'string' && !!x))] : []);
export function mangaPrefs(): MangaPrefs {
  let v: Partial<MangaPrefs> = {}; try { const j = JSON.parse(localStorage.getItem(pk('kt.manga.prefs')) ?? '{}') as Partial<MangaPrefs>; if (j && typeof j === 'object') v = j; } catch { /* the defaults */ }
  return { adult: v.adult === true, ratings: (['safe', 'suggestive', 'erotica', 'explicit'] as const).filter((r) => list(v.ratings).includes(r)), doujinshi: v.doujinshi === true, languages: list(v.languages).map(langTag), titles: (['preferred', 'english', 'romaji', 'native'] as const).find((x) => x === v.titles) ?? DEFAULTS.titles, tracking: v.tracking === true, trackReading: v.trackReading === true, sources: list(v.sources), off: list(v.off), dataOff: list(v.dataOff), askSource: v.askSource === true, askLang: v.askLang === true, seekOnOpen: v.seekOnOpen !== false, raw: v.raw === true };
}
export function setMangaPrefs(patch: Partial<MangaPrefs>): MangaPrefs {
  setItemWithRecovery(pk('kt.manga.prefs'), JSON.stringify({ ...mangaPrefs(), ...patch })); try { window.dispatchEvent(new Event('kt-manga-prefs')); } catch { /* no page */ } return mangaPrefs();
}
/** Whether a database may be asked (`DATABASES` of moreVoices.ts). */
export const dataOn = (id: string): boolean => !mangaPrefs().dataOff.includes(id);
/** The languages to read in, in order. */
export function readingLangs(p = mangaPrefs()): Lang[] { return p.languages.length ? p.languages : [...new Set([getLang() as string, 'en'])]; }
