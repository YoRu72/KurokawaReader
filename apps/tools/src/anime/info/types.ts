// What the app knows of one show beyond AniList: one record per show, holding each service's own answer apart (so every
// value can be traced to who said it, and one service's refresh never touches another's), put together only when read
// (merge.ts). A service is one small adapter: its address, how to read its answer, how long that answer holds.
import type { IdMap } from '../../anilist';

/** A text in several languages: the five of the app, `zt` traditional Chinese, `x` the romanised Japanese. */
export type Texts = Partial<Record<'en' | 'ar' | 'ja' | 'ko' | 'zh' | 'zt' | 'x', string>>;
export interface EpPart {
  t?: Texts; img?: string; /** Its summary, in English. */ ov?: string; /** Minutes. */ rt?: number;
  /** Its number counted from the first season; its season and number the television way. */ abs?: number; s?: number; e?: number;
  /** When it aired, YYYY-MM-DD, and to the minute when known. */ air?: string; airUtc?: string;
  /** The viewers' mark for this one episode, of ten. */ rate?: number;
}
export type PicKind = 'poster' | 'wide' | 'banner';
export interface Pic { url: string; small?: string; kind: PicKind }
/** One service's answer about one show. */
export interface Part { at: number; /** Shown at once but asked for again (a copy taken over from an older version). */ stale?: boolean; /** The service said it does not know the show. */ none?: boolean; ids?: IdMap; titles?: Texts; eps?: Record<string, EpPart>; sp?: Record<string, EpPart>; pics?: Pic[] }
export type SourceId = 'anizip' | 'arm';
export interface Rec { v: 1; id: number; by: Partial<Record<SourceId, Part>> }
/** What the caller knows of the show, for how long an answer holds. */
export interface Hint { airing?: boolean; /** The newest episode out. */ aired?: number }
export interface Source {
  id: SourceId; host: string; /** How long its answer may take (ms). */ wait?: number;
  /** The address to ask, or null when this service has no way to be asked about it (no id for it, no key set). */
  url(anilistId: number): string | null;
  /** Its answer read; throws on one that is not what it should be. */
  read(body: string): Omit<Part, 'at'>;
  /** Still good at `now`? */
  fresh(p: Part, now: number, h?: Hint): boolean;
}
