// What the app knows of one show beyond AniList: one record per show, holding each service's own answer apart (so every
// value can be traced to who said it, and one service's refresh never touches another's), put together only when read
// (merge.ts). A service is one small adapter: its address, how to read its answer, how long that answer holds.
import type { IdMap } from '../../anilist';

/** A text in several languages: the five of the app, `zt` traditional Chinese, `x` the romanised Japanese, `k` the
 *  stand-in service's English (weaker than what a streaming site calls it). */
export type Texts = Partial<Record<'en' | 'ar' | 'ja' | 'ko' | 'zh' | 'zt' | 'x' | 'k', string>>;
export interface EpPart {
  t?: Texts; img?: string; /** A picture to take when neither this nor the streaming site has one. */ img2?: string; /** Its summary, in English; and in another language. */ ov?: string; o?: Texts; /** Minutes. */ rt?: number;
  /** Its number counted from the first season; its season and number the television way. */ abs?: number; s?: number; e?: number;
  /** When it aired, YYYY-MM-DD, and to the minute when known. */ air?: string; airUtc?: string;
  /** The viewers' mark for this one episode, of ten. */ rate?: number;
}
export type PicKind = 'poster' | 'wide' | 'banner';
export interface Pic { url: string; small?: string; kind: PicKind }
/** An opening or an ending: its number, the version it is (a dub's, the television cut's), the song and who sings it,
 *  and the episodes it plays in («1-14, 16») — `s` marks one that gives the story away, `x` one for adults. */
export interface Theme { k: 'OP' | 'ED'; n?: number; g?: string; gn?: string; song: string; by: string[]; e: { r: string; s?: true; x?: true }[] }
export type Pick = 'best' | 'alt';
/** One service's answer about one show. */
export interface Part { at: number; /** Shown at once but asked for again (a copy taken over from an older version). */ stale?: boolean; /** The service said it does not know the show. */ none?: boolean; ids?: IdMap; titles?: Texts; eps?: Record<string, EpPart>; sp?: Record<string, EpPart>; pics?: Pic[];
  themes?: Theme[]; /** The releases recommended, by their hash. */ picks?: Record<string, Pick>; /** Its viewers' mark, of a hundred. */ score?: number;
  /** The show's summary, and the language the answer was asked in. */ about?: Texts; lang?: string }
export type SourceId = 'anizip' | 'arm' | 'themes' | 'seadex' | 'kitsu' | 'kscore' | 'tmdb';
export interface Rec { v: 1; id: number; by: Partial<Record<SourceId, Part>> }
/** What the caller knows of the show, for how long an answer holds. */
export interface Hint { airing?: boolean; /** The newest episode out. */ aired?: number; /** A film or a series, and the year it began. */ kind?: 'tv' | 'movie'; year?: number }
/** One question to the service's host, its answer read (null: it does not know the thing). */
export type Get = <T>(url: string, read: (body: string) => T, init?: { method?: string; headers?: Record<string, string>; body?: string }) => Promise<T | null>;
export type Answer = Omit<Part, 'at'>;
export interface Source {
  id: SourceId; host: string; /** How long its answer may take (ms). */ wait?: number;
  /** The address to ask, or null when this service has no way to be asked about it (no id for it, no key set). */
  url(anilistId: number): string | null;
  /** Its answer read; throws on one that is not what it should be. */
  read(body: string): Answer;
  /** For a service that takes more than one plain question: asks them itself, each through `get`. */
  load?(anilistId: number, get: Get, h?: Hint): Promise<Answer>;
  /** Still good at `now`? */
  fresh(p: Part, now: number, h?: Hint): boolean;
}
