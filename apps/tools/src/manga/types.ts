// The Manga section's shared shapes. A work holds chapters, a chapter holds releases (one group's upload in one language),
// and a release may be had from several places. Source ids are 64-bit numbers: always strings here.
export type Lang = string; // BCP 47: 'en', 'ar', 'pt-BR'
export type EditionId = 'main' | 'colour' | 'fan-colour' | 'other';
/** MangaDex's four («explicit» is its «Pornographic»); the last two are for adults. */
export type Rating = 'safe' | 'suggestive' | 'erotica' | 'explicit';
/** It names characters who are children: in words that are a taste ('never'), or in ordinary ones that only count on a work
 *  for adults ('cast'). See rated.ts never(). */
export type Young = 'never' | 'cast';

export interface WorkTitle { text: string; lang?: Lang; /** The same words are its name in these languages too. */ also?: Lang[]; kind: 'main' | 'alt'; from: string }
/** A synopsis as somebody wrote it: the section never translates one by machine. */
export interface Synopsis { lang: Lang; text: string; from: string }
export interface SourceRef { sourceId: string; url: string; /** It holds this part of the work only: its «chapter 1» is that number. */ part?: number; title?: string; edition: EditionId; linkedBy: 'id' | 'title' | 'user'; /** From a source meant for adults: not offered while such things are hidden. */ adult?: boolean; /** From a source that has both, and nothing there said which this is. */ mixed?: boolean; /** Looked at by itself (samePlace.ts): proven to be this work, or not. */ sure?: boolean }
export interface Edition { id: EditionId; md?: string; label?: string }
/** One volume as somebody sells it: when it came out ('2002-01-30', or its month only) and its number in the trade. */
export interface VolumeBook { volume: string; lang: Lang; day?: string; isbn?: string; from: string }
/** Another work this one is tied to (a sequel, the novel it comes from…): its own card, shown on this one's page. */
export interface WorkRelation { relation: string; key: string; title: string; format?: Work['format']; cover?: string; adult?: boolean; rating?: Rating; young?: Young; /** Nobody said whether it is for adults, and it comes from a source that has both. */ mixed?: boolean }

export interface Work {
  /** 'al:<id>', else 'md:<id>', 'mb:<id>', 'src:<source>|<address>': the best id known. It gets better when a catalogue
   *  answers, so what is kept under a key is looked up by every key of the work (works.ts keysOf). */
  key: string;
  ids: { al?: number; mal?: number; md?: string[]; mb?: number; mu?: string; kt?: string };
  titles: WorkTitle[];
  authors: string[];
  year?: number;
  format: 'manga' | 'oneshot' | 'novel';
  /** Where it was first published ('ja', 'ko', 'zh'…): decides the reading direction to start with. */
  origin?: string;
  status?: 'ongoing' | 'finished' | 'hiatus' | 'cancelled' | 'upcoming';
  genres?: string[];
  synopses: Synopsis[];
  cover?: string;
  banner?: string;
  adult: boolean;
  /** Who says it is for adults ('al', 'md', 'mb' or a source's id); empty when nobody does. */
  adultFrom?: string[];
  /** The highest anybody gave it; unset: nobody did. */
  rating?: Rating;
  /** Ids of tags.ts: whatever anybody tagged it with, the genres among them. */
  tags?: string[];
  young?: Young;
  /** A fan's own work on someone else's: kept apart, behind a filter. */
  doujinshi?: boolean;
  /** Drawn as one long strip: read downwards whatever its origin. */
  longStrip?: boolean;
  relations?: WorkRelation[];
  score?: number;
  popularity?: number;
  editions: Edition[];
  sourceRefs: SourceRef[];
  /** Chapter numbers begin again in each volume. */
  resetsPerVolume?: boolean;
  chapters?: number;
  volumes?: number;
  /** Where it was published chapter by chapter, and by whom, in its own country. */
  magazines?: string[];
  publishers?: string[];
  /** The day it began and the day it ended ('2000-11-30'), or the month only. */
  began?: string;
  ended?: string;
  /** Its volumes one by one, in order. (Not kept with a card: library.ts slim.) */
  books?: VolumeBook[];
}

/** Of a work, only what decides whether it may be shown: kept beside whatever names a work without holding it (a download, a
 *  line of the history, a notification). */
export type Stamp = Partial<Pick<Work, 'adult' | 'rating' | 'tags' | 'young' | 'origin' | 'format' | 'longStrip' | 'doujinshi'>> & { mixed?: boolean };

/** What one catalogue or one source says of a manga: the works are made of these (works.ts). */
export interface WorkFacts {
  /** 'al', 'md', 'mb', a source's id, or one of moreVoices.ts ('mu', 'kt', 'wd', 'bg', 'ma'). */
  from: string;
  /** Its key there: 'al:31706', 'md:<uuid>', 'mb:604', 'src:<source>|<address>'. */
  at: string;
  ids: Work['ids'];
  titles: WorkTitle[];
  authors: string[];
  /** The same names in other spellings or scripts: compared, never shown. */
  authorsAlt?: string[];
  /** The catalogue's entry whose picture it shows: its own only when something else says so too. */
  shown?: Pick<WorkFacts['ids'], 'al' | 'md'>;
  /** Who drew it, where they are said to be others than who wrote it. */
  drawn?: string[];
  /** Its page names an artist only, nobody who wrote it. */
  drewOnly?: boolean;
  year?: number;
  format?: Work['format'];
  origin?: string;
  status?: Work['status'];
  genres?: string[];
  synopses: Synopsis[];
  /** The stories in it, by name, when it is a book of them and says so. */
  contents?: string[];
  /** How far a source has it: the number of its last chapter, where that is known (the library, an opened entry). */
  held?: number;
  /** The highest chapter of it that was read: it has as many at least. (Only to tell two works of one name
   *  apart: a site may have a one-shot in five pieces.) */
  reached?: number;
  cover?: string;
  banner?: string;
  /** Said to be for adults, or said not to be; unset when nothing was said. */
  adult?: boolean;
  /** Only its source as a whole is for adults: this counts unless a catalogue says the work is not. */
  adultSite?: boolean;
  rating?: Rating;
  /** Ids of tags.ts. */
  tags?: string[];
  young?: Young;
  edition?: EditionId;
  editionLabel?: string;
  /** Keys of the same work's other editions, as the catalogue links them. */
  editionOf?: string[];
  /** Asked for in full (a search answer often lacks the author and the other names). */
  full?: boolean;
  /** A catalogue's answer without its tags: whether the work may ever be shown is not known by it alone (fill.ts). */
  brief?: boolean;
  /** What the plainer words among its tags say of its characters, where the word on that is AniList's: it counts when AniList
   *  turns out not to have the work, and till AniList has answered nobody knows (fill.ts). */
  perhaps?: Young;
  doujinshi?: boolean;
  /** How many pages it has, where it is one book uploaded whole. */
  pages?: number;
  /** Whose people a fans' work draws, as its page names them: the works, then the characters. */
  about?: string[];
  /** «from»: a series made after a doujinshi, mostly of its name; «into»: the doujinshi such a series was made after. */
  made?: 'from' | 'into';
  longStrip?: boolean;
  relations?: WorkRelation[];
  score?: number;
  popularity?: number;
  resetsPerVolume?: boolean;
  chapters?: number;
  volumes?: number;
  magazines?: string[];
  publishers?: string[];
  began?: string;
  ended?: string;
  books?: VolumeBook[];
  /** Said by a database that was asked about one work and proved to speak of it (moreTie.ts): the keys of that work. Such a
   *  voice adds to its card, and is never weighed against other works nor a card of its own. */
  tie?: string[];
  /** The name of its first chapter, when known: two entries that share it are the same work. */
  firstChapter?: string;
  ref?: SourceRef;
}

/** 'n:12' · 'n:12.5' · 'n:12#2' (part 2) · 'v3/n:1' (numbers restart per volume) · 'vol:4' (a whole volume) · 'x:<slug>'
 *  (no number; 'x:extra~12' when the name is only «Extra»: the one after chapter 12). */
export type ChapterKey = string;

export interface Release {
  /** sourceId + '|' + the chapter's address at that source. */
  id: string;
  lang: Lang;
  groups: string[];
  edition: EditionId;
  pages?: number;
  at?: number;
  version?: number;
  access: 'open' | 'locked' | 'external' | 'gone';
  /** The same upload wherever it is offered, the best first: the next one is tried when one fails. */
  places: { sourceId: string; /** (chapterAddress.ts) */ url: string; access?: Release['access']; /** What the extension wrote to itself about the chapter. */ note?: string; /** Nothing proves that this entry of the extension (its address) is this work (samePlace.ts). */ doubt?: string }[];
  covers: 'whole' | 'part';
  /** The chapter's name as this release writes it, in its own language. */
  title?: string;
  /** Its id where it was first put up, when another source shows it too. */
  upstream?: string;
}
export interface ChapterRow {
  key: ChapterKey;
  number: number | null;
  part?: number;
  volume?: string;
  title?: string;
  /** The chapter as some releases split it, in order; `releases` are then those that hold it whole. */
  parts?: ChapterRow[];
  releases: Release[];
  /** Where a row without a number stands among the others. */
  order: number;
  /** Named an extra (omake, special, side story). */
  extra?: boolean;
  /** The chapters a whole volume holds, when known: from, to. */
  spans?: [number, number];
}

export interface EntryWork { title?: string; status?: Work['status']; chapters?: number; volumes?: number }
export interface LibraryEntry {
  workKey: string;
  work: Work;
  category: string[];
  lang?: Lang;
  synopsisLang?: Lang;
  preferredGroups: string[];
  readKeys: ChapterKey[];
  last?: { key: ChapterKey; releaseId: string; page: number; pages: number; at: number };
  /** How it is read (readerPrefs.ts Own): its mode, the pairing of two pages, how the screen is held, the language reading
   *  goes on in when his is missing. */
  readerPrefs?: { mode?: number; shift?: boolean; turn?: string; goOn?: Lang };
  /** (library.ts AlSnapshot; `id`: he tracks it with that entry of AniList.) */
  al?: { id?: number; status?: string; progress?: number; progressVolumes?: number; /** The work that entry is of, as AniList tells it: he may have picked another one than this. */ of?: EntryWork };
  addedAt: number;
}

/** The three stages a downloads menu shows; what stopped a job is said inside the stage it stopped in. */
export type DownloadStage = 'waiting' | 'downloading' | 'ready';
export interface DownloadJob {
  id: string;
  workKey: string;
  workTitle: string;
  chapterKey: ChapterKey;
  release: Release;
  stage: DownloadStage;
  /** 'net': the machine has no connection; 'limit': the site asked for a pause; 'adult': its source is for adults, and they are switched off. */
  pause?: 'user' | 'wifi' | 'net' | 'space' | 'limit' | 'adult';
  error?: string;
  done: number;
  total: number;
  bytes: number;
  file?: string;
  addedAt: number;
  /** Chapters added together (a volume, a range, the whole work). */
  batchId?: string;
  /** What policy.ts needs of the work to say whether its name may be shown (policy.ts stampOf). */
  rated?: Stamp;
}
