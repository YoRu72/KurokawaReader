// The Manga section's shared shapes. A work holds chapters, a chapter holds releases (one group's upload in one language),
// and a release may be had from several places. Source ids are 64-bit numbers: always strings here.
export type Lang = string; // BCP 47: 'en', 'ar', 'pt-BR'
export type EditionId = 'main' | 'colour' | 'fan-colour' | 'other';

export interface WorkTitle { text: string; lang?: Lang; kind: 'main' | 'alt'; from: string }
/** A synopsis as somebody wrote it: the section never translates one by machine. */
export interface Synopsis { lang: Lang; text: string; from: string }
export interface SourceRef { sourceId: string; url: string; title?: string; edition: EditionId; linkedBy: 'id' | 'title' | 'user' }
export interface Edition { id: EditionId; md?: string; label?: string }

export interface Work {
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
  editions: Edition[];
  sourceRefs: SourceRef[];
  /** Chapter numbers begin again in each volume. */
  resetsPerVolume?: boolean;
  chapters?: number;
  volumes?: number;
}

/** 'n:12' · 'n:12.5' · 'n:12#2' (part 2) · 'v3/n:1' (numbers restart per volume) · 'vol:4' (a whole volume) · 'x:<slug>'. */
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
  places: { sourceId: string; url: string }[];
  covers: 'whole' | 'part';
}
export interface ChapterRow { key: ChapterKey; number: number | null; part?: number; volume?: string; title?: string; parts?: ChapterRow[]; releases: Release[] }

export interface LibraryEntry {
  workKey: string;
  work: Work;
  category: string[];
  lang?: Lang;
  synopsisLang?: Lang;
  preferredGroups: string[];
  readKeys: ChapterKey[];
  last?: { key: ChapterKey; releaseId: string; page: number; pages: number; at: number };
  readerPrefs?: { mode?: number; shift?: boolean };
  al?: { status?: string; progress?: number; progressVolumes?: number };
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
  pause?: 'user' | 'wifi' | 'space' | 'limit';
  error?: string;
  done: number;
  total: number;
  bytes: number;
  file?: string;
  addedAt: number;
  /** Chapters added together (a volume, a range, the whole work). */
  batchId?: string;
}
