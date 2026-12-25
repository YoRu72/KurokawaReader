// What the section asks of the part that downloads chapters, the same on Android (KtMangaJobs.java) and on a computer
// (mangajobs.rs): it keeps the queue on disk, goes on while the page is closed, asks the engine (engine.ts) for each
// chapter's pages, checks that every page came, and packs them as one CBZ. The page only adds, orders, stops and shows.
//
// What it must keep to:
//  - a chapter's file is <root>/Manga/<folder>/<name>; no `root`: the app's own downloads folder. Written as
//    <name>.part, renamed when whole, so a file that is there is a chapter that can be read.
//  - the places of placesOf(job) are tried in turn, from `place` on; one that fails for good (gone, locked, unsupported,
//    source-error, pages, crashed) is noted in `tried` and the next is taken without asking. All failed: `error` is the
//    last one's, the stage 'waiting'. Never a page that is not a picture counted as one, never a short chapter called whole.
//  - 'needs-page' stops only the chapters of that source (stage 'waiting', that error); they go on after `resume`, which
//    the page calls when the reader has passed the site's page. It is never opened from here.
//  - 'network' and 'limited' are waited out and tried again by itself, a few times, before they count as a failure.
//  - a job being downloaded when the app was closed starts again at the pages it does not have yet.
import { chapterAt, chapterOf } from './chapterAddress';
import type { EngineErrorKind } from './engine';
import type { DownloadJob, Release, Work } from './types';
import { ktPlugin, listen } from '../native';

/** What stopped a job: the engine's reasons, no room, a folder that cannot be written, or pages missing at the end. */
export type JobError = EngineErrorKind | 'space' | 'folder' | 'pages';

/** One chapter to download. What changes while it runs is `JobLive`; the rest is what was asked. */
export interface MangaJob extends DownloadJob {
  error?: JobError;
  /** Under <root>/Manga: both names are safe on every system. */
  folder: string;
  name: string;
  /** Other releases of the same chapter in the same language, the best first: taken when `release` cannot be had. */
  next: Release[];
  /** Which of placesOf(job) is being used, or was. */
  place: number;
  /** Places that failed before it. */
  tried?: { place: number; error: JobError }[];
  /** Bytes a second, while it runs. */
  speed?: number;
  doneAt?: number;
  /** Expected size in bytes, until it is known. */
  estimate: number;
  /** Where it is being had from, or was: by name, also when that extension is gone. */
  from?: { sourceId: string; name?: string; site?: string };
  /** Shown, and written into the file's ComicInfo.xml (what only that file needs: `genres`, `web`, `ids`). */
  info: { number: number | null; /** A part of the work with a name of its own (chapters.ts). */ piece?: true; part?: number; volume?: string; title?: string; authors?: string[]; genres?: string[]; web?: string; ids?: Work['ids']; /** Of the whole work: pages go from right to left. */ rtl?: boolean };
  /** What policy.ts asks of the work. (Not its cover: whose that is would have to be written down too, and it is found by the key.) */
  work: Pick<Work, 'adult' | 'origin' | 'format' | 'longStrip'>;
}
export type JobLive = Pick<MangaJob, 'id' | 'stage' | 'pause' | 'error' | 'place' | 'tried' | 'done' | 'total' | 'bytes' | 'speed' | 'file' | 'doneAt' | 'from'>;

export interface JobOptions {
  /** Chapters at once, over all sources (each source keeps its own limit). */
  atOnce: number;
  wifiOnly: boolean;
  root?: string;
  /** Titles for adults are not named in the notification. */
  quiet: boolean;
}
export interface JobEvent {
  /** Jobs that changed, each with all of its live part (a field left out is no longer so). At most four events a second. */
  jobs: JobLive[];
  /** Ids no longer kept. */
  gone?: string[];
}
export interface MangaJobsNative {
  /** Adds jobs at the end of the queue (one whose id is known is replaced, unless it is ready); `order`: the ids of the
   *  waiting ones as they are to run; `options` kept until changed. */
  mangaJobAdd(o: { jobs?: MangaJob[]; order?: string[]; options?: JobOptions }): Promise<void>;
  /** Stops them where they are, the pages had so far kept (pause: 'user'). */
  mangaJobPause(o: { ids: string[] }): Promise<void>;
  /** Goes on; one that failed starts again from its first place. */
  mangaJobResume(o: { ids: string[] }): Promise<void>;
  /** Forgets them and deletes their files. */
  mangaJobRemove(o: { ids: string[] }): Promise<void>;
  /** Everything kept, the ones waiting in the order they run. */
  mangaJobList(): Promise<{ jobs: MangaJob[] }>;
  onMangaJob(f: (e: JobEvent) => void): () => void;
}

/** Every address a chapter may be had from, the best first. */
export const placesOf = (j: Pick<MangaJob, 'release' | 'next'>): { sourceId: string; url: string; release: Release }[] => [j.release, ...j.next].flatMap((release) => release.places.filter((p) => (p.access ?? 'open') === 'open').map((p) => ({ sourceId: p.sourceId, url: p.url, release })));

/** A job as it is written down there: a chapter by the site's own address, with what says whose it is beside it. */
type Told = Release['places'][number] & { of?: string };
const each = <J extends MangaJob>(j: J, f: (p: Told) => Told): J => { const r = (x: Release): Release => (x.places.some((p) => f(p) !== p) ? { ...x, places: x.places.map(f) } : x); return { ...j, ...(j.release ? { release: r(j.release) } : {}), ...(j.next ? { next: j.next.map(r) } : {}) }; };
export const jobOut = (j: MangaJob): MangaJob => each(j, (p) => { const { url, of } = chapterAt(p.url); return of === undefined ? p : { ...p, url, of }; });
export const jobIn = (j: MangaJob): MangaJob => each(j, (p) => { if (p.of === undefined) return p; const { of, ...x } = p; return { ...x, url: chapterOf(p.url, of) }; });

type Desk = Partial<MangaJobsNative>;
type Phone = Partial<Omit<MangaJobsNative, 'onMangaJob'>> & { addListener(ev: string, fn: (e: JobEvent) => void): unknown };
/** The part that downloads, or null where there is none (a browser, an app too old for it). */
export function jobsNative(): MangaJobsNative | null {
  const w = window as unknown as { __ktMangaJobs?: MangaJobsNative; kurokawaTools?: Desk };
  if (w.__ktMangaJobs) return w.__ktMangaJobs;
  const told = (n: Omit<MangaJobsNative, 'onMangaJob'>): Pick<MangaJobsNative, 'mangaJobAdd' | 'mangaJobList'> => ({ mangaJobAdd: (o) => n.mangaJobAdd(o.jobs ? { ...o, jobs: o.jobs.map(jobOut) } : o), mangaJobList: async () => ({ jobs: (await n.mangaJobList()).jobs.map(jobIn) }) });
  const d = w.kurokawaTools; if (typeof d?.mangaJobList === 'function' && typeof d.onMangaJob === 'function') { const n = d as MangaJobsNative; return { ...told(n), mangaJobPause: (o) => n.mangaJobPause(o), mangaJobResume: (o) => n.mangaJobResume(o), mangaJobRemove: (o) => n.mangaJobRemove(o), onMangaJob: (f) => n.onMangaJob(f) }; }
  const p = ktPlugin() as unknown as Phone | null; if (d || typeof p?.mangaJobList !== 'function') return null;
  const on = (f: (e: JobEvent) => void): (() => void) => { let off = false, un: (() => void) | null = null; void listen<JobEvent>(p, 'mangaJob', (e) => { if (!off) f(e); }).then((x) => { un = () => x.remove(); if (off) un(); }); return () => { off = true; un?.(); }; };
  return { ...told(p as unknown as MangaJobsNative), mangaJobPause: (o) => p.mangaJobPause!(o), mangaJobResume: (o) => p.mangaJobResume!(o), mangaJobRemove: (o) => p.mangaJobRemove!(o), onMangaJob: on };
}
