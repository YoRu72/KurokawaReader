export type Lang = string;
export type EditionId = 'main' | 'colour' | 'fan-colour' | 'other';
export type Rating = 'safe' | 'suggestive' | 'erotica' | 'explicit';
export type Young = 'never' | 'cast';

export interface WorkTitle { text: string; lang?: Lang; also?: Lang[]; kind: 'main' | 'alt'; from: string }
export interface Synopsis { lang: Lang; text: string; from: string }
export interface SourceRef { sourceId: string; url: string; part?: number; title?: string; edition: EditionId; linkedBy: 'id' | 'title' | 'user'; adult?: boolean; mixed?: boolean; sure?: boolean }
export interface Edition { id: EditionId; md?: string; label?: string }
export interface VolumeBook { volume: string; lang: Lang; day?: string; isbn?: string; from: string }
export interface WorkRelation { relation: string; key: string; title: string; format?: Work['format']; cover?: string; adult?: boolean; rating?: Rating; young?: Young; mixed?: boolean }

export interface Work {
  key: string;
  ids: { al?: number; mal?: number; md?: string[]; mb?: number; mu?: string; kt?: string };
  titles: WorkTitle[];
  authors: string[];
  year?: number;
  format: 'manga' | 'oneshot' | 'novel';
  origin?: string;
  status?: 'ongoing' | 'finished' | 'hiatus' | 'cancelled' | 'upcoming';
  genres?: string[];
  synopses: Synopsis[];
  cover?: string;
  banner?: string;
  adult: boolean;
  adultFrom?: string[];
  rating?: Rating;
  tags?: string[];
  young?: Young;
  doujinshi?: boolean;
  longStrip?: boolean;
  relations?: WorkRelation[];
  score?: number;
  popularity?: number;
  editions: Edition[];
  sourceRefs: SourceRef[];
  resetsPerVolume?: boolean;
  chapters?: number;
  volumes?: number;
  magazines?: string[];
  publishers?: string[];
  began?: string;
  ended?: string;
  books?: VolumeBook[];
}

export type Stamp = Partial<Pick<Work, 'adult' | 'rating' | 'tags' | 'young' | 'origin' | 'format' | 'longStrip' | 'doujinshi'>> & { mixed?: boolean };

export interface WorkFacts {
  from: string;
  at: string;
  ids: Work['ids'];
  titles: WorkTitle[];
  authors: string[];
  authorsAlt?: string[];
  shown?: Pick<WorkFacts['ids'], 'al' | 'md'>;
  drawn?: string[];
  drewOnly?: boolean;
  year?: number;
  format?: Work['format'];
  origin?: string;
  status?: Work['status'];
  genres?: string[];
  synopses: Synopsis[];
  contents?: string[];
  held?: number;
  cover?: string;
  banner?: string;
  adult?: boolean;
  adultSite?: boolean;
  rating?: Rating;
  tags?: string[];
  young?: Young;
  edition?: EditionId;
  editionLabel?: string;
  editionOf?: string[];
  full?: boolean;
  doujinshi?: boolean;
  pages?: number;
  about?: string[];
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
  tie?: string[];
  firstChapter?: string;
  ref?: SourceRef;
}

export type ChapterKey = string;

export interface Release {
  id: string;
  lang: Lang;
  groups: string[];
  edition: EditionId;
  pages?: number;
  at?: number;
  version?: number;
  access: 'open' | 'locked' | 'external' | 'gone';
  places: { sourceId: string; url: string; access?: Release['access']; note?: string; doubt?: string }[];
  covers: 'whole' | 'part';
  title?: string;
  upstream?: string;
}
export interface ChapterRow {
  key: ChapterKey;
  number: number | null;
  part?: number;
  volume?: string;
  title?: string;
  parts?: ChapterRow[];
  releases: Release[];
  order: number;
  extra?: boolean;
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
  readerPrefs?: { mode?: number; shift?: boolean; turn?: string; goOn?: Lang };
  al?: { id?: number; status?: string; progress?: number; progressVolumes?: number; of?: EntryWork };
  addedAt: number;
}

export type DownloadStage = 'waiting' | 'downloading' | 'ready';
export interface DownloadJob {
  id: string;
  workKey: string;
  workTitle: string;
  chapterKey: ChapterKey;
  release: Release;
  stage: DownloadStage;
  pause?: 'user' | 'wifi' | 'net' | 'space' | 'limit' | 'adult';
  error?: string;
  done: number;
  total: number;
  bytes: number;
  file?: string;
  addedAt: number;
  batchId?: string;
  rated?: Stamp;
}
